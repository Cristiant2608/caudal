import type { RootState } from '../store';

export function profileScopeFor(backendURL?: string, verifiedUserId?: string): string {
  const server = backendURL?.trim().replace(/\/+$/, '');
  const user = verifiedUserId?.trim();
  return server && user ? JSON.stringify([server, user]) : '';
}

export function selectProfileScope(state: RootState): string {
  const { backendURL, verifiedUserId } = state.configuration;
  return profileScopeFor(backendURL, verifiedUserId);
}

export function summaryScopeFor(profile: string, currencyCode: string): string {
  const code = currencyCode?.trim().toUpperCase();
  return profile && code ? JSON.stringify([profile, code]) : '';
}

export function selectSummaryScope(state: RootState): string {
  return summaryScopeFor(selectProfileScope(state), state.currencies.currentCode);
}
