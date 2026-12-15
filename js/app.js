import { formatCurrency, convertCurrency, fetchLiveRates } from './currency.js';
import {
  uid,
  loadState,
  saveState,
  createDemoState,
  clearAllState,
  exportTransactionsToCSV
} from './storage.js';
import {
  getSession,
  startLocalDemoSession,
  signInCloud,
  signUpCloud,
  signOut
} from './supabase.js';
import { renderReportsCharts } from './charts.js';

let state = loadState();
let currentTab = 'panel';
let currentTxType = 'expense';
let editingTxId = null;
let authMode = 'login';
let importedRows = [];
let importedHeaders = [];

// DOM Helpers
const $ = id => document.getElementById(id);

function showToast(message, type = 'success') {
  const container = $('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'error' ? 'toast-error' : type === 'info' ? 'toast-info' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}

function getAccountBalance(accountId) {
  const acc = state.accounts.find(a => a.id === accountId);
  if (!acc) return 0;
  let bal = Number(acc.initialBalance) || 0;
  state.transactions.forEach(tx => {
    if (tx.status === 'void') return;
    if (tx.type === 'income' && tx.sourceAccountId === accountId) {
      bal += Number(tx.amount) || 0;
    } else if (tx.type === 'expense' && tx.sourceAccountId === accountId) {
      bal -= Number(tx.amount) || 0;
    } else if (tx.type === 'transfer') {
      if (tx.sourceAccountId === accountId) bal -= Number(tx.amount) || 0;
      if (tx.destAccountId === accountId) {
        bal += Number(tx.receivedAmount ?? tx.amount) || 0;
      }
    }
  });
  return bal;
}

function currentMonthStr() {
  return new Date().toISOString().slice(0, 7);
}

// ================= AUTH =================
function initAuth() {
  const session = getSession();
  if (session) {
    enterApp(session);
  } else {
    $('auth-screen').classList.remove('hidden');
    $('app-shell').classList.add('hidden');
  }

  document.querySelectorAll('.auth-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.auth-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      authMode = btn.dataset.authMode;
      $('auth-name-group').classList.toggle('hidden', authMode !== 'register');
      $('auth-submit-btn').textContent = authMode === 'login' ? 'Acceder a la Nube (Supabase)' : 'Crear Cuenta en la Nube';
    });
  });

  $('auth-form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    const name = $('auth-name').value.trim();
    try {
      if (authMode === 'login') {
        const session = await signInCloud(email, password);
        enterApp(session);
      } else {
        await signUpCloud(email, password, name);
        showToast('Cuenta creada. Revisa tu correo para confirmar.', 'info');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('demo-mode-btn').addEventListener('click', () => {
    const session = startLocalDemoSession('Usuario Demo');
    enterApp(session);
    showToast('Sesión iniciada en Modo Local / Demo');
  });

  $('logout-btn').addEventListener('click', () => {
    signOut();
    $('app-shell').classList.add('hidden');
    $('auth-screen').classList.remove('hidden');
    showToast('Sesión cerrada', 'info');
  });
}

function enterApp(session) {
  $('auth-screen').classList.add('hidden');
  $('app-shell').classList.remove('hidden');
  $('user-display-name').textContent = session.user?.name || 'Usuario';
  const badge = $('connection-badge');
  const text = $('connection-text');
  if (session.mode === 'cloud') {
    badge.className = 'status-badge status-online';
    text.textContent = 'En Línea';
  } else {
    badge.className = 'status-badge status-local';
    text.textContent = 'Modo Local';
  }
  renderAll();
}

// ================= NAVIGATION =================
function switchTab(tabName) {
  currentTab = tabName;
  document.querySelectorAll('.nav-pill').forEach(p => {
    p.classList.toggle('active', p.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-section').forEach(s => {
    s.classList.toggle('active', s.id === `tab-${tabName}`);
  });

  if (tabName === 'registrar') {
    populateRegisterForm();
    setTimeout(() => $('tx-amount').focus(), 60);
  } else if (tabName === 'movimientos') {
    renderTransactionsTab();
  } else if (tabName === 'presupuestos') {
    renderBudgetsTab();
  } else if (tabName === 'reportes') {
    renderReportsTab();
  } else if (tabName === 'gestion') {
    renderGestionTab();
  } else {
    renderPanelTab();
  }
}

function renderAll() {
  renderPanelTab();
  populateRegisterForm();
  renderTransactionsTab();
  renderBudgetsTab();
  renderReportsTab();
  renderGestionTab();
}

// ================= TAB 1: PANEL =================
function renderPanelTab() {
  const base = state.baseCurrency;
  $('hero-base-currency').textContent = base;

  let netWorth = 0;
  state.accounts.forEach(acc => {
    const bal = getAccountBalance(acc.id);
    netWorth += convertCurrency(bal, acc.currency, base, state.rates);
  });

  const thisMonth = currentMonthStr();
  let monthIncome = 0;
  let monthExpense = 0;
  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));

  state.transactions.forEach(tx => {
    if (tx.status === 'void' || tx.type === 'transfer') return;
    if ((tx.date || '').slice(0, 7) !== thisMonth) return;
    const acc = accMap[tx.sourceAccountId];
    const curr = acc ? acc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') monthIncome += val;
    else if (tx.type === 'expense') monthExpense += val;
  });

  const monthBalance = monthIncome - monthExpense;
  $('hero-net-worth').textContent = formatCurrency(netWorth, base);
  $('hero-month-income').textContent = formatCurrency(monthIncome, base);
  $('hero-month-expense').textContent = formatCurrency(monthExpense, base);
  const balEl = $('hero-month-balance');
  balEl.textContent = formatCurrency(monthBalance, base);
  balEl.className = `metric-value ${monthBalance >= 0 ? 'text-emerald' : 'text-red'}`;

  // Accounts Grid
  const grid = $('accounts-grid');
  grid.innerHTML = '';
  if (!state.accounts.length) {
    grid.innerHTML = `<div class="card"><p class="text-muted">No hay cuentas creadas. Haz clic en "+ Nueva Cuenta".</p></div>`;
  } else {
    state.accounts.forEach(acc => {
      const bal = getAccountBalance(acc.id);
      const equiv = convertCurrency(bal, acc.currency, base, state.rates);
      const card = document.createElement('div');
      card.className = 'account-card';
      card.innerHTML = `
        <div>
          <div class="account-card-top">
            <span class="badge badge-blue">${acc.type}</span>
            <span class="badge badge-slate">${acc.currency}</span>
          </div>
          <div class="account-name">${acc.name}</div>
        </div>
        <div>
          <div class="account-balance ${bal < 0 ? 'text-red' : ''}">${formatCurrency(bal, acc.currency)}</div>
          <div class="account-equiv">${acc.currency !== base ? `≈ ${formatCurrency(equiv, base)}` : 'Moneda base'}</div>
        </div>
        <div class="account-card-actions">
          <button type="button" class="btn-link view-acc-tx" data-acc-id="${acc.id}">Ver Movimientos →</button>
          <button type="button" class="icon-btn edit-acc-btn" data-acc-id="${acc.id}" title="Editar cuenta">✏️</button>
        </div>
      `;
      grid.appendChild(card);
    });
  }

  grid.querySelectorAll('.view-acc-tx').forEach(btn => {
    btn.addEventListener('click', () => {
      $('filter-account').value = btn.dataset.accId;
      switchTab('movimientos');
    });
  });

  grid.querySelectorAll('.edit-acc-btn').forEach(btn => {
    btn.addEventListener('click', () => openAccountModal(btn.dataset.accId));
  });

  // Recurring
  const recList = $('recurring-list');
  recList.innerHTML = '';
  if (!state.recurring.length) {
    recList.innerHTML = '<p class="text-muted">Sin transacciones recurrentes próximas.</p>';
  } else {
    state.recurring.forEach(r => {
      const item = document.createElement('div');
      item.className = 'mini-item';
      item.innerHTML = `
        <div class="mini-item-left">
          <span class="mini-item-title">${r.title}</span>
          <span class="mini-item-sub">Vence: ${r.dueDate}</span>
        </div>
        <span class="${r.type === 'income' ? 'text-emerald' : 'text-red'}" style="font-weight:700;">
          ${r.type === 'income' ? '+' : '-'}${formatCurrency(r.amount, r.currency)}
        </span>
      `;
      recList.appendChild(item);
    });
  }

  // Last 5 transactions
  const recentList = $('recent-tx-list');
  recentList.innerHTML = '';
  const sorted = [...state.transactions].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 5);
  if (!sorted.length) {
    recentList.innerHTML = '<p class="text-muted">No hay movimientos registrados.</p>';
  } else {
    sorted.forEach(tx => {
      const acc = accMap[tx.sourceAccountId];
      const curr = acc ? acc.currency : base;
      const colorClass = tx.type === 'income' ? 'text-emerald' : tx.type === 'expense' ? 'text-red' : 'text-blue';
      const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '⇄ ';
      const item = document.createElement('div');
      item.className = 'mini-item';
      item.innerHTML = `
        <div class="mini-item-left">
          <span class="mini-item-title">${tx.payee || (tx.type === 'transfer' ? 'Transferencia' : 'Sin beneficiario')}</span>
          <span class="mini-item-sub">${tx.date} · ${acc ? acc.name : 'Cuenta'}</span>
        </div>
        <span class="${colorClass}" style="font-weight:700;">${sign}${formatCurrency(tx.amount, curr)}</span>
      `;
