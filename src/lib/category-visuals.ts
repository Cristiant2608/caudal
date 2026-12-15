export interface CategoryVisual {
  icon: string;
  color: string;
  bgLight: string;
  bgDark: string;
}

const CATEGORY_MAP: Record<string, CategoryVisual> = {
  groceries: {
    icon: 'cart-outline',
    color: '#059669',
    bgLight: '#d1fae5',
    bgDark: '#064e3b',
  },
  food: {
    icon: 'silverware-fork-knife',
    color: '#ea580c',
    bgLight: '#ffedd5',
    bgDark: '#7c2d12',
  },
  transport: {
    icon: 'car-outline',
    color: '#0284c7',
    bgLight: '#e0f2fe',
    bgDark: '#0c4a6e',
  },
  housing: {
    icon: 'home-outline',
    color: '#7c3aed',
    bgLight: '#ede9fe',
    bgDark: '#4c1d95',
  },
  shopping: {
    icon: 'bag-personal-outline',
    color: '#db2777',
    bgLight: '#fce7f3',
    bgDark: '#831843',
  },
  entertainment: {
    icon: 'gamepad-variant-outline',
    color: '#4f46e5',
    bgLight: '#e0e7ff',
    bgDark: '#312e81',
  },
  health: {
    icon: 'heart-pulse',
    color: '#0d9488',
    bgLight: '#ccfbf1',
    bgDark: '#134e4a',
  },
  education: {
    icon: 'book-open-outline',
    color: '#d97706',
    bgLight: '#fef3c7',
    bgDark: '#78350f',
  },
  bills: {
    icon: 'receipt-text-outline',
    color: '#6366f1',
    bgLight: '#e0e7ff',
    bgDark: '#3730a3',
  },
  salary: {
    icon: 'cash-multiple',
    color: '#16a34a',
    bgLight: '#dcfce7',
    bgDark: '#14532d',
  },
  transfer: {
    icon: 'swap-horizontal',
    color: '#0891b2',
    bgLight: '#cffafe',
    bgDark: '#164e63',
  },
  default: {
    icon: 'shape-outline',
    color: '#64748b',
    bgLight: '#f1f5f9',
    bgDark: '#1e293b',
  },
};

export function getCategoryVisuals(categoryName?: string | null, type?: 'withdrawal' | 'deposit' | 'transfer'): CategoryVisual {
  if (type === 'transfer') {
    return CATEGORY_MAP.transfer;
  }
  if (type === 'deposit' && (!categoryName || categoryName.trim() === '')) {
    return CATEGORY_MAP.salary;
  }

  const name = (categoryName || '').toLowerCase().trim();

  if (!name) {
    return type === 'deposit' ? CATEGORY_MAP.salary : CATEGORY_MAP.default;
  }

  // Comida y Restaurantes
  if (/restauran|comida|cafe|café|lunch|dinner|breakfast|burger|pizza|bar|sushi|tacos|bakery|panader/.test(name)) {
    return CATEGORY_MAP.food;
  }

  // Supermercado / Compras del hogar
  if (/super|mercado|grocer|market|despensa|abasto|walmart|carrefour|mercadona|costco|oxxo/.test(name)) {
    return CATEGORY_MAP.groceries;
  }

  // Transporte
  if (/transp|uber|taxi|gas|combust|coche|car|metro|bus|vuelo|flight|tren|train|peaje|parking|estacionam/.test(name)) {
    return CATEGORY_MAP.transport;
  }

  // Hogar y servicios
  if (/hogar|casa|renta|alquiler|mortgage|luz|electric|agua|water|gas|internet|wifi|tel|phone|servicios|home/.test(name)) {
    return CATEGORY_MAP.housing;
  }

  // Facturas y suscripciones
  if (/factura|bill|subscri|netflix|spotify|apple|google|amazon|cuota|seguro|insurance/.test(name)) {
    return CATEGORY_MAP.bills;
  }

  // Compras y moda
  if (/compra|shop|ropa|cloth|zapat|shoe|mall|tienda|store|electr/.test(name)) {
    return CATEGORY_MAP.shopping;
  }

  // Ocio y Entretenimiento
  if (/ocio|cine|movie|game|juego|teatro|conciert|party|fiesta|hobby|entert/.test(name)) {
    return CATEGORY_MAP.entertainment;
  }

  // Salud y bienestar
  if (/salud|health|farmacia|pharm|medic|doctor|dentis|gym|gimnasio|fitness/.test(name)) {
    return CATEGORY_MAP.health;
  }

  // Educación
  if (/educa|curso|univers|coleg|school|libro|book|udemy|capacit/.test(name)) {
    return CATEGORY_MAP.education;
  }

  // Salario / Ingreso
  if (/salario|nomina|salary|income|sueldo|pago|honorario|freelance|bonus/.test(name)) {
    return CATEGORY_MAP.salary;
  }

  // Fallback
  return CATEGORY_MAP.default;
}
