/* eslint-disable camelcase */
import axios, { AxiosInstance } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { findExistingExternalIds } from './firefly-external-ids';
import {
  buildHouseholdTags,
  ExpenseSplitMode,
  HouseholdTransactionRecord,
  parseHouseholdTags,
  PartnerId,
} from './household-split';

const HOUSEHOLD_TOKEN_KEY = 'CaudalHouseholdTokenV1';

export const DEFAULT_HOUSEHOLD_CATEGORIES = [
  'VIVIENDA / HIPOTECA',
  'ADMINISTRACIÓN',
  'SERVICIOS PÚBLICOS',
  'MERCADO HOGAR',
  'INTERNET Y HOGAR',
  'ASEO Y MANTENIMIENTO',
  'SALIDAS EN PAREJA',
  'METAS DEL HOGAR',
  'COMPENSACIÓN PAREJA',
];

export interface HouseholdAccountSummary {
  id: string;
  name: string;
  currentBalance: number;
  currencyCode: string;
  accountRole?: string;
}

export interface HouseholdSnapshot {
  householdEmail: string;
  fundAccount: HouseholdAccountSummary | null;
  accounts: HouseholdAccountSummary[];
  categories: string[];
  entries: HouseholdTransactionRecord[];
  currencyCode: string;
  fetchedAt: number;
}

interface HouseholdCredential {
  token: string;
  profileKey: string;
  householdUserId: string;
}

export async function saveHouseholdToken(credential: HouseholdCredential): Promise<void> {
  await SecureStore.setItemAsync(HOUSEHOLD_TOKEN_KEY, JSON.stringify(credential));
}

export async function getHouseholdToken(profileKey: string, householdUserId: string): Promise<string> {
  const stored = await SecureStore.getItemAsync(HOUSEHOLD_TOKEN_KEY);
  // An unscoped legacy PAT must never be sent to the currently selected server.
  if (stored?.startsWith('{') && profileKey && householdUserId) {
    const credential = JSON.parse(stored) as HouseholdCredential;
    if (credential.profileKey === profileKey && credential.householdUserId === householdUserId
      && typeof credential.token === 'string' && credential.token.trim()) {
      return credential.token.trim();
    }
  }
  throw new Error('Vuelve a conectar el Fondo Común en Ajustes para verificar su identidad.');
}

export async function deleteHouseholdToken(): Promise<void> {
  await SecureStore.deleteItemAsync(HOUSEHOLD_TOKEN_KEY);
}

function createClient(backendURL: string, token: string): AxiosInstance {
  return axios.create({
    baseURL: backendURL.trim().replace(/\/+$/, ''),
    timeout: 15000,
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });
}

export async function verifyHouseholdConnection(
  backendURL: string,
  token: string,
  personalUserId: string,
  expectedHouseholdId?: string,
): Promise<{ email: string; userId: string }> {
  if (!backendURL.trim() || !token.trim() || !personalUserId) {
    throw new Error('Verifica primero tu sesión personal de Firefly III.');
  }
  const client = createClient(backendURL, token);
  const { data } = await client.get('/api/v1/about/user');
  const userId = String(data?.data?.id || '').trim();
  if (!userId || (expectedHouseholdId && userId !== expectedHouseholdId)) {
    throw new Error('No se pudo verificar la identidad del Fondo Común.');
  }
  if (userId === personalUserId) {
    throw new Error('El Fondo Común debe usar un usuario de Firefly III distinto al personal.');
  }
  return { email: data?.data?.attributes?.email || '', userId };
}

