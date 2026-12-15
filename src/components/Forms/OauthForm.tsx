import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
  Switch,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';

import { useThemeColors } from '../../lib/common';
import translate from '../../i18n/locale';
import { authEndpoint } from '../../lib/auth-endpoint';
import { redirectUri } from '../../lib/oauth';
import {
  AFormView,
  AInput,
  ALabel,
  APressable,
  AStack,
  AStackFlex,
  AText,
  AView,
  AButton,
} from '../UI/ALibrary';

const copyToClipboard = async () => {
  await Clipboard.setStringAsync(redirectUri);
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
  Alert.alert('Copiado', `${redirectUri} se copió al portapapeles.`);
};

export default function OauthForm({
  config,
  setConfig,
  oauthLogin,
  tokenLogin,
  loading,
}) {
  const { colors } = useThemeColors();
  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const endpoint = authEndpoint(config.backendURL);
  const openProfile = () => {
    if (endpoint) Linking.openURL(`${endpoint}/profile`).catch(() => Alert.alert(translate('oauth_token_error_title')));
  };
  const [isOauth, setIsAuth] = useState<boolean>(true);
  const toggleIsOauth = () => setIsAuth((value) => !value);
  const submittingRef = useRef(false);
  const ready = Boolean(endpoint && (isOauth ? config.oauthClientId.trim() : config.personalAccessToken.trim()));

  const handleLogin = async () => {
    if (loading || submittingRef.current) return;
    submittingRef.current = true;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
      if (isOauth) {
        await Promise.resolve(oauthLogin());
      } else {
        await tokenLogin();
      }
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.select({ ios: 'padding', android: 'height' })}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <ScrollView
        testID="auth_scroll_view"
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: 15,
          paddingBottom: 140,
        }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        <AStack
          justifyContent="flex-start"
          style={{ marginTop: Platform.OS === 'ios' ? 10 : 20 }}
        >
          <AFormView mx={0}>
            <ALabel testID="auth_form_url_label" isRequired>{translate('auth_form_url_label')}</ALabel>
            <AInput
              returnKeyType="done"
              placeholder={translate('auth_form_url_placeholder')}
              keyboardType="url"
              value={config.backendURL}
              onChangeText={(v) => setConfig({
                ...config,
                backendURL: v,
                oauthClientSecret: '',
                personalAccessToken: '',
              })}
              testID="auth_form_url_input"
            />
            <AText py={5} px={2} fontSize={11} color={colors.textSecondary}>
              {translate('auth_form_url_help')}
            </AText>
          </AFormView>

          <AText py={10} px={0.2} fontSize={13} color={colors.textSecondary}>{translate('auth_external_heads_up')}</AText>

          <AStackFlex row py={10} alignItems="center" justifyContent="space-between">
            <AText fontSize={13}>{translate('auth_use_personal_access_token')}</AText>
            <Switch testID="toggle_is_oauth" thumbColor="white" trackColor={{ false: '#767577', true: colors.primary }} onValueChange={() => toggleIsOauth()} value={!isOauth} />
          </AStackFlex>

          {isOauth && (
          <AStackFlex py={10} alignItems="flex-start" justifyContent="flex-start">
            <AText fontSize={13}>
              1.
              {' '}
              {translate('auth_create_new_oauth_client')}
              {' '}
            </AText>
            <AText fontSize={13} lineHeight={20} color={colors.primary} onPress={openProfile} underline>
              {`${endpoint || '[Firefly III URL]'}/profile`}
            </AText>
            <AStackFlex row py={10} justifyContent="flex-start" flexWrap="wrap" alignItems="center">
              <AText fontSize={13}>
                2.
                {' '}
                {translate('auth_form_set_redirect')}
              </AText>

              <APressable
                style={{
                  flexDirection: 'row',
                  justifyContent: 'center',
                  alignItems: 'center',
                  backgroundColor: colors.primary,
                  borderRadius: 10,
                  marginLeft: 10,
                  marginTop: 4,
                  minHeight: 34,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                }}
                onPress={copyToClipboard}
              >
                <Ionicons name="copy" size={13} color={primaryContrast} style={{ marginRight: 5 }} />
                <AText fontSize={13} numberOfLines={1} color={primaryContrast} bold>{redirectUri}</AText>
              </APressable>
            </AStackFlex>
            <AFormView mx={0}>
              <ALabel isRequired>{translate('auth_form_oauth_clientId')}</ALabel>
              <AInput
                keyboardType="numeric"
                returnKeyType="done"
                placeholder={translate('auth_form_oauth_clientId')}
                value={config.oauthClientId}
                onChangeText={(v) => setConfig({
                  ...config,
                  oauthClientId: v,
                })}
              />
            </AFormView>
            <AFormView mx={0}>
              <ALabel>{translate('auth_form_oauth_client_secret')}</ALabel>
              <AInput
                returnKeyType="done"
                type="password"
                placeholder={translate('auth_form_oauth_client_secret')}
                value={config.oauthClientSecret}
                onChangeText={(v) => setConfig({
                  ...config,
                  oauthClientSecret: v,
                })}
              />
              <AText py={5} px={2} fontSize={11} color={colors.textSecondary}>
                {translate('auth_form_secrets_help_message')}
              </AText>
            </AFormView>
          </AStackFlex>
          )}

          {!isOauth && (
            <AStackFlex py={10} alignItems="flex-start" justifyContent="flex-start">
              <AText fontSize={13} onPress={openProfile}>
                1.
                {' '}
                {translate('auth_create_new_personal_access_token')}
                {' '}
                <AText fontSize={13} color={colors.primary} onPress={openProfile} underline>
                  {endpoint || '[Firefly III URL]'}
                  /profile
                </AText>
              </AText>
              <AFormView mx={0}>
                <ALabel testID="auth_form_personal_access_token_label" isRequired>
                  {translate('auth_form_personal_access_token_label')}
                </ALabel>
                <AInput
                  returnKeyType="done"
                  type="password"
                  placeholder={translate('auth_form_personal_access_token_label')}
                  value={config.personalAccessToken}
                  onChangeText={(v) => setConfig({
                    ...config,
                    personalAccessToken: v,
                  })}
                  testID="auth_form_personal_access_token_input"
                />
                <AText py={5} px={2} fontSize={11} color={colors.textSecondary}>
                  {translate('auth_form_secrets_help_message')}
                </AText>
              </AFormView>
            </AStackFlex>
          )}

          <AView
            style={{
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              padding: 15,
            }}
          >
            <AText
              fontSize={13}
              color={colors.primary}
              onPress={() => Linking.openURL('https://docs.firefly-iii.org/how-to/firefly-iii/features/api/')}
              underline
            >
              {translate('auth_form_need_help')}
            </AText>
          </AView>

          <AView style={{ width: '100%' }}>
            <AButton
              type="primary"
              loading={loading}
              style={{
                height: 48,
                borderRadius: 14,
                marginTop: 5,
                backgroundColor: colors.primary,
              }}
              onPress={handleLogin}
              testID="auth_form_submit_button_initial"
              disabled={loading || !ready}
              disabledTint
            >
              <AStackFlex row>
                <Ionicons name="log-in-outline" size={20} color={primaryContrast} style={{ margin: 5 }} />
                <AText fontSize={15} bold color={primaryContrast}>{translate('auth_form_submit_button_initial')}</AText>
              </AStackFlex>
            </AButton>
          </AView>
        </AStack>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
