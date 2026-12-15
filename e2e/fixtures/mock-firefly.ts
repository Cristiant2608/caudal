/**
 * Mock data fixtures for Firefly III API used in E2E testing.
 */

export const MOCK_SUMMARY_BASIC = {
  'balance-in-COP': {
    key: 'balance-in-COP',
    title: 'Saldo ($)',
    monetary_value: '2308.21',
    currency_code: 'COP',
    currency_symbol: '$',
    currency_decimal_places: 2,
    value_parsed: '2.308,21 $',
  },
  'spent-in-COP': {
    key: 'spent-in-COP',
    title: 'Gasto ($)',
    monetary_value: '-145099.94',
    currency_code: 'COP',
    currency_symbol: '$',
    currency_decimal_places: 2,
    value_parsed: '145.099,94 $',
  },
  'earned-in-COP': {
    key: 'earned-in-COP',
    title: 'Ganado ($)',
    monetary_value: '3410600.00',
    currency_code: 'COP',
    currency_symbol: '$',
    currency_decimal_places: 2,
    value_parsed: '3.410.600,00 $',
  },
  'left-to-spend-in-COP': {
    key: 'left-to-spend-in-COP',
    title: 'Disponible para gasto ($)',
    monetary_value: '964900.06',
    currency_code: 'COP',
    currency_symbol: '$',
    currency_decimal_places: 2,
    value_parsed: '964.900,06 $',
  },
  'net-worth-in-COP': {
    key: 'net-worth-in-COP',
    title: 'Valor neto ($)',
    monetary_value: '2308.21',
    currency_code: 'COP',
    currency_symbol: '$',
    currency_decimal_places: 2,
    value_parsed: '2.308,21 $',
  },
};

export const MOCK_ACCOUNTS = {
  data: [
    {
      id: '1',
      type: 'accounts',
      attributes: {
        name: 'Checking',
        type: 'asset',
        currency_code: 'COP',
        currency_symbol: '$',
        current_balance: '2308.21',
        active: true,
      },
    },
    {
      id: '116',
      type: 'accounts',
      attributes: {
        name: 'Credit Card',
        type: 'liability',
        currency_code: 'COP',
        currency_symbol: '$',
        current_balance: '545749.00',
        virtual_balance: '2500000.00',
        active: true,
      },
    },
    {
      id: '3',
      type: 'accounts',
      attributes: {
        name: 'Savings',
        type: 'asset',
        currency_code: 'COP',
        currency_symbol: '$',
        current_balance: '0.00',
        active: false,
      },
    },
  ],
};

export const MOCK_BUDGETS = {
  data: [
    {
      id: '1',
      type: 'budgets',
      attributes: {
        name: 'Comida Fuera & Restaurantes',
        active: true,
        spent: [{ sum: '-36500.00', currency_code: 'COP' }],
      },
      limit: '250000.00',
      differenceFloat: -36500.0,
      currencyCode: 'COP',
    },
    {
      id: '2',
      type: 'budgets',
      attributes: {
        name: 'Supermercado & Despensa',
        active: true,
        spent: [],
      },
      limit: '150000.00',
      differenceFloat: 0,
      currencyCode: 'COP',
    },
    {
      id: '3',
      type: 'budgets',
      attributes: {
        name: 'Transporte & Combustible',
        active: true,
        spent: [],
      },
      limit: '200000.00',
      differenceFloat: 0,
      currencyCode: 'COP',
    },
    {
      id: '4',
      type: 'budgets',
      attributes: {
        name: 'Suscripciones & Software',
        active: true,
        spent: [{ sum: '-45899.94', currency_code: 'COP' }],
      },
      limit: '100000.00',
      differenceFloat: -45899.94,
      currencyCode: 'COP',
    },
    {
      id: '5',
      type: 'budgets',
      attributes: {
        name: 'Dulces, Café & Snacks',
        active: true,
        spent: [{ sum: '-42700.00', currency_code: 'COP' }],
      },
      limit: '60000.00',
      differenceFloat: -42700.0,
      currencyCode: 'COP',
    },
    {
      id: '6',
      type: 'budgets',
      attributes: {
        name: 'Gastos Personales & Imprevistos',
        active: true,
        spent: [{ sum: '-20000.00', currency_code: 'COP' }],
      },
      limit: '350000.00',
      differenceFloat: -20000.0,
      currencyCode: 'COP',
    },
  ],
};

export const MOCK_CATEGORIES = {
  data: [
    { id: '1', attributes: { name: 'COMIDA FUERA DE CASA' }, spent: [{ sum: '-36500.00' }] },
    { id: '2', attributes: { name: 'CAFÉ Y SNACKS' }, spent: [{ sum: '-42700.00' }] },
    { id: '3', attributes: { name: 'VIAJES' }, spent: [{ sum: '-850000.00' }] },
    { id: '4', attributes: { name: 'VIVIENDA' }, spent: [{ sum: '-1330390.20' }] },
    { id: '5', attributes: { name: 'SERVICIOS' }, spent: [{ sum: '-674200.00' }] },
  ],
};

export const MOCK_ABOUT = {
  data: {
    version: '6.1.0',
    api_version: '2.0.14',
    php_version: '8.3.0',
    os: 'Linux',
    driver: 'pgsql',
  },
};

export const MOCK_ABOUT_USER = {
  data: {
    type: 'users',
    id: '1',
    attributes: {
      email: 'e2e@caudal.local',
      blocked: false,
      role: 'owner',
    },
  },
};
