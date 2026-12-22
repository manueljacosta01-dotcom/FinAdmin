import { convertCurrency, formatCurrency } from './currency.js';
import { isTransactionActive } from './storage.js';

let barChartInstance = null;
let doughnutChartInstance = null;

export function renderReportsCharts(state, selectedMonth) {
  if (typeof window.Chart === 'undefined') return;

  const base = state.baseCurrency;
  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));

  // 1. Últimos 6 meses: Ingresos vs Gastos
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('es-DO', { month: 'short', year: '2-digit' });
    months.push({ key, label, income: 0, expense: 0 });
  }

  state.transactions.forEach(tx => {
    if (!isTransactionActive(tx) || tx.type === 'transfer') return;
    const txMonth = (tx.date || '').slice(0, 7);
    const bucket = months.find(m => m.key === txMonth);
    if (!bucket) return;
    const acc = accMap[tx.sourceAccountId];
    const curr = acc ? acc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') bucket.income += val;
    else if (tx.type === 'expense') bucket.expense += val;
  });

  const barCtx = document.getElementById('bar-chart-canvas');
  if (barCtx) {
    if (barChartInstance) barChartInstance.destroy();
    barChartInstance = new window.Chart(barCtx, {
      type: 'bar',
      data: {
        labels: months.map(m => m.label),
        datasets: [
          {
            label: 'Ingresos',
            data: months.map(m => Number(m.income.toFixed(2))),
            backgroundColor: '#10B981',
            borderRadius: 6
          },
          {
            label: 'Gastos',
            data: months.map(m => Number(m.expense.toFixed(2))),
            backgroundColor: '#EF4444',
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#94A3B8', font: { family: 'Inter, system-ui, sans-serif' } } },
          tooltip: {
            backgroundColor: '#0F172A',
            borderColor: '#1E293B',
            borderWidth: 1,
            titleColor: '#FFFFFF',
            bodyColor: '#94A3B8',
            callbacks: {
              label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.raw, base)}`
            }
          }
        },
        scales: {
          x: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(30, 41, 59, 0.5)' } },
          y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(30, 41, 59, 0.5)' } }
        }
      }
    });
  }

  // 2. Distribución de Gastos por Categoría (mes seleccionado)
  const catTotals = {};
  state.transactions.forEach(tx => {
    if (!isTransactionActive(tx) || tx.type !== 'expense') return;
    if ((tx.date || '').slice(0, 7) !== selectedMonth) return;
    const acc = accMap[tx.sourceAccountId];
    const curr = acc ? acc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    const cat = catMap[tx.categoryId];
    const label = cat ? cat.name : 'Sin categoría';
    catTotals[label] = (catTotals[label] || 0) + val;
  });

  const labels = Object.keys(catTotals);
  const values = Object.values(catTotals).map(v => Number(v.toFixed(2)));
  const palette = ['#10B981', '#2563EB', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4'];

  const doughCtx = document.getElementById('doughnut-chart-canvas');
  if (doughCtx) {
    if (doughnutChartInstance) doughnutChartInstance.destroy();
    doughnutChartInstance = new window.Chart(doughCtx, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['Sin gastos registrados'],
        datasets: [{
          data: values.length ? values : [1],
          backgroundColor: labels.length ? palette.slice(0, labels.length) : ['#1E293B'],
          borderColor: '#0F172A',
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#94A3B8', padding: 14, font: { family: 'Inter, system-ui, sans-serif' } }
          },
          tooltip: {
            backgroundColor: '#0F172A',
            borderColor: '#1E293B',
            borderWidth: 1,
            callbacks: {
              label: ctx => labels.length ? `${ctx.label}: ${formatCurrency(ctx.raw, base)}` : 'Sin datos'
            }
          }
        }
      }
    });
  }
}
