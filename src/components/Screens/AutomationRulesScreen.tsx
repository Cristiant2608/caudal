import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment/moment';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import translate from '../../i18n/locale';
import { AGlassCard, AText } from '../UI/ALibrary';
import {
  analyzeBankSyncDiagnostics,
  DiagnosticTransactionInput,
  SyncChannel,
} from '../../lib/bank-sync-diagnostics';
import { getOfflineQueue, OfflineTransactionItem } from '../../lib/offline-queue';
import { selectProfileScope } from '../../lib/profile-scope';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { cleanMerchantName } from '../../lib/merchant-cleaner';
import { maskDescriptionForPrivacy } from '../../lib/whisper-analytics';

interface FireflyRule {
  id: string;
  attributes: {
    title: string;
    active: boolean;
    order: number;
    strict: boolean;
    ruleGroupId: string;
    triggers: Array<{ type: string; value: string; active: boolean }>;
    actions: Array<{ type: string; value: string; active: boolean }>;
  };
}

function formatChannelLabel(channel: SyncChannel | null): string {
  switch (channel) {
    case 'apple_pay':
      return translate('sync_diag_channel_apple_pay');
    case 'email':
      return translate('sync_diag_channel_email');
    case 'sms':
      return translate('sync_diag_channel_sms');
    case 'statement':
      return translate('sync_diag_channel_statement');
    case 'other':
      return translate('sync_diag_channel_other');
    default:
      return translate('sync_diag_channel_manual');
  }
}

