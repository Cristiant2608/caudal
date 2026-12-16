import { AccountType } from '../models/accounts';
import { BillType } from '../models/bills';
import { calculateCreditCardDebt } from './sure-metrics';

export const REMINDER_ID_PREFIX = 'caudal:reminder:';
export const REMINDER_SOURCE = 'caudal-local-reminder';
export const MAX_LOCAL_REMINDERS = 20;
export const DEFAULT_REMINDER_LEAD_DAYS = 2;

export type ReminderKind = 'bill' | 'credit_card' | 'monthly_closure';

export type LocalReminderItem = {
  id: string;
  kind: ReminderKind;
  title: string;
  body: string;
  triggerAt: Date;
};

export type ReminderBillInput = {
  id: string;
  name: string;
  active: boolean;
  nextExpectedMatch?: string | null;
};

export type ReminderCreditCardInput = {
  id: string;
  name: string;
  monthlyPaymentDate?: string | null;
  usedDebt: number;
  active?: boolean;
};

export type BuildReminderPlanInput = {
  bills?: ReminderBillInput[];
  creditCards?: ReminderCreditCardInput[];
  now?: Date;
  leadDays?: number;
};

export type SyncLocalRemindersResult = {
  scheduled: number;
  supported: boolean;
};

type ExpoNotificationsModule = typeof import('expo-notifications');

const ISO_DATE_PREFIX_REGEX = /^(\d{4})-(\d{2})-(\d{2})/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function clampDayToMonth(year: number, monthIndex: number, day: number): number {
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0).getDate();
  return Math.max(1, Math.min(day, lastDayOfMonth));
}

function parseCalendarDate(raw: string | null | undefined): { year: number; monthIndex: number; day: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = ISO_DATE_PREFIX_REGEX.exec(trimmed);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const candidate = new Date(year, month - 1, day);
    if (
      candidate.getFullYear() !== year
      || candidate.getMonth() !== month - 1
      || candidate.getDate() !== day
    ) {
      return null;
    }
    return { year, monthIndex: month - 1, day };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    year: parsed.getFullYear(),
    monthIndex: parsed.getMonth(),
    day: parsed.getDate(),
  };
}

function parsePaymentDayOfMonth(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d{1,2}$/.test(trimmed)) {
    const numericDay = parseInt(trimmed, 10);
    return numericDay >= 1 && numericDay <= 31 ? numericDay : null;
  }

  const calendarDate = parseCalendarDate(trimmed);
  return calendarDate ? calendarDate.day : null;
}

function buildLocalTriggerDate(
  year: number,
  monthIndex: number,
  day: number,
  leadDays: number,
  hour: number,
  minute: number,
): Date {
  return new Date(year, monthIndex, day - leadDays, hour, minute, 0, 0);
}

function resolveNextCreditCardTrigger(
  paymentDay: number,
  now: Date,
  leadDays: number,
): Date | null {
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();

  for (let offset = 0; offset <= 2; offset += 1) {
    const targetMonthDate = new Date(baseYear, baseMonth + offset, 1);
    const year = targetMonthDate.getFullYear();
    const monthIndex = targetMonthDate.getMonth();
    const clampedDay = clampDayToMonth(year, monthIndex, paymentDay);
    const triggerAt = buildLocalTriggerDate(year, monthIndex, clampedDay, leadDays, 9, 30);
    if (triggerAt.getTime() > now.getTime()) {
      return triggerAt;
    }
  }

  return null;
}

function formatBillReminderBody(leadDays: number): string {
  if (leadDays <= 0) {
    return 'Vence hoy. Revisa tu saldo en Caudal.';
  }
  if (leadDays === 1) {
    return 'Vence en 1 día. Revisa tu saldo en Caudal.';
  }
  return `Vence en ${leadDays} días. Revisa tu saldo en Caudal.`;
}

