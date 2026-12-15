# Privacy Policy for Caudal

This Privacy Policy describes how **Caudal** handles your information.

## 1. Zero Data Collection

Caudal does **not** collect, transmit, or store any personal information on external servers, including:

- Usernames, passwords, or Firefly III tokens
- Financial transactions, account balances, or budgets
- Email addresses or personal identifiers
- Device identifiers, analytics, crash reports, or usage telemetry
- Location data

## 2. Direct Connection to Your Server

Caudal communicates exclusively with the self-hosted Firefly III instance URL that you configure. All API requests go directly from your device to your own server.

## 3. Local Security & Encryption

- Authentication credentials (OAuth tokens and Personal Access Tokens) are stored locally in the **iOS Keychain**.
- Queued offline transactions are encrypted on-device using **XChaCha20-Poly1305** with encryption keys stored in the iOS Keychain.
- Optional Face ID / Touch ID lock protects access to the app on your device.

## 4. Third-Party Services

Caudal does not integrate third-party analytics, advertising, crash reporting, or tracking SDKs.

## 5. Contact

If you have questions or security concerns regarding this Privacy Policy, please open an issue or security advisory in the Caudal GitHub repository.