export default function AutomationRulesScreen() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();
  const profileScope = useSelector(selectProfileScope);
  const hideTransactionDescriptions = useSelector(
    (state: RootState) => state.configuration.hideTransactionDescriptions ?? false,
  );
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    effectiveHidden,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const [rules, setRules] = useState<FireflyRule[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<DiagnosticTransactionInput[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineTransactionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [createVisible, setCreateVisible] = useState(false);
  const [duplicatesExpanded, setDuplicatesExpanded] = useState(false);

  const [title, setTitle] = useState('');
  const [containsText, setContainsText] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [budgetName, setBudgetName] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const endDate = moment().format('YYYY-MM-DD');
      const startDate = moment().subtract(14, 'days').format('YYYY-MM-DD');

      const [rulesResult, txResult, queueResult] = await Promise.allSettled([
        dispatch.configuration.apiFetch({ url: '/api/v1/rules?limit=100' }) as Promise<{
          data?: FireflyRule[];
        }>,
        dispatch.configuration.apiFetch({
          url: `/api/v1/transactions?start=${startDate}&end=${endDate}&limit=100`,
        }) as Promise<{
          data?: DiagnosticTransactionInput[];
        }>,
        profileScope ? getOfflineQueue(profileScope) : Promise.resolve([]),
      ]);

      if (rulesResult.status === 'fulfilled') {
        const sorted = [...(rulesResult.value?.data || [])].sort(
          (a, b) => (a.attributes.order || 0) - (b.attributes.order || 0),
        );
        setRules(sorted);
      } else {
        Alert.alert('Error', translate('api_error_connection'));
      }

      if (txResult.status === 'fulfilled') {
        setRecentTransactions(Array.isArray(txResult.value?.data) ? txResult.value.data : []);
      }

      if (queueResult.status === 'fulfilled') {
        setOfflineQueue(Array.isArray(queueResult.value) ? queueResult.value : []);
      }
    } catch {
      Alert.alert('Error', translate('api_error_connection'));
    } finally {
      setLoading(false);
    }
  }, [dispatch, profileScope]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const diagnostics = useMemo(
    () => analyzeBankSyncDiagnostics({
      transactions: recentTransactions,
      offlineQueue,
      rules,
    }),
    [recentTransactions, offlineQueue, rules],
  );

  const toggleRuleActive = async (rule: FireflyRule, nextActive: boolean) => {
    Haptics.selectionAsync().catch();
    setRules((prev) => prev.map((r) => (
      r.id === rule.id ? { ...r, attributes: { ...r.attributes, active: nextActive } } : r
    )));
    try {
      await dispatch.configuration.apiPut({
        url: `/api/v1/rules/${rule.id}`,
        body: {
          title: rule.attributes.title,
          rule_group_id: String(rule.attributes.ruleGroupId || '1'),
          active: nextActive,
        },
      });
    } catch {
      loadData();
    }
  };

  const handleTestAndApply = async (rule: FireflyRule) => {
    setBusyId(rule.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      const testRes = await dispatch.configuration.apiFetch({ url: `/api/v1/rules/${rule.id}/test` }) as {
        data?: unknown[];
      };
      const matchCount = (testRes?.data || []).length;
      if (matchCount === 0) {
        Alert.alert(translate('rules_test_result_title'), translate('rules_test_none'));
        return;
      }

      Alert.alert(
        translate('rules_test_result_title'),
        translate('rules_test_result_body', { count: matchCount }),
        [
          { text: translate('cancel'), style: 'cancel' },
          {
            text: translate('rules_apply_confirm'),
            onPress: async () => {
              try {
                await dispatch.configuration.apiPost({
                  url: `/api/v1/rules/${rule.id}/trigger`,
                  body: {},
                });
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
                Alert.alert(translate('rules_screen_title'), translate('rules_applied_ok'));
              } catch {
                Alert.alert('Error', translate('api_error_connection'));
              }
            },
          },
        ],
      );
    } catch {
      Alert.alert('Error', translate('api_error_connection'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRule = (rule: FireflyRule) => {
    Alert.alert(
      translate('transaction_list_alert_title'),
      rule.attributes.title,
      [
        { text: translate('cancel'), style: 'cancel' },
        {
          text: translate('transaction_delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              await dispatch.configuration.apiDelete({ url: `/api/v1/rules/${rule.id}` });
              setRules((prev) => prev.filter((r) => r.id !== rule.id));
            } catch {
              Alert.alert('Error', translate('api_error_connection'));
            }
          },
        },
      ],
    );
  };

  const handleCreateRule = async () => {
    const cleanTrigger = containsText.trim();
    const cleanCat = categoryName.trim();
    const cleanBudget = budgetName.trim();
    if (!cleanTrigger || (!cleanCat && !cleanBudget)) {
      Alert.alert(translate('rules_create_title'), translate('rule_missing_target'));
      return;
    }

    setSaving(true);
    try {
      const groupsRes = await dispatch.configuration.apiFetch({ url: '/api/v1/rule-groups?limit=10' }) as {
        data?: Array<{ id: string }>;
      };
      const ruleGroupId = groupsRes?.data?.[0]?.id || '1';
      const actions: Array<{ type: string; value: string; active: boolean }> = [];
      if (cleanCat) actions.push({ type: 'set_category', value: cleanCat, active: true });
      if (cleanBudget) actions.push({ type: 'set_budget', value: cleanBudget, active: true });

      await dispatch.configuration.apiPost({
        url: '/api/v1/rules',
        body: {
          title: title.trim() || `Auto: ${cleanTrigger} -> ${cleanCat || cleanBudget}`,
          rule_group_id: String(ruleGroupId),
          trigger: 'store-journal',
          active: true,
          strict: false,
          stop_processing: false,
          triggers: [{ type: 'description_contains', value: cleanTrigger, active: true }],
          actions,
        },
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      setCreateVisible(false);
      setTitle('');
      setContainsText('');
      setCategoryName('');
      setBudgetName('');
      await loadData();
    } catch {
      Alert.alert('Error', translate('api_error_connection'));
    } finally {
      setSaving(false);
    }
  };

  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const emeraldColor = colors.brandSuccess;
  const emeraldBg = colors.brandSuccessLight;
  const warningColor = colors.brandWarning;
  const warningBg = colors.brandWarningLight;

  const channelPills = [
    {
      key: 'apple_pay',
      label: translate('sync_diag_channel_apple_pay'),
      count: diagnostics.countsByChannel.applePay,
    },
    {
      key: 'email',
      label: translate('sync_diag_channel_email'),
      count: diagnostics.countsByChannel.email,
    },
    ...(diagnostics.countsByChannel.sms > 0
      ? [{
        key: 'sms',
        label: translate('sync_diag_channel_sms'),
        count: diagnostics.countsByChannel.sms,
      }]
      : []),
    {
      key: 'manual',
      label: translate('sync_diag_channel_manual'),
      count: diagnostics.countsByChannel.manual,
    },
  ];

  const inputStyle = {
    backgroundColor: colors.backgroundColor,
    color: colors.text,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    borderWidth: 1,
    borderColor: colors.listBorderColor,
    marginBottom: 10,
  };

  const lastSyncDisplay = diagnostics.lastAutoSyncAt
    ? `${moment(diagnostics.lastAutoSyncAt).fromNow()} · ${formatChannelLabel(diagnostics.lastAutoSyncChannel)}`
    : translate('sync_diag_never');

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ flex: 1, backgroundColor: colors.backgroundColor }}
        contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
        refreshControl={(
          <RefreshControl
            refreshing={loading}
            onRefresh={loadData}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
      >
        {/* Diagnóstico de sincronización bancaria */}
        <AGlassCard
          borderRadius={20}
          intensity={35}
          style={{ marginBottom: 16 }}
          contentStyle={{ padding: 16 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
              gap: 8,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                flex: 1,
                gap: 8,
              }}
            >
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 10,
                  backgroundColor: emeraldBg,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="pulse-outline" size={16} color={emeraldColor} />
              </View>
              <View style={{ flex: 1 }}>
                <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                  {translate('sync_diag_title')}
                </AText>
                <AText fontSize={11} color={colors.textSecondary} numberOfLines={1}>
                  {translate('sync_diag_last_auto_sync')}
                </AText>
              </View>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {isGloballyHidden && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={isRevealed ? translate('privacy_hide_block') : translate('privacy_reveal_block')}
                  onPress={() => {
                    Haptics.selectionAsync().catch();
                    toggleReveal();
                  }}
                  style={{
                    minWidth: 40,
                    minHeight: 40,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.surfaceElevated,
                  }}
                >
                  <Ionicons
                    name={isRevealed ? 'eye-off-outline' : 'eye-outline'}
                    size={16}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              )}
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 8,
                  backgroundColor: emeraldBg,
                }}
              >
                <AText fontSize={10} bold tabular color={emeraldColor}>
                  {translate('sync_diag_window_badge')}
                </AText>
              </View>
            </View>
          </View>

          {/* Última sincronización automática */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.surfaceElevated,
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 10,
              marginBottom: 12,
              gap: 8,
            }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: diagnostics.lastAutoSyncAt ? emeraldColor : colors.textSecondary,
              }}
            />
            <AText fontSize={12} bold tabular color={colors.text} style={{ flex: 1 }} numberOfLines={1}>
              {lastSyncDisplay}
            </AText>
          </View>

          {/* Movimientos por canal */}
          <AText fontSize={11} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
            {translate('sync_diag_channels_label')}
          </AText>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            {channelPills.map((ch) => (
              <View
                key={ch.key}
                style={{
                  flex: 1,
                  backgroundColor: colors.surfaceElevated,
                  borderRadius: 12,
                  paddingVertical: 8,
                  paddingHorizontal: 8,
                  alignItems: 'center',
                }}
              >
                <AText fontSize={15} bold tabular color={colors.text}>
                  {ch.count}
                </AText>
                <AText fontSize={10} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                  {ch.label}
                </AText>
              </View>
            ))}
          </View>

          {/* Pendientes revisión, cola offline, reglas activas */}
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            <View
              style={{
                flex: 1,
                backgroundColor: diagnostics.needsReviewCount > 0 ? warningBg : colors.surfaceElevated,
                borderRadius: 12,
                paddingVertical: 8,
                paddingHorizontal: 8,
                alignItems: 'center',
              }}
            >
              <AText
                fontSize={15}
                bold
                tabular
                color={diagnostics.needsReviewCount > 0 ? warningColor : colors.text}
              >
                {diagnostics.needsReviewCount}
              </AText>
              <AText fontSize={10} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                {translate('sync_diag_needs_review')}
              </AText>
            </View>

            <View
              style={{
                flex: 1,
                backgroundColor: diagnostics.pendingOfflineCount > 0 ? warningBg : colors.surfaceElevated,
                borderRadius: 12,
                paddingVertical: 8,
                paddingHorizontal: 8,
                alignItems: 'center',
              }}
            >
              <AText
                fontSize={15}
                bold
                tabular
                color={diagnostics.pendingOfflineCount > 0 ? warningColor : colors.text}
              >
                {diagnostics.pendingOfflineCount}
              </AText>
              <AText fontSize={10} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                {translate('sync_diag_offline_queue')}
              </AText>
            </View>

            <View
              style={{
                flex: 1,
                backgroundColor: diagnostics.activeRulesCount > 0 ? emeraldBg : colors.surfaceElevated,
                borderRadius: 12,
                paddingVertical: 8,
                paddingHorizontal: 8,
                alignItems: 'center',
              }}
            >
              <AText
                fontSize={15}
                bold
                tabular
                color={diagnostics.activeRulesCount > 0 ? emeraldColor : colors.text}
              >
                {`${diagnostics.activeRulesCount}/${diagnostics.totalRulesCount}`}
              </AText>
              <AText fontSize={10} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                {translate('sync_diag_active_rules')}
              </AText>
            </View>
          </View>

          {/* Posibles duplicados detectados */}
          {diagnostics.possibleDuplicatesCount === 0 ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: emeraldBg,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                gap: 8,
              }}
            >
              <Ionicons name="checkmark-circle-outline" size={16} color={emeraldColor} />
              <AText fontSize={12} bold color={emeraldColor} style={{ flex: 1 }}>
                {translate('sync_diag_duplicates_none')}
              </AText>
            </View>
          ) : (
            <View
              style={{
                backgroundColor: warningBg,
                borderRadius: 12,
                overflow: 'hidden',
              }}
            >
              <TouchableOpacity
                activeOpacity={0.78}
                onPress={() => {
                  Haptics.selectionAsync().catch();
                  setDuplicatesExpanded((prev) => !prev);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 12,
                  minHeight: 44,
                  gap: 8,
                }}
              >
                <Ionicons name="warning-outline" size={16} color={warningColor} />
                <AText fontSize={12} bold tabular color={warningColor} style={{ flex: 1 }}>
                  {translate('sync_diag_duplicates_found', { count: diagnostics.possibleDuplicatesCount })}
                </AText>
                <Ionicons
                  name={duplicatesExpanded ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={warningColor}
                />
              </TouchableOpacity>

              {duplicatesExpanded && (
                <View style={{ paddingHorizontal: 12, paddingBottom: 10, gap: 8 }}>
                  {diagnostics.possibleDuplicates.slice(0, 5).map((pair) => {
                    const rawDesc = pair.first.description || pair.second.description || translate('tx_default_description');
                    const displayDesc = effectiveHidden && hideTransactionDescriptions
                      ? maskDescriptionForPrivacy(rawDesc)
                      : (cleanMerchantName(rawDesc) || rawDesc);
                    const formattedAmt = formatAmount(pair.first.currencyCode, pair.first.amount);
                    const channelPair = `${formatChannelLabel(pair.first.channel)} ↔ ${formatChannelLabel(pair.second.channel)}`;

                    return (
                      <View
                        key={`dup-${pair.first.id}-${pair.second.id}`}
                        style={{
                          backgroundColor: colors.tileBackgroundColor,
                          borderRadius: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderWidth: 0.5,
                          borderColor: colors.listBorderColor,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <AText fontSize={12} bold color={colors.text} numberOfLines={1} style={{ flex: 1 }}>
                            {displayDesc}
                          </AText>
                          <AText fontSize={12} bold tabular color={colors.text}>
                            {formattedAmt}
                          </AText>
                        </View>
                        <AText fontSize={10} tabular color={colors.textSecondary} style={{ marginTop: 2 }} numberOfLines={1}>
                          {`${channelPair} · ${translate('sync_diag_hours_apart', { hours: pair.hoursApart })}`}
                        </AText>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </AGlassCard>

        {/* Sección de Reglas de Firefly III */}
        <AText
          fontSize={12}
          bold
          color={colors.textSecondary}
          style={{ marginLeft: 4, marginBottom: 10 }}
        >
          {translate('sync_diag_rules_section_title').toUpperCase()}
        </AText>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setCreateVisible(true)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 44,
            paddingVertical: 12,
            borderRadius: 14,
            backgroundColor: colors.primary,
            marginBottom: 14,
            gap: 6,
          }}
        >
          <Ionicons name="add-circle-outline" size={18} color={primaryContrast} />
          <AText fontSize={14} bold color={primaryContrast}>
            {translate('rules_new_button')}
          </AText>
        </TouchableOpacity>

        {!loading && rules.length === 0 ? (
          <AGlassCard borderRadius={20} intensity={35} contentStyle={{ padding: 24, alignItems: 'center' }}>
            <Ionicons name="git-branch-outline" size={30} color={colors.textSecondary} style={{ marginBottom: 8 }} />
            <AText fontSize={13} color={colors.textSecondary} textAlign="center">
              {translate('rules_empty')}
            </AText>
          </AGlassCard>
        ) : (
          <View style={{ gap: 10 }}>
            {rules.map((rule) => (
              <AGlassCard key={rule.id} borderRadius={18} intensity={35} contentStyle={{ padding: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <AText fontSize={14} bold color={colors.text} numberOfLines={2}>
                      {rule.attributes.title}
                    </AText>
                    <AText fontSize={10} tabular color={colors.textSecondary} style={{ marginTop: 2 }}>
                      {`#${rule.attributes.order || 1}`}
                    </AText>
                  </View>
                  <Switch
                    thumbColor="#FFFFFF"
                    trackColor={{ false: '#767577', true: colors.primary }}
                    value={rule.attributes.active}
                    onValueChange={(val) => toggleRuleActive(rule, val)}
                  />
                </View>

                <View style={{ gap: 4, marginBottom: 10 }}>
                  {(rule.attributes.triggers || []).map((t) => (
                    <AText key={`tr-${t.type}-${t.value}`} fontSize={11} color={colors.textSecondary} numberOfLines={1}>
                      {`IF ${t.type}: "${t.value}"`}
                    </AText>
                  ))}
                  {(rule.attributes.actions || []).map((a) => (
                    <AText key={`ac-${a.type}-${a.value}`} fontSize={11} bold color={colors.brandInfo} numberOfLines={1}>
                      {`→ ${a.type}: ${a.value}`}
                    </AText>
                  ))}
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <TouchableOpacity
                    disabled={busyId === rule.id}
                    onPress={() => handleTestAndApply(rule)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      minHeight: 40,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: isDark ? 'rgba(59,130,246,0.16)' : 'rgba(37,99,235,0.10)',
                      gap: 5,
                    }}
                  >
                    {busyId === rule.id ? (
                      <ActivityIndicator size="small" color={colors.brandInfo} />
                    ) : (
                      <Ionicons name="play-outline" size={14} color={colors.brandInfo} />
                    )}
                    <AText fontSize={11} bold color={colors.brandInfo}>
                      {translate('rules_test_apply')}
                    </AText>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleDeleteRule(rule)}
                    style={{
                      minWidth: 40,
                      minHeight: 40,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="trash-outline" size={17} color={colors.brandDanger} />
                  </TouchableOpacity>
                </View>
              </AGlassCard>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Modal Crear Regla */}
      <Modal
        visible={createVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateVisible(false)}
      >
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
          ]}
          onPress={() => setCreateVisible(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              backgroundColor: colors.tileBackgroundColor,
              borderRadius: 22,
              borderCurve: 'continuous',
              padding: 18,
              borderWidth: 1,
              borderColor: colors.listBorderColor,
            }}
          >
            <View style={{
              flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12,
            }}
            >
              <AText fontSize={16} bold color={colors.text}>
                {translate('rules_create_title')}
              </AText>
              <TouchableOpacity
                onPress={() => setCreateVisible(false)}
                style={{
                  minWidth: 40,
                  minHeight: 40,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={translate('rules_field_title')}
              placeholderTextColor={colors.textSecondary}
              style={inputStyle}
            />
            <TextInput
              value={containsText}
              onChangeText={setContainsText}
              placeholder={translate('rules_field_contains')}
              placeholderTextColor={colors.textSecondary}
              style={inputStyle}
            />
            <TextInput
              value={categoryName}
              onChangeText={setCategoryName}
              placeholder={translate('rules_field_category')}
              placeholderTextColor={colors.textSecondary}
              style={inputStyle}
            />
            <TextInput
              value={budgetName}
              onChangeText={setBudgetName}
              placeholder={translate('rules_field_budget')}
              placeholderTextColor={colors.textSecondary}
              style={inputStyle}
            />

            <TouchableOpacity
              disabled={saving}
              onPress={handleCreateRule}
              style={{
                backgroundColor: colors.primary,
                borderRadius: 12,
                minHeight: 44,
                paddingVertical: 12,
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 4,
              }}
            >
              {saving ? (
                <ActivityIndicator color={primaryContrast} />
              ) : (
                <AText fontSize={14} bold color={primaryContrast}>
                  {translate('rules_save')}
                </AText>
              )}
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
