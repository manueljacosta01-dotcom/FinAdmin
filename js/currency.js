export const CURRENCIES = {
  DOP: { code: 'DOP', symbol: 'RD$', locale: 'es-DO', name: 'Peso Dominicano' },
  USD: { code: 'USD', symbol: 'US$', locale: 'en-US', name: 'Dólar Estadounidense' },
  EUR: { code: 'EUR', symbol: '€', locale: 'es-ES', name: 'Euro' }
};

export const DEFAULT_RATES = {
  USD_DOP: 60.50,
  EUR_DOP: 65.20,
  EUR_USD: 1.08,
  lastUpdated: 'Caché local por defecto'
};

/**
 * Formatea un monto numérico usando Intl.NumberFormat según la divisa oficial.
 */
export function formatCurrency(amount, currency = 'DOP') {
  const value = Number(amount) || 0;
  const cfg = CURRENCIES[currency] || CURRENCIES.DOP;
  try {
    const formatted = new Intl.NumberFormat(cfg.locale, {
      style: 'currency',
      currency: cfg.code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(value);
    return formatted;
  } catch {
    return `${cfg.symbol} ${value.toFixed(2)}`;
  }
}

/**
 * Convierte un monto entre DOP, USD y EUR usando las tasas activas.
 */
export function convertCurrency(amount, fromCurrency, toCurrency, rates = DEFAULT_RATES) {
  const val = Number(amount) || 0;
  if (fromCurrency === toCurrency) return val;

  const usdDop = Number(rates.USD_DOP) || DEFAULT_RATES.USD_DOP;
  const eurDop = Number(rates.EUR_DOP) || DEFAULT_RATES.EUR_DOP;
  const eurUsd = Number(rates.EUR_USD) || DEFAULT_RATES.EUR_USD;

  // Convertir primero a USD como pivote
  let inUsd = val;
  if (fromCurrency === 'DOP') inUsd = val / usdDop;
  else if (fromCurrency === 'EUR') inUsd = val * eurUsd;

  if (toCurrency === 'USD') return inUsd;
  if (toCurrency === 'DOP') {
    if (fromCurrency === 'EUR') return val * eurDop;
    return inUsd * usdDop;
  }
  if (toCurrency === 'EUR') {
    if (fromCurrency === 'DOP') return val / eurDop;
    return inUsd / eurUsd;
  }
  return val;
}

/**
 * Obtiene tasas en vivo desde open.er-api.com con respaldo en caché local.
 */
export async function fetchLiveRates() {
  const url = 'https://open.er-api.com/v6/latest/USD';
  const res = await fetch(url);
  if (!res.ok) throw new Error('Error al consultar tasas en vivo');
  const data = await res.json();
  if (!data || !data.rates || !data.rates.DOP || !data.rates.EUR) {
    throw new Error('Formato de tasas inválido');
  }
  const usdDop = Number(data.rates.DOP);
  const usdEur = Number(data.rates.EUR); // 1 USD = X EUR
  const eurUsd = 1 / usdEur;
  const eurDop = eurUsd * usdDop;

  return {
    USD_DOP: Number(usdDop.toFixed(2)),
    EUR_DOP: Number(eurDop.toFixed(2)),
    EUR_USD: Number(eurUsd.toFixed(4)),
    lastUpdated: new Date().toLocaleString('es-DO')
  };
}
