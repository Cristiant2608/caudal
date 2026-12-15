const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

function setNetworkSecurityConfig(androidManifest) {
  const newManifest = { ...androidManifest };

  if (newManifest.manifest?.application?.[0]?.$) {
    newManifest.manifest.application[0].$['android:networkSecurityConfig'] = '@xml/network_security_config';
    newManifest.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
  }

  return newManifest;
}

module.exports = function withAndroidPlugin(config) {
  const configWithManifest = withAndroidManifest(config, (configWithProps) => {
    const mainApplication = configWithProps?.modResults;

    if (mainApplication) {
      // eslint-disable-next-line no-param-reassign
      configWithProps.modResults = setNetworkSecurityConfig(mainApplication);
    }

    return configWithProps;
  });

  return withDangerousMod(configWithManifest, [
    'android',
    async (modConfig) => {
      const resXmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml',
      );
      await fs.promises.mkdir(resXmlDir, { recursive: true });
      const filePath = path.join(resXmlDir, 'network_security_config.xml');
      await fs.promises.writeFile(filePath, NETWORK_SECURITY_CONFIG, 'utf8');
      return modConfig;
    },
  ]);
};
