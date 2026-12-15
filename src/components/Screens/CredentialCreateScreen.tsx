import React, { useRef, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { Alert, Keyboard } from 'react-native';

import OauthForm from '../Forms/OauthForm';
import { addCredential, authorizeCredential, verifyPersonalIdentity } from '../../lib/oauth';
import { requireAuthEndpoint } from '../../lib/auth-endpoint';
import { OauthConfigType, ScreenType } from '../../types/screen';
import translate from '../../i18n/locale';
import ErrorBoundary from '../UI/ErrorBoundary';

export default function CredentialCreateScreen({ navigation, route }: ScreenType) {
  const navigationState = useNavigation();
  const [config, setConfig] = useState<OauthConfigType>({
    backendURL: route?.params?.payload?.url || 'https://',
    oauthClientId: '',
    oauthClientSecret: '',
    personalAccessToken: '',
  });
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);

  const login = async (useOAuth: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    Keyboard.dismiss();
    try {
      const backendURL = requireAuthEndpoint(config.backendURL);
      if (useOAuth) {
        const completed = await authorizeCredential(backendURL, config.oauthClientId.trim(), config.oauthClientSecret);
        if (!completed) return;
      } else {
        const accessToken = config.personalAccessToken.trim();
        const identity = await verifyPersonalIdentity(backendURL, accessToken);
        await addCredential({ ...identity, backendURL, accessToken });
      }
      if (navigationState.isFocused()) navigation.goBack();
    } catch {
      if (navigationState.isFocused()) {
        Alert.alert(
          translate('oauth_token_error_title'),
          translate(useOAuth ? 'oauth_token_error_description' : 'oauth_wrong_token_error_description'),
        );
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <ErrorBoundary>
      <OauthForm
        config={config}
        setConfig={setConfig}
        loading={loading}
        oauthLogin={() => login(true)}
        tokenLogin={() => login(false)}
      />
    </ErrorBoundary>
  );
}
