/** Keep tokens and authorization codes on the configured TLS origin, including installations under a path. */
export function authEndpoint(input: string): string {
  const url = input.trim().replace(/\/+$/, '');
  const match = /^https:\/\/([a-z\d.-]+)(?::(\d{1,5}))?(\/[^\s?#\\]*)?$/i.exec(url);
  if (!match || (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535))) return '';
  const validHost = match[1].split('.').every((part) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(part));
  if (!validHost || match[3]?.split('/').some((part) => /^(?:\.|%2e){1,2}$/i.test(part))) return '';
  return url;
}

export function requireAuthEndpoint(input: string): string {
  const url = authEndpoint(input);
  if (!url) throw new Error('oauth_url_invalid');
  return url;
}

// A fixed 10-minute skew would immediately expire a short-lived token.
export function tokenExpiry({ issuedAt, expiresIn }: { issuedAt?: number; expiresIn?: number }): string {
  if (!expiresIn || expiresIn < 0 || !Number.isFinite(expiresIn)) return '';
  const start = issuedAt || Math.floor(Date.now() / 1000);
  return String(start + expiresIn - Math.min(600, Math.floor(expiresIn / 10)));
}
