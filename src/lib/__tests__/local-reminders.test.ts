import {
  buildReminderPlan,
  extractReminderBills,
  extractReminderCreditCards,
  MAX_LOCAL_REMINDERS,
  REMINDER_ID_PREFIX,
  REMINDER_SOURCE,
} from '../local-reminders';
import { AccountType } from '../../models/accounts';
import { BillType } from '../../models/bills';

describe('buildReminderPlan', () => {
  const fixedNow = new Date(2026, 3, 10, 8, 0, 0, 0); // 2026-04-10 08:00 local

  it('schedules recurring bill reminders leadDays before due date at 09:30 local time', () => {
    const plan = buildReminderPlan({
      now: fixedNow,
      bills: [
        {
          id: 'bill-internet',
          name: 'Internet Fibra',
          active: true,
          nextExpectedMatch: '2026-04-15',
        },
      ],
    });

    const billReminder = plan.find((item) => item.kind === 'bill');
    expect(billReminder).toBeDefined();
    expect(billReminder?.id).toBe(`${REMINDER_ID_PREFIX}bill:bill-internet`);
    expect(billReminder?.title).toBe('Factura próxima: Internet Fibra');
    expect(billReminder?.body).toBe('Vence en 2 días. Revisa tu saldo en Caudal.');
    expect(billReminder?.triggerAt.getFullYear()).toBe(2026);
    expect(billReminder?.triggerAt.getMonth()).toBe(3); // April
    expect(billReminder?.triggerAt.getDate()).toBe(13); // 15 - 2
    expect(billReminder?.triggerAt.getHours()).toBe(9);
    expect(billReminder?.triggerAt.getMinutes()).toBe(30);
  });

  it('supports custom leadDays for recurring bills', () => {
    const plan = buildReminderPlan({
      now: fixedNow,
      leadDays: 3,
      bills: [
        {
          id: 'bill-rent',
          name: 'Arriendo',
          active: true,
          nextExpectedMatch: '2026-04-20T00:00:00+00:00',
        },
      ],
    });

    const billReminder = plan.find((item) => item.kind === 'bill');
    expect(billReminder?.triggerAt.getDate()).toBe(17);
    expect(billReminder?.body).toBe('Vence en 3 días. Revisa tu saldo en Caudal.');
  });

  it('skips inactive bills, past triggers, and invalid dates', () => {
    const plan = buildReminderPlan({
      now: fixedNow,
      bills: [
        {
          id: 'inactive',
          name: 'Gimnasio',
          active: false,
          nextExpectedMatch: '2026-04-25',
        },
        {
          id: 'past-due',
          name: 'Agua',
          active: true,
          nextExpectedMatch: '2026-04-08',
        },
        {
          id: 'past-trigger',
          name: 'Luz',
          active: true,
          nextExpectedMatch: '2026-04-11', // 2 days before is Apr 9 (< Apr 10)
        },
        {
          id: 'invalid-date',
          name: 'Gas',
          active: true,
          nextExpectedMatch: '2026-02-31',
        },
        {
          id: 'missing-date',
          name: 'Streaming',
          active: true,
          nextExpectedMatch: null,
        },
      ],
    });

    expect(plan.filter((item) => item.kind === 'bill')).toHaveLength(0);
  });

  it('schedules credit card payment reminders for cards with debt and skips zero-debt cards', () => {
    const plan = buildReminderPlan({
      now: fixedNow, // 2026-04-10 08:00
      creditCards: [
        {
          id: 'cc-visa',
          name: 'Visa Signature',
          monthlyPaymentDate: '2024-01-20',
          usedDebt: 450000,
        },
        {
          id: 'cc-amex-rollover',
          name: 'Amex Gold',
          monthlyPaymentDate: '2024-01-05', // Apr 5 - 2 = Apr 3 (past) -> May 3
          usedDebt: 120000,
        },
        {
          id: 'cc-paid',
          name: 'Mastercard Cero',
          monthlyPaymentDate: '2024-01-22',
          usedDebt: 0,
        },
        {
          id: 'cc-no-date',
          name: 'Sin Fecha',
          monthlyPaymentDate: '',
          usedDebt: 90000,
        },
      ],
    });

    const cardReminders = plan.filter((item) => item.kind === 'credit_card');
    expect(cardReminders).toHaveLength(2);

    const visa = cardReminders.find((item) => item.id.endsWith('cc-visa'));
    expect(visa?.title).toBe('Pago de tarjeta próximo: Visa Signature');
    expect(visa?.body).toBe('Recuerda programar el pago antes de la fecha límite.');
    expect(visa?.triggerAt.getFullYear()).toBe(2026);
    expect(visa?.triggerAt.getMonth()).toBe(3); // April
    expect(visa?.triggerAt.getDate()).toBe(18); // 20 - 2
    expect(visa?.triggerAt.getHours()).toBe(9);
    expect(visa?.triggerAt.getMinutes()).toBe(30);

    const amex = cardReminders.find((item) => item.id.endsWith('cc-amex-rollover'));
    expect(amex?.triggerAt.getFullYear()).toBe(2026);
    expect(amex?.triggerAt.getMonth()).toBe(4); // May
    expect(amex?.triggerAt.getDate()).toBe(3); // 5 - 2
  });

  it('clamps end-of-month credit card payment day cleanly for shorter months', () => {
    const plan = buildReminderPlan({
      now: new Date(2026, 3, 10, 8, 0, 0, 0), // April has 30 days
      creditCards: [
        {
          id: 'cc-eom',
          name: 'Tarjeta 31',
          monthlyPaymentDate: '2025-01-31',
          usedDebt: 50000,
        },
      ],
    });

    const card = plan.find((item) => item.kind === 'credit_card');
    expect(card?.triggerAt.getMonth()).toBe(3); // April
    expect(card?.triggerAt.getDate()).toBe(28); // April 30 - 2
  });

  it('always schedules the monthly closure reminder on the 1st of next month at 10:00 local time', () => {
    const decemberNow = new Date(2026, 11, 15, 14, 0, 0, 0); // Dec 15, 2026
    const plan = buildReminderPlan({ now: decemberNow });

    const closure = plan.find((item) => item.kind === 'monthly_closure');
    expect(closure).toBeDefined();
    expect(closure?.id).toBe(`${REMINDER_ID_PREFIX}closure:2027-01`);
    expect(closure?.title).toBe('Cierre mensual listo');
    expect(closure?.body).toBe('Revisa y congela tu resumen del mes en Caudal.');
    expect(closure?.triggerAt.getFullYear()).toBe(2027);
    expect(closure?.triggerAt.getMonth()).toBe(0); // January
    expect(closure?.triggerAt.getDate()).toBe(1);
    expect(closure?.triggerAt.getHours()).toBe(10);
    expect(closure?.triggerAt.getMinutes()).toBe(0);
  });

  it('never leaks exact monetary amounts or balances into notification text', () => {
    const rawBills = [
      {
        id: 'b-1',
        type: 'bills',
        attributes: {
          name: 'Administración',
          active: true,
          amountMin: '1850000',
          amountMax: '1950000',
          currencyId: '1',
          currencyCode: 'COP',
          currencySymbol: '$',
          nextExpectedMatch: '2026-04-18',
          payDates: [],
          paidDates: [],
          currentPaidAmount: '0',
        },
      },
    ] as BillType[];

    const rawAccounts = [
      {
        id: 'acc-cc',
        type: 'accounts',
        display: true,
        links: { 0: { rel: 'self', uri: '' }, self: '' },
        attributes: {
          name: 'Nu Crédito',
          active: true,
          accountRole: 'ccAsset',
          currentBalance: '2450000',
          virtualBalance: '5000000',
          monthlyPaymentDate: '2025-01-25',
          currencyCode: 'COP',
        },
      },
    ] as unknown as AccountType[];

    const plan = buildReminderPlan({
      now: fixedNow,
      bills: extractReminderBills(rawBills),
      creditCards: extractReminderCreditCards(rawAccounts),
    });

    expect(plan).toHaveLength(3);
    plan.forEach((item) => {
      const combined = `${item.title} ${item.body}`;
      expect(combined).not.toContain('1850000');
      expect(combined).not.toContain('1950000');
      expect(combined).not.toContain('2450000');
      expect(combined).not.toContain('2550000');
      expect(combined).not.toContain('5000000');
      expect(combined).not.toContain('$');
      expect(combined).not.toContain('COP');
    });
  });

  it('deduplicates reminders by stable id', () => {
    const plan = buildReminderPlan({
      now: fixedNow,
      bills: [
        {
          id: 'dup-bill',
          name: 'Celular',
          active: true,
          nextExpectedMatch: '2026-04-18',
        },
        {
          id: 'dup-bill',
          name: 'Celular',
          active: true,
          nextExpectedMatch: '2026-04-18',
        },
      ],
      creditCards: [
        {
          id: 'dup-cc',
          name: 'Visa',
          monthlyPaymentDate: '2025-01-20',
          usedDebt: 100000,
        },
        {
          id: 'dup-cc',
          name: 'Visa',
          monthlyPaymentDate: '2025-01-20',
          usedDebt: 100000,
        },
      ],
    });

    expect(plan.filter((item) => item.kind === 'bill')).toHaveLength(1);
    expect(plan.filter((item) => item.kind === 'credit_card')).toHaveLength(1);
    expect(plan).toHaveLength(3); // 1 bill + 1 card + 1 monthly closure
  });

  it('caps scheduled reminders at 20 sorted chronologically', () => {
    const bills = Array.from({ length: 25 }, (_, index) => ({
      id: `bill-${index + 1}`,
      name: `Factura ${index + 1}`,
      active: true,
      nextExpectedMatch: `2026-05-${String((index % 28) + 1).padStart(2, '0')}`,
    }));

    const plan = buildReminderPlan({
      now: fixedNow,
      bills,
    });

    expect(plan).toHaveLength(MAX_LOCAL_REMINDERS);
    expect(MAX_LOCAL_REMINDERS).toBe(20);
    for (let i = 1; i < plan.length; i += 1) {
      expect(plan[i].triggerAt.getTime()).toBeGreaterThanOrEqual(plan[i - 1].triggerAt.getTime());
    }
  });
});