export async function ensureHouseholdLedger(
  backendURL: string,
  token: string,
  {
    accountName = 'Cuenta del Hogar',
    partnerAName = 'Partner A',
    partnerBName = 'Partner B',
    currencyCode = 'COP',
  }: {
    accountName?: string;
    partnerAName?: string;
    partnerBName?: string;
    currencyCode?: string;
  } = {},
): Promise<{ fundAccountId: string }> {
  const client = createClient(backendURL, token);

  // 1. Ensure main shared asset account
  const { data: assetResp } = await client.get('/api/v1/accounts?type=asset&limit=200');
  const existingAssets = assetResp?.data || [];
  let fundAccount = existingAssets.find(
    (a: { attributes?: { name?: string } }) => a.attributes?.name?.trim().toLowerCase() === accountName.trim().toLowerCase(),
  );

  if (!fundAccount) {
    const { data: created } = await client.post('/api/v1/accounts', {
      name: accountName,
      type: 'asset',
      account_role: 'sharedAsset',
      currency_code: currencyCode,
      include_net_worth: true,
    });
    fundAccount = created?.data;
  }

  // 2. Ensure partner contribution revenue accounts
  const { data: revResp } = await client.get('/api/v1/accounts?type=revenue&limit=200');
  const existingRevNames = new Set(
    (revResp?.data || []).map((a: { attributes?: { name?: string } }) => (a.attributes?.name || '').trim().toLowerCase()),
  );
  const revenueNames = [`Aporte ${partnerAName}`, `Aporte ${partnerBName}`, 'Otros Ingresos Hogar'];
  await Promise.all(
    revenueNames
      .filter((name) => !existingRevNames.has(name.toLowerCase()))
      .map((name) => client.post('/api/v1/accounts', { name, type: 'revenue' }).catch(() => null)),
  );

  // 3. Ensure base household categories
  const { data: catResp } = await client.get('/api/v1/categories?limit=200');
  const existingCats = new Set(
    (catResp?.data || []).map((c: { attributes?: { name?: string } }) => (c.attributes?.name || '').trim().toUpperCase()),
  );
  await Promise.all(
    DEFAULT_HOUSEHOLD_CATEGORIES
      .filter((cat) => !existingCats.has(cat.toUpperCase()))
      .map((cat) => client.post('/api/v1/categories', { name: cat }).catch(() => null)),
  );

  return { fundAccountId: String(fundAccount?.id || '') };
}

export async function fetchHouseholdSnapshot(
  backendURL: string,
  token: string,
  {
    start,
    end,
    accountName = 'Cuenta del Hogar',
    partnerAName = 'Partner A',
    partnerBName = 'Partner B',
  }: {
    start: string;
    end: string;
    accountName?: string;
    partnerAName?: string;
    partnerBName?: string;
  },
): Promise<HouseholdSnapshot> {
  const client = createClient(backendURL, token);

  const [userRes, accRes, catRes, txRes] = await Promise.all([
    client.get('/api/v1/about/user'),
    client.get('/api/v1/accounts?type=asset&limit=100'),
    client.get('/api/v1/categories?limit=100'),
    client.get(`/api/v1/transactions?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&limit=200`),
  ]);

  const householdEmail = userRes.data?.data?.attributes?.email || '';
  const accounts: HouseholdAccountSummary[] = (accRes.data?.data || [])
    .filter((a: { attributes?: { active?: boolean } }) => a.attributes?.active !== false)
    .map((a: {
      id: string;
      attributes: {
        name: string;
        current_balance: string;
        currency_code: string;
        account_role?: string;
      };
    }) => ({
      id: String(a.id),
      name: a.attributes.name,
      currentBalance: parseFloat(a.attributes.current_balance || '0') || 0,
      currencyCode: a.attributes.currency_code || 'COP',
      accountRole: a.attributes.account_role,
    }));

  const fundAccount = accounts.find(
    (a) => a.name.trim().toLowerCase() === accountName.trim().toLowerCase(),
  ) || null;

  const categories: string[] = (catRes.data?.data || [])
    .map((c: { attributes?: { name?: string } }) => c.attributes?.name)
    .filter(Boolean);

  const partnerALower = partnerAName.trim().toLowerCase();
  const partnerBLower = partnerBName.trim().toLowerCase();

  const entries: HouseholdTransactionRecord[] = [];
  const rawTxGroups = txRes.data?.data || [];

  rawTxGroups.forEach((group: {
    id: string;
    attributes?: {
      transactions?: Array<{
        transaction_journal_id?: string;
        type?: string;
        date?: string;
        amount?: string;
        description?: string;
        category_name?: string;
        source_id?: string;
        destination_id?: string;
        source_name?: string;
        destination_name?: string;
        tags?: string[];
      }>;
    };
  }) => {
    const splits = group.attributes?.transactions || [];
    splits.forEach((tx, idx) => {
      // Only the selected household account contributes to this fund's metrics.
      if (!fundAccount) return;
      const assetId = tx.type === 'deposit' ? tx.destination_id : tx.source_id;
      const assetName = tx.type === 'deposit' ? tx.destination_name : tx.source_name;
      if (assetId ? String(assetId) !== fundAccount.id : assetName?.trim() !== fundAccount.name.trim()) return;
      const tags = Array.isArray(tx.tags) ? tx.tags : [];
      const lowerTags = tags.map((t) => t.trim().toLowerCase());

      // Skip technical offset deposit for out-of-pocket expenses so it is not double-counted
      if (lowerTags.some((t) => t.startsWith('out-of-pocket-offset:'))) {
        return;
      }

      const parsed = parseHouseholdTags(tags);
      const amount = parseFloat(tx.amount || '0') || 0;
      if (amount <= 0) return;

      const srcLower = (tx.source_name || '').toLowerCase();
      const descLower = (tx.description || '').toLowerCase();
      const type = (tx.type || '').toLowerCase();

      let { kind, paidBy } = parsed;

      if (!kind) {
        if (type === 'deposit') {
          kind = 'contribution';
          if (srcLower.includes(partnerALower) || descLower.includes(partnerALower)) {
            paidBy = 'partnerA';
          } else if (srcLower.includes(partnerBLower) || descLower.includes(partnerBLower)) {
            paidBy = 'partnerB';
          }
        } else if (type === 'withdrawal') {
          kind = 'fund_expense';
        }
      }

      if (!kind) return;

      entries.push({
        id: `${group.id}-${tx.transaction_journal_id || idx}`,
        date: tx.date || '',
        description: tx.description || '',
        amount,
        categoryName: tx.category_name || undefined,
        sourceName: tx.source_name || undefined,
        destinationName: tx.destination_name || undefined,
        kind,
        paidBy,
        splitMode: parsed.splitMode,
        partnerAPercent: parsed.partnerAPercent,
      });
    });
  });

  return {
    householdEmail,
    fundAccount,
    accounts,
    categories: categories.length > 0 ? categories : DEFAULT_HOUSEHOLD_CATEGORIES,
    entries,
    currencyCode: fundAccount?.currencyCode || 'COP',
    fetchedAt: Date.now(),
  };
}

