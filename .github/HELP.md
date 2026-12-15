## Connecting Caudal to Your Firefly III Instance

> **Note:** If your Firefly III instance sits behind an external authentication proxy (such as Authelia or Authentik), OAuth2 clients may not work—use a **Personal Access Token** instead.

### Option 1: Personal Access Token (Recommended)

1. Open your Firefly III instance and go to **Options → Profile → OAuth → Personal Access Tokens**.
2. Click **Create New Token**, give it a descriptive name (e.g., `Caudal iPhone`), and copy the generated token.
3. Open **Caudal**, enter your Firefly III HTTPS URL (e.g., `https://firefly.example.com`), switch to **Personal Access Token**, and paste the token.

### Option 2: OAuth2 Client

1. Open your Firefly III instance and go to `/profile` (**OAuth** tab).
2. Create a new OAuth client with redirect URI: `caudal://redirect`.
   - If Firefly III rejects the custom protocol, open `/settings/configuration` and add `caudal` (without `://redirect`) to the allowed URL protocols list.
3. Copy the numeric **OAuth Client ID** (e.g., `4`) into Caudal.
4. Leaving the client secret empty (PKCE) is supported; if your client requires a secret, paste it into the **OAuth Client Secret** field.
