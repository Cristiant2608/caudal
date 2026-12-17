const IS_DEV = process.env.APP_VARIANT === 'development';
const IS_PERSONAL = process.env.APP_VARIANT === 'personal';
// Default to com.caudal.firefly; override with IOS_BUNDLE_ID if needed.
const DEFAULT_IOS_BUNDLE_ID = process.env.IOS_BUNDLE_ID || 'com.caudal.firefly';
const XTOOL_TEAM_PREFIX = process.env.XTOOL_TEAM_PREFIX || 'XTL-TEAMID.';
// Compile with the final identifier so App Intents metadata agrees with iOS.
// The installer stages unprefixed Info.plist IDs: xtool adds its prefix even
// when the incoming ID already contains one. Never alter compiled metadata.
const PERSONAL_APP_IDENTIFIER = process.env.PERSONAL_APP_IDENTIFIER
  || (DEFAULT_IOS_BUNDLE_ID.startsWith('XTL-')
    ? DEFAULT_IOS_BUNDLE_ID
    : `${XTOOL_TEAM_PREFIX}${DEFAULT_IOS_BUNDLE_ID}`);

function resolveIosBundleIdentifier() {
  if (IS_PERSONAL) {
    return PERSONAL_APP_IDENTIFIER;
  }
  if (IS_DEV) {
    return process.env.IOS_BUNDLE_ID || 'com.caudal.firefly.dev';
  }
  return DEFAULT_IOS_BUNDLE_ID;
}

export default {
  name: IS_DEV ? 'Caudal.dev' : 'Caudal',
  description: 'Caudal: personal finance application powered by Firefly III.',
  slug: 'caudal',
  privacy: 'public',
  platforms: [
    'ios',
    'android',
  ],
  version: '2.1.0',
  orientation: 'portrait',
  updates: {
    enabled: !IS_PERSONAL && Boolean(process.env.EXPO_EAS_PROJECT_ID),
    checkAutomatically: 'ON_ERROR_RECOVERY',
    ...(!IS_PERSONAL && process.env.EXPO_EAS_PROJECT_ID && {
      url: `https://u.expo.dev/${process.env.EXPO_EAS_PROJECT_ID}`,
    }),
  },
  ios: {
    icon: './src/images/icon-caudal.png',
    splash: {
      image: './src/images/splash-caudal.png',
      resizeMode: 'contain',
      backgroundColor: '#0B0C10',
      dark: {
        backgroundColor: '#0B0C10',
      },
    },
    supportsTablet: true,
    infoPlist: {
      CFBundleDisplayName: IS_DEV ? 'Caudal.dev' : 'Caudal',
      NSFaceIDUsageDescription: 'Caudal uses Touch ID or Face ID to protect your financial data',
      NSLocalNetworkUsageDescription: 'Caudal uses Local Network to connect to your Firefly III server',
      NSCameraUsageDescription: 'Caudal uses the camera to capture receipts and attach them to Firefly III transactions',
      NSPhotoLibraryUsageDescription: 'Caudal uses your photo library to attach receipts and invoices to Firefly III transactions',
      UIBackgroundModes: ['fetch'],
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: true,
      },
    },
    config: {
      usesNonExemptEncryption: false,
    },
    bundleIdentifier: resolveIosBundleIdentifier(),
    buildNumber: IS_PERSONAL ? (process.env.PERSONAL_IOS_BUILD_NUMBER || '1') : '2.1.0',
  },
  android: {
    icon: './src/images/icon-caudal.png',
    adaptiveIcon: {
      foregroundImage: './src/images/icon-caudal-foreground.png',
      backgroundImage: './src/images/icon-caudal-background.png',
    },
    splash: {
      image: './src/images/splash-caudal.png',
      resizeMode: 'contain',
      backgroundColor: '#0B0C10',
      dark: {
        backgroundColor: '#0B0C10',
      },
    },
    package: IS_DEV ? 'com.caudal.firefly.dev' : 'com.caudal.firefly',
    versionCode: 42,
  },
  scheme: 'caudal',
  runtimeVersion: {
    policy: 'sdkVersion',
  },
  extra: {
    ...(!IS_PERSONAL && process.env.EXPO_EAS_PROJECT_ID && {
      eas: {
        projectId: process.env.EXPO_EAS_PROJECT_ID,
      },
    }),
  },
  plugins: [
    'expo-asset',
    'expo-secure-store',
    'expo-localization',
    'expo-notifications',
    './plugins/withAndroidManifest',
    './plugins/withQuickAccess',
    [
      'expo-font',
      {
        fonts: [
          './src/fonts/Montserrat-Bold.ttf',
          './src/fonts/Montserrat-Regular.ttf',
          './src/fonts/Montserrat-Light.ttf',
        ],
      },
    ],
    [
      'expo-quick-actions',
      {
        androidIcons: {
          shortcut_add: {
            foregroundImage: './src/images/icon-adaptive-add.png',
            backgroundColor: '#FF5533',
          },
        },
      },
    ],
  ],
  userInterfaceStyle: 'automatic',
};
