import React from 'react';
import {
  TextInput,
  TextInputProps,
} from 'react-native';
import { useSelector } from 'react-redux';
import { AStyle } from './types';
import AStack from './AStack';
import { useThemeColors } from '../../../lib/common';
import AView from './AView';
import { RootState } from '../../../store';

type AInputType = {
  height?: number
  bold?: boolean
  type?: 'text' | 'password'
  returnKeyType?: 'done' | 'go' | 'next' | 'search' | 'send' | 'default'
  keyboardType?: TextInputProps['keyboardType']
  onSubmitEditing?: ({ nativeEvent: { text } }: { nativeEvent: { text: string; }; }) => void
  placeholder?: string
  value?: string
  onChangeText?: (text: string) => void
  onFocus?: TextInputProps['onFocus']
  onBlur?: TextInputProps['onBlur']
  InputLeftElement?: React.ReactNode
  InputRightElement?: React.ReactNode
  textAlign?: 'left' | 'center' | 'right'
  fontSize?: number
  numberOfLines?: number
  style?: AStyle
  testID?: string
  accessibilityLabel?: string
  keyboardAppearance?: TextInputProps['keyboardAppearance']
  clearButtonMode?: TextInputProps['clearButtonMode']
}

export default function AInput({
  testID = null,
  accessibilityLabel,
  height = 35,
  bold = false,
  type = 'text',
  returnKeyType = 'default',
  keyboardType = 'default',
  onSubmitEditing,
  placeholder = '',
  value,
  onChangeText,
  onFocus,
  onBlur,
  InputLeftElement = null,
  InputRightElement = null,
  textAlign = 'left',
  fontSize = 14,
  numberOfLines = 1,
  style = null,
  keyboardAppearance,
  clearButtonMode,
}: AInputType) {
  const { colors, colorScheme } = useThemeColors();
  const [isFocused, setIsFocused] = React.useState(false);
  const selectedBrandStyle = useSelector((state: RootState) => state.configuration.selectedBrandStyle || colors.brandStyleOrange);
  const handleFocus = (focusState: boolean, callback: () => void) => {
    setIsFocused(focusState);
    callback();
  };

  const selectedBrandStyleWithAlpha = (hexColor, alpha) => {
    const color = hexColor.replace('#', '');
    const r = parseInt(color.substring(0, 2), 16);
    const g = parseInt(color.substring(2, 4), 16);
    const b = parseInt(color.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const resolvedKeyboardAppearance = keyboardAppearance || (colorScheme === 'dark' ? 'dark' : 'light');
  const resolvedClearButtonMode = clearButtonMode || (type === 'password' || numberOfLines > 1 ? 'never' : 'while-editing');

  return (
    <AStack
      justifyContent="space-between"
      style={{
        width: '100%',
        borderRadius: 10,
        borderColor: isFocused ? selectedBrandStyle : colors.listBorderColor,
        backgroundColor: isFocused ? selectedBrandStyleWithAlpha(selectedBrandStyle, 0.1) : 'transparent',
        borderWidth: 1,
        ...style,
      }}
      row
    >
      {InputLeftElement || <AView style={{ width: 10 }} />}
      <TextInput
        testID={testID}
        multiline={numberOfLines > 1}
        accessible
        accessibilityLabel={accessibilityLabel || placeholder}
        secureTextEntry={type === 'password'}
        style={{
          flex: 1,
          minHeight: height,
          fontSize,
          textAlign,
          fontFamily: bold ? 'Montserrat-Bold' : 'Montserrat-Regular',
          color: colors.text,
          paddingVertical: 5,
          ...style,
        }}
        cursorColor={selectedBrandStyle}
        selectionColor={selectedBrandStyle}
        keyboardAppearance={resolvedKeyboardAppearance}
        clearButtonMode={resolvedClearButtonMode}
        returnKeyType={returnKeyType}
        keyboardType={keyboardType}
        placeholderTextColor={colors.listBorderColor}
        onChangeText={onChangeText}
        numberOfLines={numberOfLines}
        value={value}
        placeholder={placeholder}
        onSubmitEditing={onSubmitEditing}
        onFocus={(e) => {
          handleFocus(true, onFocus ? () => onFocus(e) : () => null);
        }}
        onBlur={(e) => {
          handleFocus(false, onBlur ? () => onBlur(e) : () => null);
        }}
        textContentType={type === 'password' ? 'password' : 'none'}
      />
      {InputRightElement}
    </AStack>
  );
}
