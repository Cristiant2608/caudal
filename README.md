<div align="center">
  <img alt="Caudal icon" src="src/images/icon-caudal.png" width="128" height="128" />
  <h1>Caudal</h1>
  <p><strong>Modern, Privacy-First iOS Client for Firefly III</strong></p>

  <p>
    <a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/License-GPL--3.0-10B981?style=for-the-badge" /></a>
    <img alt="Platform: iOS" src="https://img.shields.io/badge/Platform-iOS%2017%2B-0B0C10?style=for-the-badge&logo=apple&logoColor=white" />
    <img alt="Expo SDK" src="https://img.shields.io/badge/Expo-SDK%2054-0B0C10?style=for-the-badge&logo=expo&logoColor=white" />
    <img alt="Privacy: Zero Telemetry" src="https://img.shields.io/badge/Telemetry-Zero-10B981?style=for-the-badge" />
  </p>
</div>

---

**Caudal** is a self-hosted, zero-telemetry iOS mobile client for [Firefly III](https://github.com/firefly-iii/firefly-iii). Designed with an Obsidian + Emerald calm-fintech aesthetic and native iOS ergonomics, Caudal connects directly to your own Firefly III instance—no cloud intermediary, no analytics, and no crash trackers.

## Screenshots

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="docs/screenshots/dashboard.jpg" alt="Caudal Dashboard with Privacy Mode" width="260" /><br />
        <sub><strong>Dashboard</strong> — Net Worth, Cash Flow &amp; Privacy Mode</sub>
      </td>
      <td align="center">
        <img src="docs/screenshots/settings.jpg" alt="Caudal Settings & Personalization" width="260" /><br />
        <sub><strong>Settings</strong> — Quick Access, Shared Household, Rules &amp; Privacy</sub>
      </td>
    </tr>
  </table>
</div>

## What's New in v2.1.0

- **Native iOS Auto-Sync Transaction Notifications** — Caudal checks for newly registered automatic transactions (from bank email sync, Apple Pay Shortcuts, or recurring rules) via iOS Background App Refresh (`UIBackgroundModes: ["fetch"]`) and on foreground return, delivering detailed native Caudal notifications (amount, merchant, account, and category) while excluding local manual entries and respecting Privacy Mode.

## What's New in v2.0.0

- **Firefly III 6.7+ Subscriptions, Recurrences & Server Capability Detection** — Dual `/api/v1/subscriptions` adapter (automatic fallback to `/api/v1/bills`), Recurring Transactions screen (30-day timeline, pause/resume, 1-tap trigger), and automatic `GET /api/v1/about` version check.
- **Reconciliation & Duplicate Detection Inbox** — Side-by-side duplicate comparison (dismiss or delete with confirmation) and a safe review-and-confirm reconciliation modal warning that Firefly III locks amount edits once reconciled.
- **Financial Intelligence Engine** — End-of-month cash flow projection, 3-month rolling unusual spending anomaly alerts, and real emergency runway calculation strictly isolated by currency.
- **Editable Budgets & Interactive Piggy Banks** — Create/update monthly Firefly III budget limits and add/withdraw/create savings goals right from your iPhone.
- **Credit Cards Pro, Installments & Liabilities Hub** — Statement payment countdowns, utilization tiers, installment progress (`3/12`), and a dedicated Loans/Debts/Mortgages hub with 1-tap payment prefill.
- **Shared Household Fund 2.0** — Shared category budgets, joint savings goals, and 1-tap settlement with native iOS Share Sheet receipts—strictly isolated from personal Net Worth.
- **Modular Customizable Dashboard & Interactive Charts** — Show, hide, and reorder dashboard widgets with 3 presets (*Complete*, *Minimalist*, *Savings Focus*) plus touch-scrubbing charts with haptic feedback.

## What's New in v1.3.0

- **Firefly III 6.7+ Subscriptions & Recurring Transactions** — Dual `/api/v1/subscriptions` adapter (with automatic fallback to `/api/v1/bills` on older servers), full Recurring Transactions management (pause/resume and 1-tap trigger with confirmation), and a unified 30-day upcoming payments timeline.
- **Firefly III Server Version Detection (`/api/v1/about`)** — Automatically detects Firefly III `>= 6.7.0` capabilities (subscriptions, fixed credit card payment dates, and rule previews) and shows a clear upgrade hint on older instances.
- **Reconciliation & Duplicate Detection Inbox** — Detects candidate duplicate transactions across sync channels with side-by-side comparison (dismiss or delete with confirmation) and a safe review-and-confirm reconciliation modal warning that Firefly III locks amount edits once reconciled.

## What's New in v1.2.0

- **AltStore / SideStore Automatic Source (`docs/apps.json`)** — Add Caudal's official source once in SideStore or AltStore to install and receive automatic updates on every GitHub Release.
- **Credit Cards Hub with 1-Tap Payment** — Dedicated overview of all Firefly III credit card accounts with utilization, statement debt vs. available credit, and a 1-tap payment flow to settle balances cleanly.
- **Local iOS Bill & Monthly Reminders** — On-device iOS notification reminders for upcoming Firefly III bills and monthly budget check-ins—completely local with zero external push servers.

## Install via SideStore / AltStore (Auto-Updates)

The easiest way to install Caudal on iPhone and get automatic updates on every release is through the official **SideStore / AltStore Source**:

**Direct Source URL:**

```text
https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json
```

**1-Tap Add (open on your iPhone):**

- **Add to SideStore:** [sidestore://source?url=https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json](sidestore://source?url=https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json)
- **Add to AltStore:** [altstore://source?url=https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json](altstore://source?url=https://raw.githubusercontent.com/Cristiant2608/caudal/main/docs/apps.json)

> **Manual setup:** In SideStore or AltStore, open **Sources → `+`**, paste the Direct Source URL above, and install **Caudal**. New releases are published automatically to `docs/apps.json` with verified IPA sizes and SHA-256 checksums.

## What's New in v1.1.0

- **1-Tap Uncategorized Triage** — Quickly review and categorize uncategorized Firefly III transactions with single-tap category chips right from your dashboard.
- **Firefly III Rule Preview & Editing** — Inspect matching Firefly III automation rules, preview their actions, and edit rule details directly inside Caudal.
- **Receipt Photo Attachments** — Capture or pick receipt photos from your iPhone camera or photo library and upload them as Firefly III transaction attachments.
- **Lock Screen & Emerald iOS Widget** — Redesigned Obsidian + Emerald Home Screen and Lock Screen widgets for instant transaction capture and balance glanceability.
- **Native Share Sheet** — Export and share clean Monthly Summary reports and Shared Household Settlement breakdowns via the native iOS Share Sheet.
- **Automated Tag-Based GitHub Releases** — Pushing a `v*.*.*` tag runs the full quality gate, builds an unsigned Release IPA (`caudal-<version>-unsigned.ipa`), and publishes a GitHub Release with `SHA256SUMS.txt`.

## Core Features

- **Obsidian + Emerald Calm Fintech Design** — High-contrast dark-first surfaces (`#0B0C10`), emerald accents, tabular numerals, and Liquid Glass navigation built for daily financial clarity.
- **3-Second Transaction Entry** — Quick account and category chips, reusable Quick Access templates, and live inline math expressions (e.g., `42.50 + 18.00 / 2`) so logging an expense takes seconds.
- **Accurate Net Worth & Credit Card Accounting** — Correctly accounts for credit cards (`ccAsset` with `virtual_balance` / available credit vs. statement debt) and separates liabilities from liquid assets.
- **Multi-Currency Safety** — Keeps balances and totals grouped by currency using exact decimal arithmetic without silently mixing currencies.
- **Couples Shared Household Fund** — Connect a dedicated shared Firefly III household account alongside your personal ledger, strictly isolated so shared balances never distort your personal Net Worth.
- **Encrypted Offline Queue & Face ID Privacy Screen** — Queued offline transactions are encrypted at rest with **XChaCha20-Poly1305** using keys stored in the **iOS Keychain**, paired with Face ID / Touch ID app lock and balance masking.
- **Apple Pay iOS Shortcuts (Direct HTTPS)** — Automatically log Apple Pay taps straight to your Firefly III `/api/v1/transactions` endpoint over HTTPS—no VPN or always-on desktop required.
- **Native Widgets & App Intents** — Launch pre-filled transactions from Home Screen widgets, iOS Shortcuts, or an optional standalone Scriptable widget.
- **Automated Firefly III API Backups** — Includes a zero-dependency Python backup utility (`scripts/finance/backup_firefly.py`) with atomic writes, strict `0600` permissions, and `systemd` timer support.

---

## Quick Start (iPhone)

### Option 1: Build with Xcode (macOS)

```bash
git clone https://github.com/Cristiant2608/caudal.git
cd caudal
npm ci

# Generate the iOS project with your Bundle ID (default: com.caudal.firefly)
IOS_BUNDLE_ID=com.caudal.firefly npx expo prebuild --platform ios --no-install
cd ios && pod install && cd ..

# Open in Xcode to sign and run on your iPhone
open ios/Caudal.xcworkspace
```

### Option 2: Build via GitHub Actions & Sideload with `xtool` (Linux / macOS)

1. Trigger the **iOS Build** workflow (`.github/workflows/ios-build.yml`) to produce an unsigned `caudal-unsigned.ipa` artifact (no Apple or Firefly credentials are ever sent to CI).
2. Download `caudal-unsigned.ipa` into `artifacts/` and install it onto your iPhone over USB using `xtool`:

```bash
bash scripts/ios-personal-install.sh artifacts/caudal-unsigned.ipa
```

3. For fast JS/UI iterations from Linux without waiting on a macOS runner, rebuild the Hermes bundle and re-sign locally:

```bash
bash scripts/build-and-install-ios.sh
```

See [docs/ios-setup.md](docs/ios-setup.md) for full signing, `IOS_BUNDLE_ID`, App Intents, and multi-device Wi-Fi renewal instructions.

---

## Releases & Checksums

Pre-built unsigned Release IPAs (`caudal-<version>-unsigned.ipa`) and SHA-256 checksum manifests (`SHA256SUMS.txt`) are published automatically on every `v*.*.*` tag at:

- **GitHub Releases:** [https://github.com/Cristiant2608/caudal/releases](https://github.com/Cristiant2608/caudal/releases)

Before sideloading an IPA, download both `caudal-<version>-unsigned.ipa` and `SHA256SUMS.txt` into the same directory and verify the integrity of the archive:

```bash
# macOS
shasum -a 256 -c SHA256SUMS.txt

# Linux
sha256sum -c SHA256SUMS.txt
```

An `OK` result confirms the downloaded IPA matches the exact artifact built by GitHub Actions.

---

## Documentation

| Guide | Description |
| --- | --- |
| [iOS Setup & Sideloading](docs/ios-setup.md) | Xcode & `xtool` signing, `IOS_BUNDLE_ID=com.caudal.firefly`, widgets, Shortcuts, and Wi-Fi auto-renewal |
| [Shared Household & Apple Pay Setup](docs/household-setup.md) | Isolated shared Firefly III household account setup and direct-HTTPS Apple Pay Shortcuts |
| [Firefly III Backups](docs/firefly-backup.md) | Automated encrypted-permission API snapshots, `systemd` / Docker scheduling, and DB restore |
| [Authentication Help](.github/HELP.md) | Connecting via OAuth2 (`caudal://redirect`) or Personal Access Tokens |

---

## Development & Verification

```bash
npm run lint
npx tsc --noEmit
npm run test:unit
npm run test:quick-access
python3 -m unittest scripts/finance/test_backup_firefly.py -v
bash scripts/tests/test-ios-signing-record.sh
python3 scripts/tests/test-prepare-xtool-ipa.py
node --test scripts/tests/test-generate-altsource.mjs
```

---

## Privacy & Security

- **Direct-to-server only:** Caudal communicates exclusively with the Firefly III URL you configure.
- **No telemetry:** Zero analytics, zero crash reporting SDKs, and no third-party tracking.
- **Keychain & encryption:** OAuth tokens and Personal Access Tokens are stored in the iOS Keychain; offline queued entries are encrypted with XChaCha20-Poly1305.

---

## License

Caudal is licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE) and [NOTICE](NOTICE) for details.
