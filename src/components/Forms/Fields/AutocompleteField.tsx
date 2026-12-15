import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import axios from 'axios';
import { useSelector } from 'react-redux';

import { AntDesign, EvilIcons } from '@expo/vector-icons';
import { RootState } from '../../../store';
import { convertKeysToCamelCase, useThemeColors } from '../../../lib/common';
import {
  AInput,
  APressable,
  AStack,
  AText,
  AView,
  ALabel,
  AFormView, AIconButton,
} from '../../UI/ALibrary';

type AutocompleteType = {
  name: string,
  id?: string,
  transactionGroupId?: string,
  currencyCode?: string,
  currencySymbol?: string,
  currencyDecimalPlaces?: number,
  [key: string]: unknown,
}

const ACCOUNT_TYPE_FILTER: Record<string, string> = {
  'source-withdrawal': 'Asset%20account',
  'destination-withdrawal': 'Expense%20account',
  'source-deposit': 'Revenue%20account',
  'destination-deposit': 'Asset%20account',
  'source-transfer': 'Asset%20account',
  'destination-transfer': 'Asset%20account',
};

export default function AutocompleteField({
  splitType = 'withdrawal',
  designation = 'source',
  isRequired = false,
  label,
  placeholder,
  value,
  onChangeText = null,
  onSelectAutocomplete,
  InputRightElement = null,
  routeApi,
  onDeleteMultiple = null,
  multiple = false,
  small = false,
}) {
  const { colors } = useThemeColors();
  const backendURL = useSelector((state: RootState) => state.configuration.backendURL);
  const [multipleValue, setMultipleValue] = useState('');
  const [autocompletes, setAutocompletes] = useState([]);
  const [displayAutocomplete, setDisplayAutocomplete] = useState(false);
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => () => {
    if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    if (debounceTimeoutRef.current) clearTimeout(debounceTimeoutRef.current);
  }, []);

  const refreshAutocomplete = useCallback(async (query: string) => {
    if (!backendURL) return;
    requestIdRef.current += 1;
    const reqId = requestIdRef.current;
    const limit = 10;
    const filterKey = `${designation}-${splitType}`;
    const types = routeApi === 'accounts' && ACCOUNT_TYPE_FILTER[filterKey]
      ? `&types=${ACCOUNT_TYPE_FILTER[filterKey]},Loan,Debt,Mortgage`
      : '';
    const base = backendURL.replace(/\/+$/, '');
    try {
      const response = await axios.get(
        `${base}/api/v1/autocomplete/${routeApi}?limit=${limit}${types}&query=${encodeURIComponent(query)}`,
      );
      if (reqId === requestIdRef.current && Array.isArray(response.data)) {
        setAutocompletes(convertKeysToCamelCase(response.data));
      }
    } catch {
      // Ignorar errores transitorios de red durante autocompletado
    }
  }, [backendURL, designation, splitType, routeApi]);

  const handleChangeText = useCallback((text: string) => {
    if (multiple) {
      setMultipleValue(text);
    } else if (onChangeText !== null) {
      onChangeText(text);
    }
    if (debounceTimeoutRef.current) clearTimeout(debounceTimeoutRef.current);
    debounceTimeoutRef.current = setTimeout(() => {
      refreshAutocomplete(text);
    }, 180);
  }, [multiple, onChangeText, refreshAutocomplete]);

  const handleSelectAutocomplete = useCallback(async (autocomplete: AutocompleteType) => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
    onSelectAutocomplete(autocomplete);
    if (multiple) {
      await refreshAutocomplete('');
      setMultipleValue('');
    } else {
      setDisplayAutocomplete(false);
    }
  }, [multiple, onSelectAutocomplete, refreshAutocomplete]);

  const handleDeleteMultiple = useCallback((item) => {
    onDeleteMultiple(item);
  }, [onDeleteMultiple]);

  const handleFocus = useCallback(() => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
    setDisplayAutocomplete(true);
    refreshAutocomplete(value && !small && !multiple ? String(value) : '');
  }, [value, small, multiple, refreshAutocomplete]);

  const handleBlur = useCallback(() => {
    if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    // Retraso breve para permitir que el toque sobre una sugerencia dispare onPress antes de ocultar la lista
    blurTimeoutRef.current = setTimeout(() => {
      setDisplayAutocomplete(false);
    }, 180);
  }, []);

  return useMemo(
    () => (
      <AFormView>
        {!small && (
          <ALabel isRequired={isRequired}>
            {label}
          </ALabel>
        )}

        {multiple && (value.map((item: string, index: number) => (
          <AView key={`${index + 1}${item}`} style={{ width: '100%' }}>
            <AView
              style={{
                height: 30,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'flex-start',
                borderRadius: 10,
                paddingHorizontal: 0,
                marginBottom: 5,
                backgroundColor: colors.brandNeutralFix,
              }}
            >
              <EvilIcons name="tag" size={24} color={colors.brandDark} />
              <AText px={5} fontSize={15} lineHeight={20} color={colors.brandDark} numberOfLines={1} maxWidth={200} bold>{item}</AText>
              <AIconButton
                icon={<AntDesign name="close-circle" size={19} color={colors.greyLight} />}
                onPress={() => handleDeleteMultiple(item)}
              />
            </AView>
          </AView>
        )))}

        <AInput
          height={40}
          returnKeyType="done"
          onSubmitEditing={({ nativeEvent: { text } }) => ((multiple && text !== '') ? handleSelectAutocomplete({ name: text }) : null)}
          placeholder={placeholder}
          value={!multiple ? value : multipleValue}
          onChangeText={handleChangeText}
          onFocus={handleFocus}
          onBlur={handleBlur}
          InputRightElement={InputRightElement}
        />

        {displayAutocomplete && (
          <AView style={{ maxWidth: '100%' }}>
            {autocompletes.map((autocomplete: AutocompleteType, idx: number) => (
              <APressable
                style={{ borderRadius: 10, paddingLeft: 5 }}
                key={`${autocomplete.id || autocomplete.name || idx}`}
                onPress={() => handleSelectAutocomplete(autocomplete)}
              >
                <AStack
                  justifyContent="space-between"
                  mx={5}
                  my={5}
                >
                  <AText fontSize={15} numberOfLines={1} underline>
                    {autocomplete.name || '-'}
                  </AText>
                </AStack>
              </APressable>
            ))}
          </AView>
        )}
      </AFormView>
    ),
    [
      isRequired,
      label,
      placeholder,
      multiple,
      value,
      designation,
      small,
      splitType,
      multipleValue,
      autocompletes,
      displayAutocomplete,
      handleFocus,
      handleBlur,
      handleChangeText,
      handleSelectAutocomplete,
      handleDeleteMultiple,
      InputRightElement,
      colors,
    ],
  );
}
