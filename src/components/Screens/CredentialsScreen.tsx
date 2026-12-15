import React, {
  useCallback, useLayoutEffect, useRef, useState,
} from 'react';
import {
  useRoute, CommonActions, useFocusEffect, useNavigation,
} from '@react-navigation/native';
import { AntDesign, Ionicons } from '@expo/vector-icons';
import { useDispatch, useSelector } from 'react-redux';
import axios from 'axios';
import { Alert, SafeAreaView, TouchableOpacity } from 'react-native';
import {
  AText,
  AScrollView,
  AStackFlex,
  AIconButton,
  AGlassCard,
} from '../UI/ALibrary';

import translate from '../../i18n/locale';
import { useThemeColors } from '../../lib/common';
import {
  deleteCredential, ensureVerifiedCredential, getCredentials, isTokenFresh,
} from '../../lib/oauth';
import { TCredential } from '../../types/credential';
import { ScreenType } from '../../types/screen';
import { RootDispatch, RootState } from '../../store';
import AButton from '../UI/ALibrary/AButton';
import ErrorBoundary from '../UI/ErrorBoundary';
import refreshCredential from '../../lib/refresh-credential';
import { profileKeyFor } from '../../lib/quick-access';

export default function CredentialsScreen({ navigation, route }: ScreenType) {
  const navigationState = useNavigation();
  const { colors } = useThemeColors();
  const selectedBrandStyle = useSelector((state: RootState) => state.configuration.selectedBrandStyle || colors.brandStyleOrange);
  const { name: routeName } = useRoute();
  const activeProfile = useSelector((state: RootState) => state.quickAccess.profileKey);
  const [credentials, setCredentials] = useState<TCredential[]>([]);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [readFailed, setReadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const dispatch = useDispatch<RootDispatch>();

  const goToCredentialCreateScreen = (url: string) => navigation.dispatch(
    CommonActions.navigate({
      name: 'CredentialCreateScreen',
      params: {
        payload: {
          url,
        },
      },
    }),
  );

  const loggingIn = useRef(false);
  const loginWithCredential = async (credential: TCredential) => {
    if (loggingIn.current) return;
    loggingIn.current = true;
    try {
      const current = !isTokenFresh(credential.accessTokenExpiresIn) && credential.refreshToken
        ? await refreshCredential(credential) : credential;
      const {
        backendURL, accessToken, verifiedUserId, email,
      } = await ensureVerifiedCredential(current);
      if (!navigationState.isFocused()) return;
      axios.defaults.headers.Authorization = `Bearer ${accessToken}`;
      dispatch.configuration.activateProfile({
        backendURL,
        verifiedUserId,
        profileKey: profileKeyFor(backendURL, email),
      });
      dispatch.currencies.setCurrentCode('');
      navigation.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'dashboard' }] }));
    } catch {
      // Never surface provider errors that may contain secrets or delete a session on network failure.
      if (navigationState.isFocused()) {
        Alert.alert(translate('oauth_token_error_title'), translate('oauth_token_error_description'));
      }
    } finally {
      loggingIn.current = false;
    }
  };

  useFocusEffect(
    useCallback(() => {
      let focused = true;
      getCredentials().then((saved) => {
        if (!focused) return;
        setReadFailed(false);
        setCredentials(saved);
        if (saved.length === 1 && routeName === 'credentials' && !route.params?.noRedirect) {
          loginWithCredential(saved[0]);
        }
      }).catch(() => {
        if (!focused) return;
        setCredentials([]);
        setReadFailed(true);
      });
      return () => { focused = false; };
    }, [retry, routeName, route.params?.noRedirect]),
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: 'Caudal',
      headerLeft: () => credentials.length > 0 && (<AIconButton icon={<Ionicons name="settings-outline" color={selectedBrandStyle} size={24} />} onPress={() => setEditMode(!editMode)} />),
      headerRight: () => !readFailed && (<AIconButton icon={<Ionicons name="add-circle-outline" color={selectedBrandStyle} size={26} />} onPress={() => goToCredentialCreateScreen('')} />),
    });
  }, [navigation, credentials, goToCredentialCreateScreen, editMode, setEditMode, readFailed, selectedBrandStyle]);

  const handleDeleteCredential = async (index: number) => {
    if (loggingIn.current) return;
    loggingIn.current = true;
    try {
      const removed = credentials[index];
      await deleteCredential(index, removed);
      if (activeProfile === profileKeyFor(removed.backendURL, removed.email)
        && axios.defaults.headers.Authorization === `Bearer ${removed.accessToken}`) {
        delete axios.defaults.headers.Authorization;
        dispatch.quickAccess.setProfile('');
        dispatch.household.resetHousehold();
        dispatch.configuration.useProfile({ backendURL: '', verifiedUserId: '' });
        await dispatch.configuration.resetAllStates();
      }
      setCredentials((c) => c.filter((_, i) => i !== index));
      setEditMode(false);
    } catch {
      Alert.alert(translate('oauth_token_error_title'), translate('oauth_storage_error'));
    } finally {
      loggingIn.current = false;
    }
  };

  const showAlert = (index: number) => Alert.alert(
    translate('credential_clear_alert_title'),
    '',
    [
      {
        text: translate('credential_clear_confirm_button'),
        onPress: () => handleDeleteCredential(index),
        style: 'destructive',
      },
      {
        text: translate('credential_clear_cancel_button'),
        onPress: () => setEditMode(!editMode),
        style: 'cancel',
      },
    ],
  );

  if (readFailed) {
    return (
      <SafeAreaView style={{
        flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.backgroundColor, paddingHorizontal: 24, gap: 16,
      }}
      >
        <Ionicons name="alert-circle-outline" size={36} color={colors.brandDanger} />
        <AText textAlign="center" fontSize={16} color={colors.text}>{translate('app_lock_credentials_error')}</AText>
        <AButton type="primary" style={{ minHeight: 48, paddingHorizontal: 24 }} onPress={() => setRetry((value) => value + 1)}>
          <AText fontSize={15} bold color={colors.primaryContrast || '#FFFFFF'}>{translate('app_lock_retry')}</AText>
        </AButton>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.backgroundColor }}>
      <ErrorBoundary>
        <AScrollView showsVerticalScrollIndicator={false} style={{ padding: 12, paddingBottom: 40 }}>
          {credentials.length === 0 ? (
            <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 24, alignItems: 'center', gap: 12 }}>
              <Ionicons name="server-outline" size={36} color={colors.primary} />
              <AText fontSize={17} bold color={colors.text} textAlign="center">
                {translate('credentials_empty_title')}
              </AText>
              <AText fontSize={13} color={colors.textSecondary} textAlign="center">
                {translate('credentials_empty_description')}
              </AText>
              <AButton
                type="primary"
                style={{ minHeight: 48, paddingHorizontal: 20, marginTop: 6 }}
                onPress={() => goToCredentialCreateScreen('')}
              >
                <Ionicons name="add-circle-outline" size={18} color={colors.primaryContrast || '#FFFFFF'} style={{ marginRight: 8 }} />
                <AText fontSize={14} bold color={colors.primaryContrast || '#FFFFFF'}>
                  {translate('configuration_credentials_add_button')}
                </AText>
              </AButton>
            </AGlassCard>
          ) : credentials.map((c, index) => (
            <AButton
              key={`${c.backendURL}-${c.email}-${index + 1}`}
              onPress={() => loginWithCredential(c)}
              disabled={editMode}
              style={{
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
                marginBottom: 8,
                minHeight: 68,
              }}
            >
              {editMode && (
                <TouchableOpacity
                  onPress={() => showAlert(index)}
                  accessibilityRole="button"
                  accessibilityLabel={translate('credential_clear_confirm_button')}
                  hitSlop={{
                    top: 8, bottom: 8, left: 8, right: 8,
                  }}
                  style={{
                    minWidth: 40,
                    minHeight: 40,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginLeft: 4,
                  }}
                >
                  <AntDesign name="minus-circle" size={20} color={colors.brandDanger} />
                </TouchableOpacity>
              )}
              <Ionicons style={{ marginHorizontal: 8 }} name="person-circle" size={28} color={colors.text} />
              <AStackFlex alignItems="flex-start" mx={5}>
                <AText py={2} numberOfLines={1} fontSize={16} bold>{c.email}</AText>
                <AText py={2} numberOfLines={1} fontSize={12} color={colors.textSecondary} underline>{c.backendURL}</AText>
                <AText py={3} numberOfLines={1} fontSize={10} color={colors.textSecondary}>
                  {c.accessTokenExpiresIn ? '(OAuth)' : '(Personal Access Token)'}
                </AText>
              </AStackFlex>
            </AButton>
          ))}
        </AScrollView>
      </ErrorBoundary>
    </SafeAreaView>
  );
}
