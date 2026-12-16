#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_VERSIONS = 10;
export const DEFAULT_OUTPUT_PATH = 'docs/apps.json';
export const DEFAULT_MIN_OS_VERSION = '17.0';

export const DEFAULT_SOURCE_METADATA = Object.freeze({
  name: 'Caudal',
  identifier: 'com.caudal.firefly.source',
  subtitle: 'Modern, privacy-first iOS client for Firefly III',
  description:
    'Official AltStore and SideStore source for Caudal, a self-hosted, zero-telemetry iOS client for Firefly III.',
  sourceURL: 'https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json',
  website: 'https://github.com/Cristiant2608/caudal',
  iconURL: 'https://raw.githubusercontent.com/Cristiant2608/caudal/main/src/images/icon-caudal.png',
  tintColor: '#10B981',
  featuredApps: ['com.caudal.firefly'],
});

export const DEFAULT_APP_METADATA = Object.freeze({
  name: 'Caudal',
  bundleIdentifier: 'com.caudal.firefly',
  developerName: 'Caudal',
  subtitle: 'Modern, privacy-first iOS client for Firefly III',
  localizedDescription:
    'Caudal is a self-hosted, zero-telemetry iOS client for Firefly III designed with an Obsidian + Emerald calm-fintech aesthetic. Features 3-second transaction entry with inline math, a Credit Cards Hub with 1-tap payments, local iOS bill & monthly reminders, receipt photo attachments, Home & Lock Screen widgets, encrypted offline queuing (XChaCha20-Poly1305), and Face ID app lock.',
  iconURL: 'https://raw.githubusercontent.com/Cristiant2608/caudal/main/src/images/icon-caudal.png',
  tintColor: '#10B981',
  category: 'utilities',
  appPermissions: {
    entitlements: ['keychain-access-groups'],
    privacy: {
      NSFaceIDUsageDescription:
        'Caudal uses Touch ID or Face ID to protect your financial data',
      NSLocalNetworkUsageDescription:
        'Caudal uses Local Network to connect to your Firefly III server',
      NSCameraUsageDescription:
        'Caudal uses the camera to capture receipts and attach them to Firefly III transactions',
      NSPhotoLibraryUsageDescription:
        'Caudal uses your photo library to attach receipts and invoices to Firefly III transactions',
    },
  },
});

export function normalizeVersion(rawVersion) {
  if (typeof rawVersion !== 'string' || !rawVersion.trim()) {
    throw new Error('--version is required and must be a non-empty string');
  }
  const cleaned = rawVersion.trim().replace(/^v/i, '');
  if (!cleaned) {
    throw new Error('--version must contain a valid version number');
  }
  return cleaned;
}

export function normalizeSize(rawSize) {
  const parsed = typeof rawSize === 'number' ? rawSize : Number.parseInt(String(rawSize ?? ''), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error('--size is required and must be a positive integer (bytes)');
  }
  return parsed;
}

export function normalizeSha256(rawSha256) {
  if (rawSha256 === undefined || rawSha256 === null || String(rawSha256).trim() === '') {
    return undefined;
  }
  const cleaned = String(rawSha256).trim().replace(/^sha256:/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleaned)) {
    throw new Error('--sha256 must be a valid 64-character hexadecimal SHA-256 digest');
  }
  return cleaned;
}

export function normalizeDate(rawDate) {
  if (rawDate === undefined || rawDate === null || String(rawDate).trim() === '') {
    return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  const trimmed = String(rawDate).trim();
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    throw new Error(`--date must be a valid ISO-8601 date string (received: ${trimmed})`);
  }
  return trimmed;
}

export function buildVersionEntry({
  version,
  downloadUrl,
  size,
  sha256,
  notes,
  date,
  minOSVersion = DEFAULT_MIN_OS_VERSION,
}) {
  const normalizedVersion = normalizeVersion(version);
  if (typeof downloadUrl !== 'string' || !/^https?:\/\/\S+$/i.test(downloadUrl.trim())) {
    throw new Error('--download-url is required and must be a valid http(s) URL');
  }
  const normalizedSize = normalizeSize(size);
  const normalizedSha256 = normalizeSha256(sha256);
  const normalizedDate = normalizeDate(date);
  const localizedDescription = typeof notes === 'string' && notes.trim()
    ? notes.trim()
    : `Caudal v${normalizedVersion} release.`;

  const entry = {
    version: normalizedVersion,
    date: normalizedDate,
    localizedDescription,
    downloadURL: downloadUrl.trim(),
    size: normalizedSize,
    minOSVersion,
  };

  if (normalizedSha256) {
    entry.sha256 = normalizedSha256;
  }

  return entry;
}

