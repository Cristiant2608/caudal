import React from 'react';

import { ScreenType } from '../../types/screen';
import TransactionForm from '../Forms/TransactionForm';

export default function TransactionDetailScreen({ navigation, route }: ScreenType) {
  const id = route?.params?.id ?? '-1';
  const groupTitle = route?.params?.payload?.groupTitle ?? '';
  const splits = route?.params?.payload?.splits ?? [];

  return (
    <TransactionForm
      navigation={navigation}
      splits={splits}
      title={groupTitle}
      id={id}
    />
  );
}
