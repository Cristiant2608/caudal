import {
  DEFAULT_FIREFLY_CAPABILITIES,
  compareFireflyVersions,
  evaluateFireflyCapabilities,
  fetchFireflyServerInfo,
  isVersionAtLeast,
  parseFireflyVersion,
} from '../firefly-version';

describe('firefly-version', () => {
  describe('parseFireflyVersion', () => {
    it('parses standard semver strings', () => {
      expect(parseFireflyVersion('6.7.0')).toEqual({
        major: 6,
        minor: 7,
        patch: 0,
        raw: '6.7.0',
      });
      expect(parseFireflyVersion('v6.7.2-beta.1')).toEqual({
        major: 6,
        minor: 7,
        patch: 2,
        raw: 'v6.7.2-beta.1',
      });
      expect(parseFireflyVersion(' 6.4 ')).toEqual({
        major: 6,
        minor: 4,
        patch: 0,
        raw: '6.4',
      });
    });

    it('returns null for invalid or empty inputs', () => {
      expect(parseFireflyVersion('')).toBeNull();
      expect(parseFireflyVersion('   ')).toBeNull();
      expect(parseFireflyVersion('invalid')).toBeNull();
      expect(parseFireflyVersion(null)).toBeNull();
      expect(parseFireflyVersion(undefined)).toBeNull();
      expect(parseFireflyVersion(670)).toBeNull();
    });
  });

  describe('compareFireflyVersions & isVersionAtLeast', () => {
    it('compares major, minor, and patch versions accurately', () => {
      const v640 = parseFireflyVersion('6.4.0');
      const v669 = parseFireflyVersion('6.6.9');
      const v670 = parseFireflyVersion('6.7.0');
      const v700 = parseFireflyVersion('7.0.0');

      expect(v640).not.toBeNull();
      expect(v669).not.toBeNull();
      expect(v670).not.toBeNull();
      expect(v700).not.toBeNull();

      if (v640 && v669 && v670 && v700) {
        expect(compareFireflyVersions(v640, v640)).toBe(0);
        expect(compareFireflyVersions(v669, v670)).toBe(-1);
        expect(compareFireflyVersions(v700, v670)).toBe(1);
        expect(isVersionAtLeast(v670, 6, 7, 0)).toBe(true);
        expect(isVersionAtLeast(v669, 6, 7, 0)).toBe(false);
      }
      expect(isVersionAtLeast(null, 6, 4, 0)).toBe(false);
    });
  });

  describe('evaluateFireflyCapabilities', () => {
    it('enables all v6.7+ capabilities for Firefly III 6.7.0 (snake_case)', () => {
      const caps = evaluateFireflyCapabilities({
        data: {
          version: '6.7.0',
          api_version: '2.1.0',
        },
      });

      expect(caps.isKnown).toBe(true);
      expect(caps.serverVersion).toBe('6.7.0');
      expect(caps.apiVersion).toBe('2.1.0');
      expect(caps.supportsSubscriptionsEndpoint).toBe(true);
      expect(caps.hasFixedCreditCardPaymentDates).toBe(true);
      expect(caps.hasFixedRulePreview).toBe(true);
      expect(caps.supportsRecurrenceTrigger).toBe(true);
    });

    it('supports camelCase keys from axios/Rematch response transforms', () => {
      const caps = evaluateFireflyCapabilities({
        data: {
          version: '6.5.3',
          apiVersion: '2.0.14',
        },
      });

      expect(caps.isKnown).toBe(true);
      expect(caps.serverVersion).toBe('6.5.3');
      expect(caps.apiVersion).toBe('2.0.14');
      expect(caps.supportsSubscriptionsEndpoint).toBe(false);
      expect(caps.hasFixedCreditCardPaymentDates).toBe(false);
      expect(caps.hasFixedRulePreview).toBe(false);
      expect(caps.supportsRecurrenceTrigger).toBe(true);
    });

    it('supports unwrapped payload objects and older servers (< 6.4.0)', () => {
      const caps = evaluateFireflyCapabilities({
        version: '6.1.22',
        api_version: '2.0.10',
      });

      expect(caps.isKnown).toBe(true);
      expect(caps.supportsSubscriptionsEndpoint).toBe(false);
      expect(caps.hasFixedCreditCardPaymentDates).toBe(false);
      expect(caps.hasFixedRulePreview).toBe(false);
      expect(caps.supportsRecurrenceTrigger).toBe(false);
    });

    it('returns safe fallback capabilities for null or malformed payloads', () => {
      expect(evaluateFireflyCapabilities(null)).toEqual(DEFAULT_FIREFLY_CAPABILITIES);
      expect(evaluateFireflyCapabilities({})).toEqual(DEFAULT_FIREFLY_CAPABILITIES);
    });
  });

  describe('fetchFireflyServerInfo', () => {
    it('fetches /api/v1/about and evaluates capabilities', async () => {
      const apiFetch = jest.fn().mockResolvedValue({
        data: {
          version: '6.7.1',
          apiVersion: '2.1.0',
        },
      });

      const caps = await fetchFireflyServerInfo(apiFetch);

      expect(apiFetch).toHaveBeenCalledWith({ url: '/api/v1/about' });
      expect(caps.isKnown).toBe(true);
      expect(caps.supportsSubscriptionsEndpoint).toBe(true);
    });

    it('returns fallback capabilities without crashing on network errors', async () => {
      const apiFetch = jest.fn().mockRejectedValue(new Error('Network Error'));

      const caps = await fetchFireflyServerInfo(apiFetch);

      expect(caps).toEqual(DEFAULT_FIREFLY_CAPABILITIES);
    });
  });
});