async function existingReferences(client: AxiosInstance, date: string, ...ids: Array<string | undefined>) {
  return findExistingExternalIds(async (url) => (await client.get(url)).data, date, ids.filter((id): id is string => Boolean(id)));
}

export async function createHouseholdContribution(
  backendURL: string,
  token: string,
  {
    amount,
    description,
    date,
    externalId,
    partnerId,
    partnerName,
    fundAccountId,
    fundAccountName = 'Cuenta del Hogar',
  }: {
    amount: number;
    description: string;
    date: string;
    externalId?: string;
    partnerId: PartnerId;
    partnerName: string;
    fundAccountId?: string;
    fundAccountName?: string;
  },
): Promise<void> {
  const client = createClient(backendURL, token);
  if (externalId && (await existingReferences(client, date, externalId)).has(externalId)) return;
  const tags = buildHouseholdTags({ kind: 'contribution', paidBy: partnerId });

  await client.post('/api/v1/transactions', {
    error_if_duplicate_hash: !!externalId,
    apply_rules: true,
    transactions: [
      {
        type: 'deposit',
        ...(externalId && { external_id: externalId }),
        date,
        amount: amount.toFixed(2),
        description,
        source_name: `Aporte ${partnerName}`,
        ...(fundAccountId ? { destination_id: fundAccountId } : { destination_name: fundAccountName }),
        tags,
      },
    ],
  });
}

export async function createHouseholdFundExpense(
  backendURL: string,
  token: string,
  {
    amount,
    description,
    date,
    externalId,
    destinationName,
    categoryName,
    paidBy,
    fundAccountId,
    fundAccountName = 'Cuenta del Hogar',
  }: {
    amount: number;
    description: string;
    date: string;
    externalId?: string;
    destinationName: string;
    categoryName?: string;
    paidBy?: PartnerId;
    fundAccountId?: string;
    fundAccountName?: string;
  },
): Promise<void> {
  const client = createClient(backendURL, token);
  if (externalId && (await existingReferences(client, date, externalId)).has(externalId)) return;
  const tags = buildHouseholdTags({ kind: 'fund_expense', paidBy });

  await client.post('/api/v1/transactions', {
    error_if_duplicate_hash: !!externalId,
    apply_rules: true,
    transactions: [
      {
        type: 'withdrawal',
        ...(externalId && { external_id: externalId }),
        date,
        amount: amount.toFixed(2),
        description,
        ...(fundAccountId ? { source_id: fundAccountId } : { source_name: fundAccountName }),
        destination_name: destinationName || description,
        ...(categoryName ? { category_name: categoryName } : {}),
        tags,
      },
    ],
  });
}

/**
 * Records an out-of-pocket household expense paid from a partner's personal bank account:
 * 1) Offset deposit (+amount) tagged `out-of-pocket-offset:<partner>` so the real bank balance
 *    of Cuenta del Hogar stays unchanged.
 * 2) Actual household withdrawal (-amount) tagged `out-of-pocket:<partner>` + split metadata
 *    so household budgets reflect the expense and the partner receives contribution credit.
 */