describe('runtime notification wrappers', () => {
  afterEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it('cancels only Caudal-managed notifications and schedules upcoming items', async () => {
    jest.resetModules();
    const getAllScheduledNotificationsAsync = jest.fn().mockResolvedValue([
      { identifier: `${REMINDER_ID_PREFIX}bill:old`, content: { data: { source: REMINDER_SOURCE } } },
      { identifier: 'external-notification', content: { data: { source: 'other-app' } } },
    ]);
    const cancelScheduledNotificationAsync = jest.fn().mockResolvedValue(undefined);
    const scheduleNotificationAsync = jest.fn().mockResolvedValue('scheduled-id');
    const getPermissionsAsync = jest.fn().mockResolvedValue({ status: 'undetermined' });
    const requestPermissionsAsync = jest.fn().mockResolvedValue({ status: 'granted' });

    jest.doMock('expo-notifications', () => ({
      __esModule: true,
      SchedulableTriggerInputTypes: { DATE: 'date' },
      getAllScheduledNotificationsAsync,
      cancelScheduledNotificationAsync,
      scheduleNotificationAsync,
      getPermissionsAsync,
      requestPermissionsAsync,
    }));

    // eslint-disable-next-line global-require
    const reminders = require('../local-reminders');

    const granted = await reminders.requestReminderPermissions();
    expect(granted).toBe(true);
    expect(requestPermissionsAsync).toHaveBeenCalledTimes(1);

    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const result = await reminders.syncLocalReminders([
      {
        id: `${REMINDER_ID_PREFIX}bill:1`,
        kind: 'bill',
        title: 'Factura próxima: Internet',
        body: 'Vence en 2 días. Revisa tu saldo en Caudal.',
        triggerAt: futureDate,
      },
    ]);

    expect(result).toEqual({ scheduled: 1, supported: true });
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith(`${REMINDER_ID_PREFIX}bill:old`);
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    const cancelled = await reminders.cancelAllLocalReminders();
    expect(cancelled).toBe(true);
  });

  it('degrades gracefully when expo-notifications throws', async () => {
    jest.resetModules();
    jest.doMock('expo-notifications', () => {
      throw new Error('Native module unavailable');
    });

    // eslint-disable-next-line global-require
    const reminders = require('../local-reminders');

    await expect(reminders.requestReminderPermissions()).resolves.toBe(false);
    await expect(reminders.cancelAllLocalReminders()).resolves.toBe(false);
    await expect(reminders.syncLocalReminders([])).resolves.toEqual({ scheduled: 0, supported: false });
  });
});