export function updateSourceManifest(existingManifest, versionOptions) {
  const newVersion = buildVersionEntry(versionOptions);

  const existingApp = Array.isArray(existingManifest?.apps)
    ? existingManifest.apps.find(
      (app) => app && app.bundleIdentifier === DEFAULT_APP_METADATA.bundleIdentifier,
    ) || existingManifest.apps[0]
    : null;

  const existingVersions = Array.isArray(existingApp?.versions) ? existingApp.versions : [];
  const deduplicatedPrevious = existingVersions.filter(
    (entry) => entry && entry.version !== newVersion.version,
  );

  const mergedVersions = [newVersion, ...deduplicatedPrevious].slice(0, MAX_VERSIONS);

  const existingNews = Array.isArray(existingManifest?.news) ? existingManifest.news : [];

  return {
    name: DEFAULT_SOURCE_METADATA.name,
    identifier: DEFAULT_SOURCE_METADATA.identifier,
    subtitle: DEFAULT_SOURCE_METADATA.subtitle,
    description: DEFAULT_SOURCE_METADATA.description,
    sourceURL: DEFAULT_SOURCE_METADATA.sourceURL,
    website: DEFAULT_SOURCE_METADATA.website,
    iconURL: DEFAULT_SOURCE_METADATA.iconURL,
    tintColor: DEFAULT_SOURCE_METADATA.tintColor,
    featuredApps: [...DEFAULT_SOURCE_METADATA.featuredApps],
    apps: [
      {
        name: DEFAULT_APP_METADATA.name,
        bundleIdentifier: DEFAULT_APP_METADATA.bundleIdentifier,
        developerName: DEFAULT_APP_METADATA.developerName,
        subtitle: DEFAULT_APP_METADATA.subtitle,
        localizedDescription: DEFAULT_APP_METADATA.localizedDescription,
        iconURL: DEFAULT_APP_METADATA.iconURL,
        tintColor: DEFAULT_APP_METADATA.tintColor,
        category: DEFAULT_APP_METADATA.category,
        versions: mergedVersions,
        appPermissions: {
          entitlements: [...DEFAULT_APP_METADATA.appPermissions.entitlements],
          privacy: { ...DEFAULT_APP_METADATA.appPermissions.privacy },
        },
      },
    ],
    news: existingNews,
  };
}

export function parseArgs(argv) {
  const parsed = {
    output: DEFAULT_OUTPUT_PATH,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      parsed.help = true;
    } else if (!token.startsWith('--')) {
      throw new Error(`Unexpected argument: ${token}`);
    } else {
      let flag = token;
      let value;
      const eqIndex = token.indexOf('=');
      if (eqIndex !== -1) {
        flag = token.slice(0, eqIndex);
        value = token.slice(eqIndex + 1);
      } else {
        if (i + 1 >= argv.length) {
          throw new Error(`Missing value for ${flag}`);
        }
        i += 1;
        value = argv[i];
      }

      switch (flag) {
        case '--version':
          parsed.version = value;
          break;
        case '--download-url':
          parsed.downloadUrl = value;
          break;
        case '--size':
          parsed.size = value;
          break;
        case '--sha256':
          parsed.sha256 = value;
          break;
        case '--notes':
          parsed.notes = value;
          break;
        case '--date':
          parsed.date = value;
          break;
        case '--output':
          parsed.output = value;
          break;
        case '--min-os-version':
          parsed.minOSVersion = value;
          break;
        default:
          throw new Error(`Unknown option: ${flag}`);
      }
    }
  }

  return parsed;
}

export function generateAltSource(options) {
  const outputPath = path.resolve(options.output || DEFAULT_OUTPUT_PATH);
  let existingManifest = null;

  if (fs.existsSync(outputPath)) {
    const raw = fs.readFileSync(outputPath, 'utf8');
    if (raw.trim()) {
      existingManifest = JSON.parse(raw);
    }
  }

  const updatedManifest = updateSourceManifest(existingManifest, options);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(updatedManifest, null, 2)}\n`, 'utf8');
  return updatedManifest;
}

function printUsage() {
  process.stdout.write(
    [
      'Usage: node scripts/generate-altsource.mjs [options]',
      '',
      'Options:',
      '  --version <semver>         Release version (e.g. 1.2.0 or v1.2.0) [required]',
      '  --download-url <url>       Direct HTTPS download URL for the .ipa [required]',
      '  --size <bytes>             Exact IPA file size in bytes [required]',
      '  --sha256 <hex>             64-char SHA-256 checksum of the IPA',
      '  --notes <text>             Release notes for localizedDescription',
      '  --date <iso8601>           Release timestamp (default: current UTC ISO-8601)',
      '  --output <path>            Output JSON path (default: docs/apps.json)',
      '  --min-os-version <ver>     Minimum iOS version (default: 17.0)',
      '  -h, --help                 Show this help message',
      '',
    ].join('\n'),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      printUsage();
      process.exit(0);
    }
    const manifest = generateAltSource(options);
    const latest = manifest.apps[0].versions[0];
    process.stdout.write(
      `Updated ${options.output} with Caudal v${latest.version} (${manifest.apps[0].versions.length} version(s) tracked)\n`,
    );
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exit(1);
  }
}