export async function createHouseholdOutOfPocketExpense(
  backendURL: string,
  token: string,
  {
    amount,
    description,
    date,
    externalId,
    destinationName,
    categoryName,
    paidBy,
    partnerName,
    splitMode = 'proportional',
    partnerAPercent,
    fundAccountId,
    fundAccountName = 'Cuenta del Hogar',
  }: {
    amount: number;
    description: string;
    date: string;
    externalId?: string;
    destinationName: string;
    categoryName?: string;
    paidBy: PartnerId;
    partnerName: string;
    splitMode?: ExpenseSplitMode;
    partnerAPercent?: number;
    fundAccountId?: string;
    fundAccountName?: string;
  },
): Promise<void> {
  const client = createClient(backendURL, token);
  const withdrawalTags = buildHouseholdTags({
    kind: 'out_of_pocket',
    paidBy,
    splitMode,
    partnerAPercent,
  });

  const offsetId = externalId ? `${externalId}-offset` : '';
  const existing = await existingReferences(client, date, externalId, offsetId);

  // Step 1: Technical balance-neutral offset deposit
  if (!existing.has(offsetId)) {
    await client.post('/api/v1/transactions', {
      error_if_duplicate_hash: !!externalId,
      apply_rules: false,
      transactions: [
        {
          type: 'deposit',
          ...(offsetId && { external_id: offsetId }),
          date,
          amount: amount.toFixed(2),
          description: `[Adelanto ${partnerName}] ${description}`,
          source_name: `Aporte ${partnerName}`,
          ...(fundAccountId ? { destination_id: fundAccountId } : { destination_name: fundAccountName }),
          tags: ['caudal:hogar', `out-of-pocket-offset:${paidBy}`],
        },
      ],
    });
  }

  // Step 2: Real household expense counted in household budgets & partner effective contributions
  if (externalId && existing.has(externalId)) return;
  await client.post('/api/v1/transactions', {
    error_if_duplicate_hash: !!externalId,
    apply_rules: true,
    transactions: [
      {
        type: 'withdrawal',
        ...(externalId && { external_id: externalId }),
        date,
        amount: amount.toFixed(2),
        description,
        ...(fundAccountId ? { source_id: fundAccountId } : { source_name: fundAccountName }),
        destination_name: destinationName || description,
        ...(categoryName ? { category_name: categoryName } : {}),
        tags: withdrawalTags,
      },
    ],
  });
}

export async function createHouseholdSettlement(
  backendURL: string,
  token: string,
  {
    amount,
    date,
    externalId,
    fromPartner,
    fromPartnerName,
    toPartnerName,
    fundAccountId,
    fundAccountName = 'Cuenta del Hogar',
  }: {
    amount: number;
    date: string;
    externalId?: string;
    fromPartner: PartnerId;
    fromPartnerName: string;
    toPartnerName: string;
    fundAccountId?: string;
    fundAccountName?: string;
  },
): Promise<void> {
  const client = createClient(backendURL, token);
  const tags = buildHouseholdTags({ kind: 'settlement', paidBy: fromPartner });

  // Each side must be recoverable independently if a response went missing.
  const offsetId = externalId ? `${externalId}-offset` : '';
  const existing = await existingReferences(client, date, externalId, offsetId);
  if (!externalId || !existing.has(externalId)) {
    await client.post('/api/v1/transactions', {
      error_if_duplicate_hash: !!externalId,
      apply_rules: false,
      transactions: [
        {
          type: 'deposit',
          ...(externalId && { external_id: externalId }),
          date,
          amount: amount.toFixed(2),
          description: `Compensación pareja: ${fromPartnerName} → ${toPartnerName}`,
          source_name: `Aporte ${fromPartnerName}`,
          ...(fundAccountId ? { destination_id: fundAccountId } : { destination_name: fundAccountName }),
          category_name: 'COMPENSACIÓN PAREJA',
          tags,
        },
      ],
    });
  }

  if (existing.has(offsetId)) return;
  await client.post('/api/v1/transactions', {
    error_if_duplicate_hash: !!externalId,
    apply_rules: false,
    transactions: [
      {
        type: 'withdrawal',
        ...(offsetId && { external_id: offsetId }),
        date,
        amount: amount.toFixed(2),
        description: `[Ajuste saldo] Compensación ${fromPartnerName} → ${toPartnerName}`,
        ...(fundAccountId ? { source_id: fundAccountId } : { source_name: fundAccountName }),
        destination_name: `Compensación ${toPartnerName}`,
        tags: ['caudal:hogar', `out-of-pocket-offset:${fromPartner}`],
      },
    ],
  });
}
