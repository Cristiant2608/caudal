# Shared Household Fund & Apple Pay Shortcuts Guide

This guide walks through setting up Caudal's **Shared Household Fund** with a dedicated Firefly III household account—strictly isolated from your personal Net Worth—and configuring direct-HTTPS **Apple Pay iOS Shortcuts** on each partner's iPhone.

> **Security:** Never paste real Personal Access Tokens (PATs), passwords, or secrets into chats or version-controlled files. Generate each token directly in Firefly III and paste it only on your iPhone or local `0600` config file.

---

## 1. Create a Dedicated Household Account in Firefly III

Caudal isolates shared household finances from personal Net Worth by connecting to a **separate Firefly III user** (for example, `household@example.com`).

1. In your Firefly III instance (`https://firefly.example.com`), create a dedicated user for the shared household ledger (e.g., `household@example.com`).
2. Create the shared asset account(s) inside that household user (for example, `Household Account`) along with your shared categories and monthly budgets.
3. Log in as the household user, go to **Options → Profile → OAuth → Personal Access Tokens**, and generate a dedicated token for each partner's iPhone (e.g., `Caudal Household - Partner A`, `Caudal Household - Partner B`).

---

## 2. Link the Shared Household Fund in Caudal

Caudal explicitly verifies that the Household Fund token belongs to a **different Firefly III user** than your personal login, preventing credential mix-ups and ensuring shared balances never leak into your personal Net Worth.

Perform these steps on **each iPhone**:

1. Open **Caudal** (signed in with your personal Firefly III account) and go to **Settings → Household Fund**.
2. Paste the household user's Personal Access Token into **Household Personal Access Token**.
3. Configure:
   - **Shared Account Name in Firefly III** (e.g., `Household Account`).
   - **Partner Profile**: choose your own role on your iPhone and your partner's role on theirs.
   - **Split Mode / Monthly Goal** (e.g., 50/50 or income-proportional split).
4. Tap **Save** and confirm the status shows **Household Fund connected** with the household user's email address.

---

## 3. Install Caudal on a Second iPhone (Partner)

If you are sideloading with a free Apple ID, up to **3 devices** can share the same team and renew automatically over Wi-Fi:

1. Connect the second iPhone once over USB, unlock it, trust the computer, and enable **Developer Mode**.
2. Install Caudal over USB:
   ```bash
   bash scripts/ios-personal-install.sh artifacts/caudal-unsigned.ipa
   ```
3. Enable Wi-Fi sync and add both device UDIDs to `~/.config/caudal-ios-renew/devices.conf`. See [docs/ios-setup.md](ios-setup.md) for full multi-device renewal instructions.
4. Sign in to Caudal on the second iPhone with your partner's personal Firefly III account, then link the Shared Household Fund as described in Section 2.

---

## 4. Apple Pay iOS Shortcuts (Direct HTTPS, No VPN Required)

You can automatically record every Apple Pay tap directly into Firefly III over HTTPS. Because the Shortcut posts straight to your Firefly III API, it works over cellular or Wi-Fi with **no VPN and no always-on home computer** required.

Configure this automation on **each iPhone** using that partner's **own personal Firefly III PAT** and exact Firefly III account/card name:

1. Open the iOS **Shortcuts** app → **Automation** → **`+`** → **Transaction**.
2. Select the Apple Wallet card you want to track (create one automation per card, or map the **Card or Pass** variable to the exact Firefly III account name).
3. Choose **Run Immediately** (optionally disable *Notify When Run* for silent logging).
4. Add the **Get Contents of URL** action:
   - **URL:** `https://firefly.example.com/api/v1/transactions`
   - **Method:** `POST`
   - **Headers:**
     - `Authorization`: `Bearer <YOUR_FIREFLY_PAT>`
     - `Content-Type`: `application/json`
     - `Accept`: `application/json`
   - **Request Body:** `JSON`
     ```json
     {
       "apply_rules": true,
       "fire_webhooks": true,
       "transactions": [
         {
           "type": "withdrawal",
           "date": "<Current Date in ISO-8601 format>",
           "amount": "<Amount>",
           "currency_code": "USD",
           "description": "<Merchant / Name>",
           "source_name": "<Exact Firefly III Account or Card Name>",
           "destination_name": "<Merchant / Name>",
           "tags": ["auto-sync", "channel-apple-pay"]
         }
       ]
     }
     ```
5. Make a small test purchase or run a test shortcut and verify the transaction appears in Caudal within a couple of seconds.

> **Tip:** Keeping consistent tags (such as `auto-sync` and `channel-apple-pay`) makes it easy to filter automated entries in Firefly III rules and avoid duplicates if you later import bank statements.

---

## 5. Quick Verification Checklist

On each iPhone:
- Confirm **Home** displays your personal Net Worth without including the Household Fund balance.
- Switch to the **Household** view and confirm shared transactions, partner contributions, and split balances load cleanly.
- Trigger a test transaction (or Apple Pay tap) and verify it syncs into Firefly III and respects your Firefly III categorization rules.
- Verify **Offline Queue** is empty (`0`) when online and encrypts/queues entries cleanly if you test in Airplane Mode.
