import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_APP_METADATA,
  DEFAULT_SOURCE_METADATA,
  MAX_VERSIONS,
  buildVersionEntry,
  generateAltSource,
  parseArgs,
  updateSourceManifest,
} from '../generate-altsource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts/generate-altsource.mjs');
const DOCS_APPS_JSON = path.join(REPO_ROOT, 'docs/apps.json');

const SAMPLE_SHA_1 = 'a'.repeat(64);
const SAMPLE_SHA_2 = 'b'.repeat(64);
const SAMPLE_SHA_3 = 'c'.repeat(64);

describe('generate-altsource', () => {
  it('produces a valid AltStore / SideStore v2 source schema', () => {
    const manifest = updateSourceManifest(null, {
      version: 'v1.2.0',
      downloadUrl:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.2.0/caudal-1.2.0-unsigned.ipa',
      size: 20123456,
      sha256: `SHA256:${SAMPLE_SHA_1.toUpperCase()}`,
      notes: 'Credit Cards Hub and local bill reminders.',
      date: '2026-12-17T12:00:00Z',
    });

    assert.equal(manifest.name, 'Caudal');
    assert.equal(manifest.identifier, 'com.caudal.firefly.source');
    assert.equal(manifest.subtitle, DEFAULT_SOURCE_METADATA.subtitle);
    assert.equal(
      manifest.sourceURL,
      'https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json',
    );
    assert.equal(
      manifest.iconURL,
      'https://raw.githubusercontent.com/Cristiant2608/caudal/main/src/images/icon-caudal.png',
    );
    assert.equal(manifest.tintColor, '#10B981');
    assert.deepEqual(manifest.featuredApps, ['com.caudal.firefly']);
    assert.ok(Array.isArray(manifest.apps));
    assert.equal(manifest.apps.length, 1);

    const [app] = manifest.apps;
    assert.equal(app.name, 'Caudal');
    assert.equal(app.bundleIdentifier, 'com.caudal.firefly');
    assert.equal(app.developerName, 'Caudal');
    assert.equal(app.tintColor, '#10B981');
    assert.equal(app.category, 'utilities');
    assert.ok(app.localizedDescription.length > 20);

    assert.deepEqual(app.appPermissions.entitlements, ['keychain-access-groups']);
    assert.deepEqual(Object.keys(app.appPermissions.privacy).sort(), [
      'NSCameraUsageDescription',
      'NSFaceIDUsageDescription',
      'NSLocalNetworkUsageDescription',
      'NSPhotoLibraryUsageDescription',
    ]);
    assert.equal(
      app.appPermissions.privacy.NSFaceIDUsageDescription,
      DEFAULT_APP_METADATA.appPermissions.privacy.NSFaceIDUsageDescription,
    );

    assert.equal(app.versions.length, 1);
    assert.deepEqual(app.versions[0], {
      version: '1.2.0',
      date: '2026-12-17T12:00:00Z',
      localizedDescription: 'Credit Cards Hub and local bill reminders.',
      downloadURL:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.2.0/caudal-1.2.0-unsigned.ipa',
      size: 20123456,
      minOSVersion: '17.0',
      sha256: SAMPLE_SHA_1,
    });
  });

  it('prepends new versions and preserves previous versions in newest-first order', () => {
    const initial = updateSourceManifest(null, {
      version: '1.1.0',
      downloadUrl:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.1.0/caudal-1.1.0-unsigned.ipa',
      size: 19846819,
      sha256: SAMPLE_SHA_1,
      notes: 'Initial seeded release.',
      date: '2026-12-16T16:35:00Z',
    });

    const updated = updateSourceManifest(initial, {
      version: '1.2.0',
      downloadUrl:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.2.0/caudal-1.2.0-unsigned.ipa',
      size: 20500000,
      sha256: SAMPLE_SHA_2,
      notes: 'v1.2.0 release.',
      date: '2026-12-20T10:00:00Z',
    });

    const { versions } = updated.apps[0];
    assert.equal(versions.length, 2);
    assert.equal(versions[0].version, '1.2.0');
    assert.equal(versions[0].sha256, SAMPLE_SHA_2);
    assert.equal(versions[1].version, '1.1.0');
    assert.equal(versions[1].sha256, SAMPLE_SHA_1);
    assert.equal(versions[1].size, 19846819);
  });

  it('deduplicates when re-publishing the same version without losing older versions', () => {
    let manifest = updateSourceManifest(null, {
      version: '1.0.0',
      downloadUrl:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.0.0/caudal-1.0.0-unsigned.ipa',
      size: 19000000,
      sha256: SAMPLE_SHA_1,
      date: '2026-12-01T00:00:00Z',
    });

    manifest = updateSourceManifest(manifest, {
      version: '1.1.0',
      downloadUrl:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.1.0/caudal-1.1.0-unsigned.ipa',
      size: 19846819,
      sha256: SAMPLE_SHA_2,
      notes: 'First attempt',
      date: '2026-12-16T16:35:00Z',
    });

    manifest = updateSourceManifest(manifest, {
      version: 'v1.1.0',
      downloadUrl:
        'https://github.com/Cristiant2608/caudal/releases/download/v1.1.0/caudal-1.1.0-unsigned.ipa',
      size: 19900000,
      sha256: SAMPLE_SHA_3,
      notes: 'Rebuilt IPA with updated checksum',
      date: '2026-12-16T18:00:00Z',
    });

    const { versions } = manifest.apps[0];
    assert.equal(versions.length, 2);
    assert.deepEqual(
      versions.map((v) => v.version),
      ['1.1.0', '1.0.0'],
    );
    assert.equal(versions[0].size, 19900000);
    assert.equal(versions[0].sha256, SAMPLE_SHA_3);
    assert.equal(versions[0].localizedDescription, 'Rebuilt IPA with updated checksum');
    assert.equal(versions[1].version, '1.0.0');
  });

  it('caps tracked versions at MAX_VERSIONS (10)', () => {
    let manifest = null;
    for (let i = 1; i <= 12; i += 1) {
      manifest = updateSourceManifest(manifest, {
        version: `1.${i}.0`,
        downloadUrl: `https://github.com/Cristiant2608/caudal/releases/download/v1.${i}.0/caudal-1.${i}.0-unsigned.ipa`,
        size: 19000000 + i,
        sha256: SAMPLE_SHA_1,
        date: `2026-12-${String(i).padStart(2, '0')}T00:00:00Z`,
      });
    }

    const { versions } = manifest.apps[0];
    assert.equal(versions.length, MAX_VERSIONS);
    assert.equal(versions[0].version, '1.12.0');
    assert.equal(versions[versions.length - 1].version, '1.3.0');
  });

  it('parses CLI flags and writes/updates output JSON on disk', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caudal-altsource-'));
    const outputFile = path.join(tmpDir, 'apps.json');

    try {
      execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          '--version',
          '1.1.0',
          '--download-url',
          'https://github.com/Cristiant2608/caudal/releases/download/v1.1.0/caudal-1.1.0-unsigned.ipa',
          '--size',
          '19846819',
          '--sha256',
          SAMPLE_SHA_1,
          '--notes',
          'Release 1.1.0',
          '--date',
          '2026-12-16T16:35:00Z',
          '--output',
          outputFile,
        ],
        { encoding: 'utf8' },
      );

      const secondManifest = generateAltSource({
        version: '1.2.0',
        downloadUrl:
          'https://github.com/Cristiant2608/caudal/releases/download/v1.2.0/caudal-1.2.0-unsigned.ipa',
        size: 20111222,
        sha256: SAMPLE_SHA_2,
        notes: 'Release 1.2.0',
        date: '2026-12-17T09:00:00Z',
        output: outputFile,
      });

      const onDisk = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
      assert.deepEqual(onDisk, secondManifest);
      assert.deepEqual(
        onDisk.apps[0].versions.map((v) => v.version),
        ['1.2.0', '1.1.0'],
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects invalid inputs cleanly', () => {
    assert.throws(() => buildVersionEntry({ version: '', downloadUrl: 'https://example.com/a.ipa', size: 100 }));
    assert.throws(() => buildVersionEntry({ version: '1.0.0', downloadUrl: 'ftp://bad', size: 100 }));
    assert.throws(() => buildVersionEntry({ version: '1.0.0', downloadUrl: 'https://example.com/a.ipa', size: -5 }));
    assert.throws(() => buildVersionEntry({
      version: '1.0.0',
      downloadUrl: 'https://example.com/a.ipa',
      size: 100,
      sha256: 'not-a-valid-hash',
    }));
    assert.throws(() => parseArgs(['--unknown-flag', 'foo']));
  });

  it('keeps checked-in docs/apps.json valid and seeded with v1.1.0', () => {
    const manifest = JSON.parse(fs.readFileSync(DOCS_APPS_JSON, 'utf8'));
    assert.equal(manifest.identifier, 'com.caudal.firefly.source');
    assert.equal(manifest.apps[0].bundleIdentifier, 'com.caudal.firefly');
    assert.ok(manifest.apps[0].versions.length >= 1);
    assert.ok(
      manifest.apps[0].versions.some((entry) => entry.version === '1.1.0'),
      'Expected docs/apps.json to contain v1.1.0',
    );
  });
});
