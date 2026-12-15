import { TransactionSplitType, TransactionType } from '../models/transactions';

export function applyPredictedTransaction(
  current: TransactionSplitType,
  previousTransaction?: TransactionType | null,
): TransactionSplitType {
  const previousSplit = previousTransaction?.attributes?.transactions?.[0];
  if (!previousSplit) {
    return current;
  }

  const updated: TransactionSplitType = {
    ...current,
    sourceId: previousSplit.sourceId !== undefined && previousSplit.sourceId !== null
      ? Number(previousSplit.sourceId)
      : current.sourceId,
    sourceName: previousSplit.sourceName || current.sourceName,
    currencyCode: previousSplit.currencyCode || current.currencyCode,
    currencySymbol: previousSplit.currencySymbol || current.currencySymbol,
    ...(previousSplit.currencyDecimalPlaces !== undefined && {
      currencyDecimalPlaces: previousSplit.currencyDecimalPlaces,
    }),
    destinationId: previousSplit.destinationId !== undefined && previousSplit.destinationId !== null
      ? Number(previousSplit.destinationId)
      : current.destinationId,
    destinationName: previousSplit.destinationName || current.destinationName,
    categoryId: previousSplit.categoryId ? String(previousSplit.categoryId) : current.categoryId,
    categoryName: previousSplit.categoryName || current.categoryName,
  };

  if (previousSplit.budgetId) {
    updated.budgetId = String(previousSplit.budgetId);
    updated.budgetName = previousSplit.budgetName || current.budgetName;
  }

  if (previousSplit.billId) {
    updated.billId = String(previousSplit.billId);
    updated.billName = previousSplit.billName || current.billName;
  }

  return updated;
}

export default applyPredictedTransaction;
