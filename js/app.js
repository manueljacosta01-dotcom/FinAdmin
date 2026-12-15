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
  signOut,
  pullCloudState
} from './supabase.js';
import { renderReportsCharts } from './charts.js';

let state = loadState();
let currentTab = 'panel';
let currentTxType = 'expense';
let editingTxId = null;
let authMode = 'login';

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

async function enterApp(session) {
  $('auth-screen').classList.add('hidden');
  $('app-shell').classList.remove('hidden');
  $('user-display-name').textContent = session.user?.name || 'Usuario';
  const badge = $('connection-badge');
  const text = $('connection-text');
  if (session.mode === 'cloud') {
    badge.className = 'status-badge status-online';
    text.textContent = 'En Línea';
    const cloudData = await pullCloudState();
    if (cloudData && cloudData.accounts) {
      state = cloudData;
      localStorage.setItem('finadmin_state_v1', JSON.stringify(state));
    } else {
      saveState(state);
    }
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
      recentList.appendChild(item);
    });
  }
}

// ================= ACCOUNT MODAL =================
function openAccountModal(accountId = null) {
  const modal = $('account-modal');
  if (accountId) {
    const acc = state.accounts.find(a => a.id === accountId);
    if (!acc) return;
    $('account-modal-title').textContent = 'Editar Cuenta';
    $('account-id').value = acc.id;
    $('account-name').value = acc.name;
    $('account-type').value = acc.type;
    $('account-currency').value = acc.currency;
    $('account-initial-balance').value = acc.initialBalance;
  } else {
    $('account-modal-title').textContent = 'Nueva Cuenta';
    $('account-form').reset();
    $('account-id').value = '';
    $('account-currency').value = state.baseCurrency;
  }
  modal.classList.remove('hidden');
}

// ================= TAB 2: REGISTRAR =================
function populateRegisterForm() {
  const srcSelect = $('tx-source-account');
  const dstSelect = $('tx-dest-account');
  const prevSrc = srcSelect.value;
  const prevDst = dstSelect.value;

  srcSelect.innerHTML = '';
  dstSelect.innerHTML = '';

  state.accounts.forEach(acc => {
    const opt1 = new Option(`${acc.name} (${acc.currency})`, acc.id);
    const opt2 = new Option(`${acc.name} (${acc.currency})`, acc.id);
    srcSelect.add(opt1);
    dstSelect.add(opt2);
  });

  if (prevSrc && state.accounts.some(a => a.id === prevSrc)) srcSelect.value = prevSrc;
  if (prevDst && state.accounts.some(a => a.id === prevDst)) dstSelect.value = prevDst;
  else if (state.accounts.length > 1) dstSelect.selectedIndex = 1;

  if (!$('tx-date').value) {
    $('tx-date').value = new Date().toISOString().slice(0, 10);
  }

  populateCategoriesSelect();
  updateTransferFxUI();
}

function populateCategoriesSelect() {
  const catSelect = $('tx-category');
  const cats = state.categories.filter(c => c.type === (currentTxType === 'income' ? 'income' : 'expense'));
  catSelect.innerHTML = '';
  cats.forEach(c => {
    catSelect.add(new Option(`${c.icon} ${c.name}`, c.id));
  });
  populateSubcategoriesSelect();
}

function populateSubcategoriesSelect() {
  const subSelect = $('tx-subcategory');
  const catId = $('tx-category').value;
  const cat = state.categories.find(c => c.id === catId);
  subSelect.innerHTML = '<option value="">— General —</option>';
  if (cat && Array.isArray(cat.subcategories)) {
    cat.subcategories.forEach(s => subSelect.add(new Option(s, s)));
  }
}

function updateTransferFxUI() {
  const srcAcc = state.accounts.find(a => a.id === $('tx-source-account').value);
  const dstAcc = state.accounts.find(a => a.id === $('tx-dest-account').value);
  $('tx-amount-currency-tag').textContent = srcAcc ? srcAcc.currency : state.baseCurrency;

  const isTransfer = currentTxType === 'transfer';
  $('tx-dest-account-group').classList.toggle('hidden', !isTransfer);
  $('tx-category-row').classList.toggle('hidden', isTransfer);

  if (isTransfer && srcAcc && dstAcc && srcAcc.currency !== dstAcc.currency) {
    $('transfer-fx-box').classList.remove('hidden');
    $('tx-dest-currency-tag').textContent = dstAcc.currency;
    const rate = convertCurrency(1, srcAcc.currency, dstAcc.currency, state.rates);
    $('transfer-fx-rate-label').textContent = `1 ${srcAcc.currency} = ${rate.toFixed(4)} ${dstAcc.currency}`;
    const amt = Number($('tx-amount').value) || 0;
    $('tx-received-amount').value = amt > 0 ? (amt * rate).toFixed(2) : '';
  } else {
    $('transfer-fx-box').classList.add('hidden');
  }
}

