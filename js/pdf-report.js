import { convertCurrency, formatCurrency } from './currency.js';
import { isTransactionActive } from './storage.js';

/**
 * Genera y descarga un reporte financiero ejecutivo en PDF con fondo blanco limpio.
 */
export function generateExecutivePDFReport(state, selectedMonth) {
  if (typeof window.html2pdf === 'undefined') {
    throw new Error('Cargando librería PDF, intenta nuevamente en un segundo.');
  }

  const base = state.baseCurrency;
  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));

  let inc = 0;
  let exp = 0;
  const cats = {};

  state.transactions.forEach(tx => {
    if (!isTransactionActive(tx) || tx.type === 'transfer') return;
    if ((tx.date || '').slice(0, 7) !== selectedMonth) return;
    const curr = accMap[tx.sourceAccountId]?.currency || base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') {
      inc += val;
    } else if (tx.type === 'expense') {
      exp += val;
      const catName = catMap[tx.categoryId]?.name || 'Sin categoría';
      if (!cats[catName]) cats[catName] = { total: 0, count: 0 };
      cats[catName].total += val;
      cats[catName].count += 1;
    }
  });

  const balance = inc - exp;
  const savingsRate = inc > 0 ? ((inc - exp) / inc) * 100 : 0;
  const generatedAt = new Date().toLocaleString('es-DO');

  const catRows = Object.entries(cats)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([name, info]) => {
      const share = exp > 0 ? ((info.total / exp) * 100).toFixed(1) : '0.0';
      return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;">${name}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#475569;">${info.count}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#475569;">${share}%</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;color:#dc2626;font-weight:700;">${formatCurrency(info.total, base)}</td>
        </tr>`;
    })
    .join('') || '<tr><td colspan="4" style="padding:14px;text-align:center;color:#64748b;">Sin gastos registrados en este período</td></tr>';

  const container = document.createElement('div');
  container.style.cssText = 'font-family:Inter,Arial,sans-serif;color:#0f172a;background:#ffffff;padding:28px;max-width:780px;';
  container.innerHTML = `
    <div style="border-bottom:3px solid #10b981;padding-bottom:14px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;">
      <div style="display:flex;align-items:center;gap:12px;">
        <svg width="38" height="38" viewBox="0 0 42 42" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="2" y="2" width="38" height="38" rx="10" fill="#0F172A" stroke="#2563EB" stroke-width="2" />
          <path d="M11 29V13H21V16.5H15V19.5H20V23H15V29H11Z" fill="#FFFFFF" />
          <path d="M21 29L26.5 14L32 29H28.2L26.5 23.5L24.8 29H21Z" fill="#2563EB" />
          <path d="M13 27L20 20L24 23.5L31 15.5" stroke="#10B981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <div>
          <div style="font-size:22px;font-weight:800;letter-spacing:-0.5px;">Fin<span style="color:#10b981;">Admin</span></div>
          <div style="font-size:9px;color:#64748b;letter-spacing:1.4px;text-transform:uppercase;font-weight:700;">CONTROL FINANCIERO INTELIGENTE</div>
          <div style="font-size:9px;color:#059669;font-weight:600;">By Manuel Acosta / @manyrd2023</div>
        </div>
      </div>
      <div style="text-align:right;font-size:11px;color:#334155;line-height:1.5;">
        <div><strong>Reporte Ejecutivo</strong></div>
        <div>Período: <strong>${selectedMonth}</strong></div>
        <div>Moneda Base: <strong>${base}</strong></div>
        <div>Generado: ${generatedAt}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:22px;">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;">
        <div style="font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700;">Ingresos</div>
        <div style="font-size:15px;font-weight:800;color:#059669;margin-top:4px;">${formatCurrency(inc, base)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;">
        <div style="font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700;">Gastos</div>
        <div style="font-size:15px;font-weight:800;color:#dc2626;margin-top:4px;">${formatCurrency(exp, base)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;">
        <div style="font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700;">Balance Neto</div>
        <div style="font-size:15px;font-weight:800;color:${balance >= 0 ? '#0f172a' : '#dc2626'};margin-top:4px;">${formatCurrency(balance, base)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;">
        <div style="font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700;">Tasa de Ahorro</div>
        <div style="font-size:15px;font-weight:800;color:#2563eb;margin-top:4px;">${savingsRate.toFixed(1)}%</div>
      </div>
    </div>

    <h3 style="font-size:13px;font-weight:700;color:#0f172a;margin:0 0 8px;">Desglose de Gastos por Categoría</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead>
        <tr style="background:#0f172a;color:#ffffff;">
          <th style="padding:9px 10px;text-align:left;">Categoría</th>
          <th style="padding:9px 10px;text-align:center;">Movimientos</th>
          <th style="padding:9px 10px;text-align:center;">% del Gasto</th>
          <th style="padding:9px 10px;text-align:right;">Total (${base})</th>
        </tr>
      </thead>
      <tbody>${catRows}</tbody>
    </table>
  `;

  window.html2pdf()
    .set({
      margin: 10,
      filename: `FinAdmin-Reporte-${selectedMonth}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, backgroundColor: '#ffffff' },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    })
    .from(container)
    .save();
}
