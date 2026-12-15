import { createModel } from '@rematch/core';
import moment from 'moment';
import { maxBy, minBy } from 'lodash';
import semver from 'semver';
import colors from '../constants/colors';
import { RootModel } from './index';
import { generateRangeTitle } from '../lib/common';
import { AccountType } from './accounts';
import {
  buildAggregatedNetWorthHistory,
  buildSparklineSummary,
  SparklineSummary,
} from '../lib/whisper-analytics';
import { adjustNetWorthEvolutionSeries } from '../lib/sure-metrics';
import { normalizeCurrencyCode } from '../lib/movement-totals';

export type HomeDisplayType = {
  title: string;
  valueParsed: string;
  monetaryValue: string;
  currencyCode: string;
};

export type AssetAccountType = {
  title: string;
  label: string;
  currencyCode: string;
  currencySymbol: string;
  valueParsed: string;
  color: string;
  colorScheme: string;
  entries: { x: number; y: number }[];
  maxY: number;
  minY: number;
};

export type BalanceType = {
  label: 'earned' | 'spent';
  currencyCode: string;
  entries: { [timestamp: string]: string }[];
};

export type NetWorthEvolutionType = SparklineSummary & {
  period: '12m' | '30d';
};

export type FireflyStateType = {
  rangeDetails: RangeDetailsType;
  netWorth: HomeDisplayType[];
  spent: HomeDisplayType[];
  earned: HomeDisplayType[];
  balance: HomeDisplayType[];
  accounts: AssetAccountType[];
  bills: { paid: HomeDisplayType | null; unpaid: HomeDisplayType | null };
  earnedChart: { x: number; y: number }[];
  spentChart: { x: number; y: number }[];
  netWorthEvolution: NetWorthEvolutionType;
  accountSparklines: Record<string, SparklineSummary>;
};

export type RangeDetailsType = {
  title: string;
  range: number;
  start: string;
  end: string;
};

const formatDateToYYYYMMDD = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const getCurrentMonthStartDate = (): string => {
  const currentDate = new Date();
  const startDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
  return formatDateToYYYYMMDD(startDate);
};

const getCurrentMonthEndDate = (): string => {
  const currentDate = new Date();
  const lastDay = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
  const endDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), lastDay);
  return formatDateToYYYYMMDD(endDate);
};

const INITIAL_STATE = {
  rangeDetails: {
    title: generateRangeTitle(
      1,
      getCurrentMonthStartDate(),
      getCurrentMonthEndDate(),
    ),
    range: 1,
    start: getCurrentMonthStartDate(),
    end: getCurrentMonthEndDate(),
  },
  netWorth: [],
  spent: [],
  earned: [],
  balance: [],
  accounts: [],
  earnedChart: [],
  spentChart: [],
  bills: { paid: null, unpaid: null },
  netWorthEvolution: {
    period: '12m',
    points: [],
    datedPoints: [],
    latestValue: 0,
    previousValue: 0,
    deltaAmount: 0,
    deltaPercent: 0,
  },
  accountSparklines: {},
} as FireflyStateType;

