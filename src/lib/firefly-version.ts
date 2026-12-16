export interface ParsedFireflyVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

export interface FireflyCapabilities {
  serverVersion: string | null;
  apiVersion: string | null;
  parsedVersion: ParsedFireflyVersion | null;
  isKnown: boolean;
  supportsSubscriptionsEndpoint: boolean;
  hasFixedCreditCardPaymentDates: boolean;
  hasFixedRulePreview: boolean;
  supportsRecurrenceTrigger: boolean;
}

export type FireflyApiFetch = (params: { url: string }) => Promise<unknown>;

type RawAboutRecord = Record<string, unknown>;

const SEMVER_REGEX = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/i;

export const DEFAULT_FIREFLY_CAPABILITIES: FireflyCapabilities = {
  serverVersion: null,
  apiVersion: null,
  parsedVersion: null,
  isKnown: false,
  supportsSubscriptionsEndpoint: false,
  hasFixedCreditCardPaymentDates: false,
  hasFixedRulePreview: false,
  supportsRecurrenceTrigger: false,
};

/**
 * Parses a Firefly III version string (e.g. "6.7.0", "v6.7.1-beta.1", "6.4")
 * into numeric major/minor/patch components. Returns null if unparseable.
 */
export function parseFireflyVersion(version: unknown): ParsedFireflyVersion | null {
  if (typeof version !== 'string') {
    return null;
  }

  const trimmed = version.trim();
  if (!trimmed) {
    return null;
  }

  const match = SEMVER_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const major = Number.parseInt(match[1], 10);
  const minor = match[2] !== undefined ? Number.parseInt(match[2], 10) : 0;
  const patch = match[3] !== undefined ? Number.parseInt(match[3], 10) : 0;

  if (Number.isNaN(major) || Number.isNaN(minor) || Number.isNaN(patch)) {
    return null;
  }

  return {
    major,
    minor,
    patch,
    raw: trimmed,
  };
}

/**
 * Compares two parsed semver versions.
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareFireflyVersions(
  a: ParsedFireflyVersion,
  b: ParsedFireflyVersion,
): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  return 0;
}

/**
 * Checks whether a parsed version is >= major.minor.patch.
 */
export function isVersionAtLeast(
  parsed: ParsedFireflyVersion | null,
  major: number,
  minor = 0,
  patch = 0,
): boolean {
  if (!parsed) {
    return false;
  }
  return compareFireflyVersions(parsed, {
    major,
    minor,
    patch,
    raw: `${major}.${minor}.${patch}`,
  }) >= 0;
}

function readStringField(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Evaluates Firefly III server capabilities from a `/api/v1/about` payload.
 * Supports both wrapped `{ data: { ... } }` and unwrapped `{ ... }` shapes,
 * and both snake_case (`api_version`) and camelCase (`apiVersion`) keys.
 */
export function evaluateFireflyCapabilities(aboutPayload: unknown): FireflyCapabilities {
  if (!aboutPayload || typeof aboutPayload !== 'object') {
    return { ...DEFAULT_FIREFLY_CAPABILITIES };
  }

  const payload = aboutPayload as RawAboutRecord;
  const source: RawAboutRecord = (payload.data && typeof payload.data === 'object')
    ? (payload.data as RawAboutRecord)
    : payload;

  const serverVersion = readStringField(source.version);
  const apiVersion = readStringField(source.apiVersion ?? source.api_version);
  const parsedVersion = parseFireflyVersion(serverVersion);

  if (!parsedVersion) {
    return {
      ...DEFAULT_FIREFLY_CAPABILITIES,
      serverVersion,
      apiVersion,
    };
  }

  const isAtLeast67 = isVersionAtLeast(parsedVersion, 6, 7, 0);
  const isAtLeast64 = isVersionAtLeast(parsedVersion, 6, 4, 0);

  return {
    serverVersion,
    apiVersion,
    parsedVersion,
    isKnown: true,
    supportsSubscriptionsEndpoint: isAtLeast67,
    hasFixedCreditCardPaymentDates: isAtLeast67,
    hasFixedRulePreview: isAtLeast67,
    supportsRecurrenceTrigger: isAtLeast64,
  };
}

/**
 * Fetches `/api/v1/about` and evaluates Firefly III capabilities.
 * Never throws: returns safe fallback capabilities on network or API errors.
 */
export async function fetchFireflyServerInfo(
  apiFetch: FireflyApiFetch,
): Promise<FireflyCapabilities> {
  try {
    const response = await apiFetch({ url: '/api/v1/about' });
    return evaluateFireflyCapabilities(response);
  } catch {
    return { ...DEFAULT_FIREFLY_CAPABILITIES };
  }
}