function sanitizeLabel(raw: string | null | undefined, fallback: string): string {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

/**
 * Pure, deterministic planner for privacy-safe local iOS reminders.
 * Never includes monetary amounts, balances, or currency values in notification text.
 */
export function buildReminderPlan({
  bills = [],
  creditCards = [],
  now = new Date(),
  leadDays = DEFAULT_REMINDER_LEAD_DAYS,
}: BuildReminderPlanInput): LocalReminderItem[] {
  if (Number.isNaN(now.getTime())) {
    return [];
  }

  const safeLeadDays = Number.isFinite(leadDays) && leadDays >= 0 ? Math.floor(leadDays) : DEFAULT_REMINDER_LEAD_DAYS;
  const nowMs = now.getTime();
  const byId = new Map<string, LocalReminderItem>();

  bills.forEach((bill) => {
    if (!bill || !bill.active || !bill.id) return;
    const dueDate = parseCalendarDate(bill.nextExpectedMatch);
    if (!dueDate) return;

    const triggerAt = buildLocalTriggerDate(
      dueDate.year,
      dueDate.monthIndex,
      dueDate.day,
      safeLeadDays,
      9,
      30,
    );
    if (triggerAt.getTime() <= nowMs) return;

    const id = `${REMINDER_ID_PREFIX}bill:${String(bill.id).trim()}`;
    if (byId.has(id)) return;

    byId.set(id, {
      id,
      kind: 'bill',
      title: `Factura próxima: ${sanitizeLabel(bill.name, 'Factura')}`,
      body: formatBillReminderBody(safeLeadDays),
      triggerAt,
    });
  });

  creditCards.forEach((card) => {
    if (!card || card.active === false || !card.id) return;
    if (!Number.isFinite(card.usedDebt) || card.usedDebt <= 0) return;

    const paymentDay = parsePaymentDayOfMonth(card.monthlyPaymentDate);
    if (!paymentDay) return;

    const triggerAt = resolveNextCreditCardTrigger(paymentDay, now, safeLeadDays);
    if (!triggerAt || triggerAt.getTime() <= nowMs) return;

    const id = `${REMINDER_ID_PREFIX}card:${String(card.id).trim()}`;
    if (byId.has(id)) return;

    byId.set(id, {
      id,
      kind: 'credit_card',
      title: `Pago de tarjeta próximo: ${sanitizeLabel(card.name, 'Tarjeta')}`,
      body: 'Recuerda programar el pago antes de la fecha límite.',
      triggerAt,
    });
  });

  const nextMonthFirst = new Date(now.getFullYear(), now.getMonth() + 1, 1, 10, 0, 0, 0);
  if (nextMonthFirst.getTime() > nowMs) {
    const closureKey = `${nextMonthFirst.getFullYear()}-${pad2(nextMonthFirst.getMonth() + 1)}`;
    const closureId = `${REMINDER_ID_PREFIX}closure:${closureKey}`;
    if (!byId.has(closureId)) {
      byId.set(closureId, {
        id: closureId,
        kind: 'monthly_closure',
        title: 'Cierre mensual listo',
        body: 'Revisa y congela tu resumen del mes en Caudal.',
        triggerAt: nextMonthFirst,
      });
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => {
      const diff = a.triggerAt.getTime() - b.triggerAt.getTime();
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    })
    .slice(0, MAX_LOCAL_REMINDERS);
}

export function extractReminderBills(bills: BillType[] = []): ReminderBillInput[] {
  return bills.map((bill) => ({
    id: bill.id,
    name: bill.attributes?.name || '',
    active: Boolean(bill.attributes?.active),
    nextExpectedMatch: bill.attributes?.nextExpectedMatch ?? null,
  }));
}

export function extractReminderCreditCards(accounts: AccountType[] = []): ReminderCreditCardInput[] {
  return accounts
    .filter((account) => {
      const role = account.attributes?.accountRole;
      return Boolean(account.attributes?.active)
        && (role === 'ccAsset' || role === 'creditCard')
        && Boolean(account.attributes?.monthlyPaymentDate);
    })
    .map((account) => {
      const role = account.attributes?.accountRole;
      const currentBalance = parseFloat(account.attributes?.currentBalance || '0');
      const virtualBalance = parseFloat(account.attributes?.virtualBalance || '0');
      const usedDebt = role === 'ccAsset'
        ? calculateCreditCardDebt(currentBalance, virtualBalance)
        : Math.abs(Math.min(0, Number.isFinite(currentBalance) ? currentBalance : 0));

      return {
        id: account.id,
        name: account.attributes?.name || '',
        active: Boolean(account.attributes?.active),
        monthlyPaymentDate: account.attributes?.monthlyPaymentDate || null,
        usedDebt,
      };
    });
}

function isValidNotificationsModule(mod: unknown): mod is ExpoNotificationsModule {
  if (!mod || typeof mod !== 'object') return false;
  const candidate = mod as Partial<ExpoNotificationsModule>;
  return (
    typeof candidate.getPermissionsAsync === 'function'
    && typeof candidate.requestPermissionsAsync === 'function'
    && typeof candidate.scheduleNotificationAsync === 'function'
    && typeof candidate.getAllScheduledNotificationsAsync === 'function'
    && typeof candidate.cancelScheduledNotificationAsync === 'function'
  );
}

async function loadNotificationsModule(): Promise<ExpoNotificationsModule | null> {
  try {
    const mod = await import('expo-notifications');
    if (isValidNotificationsModule(mod)) {
      return mod;
    }
  } catch {
    // Fallback for CommonJS / Jest environments without --experimental-vm-modules.
  }

  try {
    // eslint-disable-next-line global-require
    const mod = require('expo-notifications');
    return isValidNotificationsModule(mod) ? mod : null;
  } catch {
    return null;
  }
}

function isManagedReminderNotification(item: {
  identifier?: string;
  content?: { data?: Record<string, unknown> | null };
}): boolean {
  if (typeof item.identifier === 'string' && item.identifier.startsWith(REMINDER_ID_PREFIX)) {
    return true;
  }
  return item.content?.data?.source === REMINDER_SOURCE;
}

export async function requestReminderPermissions(): Promise<boolean> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return false;

  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return requested.status === 'granted';
  } catch {
    return false;
  }
}

export async function cancelAllLocalReminders(): Promise<boolean> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return false;

  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const managed = scheduled.filter(isManagedReminderNotification);
    await Promise.all(
      managed.map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier)),
    );
    return true;
  } catch {
    return false;
  }
}

export async function syncLocalReminders(
  plan: LocalReminderItem[],
): Promise<SyncLocalRemindersResult> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) {
    return { scheduled: 0, supported: false };
  }

  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const managed = existing.filter(isManagedReminderNotification);
    await Promise.all(
      managed.map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier)),
    );

    const nowMs = Date.now();
    const upcoming = plan
      .filter((item) => item.triggerAt instanceof Date && item.triggerAt.getTime() > nowMs)
      .slice(0, MAX_LOCAL_REMINDERS);

    const results = await Promise.all(
      upcoming.map(async (item) => {
        try {
          await Notifications.scheduleNotificationAsync({
            identifier: item.id,
            content: {
              title: item.title,
              body: item.body,
              sound: true,
              data: {
                source: REMINDER_SOURCE,
                kind: item.kind,
                id: item.id,
              },
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: item.triggerAt,
            },
          });
          return true;
        } catch {
          return false;
        }
      }),
    );

    return {
      scheduled: results.filter(Boolean).length,
      supported: true,
    };
  } catch {
    return { scheduled: 0, supported: false };
  }
}
