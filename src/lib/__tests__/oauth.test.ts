import * as SecureStore from 'expo-secure-store';
import axios from 'axios';
import { AuthRequest, exchangeCodeAsync } from 'expo-auth-session';
import { authEndpoint, tokenExpiry } from '../auth-endpoint';
import {
  addCredential, authorizeCredential, deleteCredential, ensureVerifiedCredential, getCredentials, replaceAccessToken, verifyPersonalIdentity,
} from '../oauth';

jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'test://redirect', AuthRequest: jest.fn(), exchangeCodeAsync: jest.fn() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn() }));

const original = {
  email: 'one@example.com', backendURL: 'https://firefly.example', accessToken: 'old-access', refreshToken: 'old-refresh',
};
const other = { ...original, email: 'other@example.com', accessToken: 'other-access' };

test('persists rotated access and refresh tokens against the original credential', async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(JSON.stringify([original, other]));
  await replaceAccessToken({ ...original, accessToken: 'new-access', refreshToken: 'new-refresh' }, original.refreshToken);
  const saved = JSON.parse((SecureStore.setItemAsync as jest.Mock).mock.calls.at(-1)[1]);
  expect(saved[0]).toMatchObject({ accessToken: 'new-access', refreshToken: 'new-refresh' });
  expect(saved[1]).toEqual(other);
});

test('keeps the old refresh token when the provider does not rotate it', async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(JSON.stringify([original]));
  await replaceAccessToken({ ...original, accessToken: 'new-access', refreshToken: undefined }, original.refreshToken);
  const saved = JSON.parse((SecureStore.setItemAsync as jest.Mock).mock.calls.at(-1)[1]);
  expect(saved[0].refreshToken).toBe('old-refresh');
});

test('verifies a legacy credential once and reuses the verified user ID offline', async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(JSON.stringify([other, original]));
  (axios.get as jest.Mock).mockResolvedValue({ data: { data: { id: 42, attributes: { email: original.email } } } });
  const migrated = await ensureVerifiedCredential(original);
  expect(axios.get).toHaveBeenCalledWith('https://firefly.example/api/v1/about/user', expect.objectContaining({
    headers: { Authorization: 'Bearer old-access' },
  }));
  expect(migrated.verifiedUserId).toBe('42');
  const saved = JSON.parse((SecureStore.setItemAsync as jest.Mock).mock.calls.at(-1)[1]);
  expect(saved).toEqual([other, migrated]);
  (axios.get as jest.Mock).mockClear();
  await expect(ensureVerifiedCredential(migrated)).resolves.toEqual(migrated);
  expect(axios.get).not.toHaveBeenCalled();
});

test('never binds one credential to a different account', async () => {
  (SecureStore.setItemAsync as jest.Mock).mockClear();
  (axios.get as jest.Mock).mockResolvedValue({ data: { data: { id: 42, attributes: { email: other.email } } } });
  await expect(ensureVerifiedCredential(original)).rejects.toThrow();
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
});

describe('credential safety', () => {
  let raw: string;
  beforeEach(() => {
    jest.clearAllMocks();
    raw = JSON.stringify([original, other]);
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async () => raw);
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (key, value) => { raw = value; });
  });

  test('only sends the OAuth secret at code exchange and requires PKCE', async () => {
    const promptAsync = jest.fn().mockResolvedValue({ type: 'success', params: { code: 'temporary' } });
    (AuthRequest as unknown as jest.Mock).mockImplementation(() => ({ promptAsync, codeVerifier: 'proof' }));
    (exchangeCodeAsync as jest.Mock).mockResolvedValue({ accessToken: 'created' });
    (axios.get as jest.Mock).mockResolvedValue({ data: { data: { id: '10', attributes: { email: original.email } } } });
    await authorizeCredential(original.backendURL, 'client', 'test-secret');
    expect(AuthRequest).toHaveBeenCalledWith({ clientId: 'client', redirectUri: 'test://redirect', usePKCE: true });
    expect(exchangeCodeAsync).toHaveBeenCalledWith(expect.objectContaining({
      extraParams: { code_verifier: 'proof', client_secret: 'test-secret' },
    }), expect.objectContaining({ tokenEndpoint: 'https://firefly.example/oauth/token' }));
    expect(await getCredentials()).toContainEqual(expect.objectContaining({ verifiedUserId: '10', accessToken: 'created' }));
  });

  test.each(['http://prod.example', 'https://name:pw@example.org', 'https://a.example?secret=hi',
    'https://b.example/#token', 'https://', 'https://a.example/../data', 'https://foo.example:80000'])('rejects unsafe endpoints before any network request (%s)', async (endpoint) => {
    await expect(verifyPersonalIdentity(endpoint, 'fake')).rejects.toThrow('oauth_url_invalid');
    expect(axios.get).not.toHaveBeenCalled();
    await expect(authorizeCredential(endpoint, 'client', 'secret')).rejects.toThrow('oauth_url_invalid');
    expect(AuthRequest).not.toHaveBeenCalled();
  });

  test('keeps Firefly installations with custom path and port', () => {
    expect(authEndpoint(' https://firefly.example:443/finance/ ')).toBe('https://firefly.example:443/finance');
  });

  test('preserves concurrent updates to different accounts', async () => {
    await Promise.all([replaceAccessToken({ ...original, accessToken: 'new' }),
      replaceAccessToken({ ...other, accessToken: 'other-new' })]);
    expect((await getCredentials()).map((c) => c.accessToken)).toEqual(['new', 'other-new']);
  });

  test('a stale rotation cannot reactivate a deleted profile or overwrite a newer token', async () => {
    await deleteCredential(0, original);
    await expect(replaceAccessToken(original)).rejects.toThrow('quick_access_session_changed');
    await expect(deleteCredential(0, original)).rejects.toThrow('quick_access_session_changed');
    await expect(replaceAccessToken(other, other.refreshToken, 'invalid')).rejects.toThrow('quick_access_session_changed');
    expect(await getCredentials()).toEqual([other]);
  });

  test('never replaces a corrupt credential store with an empty list', async () => {
    raw = '{}';
    await expect(addCredential(other)).rejects.toThrow();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  });

  test('refreshes short-lived tokens without immediate expiry', () => {
    expect(tokenExpiry({ issuedAt: 200, expiresIn: 60 })).toBe('254');
    expect(tokenExpiry({ issuedAt: 200, expiresIn: 7200 })).toBe('6800');
  });
});