export default createModel<RootModel>()({
  state: INITIAL_STATE,

  reducers: {
    setData(state, payload) {
      const {
        netWorth = state.netWorth,
        balance = state.balance,
        spent = state.spent,
        earned = state.earned,
        accounts = state.accounts,
        earnedChart = state.earnedChart,
        spentChart = state.spentChart,
        bills = state.bills,
        netWorthEvolution = state.netWorthEvolution,
        accountSparklines = state.accountSparklines,
      } = payload;

      return {
        ...state,
        netWorth,
        balance,
        spent,
        earned,
        accounts,
        earnedChart,
        spentChart,
        bills,
        netWorthEvolution,
        accountSparklines,
      };
    },

    setRangeDetails(state, rangeDetails: RangeDetailsType) {
      return {
        ...state,
        rangeDetails,
      };
    },

    resetState() {
      return INITIAL_STATE;
    },
  },

  effects: (dispatch) => ({
    async setRange(payload, rootState): Promise<void> {
      const {
        firefly: {
          rangeDetails: { range: oldRange, start: oldStart, end: oldEnd },
        },
      } = rootState;
      const { range = oldRange, direction } = payload;

      let start: string;
      let end: string;

      const rangeInt = parseInt(range, 10);

      if (direction !== undefined) {
        if (direction > 0) {
          start = moment(oldStart).add(rangeInt, 'M').format('YYYY-MM-DD');
          end = moment(oldEnd)
            .add(rangeInt, 'M')
            .endOf('M')
            .format('YYYY-MM-DD');
        } else {
          start = moment(oldStart).subtract(rangeInt, 'M').format('YYYY-MM-DD');
          end = moment(oldEnd)
            .subtract(rangeInt, 'M')
            .endOf('M')
            .format('YYYY-MM-DD');
        }
      } else {
        const today = new Date();
        const month = today.getMonth();
        const quarter = Math.floor((today.getMonth() + 3) / 3) - 1;
        const semi = Math.floor((today.getMonth() + 6) / 6);

        switch (rangeInt) {
          case 1:
            start = `${today.getFullYear()}-${(month + 1).toString().padStart(2, '0')}-01`;
            end = `${today.getFullYear()}-${(month + 1).toString().padStart(2, '0')}-28`;
            end = moment(end).endOf('M').format('YYYY-MM-DD');
            break;
          case 3:
            start = `${today.getFullYear()}-${(quarter * 3 + 1).toString().padStart(2, '0')}-01`;
            end = `${today.getFullYear()}-${((quarter + 1) * 3).toString().padStart(2, '0')}-28`;
            end = moment(end).endOf('M').format('YYYY-MM-DD');
            break;
          case 6:
            start = `${today.getFullYear()}-${semi === 1 ? '01' : '07'}-01`;
            end = `${today.getFullYear()}-${semi === 1 ? '06' : '12'}-28`;
            end = moment(end).endOf('M').format('YYYY-MM-DD');
            break;
          case 12:
            start = `${today.getFullYear()}-01-01`;
            end = `${today.getFullYear()}-12-31`;
            break;
          default:
            start = `${today.getFullYear()}-01-01`;
            end = `${today.getFullYear()}-12-31`;
            break;
        }
      }

      const title: string = generateRangeTitle(rangeInt, start, end);

      // console.log('RANGE', range, title);
      // console.log('DATE', start, end);

      dispatch.firefly.setRangeDetails({
        title,
        range,
        start,
        end,
      });
    },

    async getNetWorth(_: void, rootState): Promise<void> {
      const {
        firefly: {
          rangeDetails: { start, end },
        },
        currencies: { currentCode },
      } = rootState;
      if (currentCode) {
        const params = new URLSearchParams({
          start,
          end,
          currency_code: currentCode,
        });
        const { data: summary } = await dispatch.configuration.apiFetch({
          url: `/api/v1/summary/basic?${params.toString()}`,
        });
        const netWorth = [];
        const balance = [];
        const earned = [];
        const spent = [];
        const bills = { paid: null, unpaid: null };
        if (summary && typeof summary === 'object') {
          Object.keys(summary).forEach((key) => {
            if (key === `net-worth-in-${currentCode}`) {
              netWorth.push(summary[key]);
            }
            if (key === `balance-in-${currentCode}`) {
              balance.push(summary[key]);
            }
            if (key === `earned-in-${currentCode}`) {
              earned.push(summary[key]);
            }
            if (key === `spent-in-${currentCode}`) {
              spent.push(summary[key]);
            }
            if (key === `bills-paid-in-${currentCode}`) {
              bills.paid = summary[key];
            }
            if (key === `bills-unpaid-in-${currentCode}`) {
              bills.unpaid = summary[key];
            }
          });
        }

        dispatch.firefly.setData({
          netWorth,
          balance,
          earned,
          spent,
          bills,
        });
      }
    },

    async getNetWorthEvolution(periodArg: '12m' | '30d' | undefined, rootState): Promise<void> {
      const period = periodArg || '12m';
      const {
        currencies: { currentCode },
      } = rootState;
      if (!currentCode) return;

      const endMoment = moment();
      const startMoment = period === '30d'
        ? moment().subtract(30, 'days')
        : moment().subtract(12, 'months');
      const startStr = startMoment.format('YYYY-MM-DD');
      const endStr = endMoment.format('YYYY-MM-DD');

      try {
        const { data: rawSeries } = (await dispatch.configuration.apiFetch({
          url: `/api/v1/chart/account/overview?start=${startStr}&end=${endStr}&preselected=all`,
        })) as {
          data: Array<{
            label?: string;
            currencyCode?: string;
            entries?: Record<string, string | number>;
          }>;
        };

        const { netWorthSeries, filteredSeries } = adjustNetWorthEvolutionSeries(
          rawSeries || [],
          rootState.accounts?.accounts || [],
          currentCode,
        );

        const evolutionSummary = buildAggregatedNetWorthHistory(
          netWorthSeries,
          period === '30d' ? 20 : 24,
        );

        const accountSparklines: Record<string, SparklineSummary> = {};
        filteredSeries.forEach((series) => {
          const key = series.label.toLowerCase();
          if (key && series.entries) {
            accountSparklines[key] = buildSparklineSummary(series.entries, 14);
          }
        });

        dispatch.firefly.setData({
          netWorthEvolution: {
            period,
            ...evolutionSummary,
          },
          ...(period === '12m' || Object.keys(rootState.firefly.accountSparklines || {}).length === 0
            ? { accountSparklines }
            : {}),
        });
      } catch {
        // Mantiene ultimo historial cacheado si el servidor no soporta el endpoint
      }
    },

    async getAccountChart(_: void, rootState): Promise<void> {
      const {
        firefly: {
          rangeDetails: { range, start, end },
        },
        currencies: { currentCode },
        configuration: { selectedBrandStyle, displayAllAccounts },
      } = rootState;

      const { data: accounts } = (await dispatch.configuration.apiFetch({
        url: `/api/v1/chart/account/overview?start=${start}&end=${end}&preselected=${displayAllAccounts ? 'all' : ''}`,
      })) as { data: AssetAccountType[] };
      let colorIndex = 0;

      const targetCurrency = normalizeCurrencyCode(currentCode);
      const currencyAccounts = (accounts || []).filter(
        (account) => targetCurrency && normalizeCurrencyCode(account.currencyCode) === targetCurrency,
      );

      currencyAccounts
        .forEach((v, index) => {
          if (index === 0) {
            currencyAccounts[index].color = selectedBrandStyle;
          } else {
            if (colorIndex >= 6) {
              colorIndex = 0;
            }
            currencyAccounts[index].color = colors[`brandStyle${colorIndex}`];
            colorIndex += 1;
          }
          const rawEntries = v.entries || {};
          currencyAccounts[index].entries = range > 3
            ? Object.keys(rawEntries)
              .filter((e, i) => i % 2 === 0)
              .filter((e, i) => i % 2 === 0)
              .filter((e, i) => i % 2 === 0)
              .map((key) => {
                const value = parseFloat(rawEntries[key]);
                const date = new Date(key);

                return {
                  x: +date,
                  y: Number.isFinite(value) ? value : 0,
                };
              })
            : Object.keys(rawEntries).map((key) => {
              const value = parseFloat(rawEntries[key]);
              const date = new Date(key);

              return {
                x: +date,
                y: Number.isFinite(value) ? value : 0,
              };
            });
          currencyAccounts[index].maxY = maxBy(
            currencyAccounts[index].entries,
            (o: { x: number; y: number }) => o.y,
          )?.y ?? 0;
          currencyAccounts[index].minY = minBy(
            currencyAccounts[index].entries,
            (o: { x: number; y: number }) => o.y,
          )?.y ?? 0;
        });

      dispatch.firefly.setData({ accounts: currencyAccounts });
    },

    async getBalanceChart(_: void, rootState): Promise<void> {
      const {
        firefly: {
          rangeDetails: { start, end },
        },
        currencies: { currentCode },
        configuration: { apiVersion },
      } = rootState;
      try {
        const apiSemverMinimum = '2.0.9';
        const { data: accounts } = (await dispatch.configuration.apiFetch({
          url: `/api/v1/accounts?type=asset&date=${end}`,
        })) as { data: AccountType[] };
        const targetCurrency = normalizeCurrencyCode(currentCode);
        const scopedAccounts = (accounts || []).filter(
          (a) => targetCurrency && normalizeCurrencyCode(a.attributes?.currencyCode) === targetCurrency,
        );
        if (
          !targetCurrency
          || scopedAccounts.length === 0
          || (semver.valid(apiVersion) && !semver.gte(apiVersion, apiSemverMinimum))
        ) {
          this.setData({ earnedChart: [], spentChart: [] });
          return;
        }

        const accountIdsParam = scopedAccounts.map((a) => a.id).join('&filter[accounts][]=');
        const endpoint = semver.gte(apiVersion, '6.3.0') ? '/api/v1/chart/balance/balance' : '/api/v2/chart/balance/balance';
        const { data: balances } = (await dispatch.configuration.apiFetch({ url: `${endpoint}?start=${start}&end=${end}&filter[accounts][]=${accountIdsParam}` })) as { data: BalanceType[] };

        const earnedChartEntries = (balances || []).filter(
          (balance) => normalizeCurrencyCode(balance.currencyCode) === targetCurrency && balance.label === 'earned',
        )[0]?.entries;

        if (earnedChartEntries) {
          this.setData({
            earnedChart: Object.keys(earnedChartEntries).map((key) => {
              const value = parseFloat(earnedChartEntries[key]);

              return {
                x: key,
                y: value,
              };
            }),
          });
        } else {
          this.setData({ earnedChart: [] });
        }

        const spentChartEntries = (balances || []).filter(
          (balance) => normalizeCurrencyCode(balance.currencyCode) === targetCurrency && balance.label === 'spent',
        )[0]?.entries;

        if (spentChartEntries) {
          this.setData({
            spentChart: Object.keys(spentChartEntries).map((key) => {
              const value = parseFloat(spentChartEntries[key]);

              return {
                x: key,
                y: value,
              };
            }),
          });
        } else {
          this.setData({ spentChart: [] });
        }
      } catch (error) {
        this.setData({ earnedChart: [], spentChart: [] });
      }
    },
  }),
});
