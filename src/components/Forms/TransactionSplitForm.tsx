import React, { useMemo, useState } from 'react';
import moment from 'moment/moment';
import {
  Platform,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { AntDesign, Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useDispatch, useSelector } from 'react-redux';
import { getLocales } from 'expo-localization';

import translate from '../../i18n/locale';
import { useThemeColors } from '../../lib/common';
import AutocompleteField from './Fields/AutocompleteField';
import { RootDispatch, RootState } from '../../store';
import { TransactionSplitType, types } from '../../models/transactions';
import {
  AText,
  AInput,
  AIconButton,
  ALabel,
  AStack,
  AFormView,
  AButton, AStackFlex, APressable,
} from '../UI/ALibrary';
import ForeignCurrencyField from './Fields/ForeignCurrencyField';
import { applyPredictedTransaction } from '../../lib/transaction-autocomplete';
import { evaluateMathExpression, isMathExpression } from '../../lib/math-expression';

export default function TransactionSplitForm({
  index,
  total,
  isNew,
  handleDelete,
  transaction,
  onChange = null,
  compact = false,
  templateMode = false,
}) {
  const [locale] = getLocales();
  const displayForeignCurrency = useSelector((state: RootState) => state.configuration.displayForeignCurrency);
  const autocompleteTransaction = useSelector(
    (state: RootState) => state.configuration.autocompleteTransaction ?? true,
  );
  const allAccounts = useSelector((state: RootState) => state.accounts.accounts || []);
  const insightCategories = useSelector((state: RootState) => state.categories.insightCategories || []);
  const quickAssetAccounts = useMemo(
    () => allAccounts
      .filter((a) => a.attributes?.active && a.attributes?.type === 'asset')
      .slice(0, 6),
    [allAccounts],
  );
  const quickCategories = useMemo(
    () => insightCategories
      .filter((c) => c?.name && c.name.trim() !== '')
      .slice(0, 6),
    [insightCategories],
  );
  const dispatch = useDispatch<RootDispatch>();
  const { colorScheme, colors } = useThemeColors();
  const [formData, setData] = useState<TransactionSplitType>({
    ...transaction,
    date: new Date(transaction.date),
    amount: transaction.amount ? String(transaction.amount).replace(',', '.') : '',
    foreignAmount: transaction.foreignAmount ? String(transaction.foreignAmount).replace(',', '.') : '',
  });
  const mathPreview = useMemo(() => {
    if (!formData.amount || !isMathExpression(formData.amount)) return null;
    const evaluated = evaluateMathExpression(formData.amount);
    if (!evaluated || evaluated === formData.amount.trim()) return null;
    const num = Number(evaluated);
    if (!Number.isFinite(num)) return null;
    return num.toLocaleString('es-CO', { maximumFractionDigits: 2 });
  }, [formData.amount]);
  const [showDatePicker, setShowDatePicker] = useState(Platform.OS === 'ios');
  const [showTimePicker, setShowTimePicker] = useState(false);
  const hasAdvancedData = Boolean(
    transaction.budgetName
    || transaction.billName
    || (transaction.tags && transaction.tags.length > 0)
    || transaction.notes
    || transaction.foreignAmount
    || (transaction.type === 'withdrawal' && transaction.destinationName)
    || (transaction.type === 'deposit' && transaction.sourceName),
  );
  const [showDetails, setShowDetails] = useState(!isNew && !compact && hasAdvancedData);

  const commit = (data: TransactionSplitType) => {
    if (onChange) onChange(data);
    else dispatch.transactions.setTransactionSplitByIndex(index, data);
  };

  const setTransaction = (data: TransactionSplitType) => {
    setData(data);
    commit(data);
  };

  const handleAmountCalculate = () => {
    if (formData.amount) {
      const calculated = evaluateMathExpression(formData.amount);
      if (calculated !== formData.amount) {
        setTransaction({
          ...formData,
          amount: calculated,
        });
      }
    }
  };

  const handleForeignAmountCalculate = () => {
    if (formData.foreignAmount) {
      const calculated = evaluateMathExpression(formData.foreignAmount);
      if (calculated !== formData.foreignAmount) {
        setTransaction({
          ...formData,
          foreignAmount: calculated,
        });
      }
    }
  };

  const resetTransaction = (fields: string[]) => {
    setTransaction({
      ...formData,
      ...fields.reduce((acc, curr) => {
        acc[curr] = '';
        return acc;
      }, {}),
    });
  };

  const resetTagTransaction = (item: string) => {
    setTransaction({ ...formData, tags: formData.tags.filter((tag) => tag !== item) });
  };

  const colorItemTypes = {
    withdrawal: colors.red,
    deposit: colors.green,
    transfer: colors.blue,
    'opening balance': colors.blue,
  };

  const deleteBtn = (fields: string[]) => (
    <AIconButton
      icon={<AntDesign name="close-circle" size={19} color={colors.textSecondary} />}
      onPress={() => resetTransaction(fields)}
    />
  );

  return (
    <View
      style={{
        width: '100%',
        backgroundColor: colors.tileBackgroundColor,
        paddingVertical: 14,
        marginVertical: 6,
        borderColor: colors.listBorderColor,
        borderWidth: 0.5,
        borderRadius: 20,
        borderCurve: 'continuous',
      }}
    >
      {index !== 0 && (
        <AStack style={{ width: '100%', paddingHorizontal: 10 }} justifyContent="space-between" row>
          <AText
            fontSize={15}
            color={colors.textSecondary}
            textAlign="center"
            style={{
              justifyContent: 'center',
              alignItems: 'center',
              width: 40,
              height: 40,
              paddingTop: 10,
              borderWidth: 0.5,
              borderRadius: 10,
              borderColor: colors.listBorderColor,
            }}
          >
            {index + 1}
            /
            {total}
          </AText>
          <AIconButton
            borderWidth={0.5}
            borderColor={colors.listBorderColor}
            icon={<Ionicons name="trash" size={20} color={colors.textSecondary} />}
            onPress={handleDelete}
          />
        </AStack>
      )}
      {(isNew || templateMode) && (
      <AFormView>
        <View
          style={{
            width: '100%',
            flexDirection: 'row',
            padding: 3,
            borderRadius: 14,
            borderCurve: 'continuous',
            backgroundColor: colors.brandNeutralLight,
          }}
        >
          {types.map(({ type, keyName }) => {
            const active = type === formData.type;
            return (
              <APressable
                key={type}
                onPress={() => {
                  if (type !== formData.type) {
                    setTransaction({
                      ...formData,
                      type,
                      sourceName: '',
                      sourceId: undefined,
                      destinationName: '',
                      destinationId: undefined,
                      currencyCode: '',
                      currencySymbol: '',
                    });
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                  }
                }}
                style={{
                  flex: 1,
                  minHeight: 40,
                  paddingVertical: 8,
                  paddingHorizontal: 4,
                  borderRadius: 11,
                  justifyContent: 'center',
                  alignItems: 'center',
                  backgroundColor: active ? colorItemTypes[formData.type] : 'transparent',
                }}
              >
                <AText fontSize={14} color={active ? '#FFFFFF' : colors.textSecondary} bold={active} capitalize>
                  {translate(keyName)}
                </AText>
              </APressable>
            );
          })}
        </View>
      </AFormView>
      )}

      <AFormView>
        <ALabel isRequired>
          {translate('transaction_form_amount_label')}
        </ALabel>
        <AInput
          bold
          height={68}
          returnKeyType="done"
          keyboardType={Platform.select({ ios: 'numbers-and-punctuation', default: 'default' })}
          placeholder="0.00"
          accessibilityLabel={translate('transaction_form_amount_label')}
          value={formData.amount}
          fontSize={32}
          onChangeText={(value) => setTransaction({
            ...formData,
            amount: value,
          })}
          onBlur={handleAmountCalculate}
          onSubmitEditing={handleAmountCalculate}
          InputRightElement={deleteBtn(['amount'])}
          InputLeftElement={(<AText px={10} fontSize={24} bold>{`${formData.currencySymbol || '$'}`}</AText>)}
        />
        {mathPreview && (
          <View style={{
            marginTop: 6,
            alignSelf: 'flex-start',
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: 8,
            backgroundColor: colors.backgroundColor,
            borderWidth: 0.5,
            borderColor: colors.primary,
          }}
          >
            <AText fontSize={12} bold tabular color={colors.primary}>
              {`= ${formData.currencySymbol || '$'}${mathPreview}`}
            </AText>
          </View>
        )}
      </AFormView>

      {/* Chips de 1 toque para cuentas principales (grid compacto sin ScrollView horizontal anidado) */}
      {quickAssetAccounts.length > 0 && (
        <AFormView>
          <AText fontSize={11} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
            {translate('tx_form_quick_accounts').toUpperCase()}
          </AText>
          <View style={{
            width: '100%',
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
          }}
          >
            {quickAssetAccounts.map((acc) => {
              const isTransfer = formData.type === 'transfer';
              const isSourceSelected = formData.sourceName === acc.attributes.name;
              const isDestSelected = formData.destinationName === acc.attributes.name;
              const isTargetDest = formData.type === 'deposit'
                || (isTransfer && Boolean(formData.sourceName) && !isSourceSelected);
              const active = isTransfer
                ? (isSourceSelected || isDestSelected)
                : (formData.type === 'deposit' ? isDestSelected : isSourceSelected);
              const roleBadge = isTransfer
                ? (isSourceSelected ? ' · Origen' : (isDestSelected ? ' · Destino' : ''))
                : '';
              return (
                <TouchableOpacity
                  key={acc.id}
                  activeOpacity={0.75}
                  onPress={() => {
                    Haptics.selectionAsync().catch();
                    const numericId = parseInt(acc.id, 10);
                    const idValue = Number.isNaN(numericId) ? undefined : numericId;
                    setTransaction({
                      ...formData,
                      ...(isTargetDest
                        ? { destinationId: idValue, destinationName: acc.attributes.name }
                        : { sourceId: idValue, sourceName: acc.attributes.name }),
                      currencyCode: acc.attributes.currencyCode || formData.currencyCode,
                      currencySymbol: acc.attributes.currencySymbol || formData.currencySymbol,
                    });
                  }}
                  style={{
                    maxWidth: '100%',
                    minHeight: 36,
                    justifyContent: 'center',
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 12,
                    borderCurve: 'continuous',
                    backgroundColor: active ? colors.primary : colors.backgroundColor,
                    borderWidth: 1,
                    borderColor: active ? colors.primary : colors.listBorderColor,
                  }}
                >
                  <AText
                    fontSize={12}
                    bold={active}
                    color={active ? (colors.primaryContrast || '#FFFFFF') : colors.text}
                    numberOfLines={1}
                  >
                    {`${acc.attributes.name}${roleBadge}`}
                  </AText>
                </TouchableOpacity>
              );
            })}
          </View>
        </AFormView>
      )}

      {!templateMode && (
      <AFormView>
        <ALabel isRequired>
          {translate('transaction_form_date_label')}
        </ALabel>
        <AStack row style={{ width: '100%', height: 40, justifyContent: 'flex-start' }}>
          {showDatePicker && (
          <DateTimePicker
            accentColor={colors.primary}
            themeVariant={colorScheme}
            locale={locale.languageCode}
            mode={Platform.select({ android: 'date', ios: 'datetime' })}
            style={{ width: 250 }}
            value={(formData.date instanceof Date) ? formData.date : new Date(formData.date)}
            onChange={(event, value) => {
              setShowDatePicker(Platform.OS === 'ios');
              if (value) {
                setTransaction({
                  ...formData,
                  date: value,
                });
              }
            }}
          />
          )}
          {showTimePicker && Platform.OS === 'android' && (
          <DateTimePicker
            accentColor={colors.primary}
            themeVariant={colorScheme}
            mode="time"
            style={{ width: 250, alignSelf: 'center' }}
            value={(formData.date instanceof Date) ? formData.date : new Date(formData.date)}
            onChange={(event, value) => {
              setShowTimePicker(false);
              if (value) {
                setTransaction({
                  ...formData,
                  date: value,
                });
              }
            }}
          />
          )}
          {Platform.OS === 'android' && (
          <AStack row>
            <AButton
              mx={10}
              px={10}
              onPress={() => setShowDatePicker(true)}
              style={{
                height: 40,
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
            >
              <AText fontSize={14}>{moment(formData.date).format('ll')}</AText>
            </AButton>
            <AButton
              mx={10}
              px={10}
              onPress={() => setShowTimePicker(true)}
              style={{
                height: 40,
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
            >
              <AText fontSize={14}>{moment(formData.date).format('hh:mm a')}</AText>
            </AButton>
          </AStack>
          )}
        </AStack>
      </AFormView>
      )}

      <AutocompleteField
        isRequired
        label={translate('transaction_form_description_label')}
        placeholder={translate('transaction_form_description_label')}
        value={formData.description}
        onChangeText={(value) => {
          setTransaction({
            ...formData,
            description: value,
          });
        }}
        onSelectAutocomplete={async (autocomplete) => {
          let updated: TransactionSplitType = {
            ...formData,
            description: autocomplete.name,
          };
          const transactionId = autocomplete.transactionGroupId || autocomplete.id;
          if (autocompleteTransaction && transactionId) {
            try {
              const previousTx = await dispatch.transactions.getTransaction(String(transactionId));
              updated = applyPredictedTransaction(updated, previousTx);
            } catch {
              // Silently ignore if previous transaction cannot be fetched
            }
          }
          setTransaction(updated);
        }}
        InputRightElement={deleteBtn(['description'])}
        routeApi="transactions"
      />

      {['withdrawal', 'transfer'].includes(formData.type) && (
        <AutocompleteField
          isRequired
          label={translate('transaction_form_sourceAccount_label')}
          placeholder={translate('transaction_form_sourceAccount_label')}
          value={formData.sourceName}
          splitType={formData.type}
          onChangeText={(value: string) => setTransaction({
            ...formData,
            sourceName: value,
            sourceId: undefined,
            currencyCode: '',
            currencySymbol: '',
          })}
          onSelectAutocomplete={(autocomplete) => setTransaction({
            ...formData,
            sourceName: autocomplete.name,
            sourceId: autocomplete.id,
            currencyCode: autocomplete.currencyCode,
            currencySymbol: autocomplete.currencySymbol,
            currencyDecimalPlaces: autocomplete.currencyDecimalPlaces,
          })}
          InputRightElement={deleteBtn(['sourceId', 'sourceName', 'currencyCode', 'currencySymbol'])}
          routeApi="accounts"
        />
      )}

      {['deposit', 'transfer'].includes(formData.type) && (
        <AutocompleteField
          isRequired
          label={translate('transaction_form_destinationAccount_label')}
          placeholder={translate('transaction_form_destinationAccount_label')}
          value={formData.destinationName}
          splitType={formData.type}
          designation="destination"
          onChangeText={(value) => setTransaction({
            ...formData,
            destinationName: value,
            destinationId: undefined,
            ...(formData.type === 'deposit' && { currencyCode: '', currencySymbol: '' }),
          })}
          onSelectAutocomplete={(autocomplete) => setTransaction({
            ...formData,
            destinationName: autocomplete.name,
            destinationId: autocomplete.id,
            ...(formData.type === 'deposit' && {
              currencyCode: autocomplete.currencyCode,
              currencySymbol: autocomplete.currencySymbol,
              currencyDecimalPlaces: autocomplete.currencyDecimalPlaces,
            }),
          })}
          InputRightElement={deleteBtn(formData.type === 'deposit' ? ['destinationId', 'destinationName', 'currencyCode', 'currencySymbol'] : ['destinationId', 'destinationName'])}
          routeApi="accounts"
        />
      )}

      {formData.type === 'transfer' && Boolean(formData.sourceName || formData.destinationName) && (
        <AFormView>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => {
              Haptics.selectionAsync().catch();
              setTransaction({
                ...formData,
                sourceId: formData.destinationId,
                sourceName: formData.destinationName,
                destinationId: formData.sourceId,
                destinationName: formData.sourceName,
              });
            }}
            style={{
              alignSelf: 'flex-start',
              minHeight: 36,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: colors.backgroundColor,
              borderWidth: 0.5,
              borderColor: colors.listBorderColor,
            }}
          >
            <Ionicons name="swap-vertical" size={14} color={colors.blue} />
            <AText fontSize={12} bold color={colors.blue}>
              Intercambiar origen y destino
            </AText>
          </TouchableOpacity>
        </AFormView>
      )}

      {formData.type !== 'transfer' && (
        <>
          {quickCategories.length > 0 && (
            <AFormView>
              <AText fontSize={11} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                CATEGORÍA RÁPIDA
              </AText>
              <View style={{
                width: '100%',
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 6,
              }}
              >
                {quickCategories.map((cat) => {
                  const active = formData.categoryName === cat.name;
                  return (
                    <TouchableOpacity
                      key={cat.id || cat.name}
                      activeOpacity={0.75}
                      onPress={() => {
                        Haptics.selectionAsync().catch();
                        setTransaction({
                          ...formData,
                          categoryId: active ? '' : String(cat.id || ''),
                          categoryName: active ? '' : cat.name,
                        });
                      }}
                      style={{
                        maxWidth: '100%',
                        minHeight: 36,
                        justifyContent: 'center',
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 10,
                        borderCurve: 'continuous',
                        backgroundColor: active ? colors.primary : colors.backgroundColor,
                        borderWidth: 0.5,
                        borderColor: active ? colors.primary : colors.listBorderColor,
                      }}
                    >
                      <AText
                        fontSize={11}
                        bold={active}
                        color={active ? (colors.primaryContrast || '#FFFFFF') : colors.text}
                        numberOfLines={1}
                      >
                        {cat.name}
                      </AText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </AFormView>
          )}
          <AutocompleteField
            label={translate('transaction_form_category_label')}
            placeholder={translate('transaction_form_category_label')}
            value={formData.categoryName}
            onChangeText={(value) => setTransaction({
              ...formData,
              categoryName: value,
              categoryId: '',
            })}
            onSelectAutocomplete={(autocomplete) => setTransaction({
              ...formData,
              categoryId: autocomplete.id,
              categoryName: autocomplete.name,
            })}
            InputRightElement={deleteBtn(['categoryId', 'categoryName'])}
            routeApi="categories"
          />
        </>
      )}

      {!templateMode && (
        <AButton
          style={{
            height: 'auto', minHeight: 48, margin: 10, padding: 12,
          }}
          onPress={() => setShowDetails(!showDetails)}
        >
          <AText bold>{translate(showDetails ? 'quick_access_less' : 'quick_access_details')}</AText>
        </AButton>
      )}
      {showDetails && (
      <>
        {displayForeignCurrency && (
        <AFormView>
          <ALabel>
            {translate('transaction_form_foreign_amount_label')}
          </ALabel>
          <AInput
            height={36}
            returnKeyType="done"
            keyboardType={Platform.select({ ios: 'numbers-and-punctuation', default: 'default' })}
            placeholder="0.00"
            value={formData.foreignAmount}
            textAlign="center"
            fontSize={18}
            onChangeText={(value) => setTransaction({
              ...formData,
              foreignAmount: value,
            })}
            onBlur={handleForeignAmountCalculate}
            onSubmitEditing={handleForeignAmountCalculate}
            InputRightElement={deleteBtn(['foreignAmount', 'foreignCurrencyId', 'foreignCurrencyCode'])}
            InputLeftElement={(
              <ForeignCurrencyField
                placeholder={translate('transaction_form_foreign_currency_label')}
                value={formData.foreignCurrencyId}
                onSelect={(currencyId) => setTransaction({
                  ...formData,
                  foreignCurrencyId: currencyId,
                })}
              />
            )}
          />
        </AFormView>
        )}

        {formData.type === 'withdrawal' && (
          <AutocompleteField
            label={translate('transaction_form_destinationAccount_label')}
            placeholder={translate('transaction_form_destinationAccount_label')}
            value={formData.destinationName}
            splitType={formData.type}
            designation="destination"
            onChangeText={(value) => setTransaction({
              ...formData,
              destinationName: value,
              destinationId: undefined,
            })}
            onSelectAutocomplete={(autocomplete) => setTransaction({
              ...formData,
              destinationName: autocomplete.name,
              destinationId: autocomplete.id,
            })}
            InputRightElement={deleteBtn(['destinationId', 'destinationName'])}
            routeApi="accounts"
          />
        )}

        {formData.type === 'deposit' && (
          <AutocompleteField
            label={translate('transaction_form_sourceAccount_label')}
            placeholder={translate('transaction_form_sourceAccount_label')}
            value={formData.sourceName}
            splitType={formData.type}
            onChangeText={(value: string) => setTransaction({
              ...formData,
              sourceName: value,
              sourceId: undefined,
            })}
            onSelectAutocomplete={(autocomplete) => setTransaction({
              ...formData,
              sourceName: autocomplete.name,
              sourceId: autocomplete.id,
            })}
            InputRightElement={deleteBtn(['sourceId', 'sourceName'])}
            routeApi="accounts"
          />
        )}

        <AutocompleteField
          label={translate('transaction_form_budget_label')}
          placeholder={translate('transaction_form_budget_label')}
          value={formData.budgetName}
          onChangeText={(value: string) => setTransaction({
            ...formData,
            budgetName: value,
            budgetId: '',
          })}
          onSelectAutocomplete={(autocomplete) => setTransaction({
            ...formData,
            budgetId: autocomplete.id,
            budgetName: autocomplete.name,
          })}
          InputRightElement={deleteBtn(['budgetId', 'budgetName'])}
          routeApi="budgets"
        />

        {formData.type === 'withdrawal' && (
          <AutocompleteField
            label={translate('transaction_form_bill_label')}
            placeholder={translate('transaction_form_bill_label')}
            value={formData.billName}
            onChangeText={(value: string) => setTransaction({
              ...formData,
              billName: value,
              billId: '',
            })}
            onSelectAutocomplete={(autocomplete) => setTransaction({
              ...formData,
              billId: autocomplete.id,
              billName: autocomplete.name,
            })}
            InputRightElement={deleteBtn(['billId', 'billName'])}
            routeApi="bills"
          />
        )}

        <AutocompleteField
          multiple
          label={translate('transaction_form_tags_label')}
          placeholder={translate('transaction_form_tags_label')}
          value={formData.tags}
          onChangeText={() => {}}
          onDeleteMultiple={resetTagTransaction}
          onSelectAutocomplete={(autocomplete) => setTransaction({
            ...formData,
            tags: Array.from(new Set([...formData.tags, autocomplete.name])),
          })}
          routeApi="tags"
        />

        <AFormView>
          <ALabel>
            {translate('transaction_form_notes_label')}
          </ALabel>
          <AInput
            height={60}
            numberOfLines={3}
            value={formData.notes}
            onChangeText={(value) => setTransaction({
              ...formData,
              notes: value,
            })}
            placeholder={translate('transaction_form_notes_label')}
            InputRightElement={deleteBtn(['notes'])}
          />
        </AFormView>

        <AButton
          style={{
            height: 44,
            marginTop: 15,
            marginHorizontal: 10,
            borderWidth: 0.5,
            borderColor: colors.listBorderColor,
          }}
          onPress={() => {
            setTransaction({
              date: new Date(),
              sourceName: '',
              sourceId: null,
              destinationName: '',
              destinationId: null,
              description: '',
              amount: '',
              type: 'withdrawal',
              budgetId: '',
              budgetName: '',
              tags: [],
              categoryId: '',
              categoryName: '',
              foreignAmount: '',
              foreignCurrencyId: '',
              notes: '',
              currencySymbol: '',
              currencyCode: '',
              billId: '',
              billName: '',
            });
          }}
        >
          <AStackFlex row>
            <AntDesign name="close-circle" size={18} color={colors.textSecondary} style={{ margin: 5 }} />
            <AText fontSize={15} color={colors.textSecondary}>{translate('transaction_form_reset_button')}</AText>
          </AStackFlex>
        </AButton>
      </>
      )}
    </View>
  );
}
