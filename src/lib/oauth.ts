import axios from 'axios';
import { AuthRequest, exchangeCodeAsync, makeRedirectUri } from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import credentialKey from '../constants/credentialKey';
import { TCredential } from '../types/credential';
import { requireAuthEndpoint, tokenExpiry } from './auth-endpoint';

export const discovery = (input: string) => {
  const url = requireAuthEndpoint(input);
  return {
    authorizationEndpoint: `${url}/oauth/authorize`,
    tokenEndpoint: `${url}/oauth/token`,
  };
};

export const redirectUri = makeRedirectUri({ path: 'redirect' });

export const isTokenFresh = (expiresIn: string): boolean => (
  !expiresIn || Number(expiresIn) > Math.floor(Date.now() / 1000)
);

export const getCredentials = async (): Promise<TCredential[]> => {
  const raw = await SecureStore.getItemAsync(credentialKey);
  if (raw === null) return [];
  const credentials: unknown = JSON.parse(raw);
  if (!Array.isArray(credentials) || credentials.some((c) => !c || typeof c.accessToken !== 'string'
    || typeof c.backendURL !== 'string' || typeof c.email !== 'string')) {
    throw new Error('oauth_credentials_invalid');
  }
  return credentials;
};

// Serialize the whole read/modify/write sequence. Parallel token rotations must not
// overwrite another profile's update or restore a credential the user removed.
let writes = Promise.resolve();
function updateCredentials<T>(mutate: (entries: TCredential[]) => T): Promise<T> {
  const result = writes.then(async () => {
    const entries = await getCredentials();
    const value = mutate(entries);
    await SecureStore.setItemAsync(credentialKey, JSON.stringify(entries), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    return value;
  });
  writes = result.then(() => undefined, () => undefined);
  return result;
}

export const addCredential = (credential: TCredential) => updateCredentials((entries) => {
  const backendURL = requireAuthEndpoint(credential.backendURL);
  entries.push({ ...credential, backendURL });
});

export const deleteCredential = (index: number, expected: TCredential) => updateCredentials((entries) => {
  const stored = entries[index];
  if (!stored || stored.backendURL !== expected.backendURL || stored.email !== expected.email
    || stored.accessToken !== expected.accessToken) throw new Error('quick_access_session_changed');
  entries.splice(index, 1);
});

export const replaceAccessToken = (
  credential: TCredential,
  previousRefreshToken?: string,
  previousAccessToken?: string,
) => updateCredentials((entries) => {
  const expectedRefreshToken = previousRefreshToken ?? credential.refreshToken;
  const index = entries.findIndex((c) => c.email === credential.email && c.backendURL === credential.backendURL
    && c.oauthClientId === credential.oauthClientId && c.refreshToken === expectedRefreshToken
    && (!previousAccessToken || previousAccessToken === c.accessToken));
  if (index < 0 || !expectedRefreshToken) throw new Error('quick_access_session_changed');
  const original = entries[index];
  entries.splice(index, 1, {
    ...original,
    accessToken: credential.accessToken,
    accessTokenExpiresIn: credential.accessTokenExpiresIn,
    refreshToken: credential.refreshToken || original.refreshToken,
  });
});

// Bypass both the personal response cache and the previously active bearer.
export async function verifyPersonalIdentity(backendURL: string, accessToken: string) {
  const response = await axios.get(`${requireAuthEndpoint(backendURL)}/api/v1/about/user`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 15000,
  });
  const user = response.data?.data;
  const verifiedUserId = String(user?.id ?? '').trim();
  const email = user?.attributes?.email?.trim();
  if (!verifiedUserId || !email) throw new Error('Firefly III /about/user');
  return { verifiedUserId, email };
}

// Existing credentials need a single online verification before offline use.
export async function ensureVerifiedCredential(credential: TCredential): Promise<TCredential> {
  requireAuthEndpoint(credential.backendURL);
  if (credential.verifiedUserId?.trim()) return credential;
  const identity = await verifyPersonalIdentity(credential.backendURL, credential.accessToken);
  if (identity.email.toLowerCase() !== credential.email.trim().toLowerCase()) {
    throw new Error('Firefly III /about/user');
  }
  return updateCredentials((entries) => {
    const index = entries.findIndex((stored) => stored.backendURL === credential.backendURL
      && stored.email === credential.email && stored.accessToken === credential.accessToken);
    if (index < 0) throw new Error('quick_access_session_changed');
    const updated = { ...entries[index], ...identity };
    entries.splice(index, 1, updated);
    return updated;
  });
}

// Keep the secret, verifier and one-time code out of navigation and Redux actions.
// Expo serializes AuthRequest.clientSecret into the browser URL, so only include it
// in the server-side token exchange.
export async function authorizeCredential(input: string, oauthClientId: string, oauthClientSecret: string) {
  const backendURL = requireAuthEndpoint(input);
  const endpoints = discovery(backendURL);
  const request = new AuthRequest({ clientId: oauthClientId, redirectUri, usePKCE: true });
  const result = await request.promptAsync(endpoints);
  if (result.type === 'dismiss' || result.type === 'cancel') return false;
  if (result.type !== 'success' || !result.params.code || !request.codeVerifier) throw new Error('oauth_token_error_title');

  const response = await exchangeCodeAsync({
    clientId: oauthClientId,
    redirectUri,
    code: result.params.code,
    extraParams: {
      ...(oauthClientSecret && { client_secret: oauthClientSecret }),
      code_verifier: request.codeVerifier,
    },
  }, endpoints);
  if (!response.accessToken) throw new Error('oauth_token_error_title');
  const identity = await verifyPersonalIdentity(backendURL, response.accessToken);
  await addCredential({
    ...identity,
    backendURL,
    accessToken: response.accessToken,
    accessTokenExpiresIn: tokenExpiry(response),
    oauthClientId,
    oauthClientSecret,
    refreshToken: response.refreshToken,
  });
  return true;
}
