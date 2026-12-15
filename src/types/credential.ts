export type TCredential = {
  email: string;
  verifiedUserId?: string;
  backendURL: string;
  accessToken: string;
  accessTokenExpiresIn?: string;
  refreshToken?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  label?: string;
  spaceType?: 'personal' | 'household';
}
