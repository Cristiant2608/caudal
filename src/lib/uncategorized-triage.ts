import { TransactionSplitType, TransactionType } from '../models/transactions';
import { cleanMerchantName } from './merchant-cleaner';
import { normalizeTransactionAmount } from './transaction-payload';

export type UncategorizedTriageType = 'withdrawal' | 'deposit';

export interface UncategorizedTriageItem {
  id: string;
  description: string;
  cleanMerchant: string;
  amount: string;
  currencyCode: string;
  currencySymbol: string;
  date: string;
  sourceName: string;
  destinationName: string;
  type: UncategorizedTriageType;
  rawSplits: TransactionSplitType[];
}

/* eslint-disable camelcase */
export interface FireflyCategoryUpdateSplit {
  type: string;
  date: string | Date;
  amount: string;
  description: string;
  order?: number;
  currency_code?: string;
  source_id: number;
  source_name: string;
  destination_id: number;
  destination_name: string;
  category_name: string;
  category_id?: string;
  budget_id: string;
  budget_name: string;
  bill_id?: string;
  bill_name?: string;
  tags: string[];
  notes: string;
  foreign_amount: string | null;
  foreign_currency_id: string;
  foreign_currency_code?: string;
}

export interface FireflyCategoryUpdatePayload {
  transactions: FireflyCategoryUpdateSplit[];
  apply_rules: boolean;
  fire_webhooks: boolean;
}

export interface FireflyAutoCategoryRulePayload {
  title: string;
  rule_group_id: string;
  trigger: 'store-journal';
  active: boolean;
  strict: boolean;
  stop_processing: boolean;
  triggers: Array<{
    type: 'description_contains';
    value: string;
    active: boolean;
  }>;
  actions: Array<{
    type: 'set_category';
    value: string;
    active: boolean;
  }>;
}
/* eslint-enable camelcase */

const isTriageableType = (type?: string): type is UncategorizedTriageType => (
  type === 'withdrawal' || type === 'deposit'
);

const normalizeSplitDate = (date?: string | Date): string => {
  if (!date) return '';
  if (date instanceof Date) {
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }
  return String(date);
};

/**
 * Extracts withdrawal and deposit transactions whose primary split has
 * an empty or whitespace-only categoryName into normalized triage items.
 */
export function extractUncategorizedTransactions(
  transactions: TransactionType[] | null | undefined,
): UncategorizedTriageItem[] {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    return [];
  }

  const items: UncategorizedTriageItem[] = [];

  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    const splits = tx?.attributes?.transactions;
    const primarySplit = Array.isArray(splits) ? splits[0] : undefined;

    if (tx?.id && primarySplit && isTriageableType(primarySplit.type)) {
      const categoryName = typeof primarySplit.categoryName === 'string'
        ? primarySplit.categoryName.trim()
        : '';

      if (!categoryName) {
        const rawDescription = String(primarySplit.description || '').trim();
        const cleaned = cleanMerchantName(rawDescription) || rawDescription;

        items.push({
          id: String(tx.id),
          description: rawDescription,
          cleanMerchant: cleaned,
          amount: String(primarySplit.amount || '0'),
          currencyCode: String(primarySplit.currencyCode || ''),
          currencySymbol: String(primarySplit.currencySymbol || ''),
          date: normalizeSplitDate(primarySplit.date),
          sourceName: String(primarySplit.sourceName || ''),
          destinationName: String(primarySplit.destinationName || ''),
          type: primarySplit.type,
          rawSplits: splits,
        });
      }
    }
  }

  return items;
}

/**
 * Builds the PUT /api/v1/transactions/{id} payload preserving every split
 * and its fields while updating category_name (and category_id if provided).
 */
export function buildCategoryUpdatePayload(
  rawSplits: TransactionSplitType[],
  categoryName: string,
  categoryId?: string,
): FireflyCategoryUpdatePayload {
  const trimmedCategoryName = String(categoryName || '').trim();
  const trimmedCategoryId = typeof categoryId === 'string' ? categoryId.trim() : '';

  return {
    transactions: (rawSplits || []).map((split) => {
      const normalizedAmount = normalizeTransactionAmount(split.amount);
      const normalizedForeignAmount = normalizeTransactionAmount(split.foreignAmount);

      return {
        ...(split.order !== undefined ? { order: split.order } : {}),
        type: split.type,
        date: split.date instanceof Date ? split.date.toISOString() : split.date,
        amount: normalizedAmount || '0',
        description: split.description,
        ...(split.currencyCode ? { currency_code: split.currencyCode } : {}),
        source_id: split.sourceId,
        source_name: split.sourceName,
        destination_id: split.destinationId,
        destination_name: split.destinationName,
        category_name: trimmedCategoryName,
        ...(trimmedCategoryId ? { category_id: trimmedCategoryId } : {}),
        budget_id: split.budgetId,
        budget_name: split.budgetName,
        ...(split.billId !== undefined ? { bill_id: split.billId } : {}),
        ...(split.billName !== undefined ? { bill_name: split.billName } : {}),
        tags: Array.isArray(split.tags) ? [...split.tags] : [],
        notes: split.notes,
        foreign_amount: normalizedForeignAmount || null,
        foreign_currency_id: split.foreignCurrencyId,
        ...(split.foreignCurrencyCode !== undefined
          ? { foreign_currency_code: split.foreignCurrencyCode }
          : {}),
      };
    }),
    apply_rules: false,
    fire_webhooks: true,
  };
}

/**
 * Builds a Firefly III POST /api/v1/rules payload that automatically assigns
 * a category whenever a stored transaction's description contains the merchant trigger.
 */
export function buildAutoCategoryRulePayload(
  merchantTrigger: string,
  categoryName: string,
  ruleGroupId: string | number,
): FireflyAutoCategoryRulePayload {
  const cleanTrigger = String(merchantTrigger || '').trim();
  const cleanCategory = String(categoryName || '').trim();
  const cleanGroupId = String(ruleGroupId ?? '').trim() || '1';

  return {
    title: `Auto: ${cleanTrigger.slice(0, 40)} -> ${cleanCategory}`,
    rule_group_id: cleanGroupId,
    trigger: 'store-journal',
    active: true,
    strict: false,
    stop_processing: false,
    triggers: [
      {
        type: 'description_contains',
        value: cleanTrigger,
        active: true,
      },
    ],
    actions: [
      {
        type: 'set_category',
        value: cleanCategory,
        active: true,
      },
    ],
  };
}
