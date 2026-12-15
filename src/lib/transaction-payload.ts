import { TransactionSplitType } from '../models/transactions';
import { evaluateMathExpression, isMathExpression } from './math-expression';

/**
 * Normaliza montos ingresados por el usuario (expresiones matemáticas,
 * separadores de miles es-CO/en-US y símbolos de moneda) al formato decimal
 * estándar con punto que espera Firefly III.
 */
export function normalizeTransactionAmount(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw)
    .replace(/[$€£¥]/g, '')
    .replace(/\b(?:COP|USD|EUR)\b/gi, '')
    .trim();

  if (!cleaned) return '';

  if (isMathExpression(cleaned)) {
    const evaluated = evaluateMathExpression(cleaned);
    return evaluated.replace(',', '.');
  }

  const compact = cleaned.replace(/\s+/g, '');

  // Ambos separadores: el último es decimal (ej. 1.250.000,50 o 1,250,000.50)
  if (compact.includes('.') && compact.includes(',')) {
    if (compact.lastIndexOf(',') > compact.lastIndexOf('.')) {
      return compact.replace(/\./g, '').replace(',', '.');
    }
    return compact.replace(/,/g, '');
  }

  // Solo puntos: si hay 2+ grupos de miles (ej. 1.250.000), quitar puntos;
  // un solo punto (ej. 3.125 o 15.50) se conserva como separador decimal.
  if (compact.includes('.')) {
    if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(compact)) {
      return compact.replace(/\./g, '');
    }
    return compact;
  }

  // Solo comas: si hay 2+ grupos de miles (ej. 1,250,000), quitar comas; si no, coma decimal
  if (compact.includes(',')) {
    if (/^\d{1,3}(?:,\d{3}){2,}$/.test(compact)) {
      return compact.replace(/,/g, '');
    }
    return compact.replace(',', '.');
  }

  return compact;
}

export default function transactionPayload(transactions: TransactionSplitType[], title?: string, externalId?: string) {
  return {
    group_title: title || '',
    transactions: transactions.map((transaction, index) => {
      const normalizedAmount = normalizeTransactionAmount(transaction.amount);
      const normalizedForeignAmount = normalizeTransactionAmount(transaction.foreignAmount);
      return {
        tags: transaction.tags,
        notes: transaction.notes,
        foreign_amount: normalizedForeignAmount || null,
        foreign_currency_id: transaction.foreignCurrencyId,
        description: transaction.description,
        date: transaction.date,
        source_name: transaction.sourceName,
        source_id: transaction.sourceId,
        destination_name: transaction.destinationName,
        destination_id: transaction.destinationId,
        category_id: transaction.categoryName === '' ? undefined : transaction.categoryId,
        category_name: transaction.categoryName,
        budget_id: transaction.budgetId,
        budget_name: transaction.budgetName,
        type: transaction.type,
        amount: normalizedAmount || '0',
        bill_id: transaction.billId,
        bill_name: transaction.billName,
        ...(externalId && { external_id: transactions.length === 1 ? externalId : `${externalId}_${index}` }),
      };
    }),
    error_if_duplicate_hash: !!externalId,
    apply_rules: true,
    fire_webhooks: true,
  };
}
