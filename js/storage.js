import { DEFAULT_RATES } from './currency.js';
import { pushCloudState } from './supabase.js';

const STORAGE_KEY = 'finadmin_state_v1';

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isFutureTransaction(tx) {
  return Boolean(tx && tx.date && tx.date > todayStr());
}

export function isTransactionActive(tx) {
  return Boolean(tx && tx.status !== 'void' && !isFutureTransaction(tx));
}

function getRelativeDate(daysOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMonthDate(monthsAgo, day = 15) {
  const d = new Date();
  d.setMonth(d.getMonth() - monthsAgo);
  d.setDate(Math.min(day, 28));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function createDemoState() {
  const accounts = [
    { id: 'acc_cash_dop', name: 'Efectivo RD$', type: 'Efectivo', currency: 'DOP', initialBalance: 18500 },
    { id: 'acc_bhd_dop', name: 'Banco BHD Corriente', type: 'Cuenta Corriente', currency: 'DOP', initialBalance: 145000 },
    { id: 'acc_sav_usd', name: 'Ahorros Internacionales', type: 'Cuenta de Ahorros', currency: 'USD', initialBalance: 4200 },
    { id: 'acc_visa_dop', name: 'Visa Platinum', type: 'Tarjeta de Crédito', currency: 'DOP', initialBalance: -12400 },
    { id: 'acc_inv_eur', name: 'Fondo Europeo ETF', type: 'Inversiones', currency: 'EUR', initialBalance: 2650 }
  ];

  const categories = [
    { id: 'cat_food', name: 'Alimentación', type: 'expense', subcategories: ['Supermercado', 'Restaurantes', 'Café'] },
    { id: 'cat_home', name: 'Vivienda y Servicios', type: 'expense', subcategories: ['Alquiler', 'Electricidad', 'Internet'] },
    { id: 'cat_trans', name: 'Transporte', type: 'expense', subcategories: ['Combustible', 'Mantenimiento', 'Peajes'] },
    { id: 'cat_tech', name: 'Software y SaaS', type: 'expense', subcategories: ['Nube', 'Suscripciones', 'Dominios'] },
    { id: 'cat_health', name: 'Salud', type: 'expense', subcategories: ['Farmacia', 'Seguro Médico'] },
    { id: 'cat_salary', name: 'Salario / Nómina', type: 'income', subcategories: ['Sueldo Base', 'Bonos'] },
    { id: 'cat_biz', name: 'Consultoría / Ventas', type: 'income', subcategories: ['Proyectos SaaS', 'Asesoría'] },
    { id: 'cat_div', name: 'Rendimientos', type: 'income', subcategories: ['Dividendos', 'Intereses'] }
  ];

  const beneficiaries = [
    { id: 'ben_techcorp', name: 'TechCorp Dominicana', defaultCategoryId: 'cat_salary', defaultSubcategory: 'Sueldo Base' },
    { id: 'ben_super', name: 'Supermercado Nacional', defaultCategoryId: 'cat_food', defaultSubcategory: 'Supermercado' },
    { id: 'ben_inmob', name: 'Inmobiliaria Central', defaultCategoryId: 'cat_home', defaultSubcategory: 'Alquiler' },
    { id: 'ben_shell', name: 'Estación Shell', defaultCategoryId: 'cat_trans', defaultSubcategory: 'Combustible' },
    { id: 'ben_netlify', name: 'Netlify & Supabase', defaultCategoryId: 'cat_tech', defaultSubcategory: 'Nube' }
  ];

  const transactions = [
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 125000, receivedAmount: null, categoryId: 'cat_salary', subcategory: 'Sueldo Base', payee: 'TechCorp Dominicana', date: getRelativeDate(-10), status: 'reconciled', note: 'Nómina quincenal' },
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_sav_usd', destAccountId: null, amount: 850, receivedAmount: null, categoryId: 'cat_biz', subcategory: 'Proyectos SaaS', payee: 'Cliente Internacional NY', date: getRelativeDate(-6), status: 'reconciled', note: 'Factura #1042' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 32000, receivedAmount: null, categoryId: 'cat_home', subcategory: 'Alquiler', payee: 'Inmobiliaria Central', date: getRelativeDate(-8), status: 'reconciled', note: 'Renta mensual' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_visa_dop', destAccountId: null, amount: 8450, receivedAmount: null, categoryId: 'cat_food', subcategory: 'Supermercado', payee: 'Supermercado Nacional', date: getRelativeDate(-4), status: 'reconciled', note: 'Compra semanal' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_cash_dop', destAccountId: null, amount: 3200, receivedAmount: null, categoryId: 'cat_trans', subcategory: 'Combustible', payee: 'Estación Shell', date: getRelativeDate(-2), status: 'pending', note: 'Tanque lleno' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_sav_usd', destAccountId: null, amount: 49, receivedAmount: null, categoryId: 'cat_tech', subcategory: 'Nube', payee: 'Netlify & Supabase', date: getRelativeDate(-1), status: 'reconciled', note: 'Infraestructura SaaS' },
    { id: uid('tx'), type: 'transfer', sourceAccountId: 'acc_sav_usd', destAccountId: 'acc_bhd_dop', amount: 300, receivedAmount: 18150, categoryId: null, subcategory: '', payee: 'Transferencia Propia', date: getRelativeDate(-3), status: 'reconciled', note: 'Conversión USD a DOP' },

    // Meses anteriores (para gráfico de 6 meses)
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 118000, receivedAmount: null, categoryId: 'cat_salary', subcategory: 'Sueldo Base', payee: 'TechCorp Dominicana', date: getMonthDate(1, 15), status: 'reconciled', note: 'Nómina' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 64000, receivedAmount: null, categoryId: 'cat_home', subcategory: 'Alquiler', payee: 'Gastos Fijos', date: getMonthDate(1, 18), status: 'reconciled', note: 'Vivienda y servicios' },
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 135000, receivedAmount: null, categoryId: 'cat_biz', subcategory: 'Proyectos SaaS', payee: 'Consultoría', date: getMonthDate(2, 12), status: 'reconciled', note: 'Proyecto web' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_visa_dop', destAccountId: null, amount: 71000, receivedAmount: null, categoryId: 'cat_food', subcategory: 'Restaurantes', payee: 'Varios', date: getMonthDate(2, 20), status: 'reconciled', note: 'Consumos del mes' },
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 110000, receivedAmount: null, categoryId: 'cat_salary', subcategory: 'Sueldo Base', payee: 'TechCorp Dominicana', date: getMonthDate(3, 14), status: 'reconciled', note: 'Nómina' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 58000, receivedAmount: null, categoryId: 'cat_trans', subcategory: 'Mantenimiento', payee: 'Taller Autorizado', date: getMonthDate(3, 21), status: 'reconciled', note: 'Servicio vehicular' },
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_inv_eur', destAccountId: null, amount: 1600, receivedAmount: null, categoryId: 'cat_div', subcategory: 'Dividendos', payee: 'Broker EU', date: getMonthDate(4, 10), status: 'reconciled', note: 'Dividendos trimestrales' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 52000, receivedAmount: null, categoryId: 'cat_home', subcategory: 'Alquiler', payee: 'Inmobiliaria Central', date: getMonthDate(4, 16), status: 'reconciled', note: 'Renta y luz' },
    { id: uid('tx'), type: 'income', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 120000, receivedAmount: null, categoryId: 'cat_salary', subcategory: 'Sueldo Base', payee: 'TechCorp Dominicana', date: getMonthDate(5, 15), status: 'reconciled', note: 'Nómina' },
    { id: uid('tx'), type: 'expense', sourceAccountId: 'acc_bhd_dop', destAccountId: null, amount: 49500, receivedAmount: null, categoryId: 'cat_food', subcategory: 'Supermercado', payee: 'Supermercado', date: getMonthDate(5, 22), status: 'reconciled', note: 'Compras del mes' }
  ];

  const budgets = {
    cat_food: 25000,
    cat_home: 40000,
    cat_trans: 12000,
    cat_tech: 6000,
    cat_health: 8000
  };

  const recurring = [
    { id: uid('rec'), title: 'Alquiler Apartamento', amount: 32000, currency: 'DOP', dueDate: getRelativeDate(5), type: 'expense' },
    { id: uid('rec'), title: 'Suscripción Cloud & SaaS', amount: 49, currency: 'USD', dueDate: getRelativeDate(9), type: 'expense' },
    { id: uid('rec'), title: 'Nómina Quincenal', amount: 62500, currency: 'DOP', dueDate: getRelativeDate(12), type: 'income' }
  ];

  return {
    baseCurrency: 'DOP',
    rates: { ...DEFAULT_RATES },
    accounts,
    categories,
    beneficiaries,
    transactions,
    budgets,
    recurring
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const demo = createDemoState();
      saveState(demo);
      return demo;
    }
    const parsed = JSON.parse(raw);
    return {
      baseCurrency: parsed.baseCurrency || 'DOP',
      rates: parsed.rates || { ...DEFAULT_RATES },
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      beneficiaries: Array.isArray(parsed.beneficiaries) ? parsed.beneficiaries : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      budgets: parsed.budgets || {},
      recurring: Array.isArray(parsed.recurring) ? parsed.recurring : []
    };
  } catch {
    return createDemoState();
  }
}

