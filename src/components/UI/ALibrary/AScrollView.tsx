import React, { ReactElement } from 'react';
import { RefreshControlProps, ScrollView } from 'react-native';
import { AStyle } from './types';

type AScrollViewType = {
  bounces?: boolean
  alwaysBounceVertical?: boolean
  showsVerticalScrollIndicator?: boolean
  showsHorizontalScrollIndicator?: boolean
  horizontal?: boolean
  keyboardDismissMode?: 'none' | 'interactive' | 'on-drag'
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled'
  style?: AStyle
  refreshControl?: ReactElement<RefreshControlProps, string>
  children?: React.ReactNode
}

export default function AScrollView({
  bounces = true,
  alwaysBounceVertical = true,
  showsVerticalScrollIndicator = true,
  showsHorizontalScrollIndicator = true,
  horizontal = false,
  keyboardDismissMode = 'interactive',
  keyboardShouldPersistTaps = 'handled',
  style = null,
  refreshControl = null,
  children = null,
}: AScrollViewType) {
  return (
    <ScrollView
      horizontal={horizontal}
      bounces={bounces}
      alwaysBounceVertical={alwaysBounceVertical}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      showsHorizontalScrollIndicator={showsHorizontalScrollIndicator}
      contentContainerStyle={style}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode={keyboardDismissMode}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  );
}