// ================= TAB 3: MOVIMIENTOS =================
function renderTransactionsTab() {
  // Populate filter dropdowns
  const fAcc = $('filter-account');
  const fCat = $('filter-category');
  const prevAcc = fAcc.value || 'ALL';
  const prevCat = fCat.value || 'ALL';

  fAcc.innerHTML = '<option value="ALL">Todas las cuentas</option>';
  state.accounts.forEach(a => fAcc.add(new Option(`${a.name} (${a.currency})`, a.id)));
  fAcc.value = prevAcc;

  fCat.innerHTML = '<option value="ALL">Todas las categorías</option>';
  state.categories.forEach(c => fCat.add(new Option(`${c.icon} ${c.name}`, c.id)));
  fCat.value = prevCat;

  const search = ($('filter-search').value || '').toLowerCase();
  const accFilter = fAcc.value;
  const catFilter = fCat.value;
  const currFilter = $('filter-currency').value;
  const typeFilter = $('filter-type').value;
  const fromDate = $('filter-from').value;
  const toDate = $('filter-to').value;

  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));

  const filtered = state.transactions.filter(tx => {
    const srcAcc = accMap[tx.sourceAccountId];
    const curr = srcAcc ? srcAcc.currency : state.baseCurrency;
    if (accFilter !== 'ALL' && tx.sourceAccountId !== accFilter && tx.destAccountId !== accFilter) return false;
    if (catFilter !== 'ALL' && tx.categoryId !== catFilter) return false;
    if (currFilter !== 'ALL' && curr !== currFilter) return false;
    if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
    if (fromDate && tx.date < fromDate) return false;
    if (toDate && tx.date > toDate) return false;
    if (search) {
      const catName = tx.categoryId && catMap[tx.categoryId] ? catMap[tx.categoryId].name : '';
      const hay = `${tx.payee || ''} ${tx.note || ''} ${catName} ${tx.subcategory || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  let sumInc = 0;
  let sumExp = 0;
  const base = state.baseCurrency;

  filtered.forEach(tx => {
    if (tx.status === 'void' || tx.type === 'transfer') return;
    const srcAcc = accMap[tx.sourceAccountId];
    const curr = srcAcc ? srcAcc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') sumInc += val;
    else if (tx.type === 'expense') sumExp += val;
  });

  $('filter-sum-income').textContent = formatCurrency(sumInc, base);
  $('filter-sum-expense').textContent = formatCurrency(sumExp, base);
  const net = sumInc - sumExp;
  $('filter-sum-balance').textContent = formatCurrency(net, base);
  $('filter-sum-balance').className = `summary-val ${net >= 0 ? 'text-emerald' : 'text-red'}`;
  $('filter-sum-count').textContent = filtered.length;

  const tbody = $('transactions-tbody');
  tbody.innerHTML = '';
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 28px; color: var(--text-secondary);">No se encontraron movimientos con los filtros actuales.</td></tr>`;
    return;
  }

  filtered.forEach(tx => {
    const srcAcc = accMap[tx.sourceAccountId];
    const dstAcc = tx.destAccountId ? accMap[tx.destAccountId] : null;
    const curr = srcAcc ? srcAcc.currency : base;
    const cat = tx.categoryId ? catMap[tx.categoryId] : null;

    const typeBadge = tx.type === 'income'
      ? '<span class="badge badge-emerald">Ingreso</span>'
      : tx.type === 'expense'
        ? '<span class="badge badge-red">Gasto</span>'
        : '<span class="badge badge-blue">Transferencia</span>';

    const statusBadge = tx.status === 'reconciled'
      ? '<span class="badge badge-emerald">Conciliado</span>'
      : tx.status === 'pending'
        ? '<span class="badge badge-amber">Pendiente</span>'
        : '<span class="badge badge-slate">Nulo</span>';

    const amountClass = tx.type === 'income' ? 'text-emerald' : tx.type === 'expense' ? 'text-red' : 'text-blue';
    const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '⇄ ';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${tx.date}</td>
      <td>${typeBadge}</td>
      <td>${srcAcc ? srcAcc.name : '—'}${dstAcc ? ` → ${dstAcc.name}` : ''}</td>
      <td>${cat ? `${cat.icon} ${cat.name}` : '—'}${tx.subcategory ? `<div class="mini-item-sub">${tx.subcategory}</div>` : ''}</td>
      <td>
        <div style="font-weight:600;">${tx.payee || '—'}</div>
        ${tx.note ? `<div class="mini-item-sub">${tx.note}</div>` : ''}
      </td>
      <td>${statusBadge}</td>
      <td class="text-right ${amountClass}" style="font-weight:700;">${sign}${formatCurrency(tx.amount, curr)}</td>
      <td class="text-right">
        <div class="action-btns">
          <button type="button" class="icon-btn toggle-rec-btn" data-id="${tx.id}" title="Conciliar">✓</button>
          <button type="button" class="icon-btn edit-tx-btn" data-id="${tx.id}" title="Editar">✏️</button>
          <button type="button" class="icon-btn del-tx-btn" data-id="${tx.id}" title="Eliminar">🗑️</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.toggle-rec-btn').forEach(b => {
    b.addEventListener('click', () => {
      const tx = state.transactions.find(t => t.id === b.dataset.id);
      if (!tx) return;
      tx.status = tx.status === 'reconciled' ? 'pending' : 'reconciled';
      saveState(state);
      renderTransactionsTab();
      renderPanelTab();
      showToast('Estado actualizado');
    });
  });

  tbody.querySelectorAll('.edit-tx-btn').forEach(b => {
    b.addEventListener('click', () => {
      const tx = state.transactions.find(t => t.id === b.dataset.id);
      if (!tx) return;
      editingTxId = tx.id;
      currentTxType = tx.type;
      document.querySelectorAll('.tx-type-tab').forEach(t => t.classList.toggle('active', t.dataset.txType === tx.type));
      switchTab('registrar');
      $('tx-source-account').value = tx.sourceAccountId;
      if (tx.destAccountId) $('tx-dest-account').value = tx.destAccountId;
      $('tx-amount').value = tx.amount;
      if (tx.categoryId) $('tx-category').value = tx.categoryId;
      populateSubcategoriesSelect();
      if (tx.subcategory) $('tx-subcategory').value = tx.subcategory;
      $('tx-payee').value = tx.payee || '';
      $('tx-date').value = tx.date;
      $('tx-status').value = tx.status;
      $('tx-note').value = tx.note || '';
      updateTransferFxUI();
      if (tx.receivedAmount) $('tx-received-amount').value = tx.receivedAmount;
      $('tx-submit-btn').textContent = 'Actualizar Movimiento';
    });
  });

  tbody.querySelectorAll('.del-tx-btn').forEach(b => {
    b.addEventListener('click', () => {
      if (!confirm('¿Eliminar este movimiento?')) return;
      state.transactions = state.transactions.filter(t => t.id !== b.dataset.id);
      saveState(state);
      renderTransactionsTab();
      renderPanelTab();
      showToast('Movimiento eliminado', 'info');
    });
  });
}

// ================= TAB 4: PRESUPUESTOS =================
function renderBudgetsTab() {
  const base = state.baseCurrency;
  $('budget-base-curr').textContent = base;
  const monthInput = $('budget-month-input');
  if (!monthInput.value) monthInput.value = currentMonthStr();
  const selectedMonth = monthInput.value;

  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const expenseCats = state.categories.filter(c => c.type === 'expense');
  const grid = $('budgets-grid');
  grid.innerHTML = '';

  expenseCats.forEach(cat => {
    const limit = Number(state.budgets[cat.id]) || 0;
    let spent = 0;
    state.transactions.forEach(tx => {
      if (tx.status === 'void' || tx.type !== 'expense') return;
      if (tx.categoryId !== cat.id) return;
      if ((tx.date || '').slice(0, 7) !== selectedMonth) return;
      const acc = accMap[tx.sourceAccountId];
      const curr = acc ? acc.currency : base;
      spent += convertCurrency(tx.amount, curr, base, state.rates);
    });

    const pct = limit > 0 ? Math.min(100, (spent / limit) * 100) : 0;
    const rawPct = limit > 0 ? (spent / limit) * 100 : 0;
    const barClass = rawPct >= 100 ? 'progress-red' : rawPct >= 75 ? 'progress-amber' : 'progress-green';
    const available = limit - spent;

    const card = document.createElement('div');
    card.className = 'budget-card';
    card.innerHTML = `
      <div class="budget-top">
        <div class="budget-cat-name"><span>${cat.icon}</span><span>${cat.name}</span></div>
        <span class="badge ${rawPct >= 100 ? 'badge-red' : rawPct >= 75 ? 'badge-amber' : 'badge-emerald'}">
          ${limit > 0 ? `${rawPct.toFixed(0)}%` : 'Sin límite'}
        </span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${barClass}" style="width: ${pct}%"></div>
      </div>
      <div class="budget-stats">
        <span>Gastado: <strong>${formatCurrency(spent, base)}</strong></span>
        <span>Disponible: <strong class="${available < 0 ? 'text-red' : 'text-emerald'}">${formatCurrency(available, base)}</strong></span>
      </div>
      <div class="budget-limit-edit">
        <input type="number" min="0" step="100" value="${limit}" data-cat-id="${cat.id}" class="budget-limit-input" placeholder="Límite mensual" />
        <button type="button" class="btn btn-secondary btn-sm save-budget-btn" data-cat-id="${cat.id}">Guardar</button>
      </div>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll('.save-budget-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const catId = btn.dataset.catId;
      const input = grid.querySelector(`.budget-limit-input[data-cat-id="${catId}"]`);
      state.budgets[catId] = Number(input.value) || 0;
      saveState(state);
      renderBudgetsTab();
      showToast('Presupuesto actualizado');
    });
  });
}

// ================= TAB 5: REPORTES =================
function renderReportsTab() {
  const base = state.baseCurrency;
  $('reports-base-curr').textContent = base;
  const monthInput = $('reports-month-input');
  if (!monthInput.value) monthInput.value = currentMonthStr();
  const selectedMonth = monthInput.value;

  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));

  let monthInc = 0;
  let monthExp = 0;
  const catTotals = {};

  state.transactions.forEach(tx => {
    if (tx.status === 'void' || tx.type === 'transfer') return;
    if ((tx.date || '').slice(0, 7) !== selectedMonth) return;
    const acc = accMap[tx.sourceAccountId];
    const curr = acc ? acc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') monthInc += val;
    else if (tx.type === 'expense') {
      monthExp += val;
      const cat = catMap[tx.categoryId];
      const key = cat ? `${cat.icon} ${cat.name}` : 'Sin categoría';
      catTotals[key] = (catTotals[key] || 0) + val;
    }
  });

  const top3 = Object.entries(catTotals).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const topList = $('top-categories-list');
  topList.innerHTML = '';
  if (!top3.length) {
    topList.innerHTML = '<p class="text-muted">Sin gastos registrados en este mes.</p>';
  } else {
    top3.forEach(([name, total], idx) => {
      const item = document.createElement('div');
      item.className = 'top-cat-item';
      item.innerHTML = `
        <span><strong>#${idx + 1}</strong> ${name}</span>
        <span class="text-red" style="font-weight:700;">${formatCurrency(total, base)}</span>
      `;
      topList.appendChild(item);
    });
  }

  const savingsRate = monthInc > 0 ? ((monthInc - monthExp) / monthInc) * 100 : 0;
  const srEl = $('savings-rate-value');
  srEl.textContent = `${savingsRate.toFixed(1)}%`;
  srEl.className = `savings-big ${savingsRate >= 0 ? 'text-emerald' : 'text-red'}`;

  renderReportsCharts(state, selectedMonth);
}

// ================= TAB 6: GESTIÓN =================
function renderGestionTab() {
  $('base-currency-select').value = state.baseCurrency;
  $('rate-usd-dop').value = state.rates.USD_DOP;
  $('rate-eur-dop').value = state.rates.EUR_DOP;
  $('rate-eur-usd').value = state.rates.EUR_USD;
  $('rates-last-updated').textContent = `Última actualización: ${state.rates.lastUpdated || 'Caché local'}`;

  const list = $('categories-manager-list');
  list.innerHTML = '';
  state.categories.forEach(cat => {
    const item = document.createElement('div');
    item.className = 'cat-manager-item';
    item.innerHTML = `
      <div>
        <div style="font-weight:600;">${cat.icon} ${cat.name} <span class="badge ${cat.type === 'income' ? 'badge-emerald' : 'badge-red'}">${cat.type === 'income' ? 'Ingreso' : 'Gasto'}</span></div>
        <div class="mini-item-sub">${(cat.subcategories || []).join(', ') || 'Sin subcategorías'}</div>
      </div>
      <div class="action-btns">
        <button type="button" class="icon-btn edit-cat-btn" data-id="${cat.id}">✏️</button>
        <button type="button" class="icon-btn del-cat-btn" data-id="${cat.id}">🗑️</button>
      </div>
    `;
    list.appendChild(item);
  });

  list.querySelectorAll('.edit-cat-btn').forEach(b => {
    b.addEventListener('click', () => openCategoryModal(b.dataset.id));
  });
  list.querySelectorAll('.del-cat-btn').forEach(b => {
    b.addEventListener('click', () => {
      if (!confirm('¿Eliminar esta categoría?')) return;
      state.categories = state.categories.filter(c => c.id !== b.dataset.id);
      saveState(state);
      renderGestionTab();
      showToast('Categoría eliminada', 'info');
    });
  });
}

function openCategoryModal(catId = null) {
  const modal = $('category-modal');
  if (catId) {
    const cat = state.categories.find(c => c.id === catId);
    if (!cat) return;
    $('category-modal-title').textContent = 'Editar Categoría';
    $('cat-id').value = cat.id;
    $('cat-name').value = cat.name;
    $('cat-icon').value = cat.icon;
    $('cat-type').value = cat.type;
    $('cat-subcategories').value = (cat.subcategories || []).join(', ');
  } else {
    $('category-modal-title').textContent = 'Nueva Categoría';
    $('category-form').reset();
    $('cat-id').value = '';
    $('cat-icon').value = '🏷️';
  }
  modal.classList.remove('hidden');
}

// ================= EVENT LISTENERS =================
function bindEvents() {
  document.querySelectorAll('.nav-pill').forEach(pill => {
    pill.addEventListener('click', () => switchTab(pill.dataset.tab));
  });

  $('view-all-tx-btn').addEventListener('click', () => switchTab('movimientos'));
  $('new-account-btn').addEventListener('click', () => openAccountModal());

  // Close modals
  document.querySelectorAll('[data-close-modal]').forEach(el => {
    el.addEventListener('click', () => $(el.dataset.closeModal).classList.add('hidden'));
  });

  // Account Form
  $('account-form').addEventListener('submit', e => {
    e.preventDefault();
    const id = $('account-id').value;
    const payload = {
      id: id || uid('acc'),
      name: $('account-name').value.trim(),
      type: $('account-type').value,
      currency: $('account-currency').value,
      initialBalance: Number($('account-initial-balance').value) || 0
    };
    if (id) {
      const idx = state.accounts.findIndex(a => a.id === id);
      if (idx !== -1) state.accounts[idx] = payload;
    } else {
      state.accounts.push(payload);
    }
    saveState(state);
    $('account-modal').classList.add('hidden');
    renderAll();
    showToast(id ? 'Cuenta actualizada' : 'Cuenta creada');
  });

  // Register Form
  document.querySelectorAll('.tx-type-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tx-type-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentTxType = tab.dataset.txType;
      populateCategoriesSelect();
      updateTransferFxUI();
    });
  });

  $('tx-source-account').addEventListener('change', updateTransferFxUI);
  $('tx-dest-account').addEventListener('change', updateTransferFxUI);
  $('tx-amount').addEventListener('input', updateTransferFxUI);
  $('tx-category').addEventListener('change', populateSubcategoriesSelect);

  $('register-form').addEventListener('submit', e => {
    e.preventDefault();
    if (!state.accounts.length) {
      showToast('Crea al menos una cuenta primero', 'error');
      return;
    }
    const srcId = $('tx-source-account').value;
    const dstId = currentTxType === 'transfer' ? $('tx-dest-account').value : null;
    if (currentTxType === 'transfer' && srcId === dstId) {
      showToast('La cuenta origen y destino no pueden ser la misma', 'error');
      return;
    }

    const tx = {
      id: editingTxId || uid('tx'),
      type: currentTxType,
      sourceAccountId: srcId,
      destAccountId: dstId,
      amount: Number($('tx-amount').value),
      receivedAmount: currentTxType === 'transfer' && !$('transfer-fx-box').classList.contains('hidden')
        ? Number($('tx-received-amount').value) || Number($('tx-amount').value)
        : null,
      categoryId: currentTxType === 'transfer' ? null : $('tx-category').value,
      subcategory: currentTxType === 'transfer' ? '' : $('tx-subcategory').value,
      payee: $('tx-payee').value.trim(),
      date: $('tx-date').value,
      status: $('tx-status').value,
      note: $('tx-note').value.trim()
    };

    if (editingTxId) {
      const idx = state.transactions.findIndex(t => t.id === editingTxId);
      if (idx !== -1) state.transactions[idx] = tx;
      editingTxId = null;
      $('tx-submit-btn').textContent = 'Guardar Movimiento';
      showToast('Movimiento actualizado');
    } else {
      state.transactions.unshift(tx);
      showToast('Movimiento guardado');
    }

    saveState(state);
    $('tx-amount').value = '';
    $('tx-payee').value = '';
    $('tx-note').value = '';
    $('tx-received-amount').value = '';
    $('tx-amount').focus();
    renderPanelTab();
  });

  // Filters
  ['filter-search', 'filter-account', 'filter-category', 'filter-currency', 'filter-type', 'filter-from', 'filter-to'].forEach(id => {
    $(id).addEventListener('input', renderTransactionsTab);
    $(id).addEventListener('change', renderTransactionsTab);
  });

  $('reset-filters-btn').addEventListener('click', () => {
    $('filter-search').value = '';
    $('filter-account').value = 'ALL';
    $('filter-category').value = 'ALL';
    $('filter-currency').value = 'ALL';
    $('filter-type').value = 'ALL';
    $('filter-from').value = '';
    $('filter-to').value = '';
    renderTransactionsTab();
  });

  // Budgets & Reports month pickers
  $('budget-month-input').addEventListener('change', renderBudgetsTab);
  $('reports-month-input').addEventListener('change', renderReportsTab);

  // Gestión
  $('base-currency-select').addEventListener('change', e => {
    state.baseCurrency = e.target.value;
    saveState(state);
    renderAll();
    showToast(`Moneda base cambiada a ${state.baseCurrency}`);
  });

  $('fetch-rates-btn').addEventListener('click', async () => {
    const btn = $('fetch-rates-btn');
    btn.disabled = true;
    btn.textContent = 'Actualizando...';
    try {
      const live = await fetchLiveRates();
      state.rates = live;
      saveState(state);
      renderAll();
      showToast('Tasas de cambio actualizadas en vivo');
    } catch (err) {
      showToast('No se pudieron obtener tasas en vivo; usando caché local', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 Actualizar Tasas en Vivo';
    }
  });

  $('save-rates-btn').addEventListener('click', () => {
    state.rates = {
      USD_DOP: Number($('rate-usd-dop').value) || 60.5,
      EUR_DOP: Number($('rate-eur-dop').value) || 65.2,
      EUR_USD: Number($('rate-eur-usd').value) || 1.08,
      lastUpdated: `Manual (${new Date().toLocaleString('es-DO')})`
    };
    saveState(state);
    renderAll();
    showToast('Tasas manuales guardadas');
  });

  $('add-category-btn').addEventListener('click', () => openCategoryModal());
  $('category-form').addEventListener('submit', e => {
    e.preventDefault();
    const id = $('cat-id').value;
    const subs = $('cat-subcategories').value
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const payload = {
      id: id || uid('cat'),
      name: $('cat-name').value.trim(),
      icon: $('cat-icon').value.trim() || '🏷️',
      type: $('cat-type').value,
      subcategories: subs
    };
    if (id) {
      const idx = state.categories.findIndex(c => c.id === id);
      if (idx !== -1) state.categories[idx] = payload;
    } else {
      state.categories.push(payload);
    }
    saveState(state);
    $('category-modal').classList.add('hidden');
    renderAll();
    showToast('Categoría guardada');
  });

  // Export JSON / CSV
  $('export-json-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `finadmin-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('Respaldo JSON descargado');
  });

  $('export-csv-btn').addEventListener('click', () => {
    const csv = exportTransactionsToCSV(state);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `finadmin-movimientos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    showToast('Archivo CSV exportado');
  });

  // Import JSON
  const importJsonData = raw => {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed.accounts || !parsed.transactions) throw new Error('Estructura inválida');
      state = parsed;
      saveState(state);
      renderAll();
      showToast('Base de datos importada correctamente');
    } catch {
      showToast('JSON inválido. Verifica el formato.', 'error');
    }
  };

  $('import-json-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => importJsonData(ev.target.result);
    reader.readAsText(file);
  });

  $('import-json-btn').addEventListener('click', () => {
    const raw = $('import-json-text').value.trim();
    if (!raw) return showToast('Pega un JSON primero', 'error');
    importJsonData(raw);
  });

  // Risk Zone (Double confirmation)
  $('load-demo-btn').addEventListener('click', () => {
    if (!confirm('¿Cargar datos de demostración? Esto reemplazará tus datos actuales.')) return;
    if (!confirm('Confirmación final: ¿Seguro que deseas sobrescribir con datos demo?')) return;
    state = createDemoState();
    saveState(state);
    renderAll();
    showToast('Datos de demostración cargados');
  });

  $('clear-all-btn').addEventListener('click', () => {
    if (!confirm('⚠️ ¿Borrar TODO el historial, cuentas y presupuestos?')) return;
    if (!confirm('Última advertencia: Esta acción no se puede deshacer. ¿Continuar?')) return;
    state = clearAllState();
    renderAll();
    showToast('Historial borrado por completo', 'info');
  });
}

// Init
document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  initAuth();
});

// ================= EXTENSIONES: REPORTE PDF E IMPORTADOR CSV/EXCEL =================
let extImportedRows = [];
let extImportedHeaders = [];

function extGeneratePDF() {
  if (typeof window.html2pdf === 'undefined') {
    showToast('Cargando librería PDF, intenta en un segundo...', 'info');
    return;
  }
  const base = state.baseCurrency;
  const month = $('reports-month-input').value || currentMonthStr();
  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));
  let inc = 0, exp = 0;
  const cats = {};

  state.transactions.forEach(tx => {
    if (tx.status === 'void' || tx.type === 'transfer' || (tx.date || '').slice(0, 7) !== month) return;
    const curr = accMap[tx.sourceAccountId]?.currency || base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') inc += val;
    else if (tx.type === 'expense') {
      exp += val;
      const k = catMap[tx.categoryId]?.name || 'Sin categoría';
      cats[k] = (cats[k] || 0) + val;
    }
  });

  const catHtml = Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([n, v]) =>
    `<tr><td style="padding:7px;border-bottom:1px solid #e2e8f0;">${n}</td><td style="padding:7px;border-bottom:1px solid #e2e8f0;text-align:right;color:#dc2626;font-weight:700;">${formatCurrency(v, base)}</td></tr>`
  ).join('') || '<tr><td colspan="2" style="padding:10px;text-align:center;">Sin gastos en este mes</td></tr>';

  const box = document.createElement('div');
  box.style.cssText = 'font-family:Arial,sans-serif;color:#0f172a;background:#fff;padding:24px;';
  box.innerHTML = `
    <div style="border-bottom:3px solid #10b981;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;">
      <div><strong style="font-size:22px;">Fin<span style="color:#10b981;">Admin</span></strong><div style="font-size:10px;color:#64748b;">REPORTE FINANCIERO EJECUTIVO</div></div>
      <div style="text-align:right;font-size:12px;">Período: <strong>${month}</strong><br>Moneda: <strong>${base}</strong></div>
    </div>
    <p style="font-size:13px;"><strong>Ingresos:</strong> ${formatCurrency(inc, base)} &nbsp;|&nbsp; <strong>Gastos:</strong> ${formatCurrency(exp, base)} &nbsp;|&nbsp; <strong>Balance:</strong> ${formatCurrency(inc - exp, base)}</p>
    <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:12px;">
      <thead><tr style="background:#0f172a;color:#fff;"><th style="padding:8px;text-align:left;">Categoría</th><th style="padding:8px;text-align:right;">Total (${base})</th></tr></thead>
      <tbody>${catHtml}</tbody>
    </table>`;

  window.html2pdf().set({ margin: 10, filename: `FinAdmin-${month}.pdf`, html2canvas: { scale: 2 } }).from(box).save();
  showToast('Descargando Reporte PDF...');
}

function extParseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v || '').replace(/[^\d.,\-]/g, '').trim();
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.split(',').pop().length === 2 ? s.replace(',', '.') : s.replace(/,/g, '');
  return parseFloat(s) || 0;
}

function extParseDate(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(s);
  return !isNaN(d) ? d.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
}

document.addEventListener('DOMContentLoaded', () => {
  $('download-pdf-btn')?.addEventListener('click', extGeneratePDF);

  $('open-import-spreadsheet-btn')?.addEventListener('click', () => {
    if (!state.accounts.length) return showToast('Crea una cuenta primero', 'error');
    $('import-spreadsheet-file').click();
  });

  $('import-spreadsheet-file')?.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file || typeof window.XLSX === 'undefined') return;
    const reader = new FileReader();
    reader.onload = ev => {
      const wb = window.XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }).filter(r => r.some(c => String(c).trim() !== ''));
      if (rows.length < 2) return showToast('Archivo sin datos válidos', 'error');
      extImportedHeaders = rows[0].map((h, i) => String(h).trim() || `Col ${i + 1}`);
      extImportedRows = rows.slice(1);

      $('import-file-info').textContent = `${file.name} · ${extImportedRows.length} filas detectadas`;
      $('import-preview-head').innerHTML = `<tr>${extImportedHeaders.map(h => `<th>${h}</th>`).join('')}</tr>`;
      $('import-preview-body').innerHTML = extImportedRows.slice(0, 5).map(r => `<tr>${extImportedHeaders.map((_, i) => `<td>${r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : (r[i] ?? '')}</td>`).join('')}</tr>`).join('');

      const accSel = $('map-target-account');
      accSel.innerHTML = '';
      state.accounts.forEach(a => accSel.add(new Option(`${a.name} (${a.currency})`, a.id)));

      ['map-col-date', 'map-col-payee', 'map-col-category', 'map-col-amount', 'map-col-credit', 'map-col-debit'].forEach(id => {
        const s = $(id);
        s.innerHTML = '<option value="-1">— Ninguna —</option>';
        extImportedHeaders.forEach((h, i) => s.add(new Option(h, String(i))));
      });

      extImportedHeaders.forEach((h, i) => {
        const l = h.toLowerCase();
        if (l.includes('fecha') || l.includes('date')) $('map-col-date').value = String(i);
        if (l.includes('benef') || l.includes('descrip') || l.includes('concepto') || l.includes('payee')) $('map-col-payee').value = String(i);
        if (l.includes('categ')) $('map-col-category').value = String(i);
        if (l.includes('monto') || l.includes('amount') || l.includes('importe')) $('map-col-amount').value = String(i);
        if (l.includes('crédito') || l.includes('credito') || l.includes('ingreso') || l.includes('credit')) $('map-col-credit').value = String(i);
        if (l.includes('débito') || l.includes('debito') || l.includes('gasto') || l.includes('debit')) $('map-col-debit').value = String(i);
      });

      $('import-spreadsheet-modal').classList.remove('hidden');
    };
    reader.readAsArrayBuffer(file);
  });

  $('confirm-import-spreadsheet-btn')?.addEventListener('click', () => {
    const accId = $('map-target-account').value;
    const status = $('map-default-status').value || 'reconciled';
    const dIdx = Number($('map-col-date').value);
    const pIdx = Number($('map-col-payee').value);
    const cIdx = Number($('map-col-category').value);
    const aIdx = Number($('map-col-amount').value);
    const crIdx = Number($('map-col-credit').value);
    const dbIdx = Number($('map-col-debit').value);

    if (dIdx < 0 || (aIdx < 0 && crIdx < 0 && dbIdx < 0)) return showToast('Selecciona Fecha y Monto (o Crédito/Débito)', 'error');

    let added = 0;
    extImportedRows.forEach(r => {
      let type = 'expense', amt = 0;
      if (crIdx >= 0 || dbIdx >= 0) {
        const cr = crIdx >= 0 ? Math.abs(extParseNum(r[crIdx])) : 0;
        const db = dbIdx >= 0 ? Math.abs(extParseNum(r[dbIdx])) : 0;
        if (cr > 0) { type = 'income'; amt = cr; } else if (db > 0) { type = 'expense'; amt = db; }
      } else {
        const v = extParseNum(r[aIdx]);
        if (v > 0) { type = 'income'; amt = v; } else if (v < 0) { type = 'expense'; amt = Math.abs(v); }
      }
      if (amt <= 0) return;

      const catName = cIdx >= 0 ? String(r[cIdx] || '').toLowerCase().trim() : '';
      const cat = state.categories.find(c => c.name.toLowerCase() === catName) || state.categories.find(c => c.type === type);

      state.transactions.unshift({
        id: uid('tx'),
        type,
        sourceAccountId: accId,
        destAccountId: null,
        amount: amt,
        receivedAmount: null,
        categoryId: cat ? cat.id : null,
        subcategory: '',
        payee: pIdx >= 0 ? String(r[pIdx] || 'Importado').trim() : 'Importado',
        date: extParseDate(r[dIdx]),
        status,
        note: 'Importado CSV/Excel'
      });
      added++;
    });

    if (!added) return showToast('No se hallaron montos válidos', 'error');
    saveState(state);
    $('import-spreadsheet-modal').classList.add('hidden');
    $('import-spreadsheet-file').value = '';
    renderAll();
    showToast(`¡${added} movimientos importados!`);
  });
});

