# iOS Setup, Signing & Sideloading Guide

This guide covers building **Caudal** for iPhone with Xcode or GitHub Actions, signing and sideloading from Linux/macOS with `xtool`, configuring Quick Access widgets and iOS Shortcuts, and setting up automatic multi-device Wi-Fi renewal.

---

## 1. Bundle Identifier & App Identity

Caudal uses `com.caudal.firefly` as its default iOS Bundle Identifier (`IOS_BUNDLE_ID=com.caudal.firefly`) and `caudal://` as its URL scheme.

You can override the Bundle ID at build time via environment variables:

```bash
# Standard build (Xcode or CI)
IOS_BUNDLE_ID=com.caudal.firefly npx expo prebuild --platform ios --no-install

# Custom Bundle ID (e.g., for your own Apple Developer team or parallel install)
IOS_BUNDLE_ID=com.example.caudal npx expo prebuild --platform ios --no-install
```

> **Tip:** Keeping the same `IOS_BUNDLE_ID` across updates allows in-place upgrades on iPhone while preserving Keychain credentials, encrypted offline queue data, Quick Access templates, and iOS Shortcuts. Free Apple IDs are limited to **3 active App IDs** at a time.

---

## 2. Building for iPhone

### Option A: Local Xcode Build (macOS)

1. Install dependencies and generate the native iOS project:
   ```bash
   npm ci
   IOS_BUNDLE_ID=com.caudal.firefly npx expo prebuild --platform ios --no-install
   cd ios && pod install && cd ..
   ```
2. Open `ios/Caudal.xcworkspace` in Xcode.
3. Select your Apple Development Team under **Signing & Capabilities** for both the main `Caudal` target and the widget extension.
4. Connect your iPhone and run on device.

### Option B: Unsigned IPA via GitHub Actions + Local `xtool` Signing (Linux / macOS)

The `.github/workflows/ios-build.yml` workflow compiles an unsigned `caudal-unsigned.ipa` on a macOS runner without ever receiving your Apple ID or Firefly III credentials.

1. Run **iOS Build** from the Actions tab (optionally passing a custom `ios_bundle_id`) and download the `caudal-unsigned` artifact into `artifacts/caudal-unsigned.ipa`.
2. Download `xtool` from [xtool releases](https://github.com/xtool-org/xtool/releases) to `.tools/xtool.AppImage` (Linux) and mark it executable (`chmod +x .tools/xtool.AppImage`).
3. Sign in locally in your own terminal:
   ```bash
   .tools/xtool.AppImage --appimage-extract-and-run auth login --mode password
   ```
4. Connect your iPhone over USB, unlock it, trust the computer, enable **Settings → Privacy & Security → Developer Mode**, and install:
   ```bash
   bash scripts/ios-personal-install.sh artifacts/caudal-unsigned.ipa
   ```
5. On your iPhone, trust your developer certificate in **Settings → General → VPN & Device Management**.

### Fast JS / UI Iteration from Linux (Hermes + `xtool`)

When editing only JavaScript, TypeScript, or UI assets (no native Swift changes), you can rebuild the Hermes bytecode bundle and re-install over USB in seconds without waiting for a macOS runner:

```bash
bash scripts/build-and-install-ios.sh
```

The script bundles React Native with Metro, compiles Hermes bytecode, injects the updated bundle and assets into the base IPA, verifies bundle metadata, and signs/installs via `xtool`.

---

## 3. Connecting to Firefly III

Caudal supports two authentication methods against your self-hosted Firefly III instance:

1. **Personal Access Token (Recommended):**
   - In Firefly III, go to **Options → Profile → OAuth → Personal Access Tokens** and create a new token.
   - Enter your Firefly III HTTPS URL and paste the token in Caudal.
2. **OAuth2:**
   - Create an OAuth client in Firefly III with redirect URI `caudal://redirect`.
   - If Firefly III rejects the custom URL scheme, open `/settings/configuration` in Firefly III and add `caudal` to the allowed URL protocols list (protocol name only, without `://redirect`).

---

## 4. Quick Access Templates, Widgets & iOS Shortcuts

1. Open **Settings → Quick Access** in Caudal and create templates (expense, income, or transfer). Amount can be left blank to enter at capture time.
2. **iOS Shortcuts (App Intents):**
   - **Prepare Transaction:** opens Caudal pre-filled with the selected template (optional amount/description overrides) so you can review before saving.
   - **Save Transaction:** submits a template directly to Firefly III and confirms only once Firefly III returns the transaction ID.
   - Open Caudal and sign in at least once so templates are indexed by iOS Shortcuts.
3. **Home Screen Widget:**
   - Copy a template deep link (`caudal://quick/expense?v=1&...`) from Quick Access and configure the **Quick Capture** widget on your Home Screen. Deep links never carry tokens or credentials.
4. **Optional Scriptable Widget:**
   - From **Quick Access → Widgets & Automations**, copy the standalone Scriptable widget script (`integrations/scriptable/`). Credentials are stored locally in Scriptable's own Keychain.
   - Supported widget parameters: `daily`, `monthly`, `yearly`, `accounts`, `categories`, `uncategorized`, `trend`.

---

## 5. Multi-Device Wi-Fi Auto-Renewal (Free Apple ID)

Apps signed with a free Apple ID expire after **7 days**. Never uninstall Caudal to renew—re-signing in place preserves your session, Keychain, and templates.

`scripts/ios-personal-auto-renew.sh` uses `netmuxd` in user-space shim mode alongside `xtool` to detect configured iPhones over **Wi-Fi** (mDNS `_apple-mobdev2._tcp`) or **USB** and automatically re-sign them before expiry (default: 3 days prior to the 7-day limit).

### Setting Up One or More iPhones (up to 3 per free Apple Team)

1. Connect each iPhone once over USB, tap **Trust This Computer**, and enable **Developer Mode**.
2. Enable Wi-Fi sync on the device:
   ```bash
   .tools/mobile-device/bin/pymobiledevice3 lockdown wifi-connections on
   ```
3. Add each device's UDID (one per line) to `~/.config/caudal-ios-renew/devices.conf` (or export `CAUDAL_IOS_UDIDS="udid1,udid2"`):
   ```text
   <IPHONE_1_UDID>
   <IPHONE_2_UDID>
   ```
4. Check status or trigger an immediate renewal:
   ```bash
   # Check remaining validity, last error, and Wi-Fi/USB reachability
   bash scripts/ios-personal-auto-renew.sh --status

   # Force immediate renewal over Wi-Fi or USB
   bash scripts/ios-personal-auto-renew.sh --force
   ```

### Optional Environment Variables

- `CAUDAL_IOS_SIGNING_VALIDITY_SECONDS`: expected profile lifetime in seconds (default `604800`, 7 days).
- `CAUDAL_IOS_RENEW_MARGIN_SECONDS`: renewal window before expiration in seconds (default `259200`, 3 days).

Signing timestamps are tracked atomically per device in `~/.local/state/caudal-ios-renew/devices/<UDID>.record`. If Apple reports `device_not_registered`, reconnect that iPhone over USB, unlock it, verify `xtool auth status`, and run `bash scripts/ios-personal-install.sh`.

---

## 6. Local Verification Commands

```bash
npm run lint
npx tsc --noEmit
npm run test:unit
npm run test:quick-access
bash scripts/tests/test-ios-signing-record.sh
python3 scripts/tests/test-prepare-xtool-ipa.py
```

References: [xtool](https://github.com/xtool-org/xtool), [netmuxd](https://github.com/jkcoxson/netmuxd), [Apple Free Provisioning Limits](https://developer.apple.com/help/account/basics/about-your-developer-account).