export function saveLocalStateOnly(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function resetLocalStorageState() {
  localStorage.removeItem(STORAGE_KEY);
}

export function saveState(state) {
  saveLocalStateOnly(state);
  pushCloudState(state).catch(() => {});
}

export function clearAllState() {
  const empty = {
    baseCurrency: 'DOP',
    rates: { ...DEFAULT_RATES },
    accounts: [],
    categories: [
      { id: 'cat_food', name: 'Alimentación', type: 'expense', subcategories: ['Supermercado', 'Restaurantes'] },
      { id: 'cat_salary', name: 'Salario', type: 'income', subcategories: ['Sueldo'] }
    ],
    beneficiaries: [],
    transactions: [],
    budgets: {},
    recurring: []
  };
  saveState(empty);
  return empty;
}

export function exportTransactionsToCSV(state) {
  const headers = ['ID', 'Fecha', 'Tipo', 'Cuenta Origen', 'Cuenta Destino', 'Monto', 'Monto Recibido', 'Categoría', 'Subcategoría', 'Beneficiario', 'Estado', 'Nota'];
  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a.name]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c.name]));

  const rows = state.transactions.map(t => [
    t.id,
    t.date,
    t.type,
    accMap[t.sourceAccountId] || t.sourceAccountId,
    t.destAccountId ? (accMap[t.destAccountId] || t.destAccountId) : '',
    t.amount,
    t.receivedAmount ?? '',
    t.categoryId ? (catMap[t.categoryId] || t.categoryId) : '',
    t.subcategory || '',
    `"${(t.payee || '').replace(/"/g, '""')}"`,
    t.status,
    `"${(t.note || '').replace(/"/g, '""')}"`
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}
