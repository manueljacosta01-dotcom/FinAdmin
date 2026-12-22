import { formatCurrency, convertCurrency, fetchLiveRates } from './currency.js';
import {
  uid,
  todayStr,
  isFutureTransaction,
  isTransactionActive,
  loadState,
  saveState,
  saveLocalStateOnly,
  resetLocalStorageState,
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
import { importMMEXDatabase } from './mmex-import.js';
import { generateExecutivePDFReport } from './pdf-report.js';

let state = loadState();
let currentTab = 'panel';
let currentTxType = 'expense';
let editingTxId = null;
let selectedTxId = null;
let authMode = 'login';
let pendingBeneficiaryCandidate = null;
let extImportedRows = [];
let extImportedHeaders = [];

const $ = id => document.getElementById(id);

function showToast(message, type = 'success') {
  const container = $('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'error' ? 'toast-error' : type === 'info' ? 'toast-info' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function offsetDateStr(daysOffset) {
  const d = new Date();
  d.setDate(d.getDate() + Number(daysOffset));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function currentMonthStr() {
  return todayStr().slice(0, 7);
}

function sortByDateDesc(list) {
  return [...list].sort((a, b) => {
    const cmp = (b.date || '').localeCompare(a.date || '');
    if (cmp !== 0) return cmp;
    return (b.id || '').localeCompare(a.id || '');
  });
}

function round2(n) {
  return Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
}

function getAccountBalance(accountId) {
  const acc = state.accounts.find(a => a.id === accountId);
  if (!acc) return 0;
  let bal = Number(acc.initialBalance) || 0;
  state.transactions.forEach(tx => {
    if (!isTransactionActive(tx)) return;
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
  return round2(bal);
}

// ================= AUTH =================
function updatePasswordRulesUI() {
  const pwd = $('auth-password').value || '';
  const lenEl = $('auth-pwd-req-len');
  const mixEl = $('auth-pwd-req-mix');
  const hasLen = pwd.length >= 6;
  const hasMix = /[a-zA-Z]/.test(pwd) && /\d/.test(pwd);

  lenEl.textContent = `• Mínimo 6 caracteres (${pwd.length}/6)`;
  lenEl.className = hasLen ? 'rule-ok' : '';
  mixEl.textContent = hasMix ? '✓ Incluye letras y números' : '• Recomendado: letras y números';
  mixEl.className = hasMix ? 'rule-ok' : '';
}

function clearAuthForm() {
  $('auth-form').reset();
  $('auth-email').value = '';
  $('auth-password').value = '';
  $('auth-name').value = '';
  updatePasswordRulesUI();
}

function initAuth() {
  clearAuthForm();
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
      const isReg = authMode === 'register';
      $('auth-name-group').classList.toggle('hidden', !isReg);
      $('auth-password-rules').classList.toggle('hidden', !isReg);
      $('auth-name').required = isReg;
      $('auth-submit-btn').textContent = isReg ? 'Crear Cuenta en la Nube' : 'Acceder a la Nube (Supabase)';
      updatePasswordRulesUI();
    });
  });

  $('auth-password').addEventListener('input', updatePasswordRulesUI);
  $('auth-clear-btn').addEventListener('click', () => {
    clearAuthForm();
    $('auth-email').focus();
    showToast('Campos limpiados', 'info');
  });

  $('auth-form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    const name = $('auth-name').value.trim();

    if (authMode === 'register' && name.length < 3) {
      showToast('El nombre debe tener al menos 3 caracteres.', 'error');
      return;
    }
    if (password.length < 6) {
      showToast('La contraseña requiere mínimo 6 caracteres.', 'error');
      return;
    }

    try {
      if (authMode === 'login') {
        const session = await signInCloud(email, password);
        clearAuthForm();
        await enterApp(session);
      } else {
        await signUpCloud(email, password, name);
        clearAuthForm();
        showToast('Cuenta creada. Revisa tu correo para confirmar.', 'info');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('demo-mode-btn').addEventListener('click', async () => {
    clearAuthForm();
    const session = startLocalDemoSession('Usuario Demo');
    await enterApp(session);
    showToast('Sesión iniciada en Modo Local / Demo');
  });

  $('logout-btn').addEventListener('click', async () => {
    const prevSession = getSession();
    await signOut();
    if (prevSession?.mode === 'cloud') {
      resetLocalStorageState();
      state = loadState();
    }
    clearAuthForm();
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
      state = {
        ...cloudData,
        beneficiaries: Array.isArray(cloudData.beneficiaries) ? cloudData.beneficiaries : []
      };
      saveLocalStateOnly(state);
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

// ================= TAB 1: PANEL (SOLO INFORMACIÓN) =================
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
    if (!isTransactionActive(tx) || tx.type === 'transfer') return;
    if ((tx.date || '').slice(0, 7) !== thisMonth) return;
    const acc = accMap[tx.sourceAccountId];
    const curr = acc ? acc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') monthIncome += val;
    else if (tx.type === 'expense') monthExpense += val;
  });

  const monthBalance = round2(monthIncome - monthExpense);
  $('hero-net-worth').textContent = formatCurrency(round2(netWorth), base);
  $('hero-month-income').textContent = formatCurrency(round2(monthIncome), base);
  $('hero-month-expense').textContent = formatCurrency(round2(monthExpense), base);
  const balEl = $('hero-month-balance');
  balEl.textContent = formatCurrency(monthBalance, base);
  balEl.className = `metric-value ${monthBalance >= 0 ? 'text-emerald' : 'text-red'}`;

  // Accounts Grid (Informativo)
  const grid = $('accounts-grid');
  grid.innerHTML = '';
  if (!state.accounts.length) {
    grid.innerHTML = `<div class="card"><p class="text-muted">No hay cuentas creadas. Ve a <strong>Gestión</strong> para agregar una cuenta.</p></div>`;
  } else {
    state.accounts.forEach(acc => {
      const bal = getAccountBalance(acc.id);
      const equiv = convertCurrency(bal, acc.currency, base, state.rates);
      const card = document.createElement('div');
      card.className = 'account-card';
      card.innerHTML = `
        <div>
          <div class="account-card-top">
            <span class="badge badge-blue">${escapeHtml(acc.type)}</span>
            <span class="badge badge-slate">${escapeHtml(acc.currency)}</span>
          </div>
          <div class="account-name">${escapeHtml(acc.name)}</div>
        </div>
        <div>
          <div class="account-balance ${bal < 0 ? 'text-red' : ''}">${formatCurrency(bal, acc.currency)}</div>
          <div class="account-equiv">${acc.currency !== base ? `≈ ${formatCurrency(equiv, base)}` : 'Moneda base'}</div>
        </div>
        <div class="account-card-actions">
          <button type="button" class="btn-link view-acc-tx" data-acc-id="${acc.id}">Ver Movimientos →</button>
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

  // Transacciones Futuras (inactivas) + Recurrentes Próximas
  const recList = $('recurring-list');
  recList.innerHTML = '';
  const futureTxs = state.transactions
    .filter(tx => tx.status !== 'void' && isFutureTransaction(tx))
    .map(tx => {
      const acc = accMap[tx.sourceAccountId];
      return {
        title: tx.payee || (tx.type === 'transfer' ? 'Transferencia Futura' : 'Movimiento Futuro'),
        dueDate: tx.date,
        amount: tx.amount,
        currency: acc ? acc.currency : base,
        type: tx.type,
        tag: 'Programada · Inactiva'
      };
    });

  const combinedUpcoming = [
    ...futureTxs,
    ...state.recurring.map(r => ({ ...r, tag: 'Recurrente' }))
  ].sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

  if (!combinedUpcoming.length) {
    recList.innerHTML = '<p class="text-muted">Sin transacciones futuras ni recurrentes próximas.</p>';
  } else {
    combinedUpcoming.forEach(r => {
      const colorClass = r.type === 'income' ? 'text-emerald' : r.type === 'expense' ? 'text-red' : 'text-blue';
      const sign = r.type === 'income' ? '+' : r.type === 'expense' ? '-' : '⇄ ';
      const item = document.createElement('div');
      item.className = 'mini-item';
      item.innerHTML = `
        <div class="mini-item-left">
          <span class="mini-item-title">${escapeHtml(r.title)} <span class="badge badge-amber" style="margin-left:6px;">${r.tag}</span></span>
          <span class="mini-item-sub">Fecha: ${r.dueDate}</span>
        </div>
        <span class="${colorClass}" style="font-weight:700;">
          ${sign}${formatCurrency(r.amount, r.currency)}
        </span>
      `;
      recList.appendChild(item);
    });
  }

  // Últimos 5 movimientos activos ordenados cronológicamente por fecha
  const recentList = $('recent-tx-list');
  recentList.innerHTML = '';
  const sorted = sortByDateDesc(state.transactions.filter(tx => !isFutureTransaction(tx))).slice(0, 5);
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
          <span class="mini-item-title">${escapeHtml(tx.payee || (tx.type === 'transfer' ? 'Transferencia' : 'Sin beneficiario'))}</span>
          <span class="mini-item-sub">${tx.date} · ${escapeHtml(acc ? acc.name : 'Cuenta')}</span>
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
function populatePayeesDatalist() {
  const dl = $('tx-payees-datalist');
  if (!dl) return;
  dl.innerHTML = '';
  (state.beneficiaries || []).forEach(b => {
    const opt = document.createElement('option');
    opt.value = b.name;
    dl.appendChild(opt);
  });
}

function updateFutureDateNotice() {
  const val = $('tx-date').value;
  const isFut = Boolean(val && val > todayStr());
  $('tx-future-notice').classList.toggle('hidden', !isFut);
}

function populateRegisterForm() {
  const srcSelect = $('tx-source-account');
  const dstSelect = $('tx-dest-account');
  const prevSrc = srcSelect.value;
  const prevDst = dstSelect.value;

  srcSelect.innerHTML = '';
  dstSelect.innerHTML = '';

  state.accounts.forEach(acc => {
    srcSelect.add(new Option(`${acc.name} (${acc.currency})`, acc.id));
    dstSelect.add(new Option(`${acc.name} (${acc.currency})`, acc.id));
  });

  if (prevSrc && state.accounts.some(a => a.id === prevSrc)) srcSelect.value = prevSrc;
  if (prevDst && state.accounts.some(a => a.id === prevDst)) dstSelect.value = prevDst;
  else if (state.accounts.length > 1) dstSelect.selectedIndex = 1;

  if (!$('tx-date').value) {
    $('tx-date').value = todayStr();
    $('tx-date-preset').value = '0';
  }

  populateCategoriesSelect();
  populatePayeesDatalist();
  updateTransferFxUI();
  updateFutureDateNotice();
}

function populateCategoriesSelect() {
  const catSelect = $('tx-category');
  const cats = state.categories.filter(c => c.type === (currentTxType === 'income' ? 'income' : 'expense'));
  catSelect.innerHTML = '';
  cats.forEach(c => {
    catSelect.add(new Option(c.name, c.id));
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

function applyBeneficiaryDefaults() {
  const hint = $('tx-payee-autofill-hint');
  const name = ($('tx-payee').value || '').trim().toLowerCase();
  if (!name || currentTxType === 'transfer') {
    hint.classList.add('hidden');
    return;
  }

  const ben = (state.beneficiaries || []).find(b => b.name.toLowerCase() === name);
  if (!ben || !ben.defaultCategoryId) {
    hint.classList.add('hidden');
    return;
  }

  const cat = state.categories.find(c => c.id === ben.defaultCategoryId);
  if (!cat) {
    hint.classList.add('hidden');
    return;
  }

  // Si la categoría por defecto corresponde a otro tipo, cambiar automáticamente la pestaña de tipo si no estamos editando
  if (cat.type !== currentTxType && !editingTxId) {
    currentTxType = cat.type;
    document.querySelectorAll('.tx-type-tab').forEach(t => t.classList.toggle('active', t.dataset.txType === currentTxType));
    populateCategoriesSelect();
    updateTransferFxUI();
  }

  if (Array.from($('tx-category').options).some(o => o.value === cat.id)) {
    $('tx-category').value = cat.id;
    populateSubcategoriesSelect();
    if (ben.defaultSubcategory && Array.from($('tx-subcategory').options).some(o => o.value === ben.defaultSubcategory)) {
      $('tx-subcategory').value = ben.defaultSubcategory;
    }
    hint.textContent = `✓ Categoría predeterminada aplicada: ${cat.name}${ben.defaultSubcategory ? ' / ' + ben.defaultSubcategory : ''}`;
    hint.classList.remove('hidden');
  } else {
    hint.classList.add('hidden');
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
function initColumnResizers(tableId = 'movimientos-table') {
  const table = $(tableId);
  if (!table) return;
  const headers = table.querySelectorAll('thead th');
  headers.forEach(th => {
    if (th.querySelector('.col-resizer')) return;
    const resizer = document.createElement('div');
    resizer.className = 'col-resizer';
    th.appendChild(resizer);

    let startX = 0;
    let startWidth = 0;

    const onMouseMove = e => {
      const nextWidth = Math.max(70, startWidth + (e.pageX - startX));
      th.style.width = `${nextWidth}px`;
      th.style.minWidth = `${nextWidth}px`;
    };

    const onMouseUp = () => {
      resizer.classList.remove('resizing');
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    resizer.addEventListener('mousedown', e => {
      e.preventDefault();
      startX = e.pageX;
      startWidth = th.offsetWidth;
      resizer.classList.add('resizing');
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  });
}

function renderTransactionsTab() {
  const fAcc = $('filter-account');
  const fCat = $('filter-category');
  const prevAcc = fAcc.value || 'ALL';
  const prevCat = fCat.value || 'ALL';

  fAcc.innerHTML = '<option value="ALL">Todas las cuentas</option>';
  state.accounts.forEach(a => fAcc.add(new Option(`${a.name} (${a.currency})`, a.id)));
  fAcc.value = Array.from(fAcc.options).some(o => o.value === prevAcc) ? prevAcc : 'ALL';

  fCat.innerHTML = '<option value="ALL">Todas las categorías</option>';
  state.categories.forEach(c => fCat.add(new Option(c.name, c.id)));
  fCat.value = Array.from(fCat.options).some(o => o.value === prevCat) ? prevCat : 'ALL';

  const search = ($('filter-search').value || '').toLowerCase();
  const accFilter = fAcc.value;
  const catFilter = fCat.value;
  const currFilter = $('filter-currency').value;
  const typeFilter = $('filter-type').value;
  const fromDate = $('filter-from').value;
  const toDate = $('filter-to').value;

  const accMap = Object.fromEntries(state.accounts.map(a => [a.id, a]));
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));

  const filtered = sortByDateDesc(
    state.transactions.filter(tx => {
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
    })
  );

  let sumInc = 0;
  let sumExp = 0;
  const base = state.baseCurrency;

  filtered.forEach(tx => {
    if (!isTransactionActive(tx) || tx.type === 'transfer') return;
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
  if (selectedTxId && !filtered.some(t => t.id === selectedTxId)) {
    selectedTxId = null;
  }
  updateMovActionBar();

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 28px; color: var(--text-secondary);">No se encontraron movimientos con los filtros actuales.</td></tr>`;
    initColumnResizers('movimientos-table');
    return;
  }

  filtered.forEach(tx => {
    const srcAcc = accMap[tx.sourceAccountId];
    const dstAcc = tx.destAccountId ? accMap[tx.destAccountId] : null;
    const curr = srcAcc ? srcAcc.currency : base;
    const cat = tx.categoryId ? catMap[tx.categoryId] : null;
    const future = isFutureTransaction(tx);

    const typeBadge = tx.type === 'income'
      ? '<span class="badge badge-emerald">Ingreso</span>'
      : tx.type === 'expense'
        ? '<span class="badge badge-red">Gasto</span>'
        : '<span class="badge badge-blue">Transferencia</span>';

    const statusBadge = future
      ? '<span class="badge badge-amber" title="Fecha futura: programada e inactiva hasta cumplirse la fecha">Programada · Inactiva</span>'
      : tx.status === 'reconciled'
        ? '<span class="badge badge-emerald">Conciliado</span>'
        : tx.status === 'pending'
          ? '<span class="badge badge-amber">Pendiente</span>'
          : '<span class="badge badge-slate">Nulo</span>';

    const amountClass = tx.type === 'income' ? 'text-emerald' : tx.type === 'expense' ? 'text-red' : 'text-blue';
    const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '⇄ ';
    const accDisplay = `${srcAcc ? srcAcc.name : '—'}${dstAcc ? ` → ${dstAcc.name}` : ''}`;
    const catDisplay = cat ? cat.name : '—';
    const payeeText = tx.payee || '—';
    const noteText = tx.note || '';

    const tr = document.createElement('tr');
    tr.dataset.txId = tx.id;
    if (tx.id === selectedTxId) tr.classList.add('tx-row-selected');
    tr.innerHTML = `
      <td>${escapeHtml(tx.date)}</td>
      <td>${typeBadge}</td>
      <td class="cell-ellipsis" title="${escapeHtml(accDisplay)}">${escapeHtml(accDisplay)}</td>
      <td title="${escapeHtml(catDisplay + (tx.subcategory ? ' / ' + tx.subcategory : ''))}">${escapeHtml(catDisplay)}${tx.subcategory ? `<div class="mini-item-sub">${escapeHtml(tx.subcategory)}</div>` : ''}</td>
      <td title="${escapeHtml(payeeText + (noteText ? ' — ' + noteText : ''))}">
        <div class="cell-ellipsis" style="font-weight:600;">${escapeHtml(payeeText)}</div>
        ${noteText ? `<div class="mini-item-sub cell-ellipsis">${escapeHtml(noteText)}</div>` : ''}
      </td>
      <td>${statusBadge}</td>
      <td class="text-right ${amountClass}" style="font-weight:700; white-space:nowrap;">${sign}${formatCurrency(tx.amount, curr)}</td>
      <td class="text-right">
        <div class="action-btns">
          <button type="button" class="icon-btn toggle-rec-btn" data-id="${tx.id}" title="Conciliar / Pendiente">✓</button>
          <button type="button" class="icon-btn edit-tx-btn" data-id="${tx.id}" title="Editar movimiento">✏️</button>
          <button type="button" class="icon-btn dup-tx-btn" data-id="${tx.id}" title="Duplicar movimiento">📋</button>
          <button type="button" class="icon-btn del-tx-btn" data-id="${tx.id}" title="Eliminar movimiento">🗑️</button>
        </div>
      </td>
    `;

    tr.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      selectedTxId = tx.id;
      tbody.querySelectorAll('tr').forEach(row => row.classList.toggle('tx-row-selected', row.dataset.txId === selectedTxId));
      updateMovActionBar();
    });

    tr.addEventListener('dblclick', e => {
      if (e.target.closest('button')) return;
      selectedTxId = tx.id;
      loadTxIntoRegisterForm(tx.id, 'edit');
    });

    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.toggle-rec-btn').forEach(b => {
    b.addEventListener('click', () => {
      const tx = state.transactions.find(t => t.id === b.dataset.id);
      if (!tx) return;
      if (isFutureTransaction(tx)) {
        showToast('Este movimiento es programado a fecha futura y permanecerá inactivo hasta esa fecha.', 'info');
        return;
      }
      tx.status = tx.status === 'reconciled' ? 'pending' : 'reconciled';
      saveState(state);
      renderAll();
      showToast('Estado actualizado');
    });
  });

  tbody.querySelectorAll('.edit-tx-btn').forEach(b => {
    b.addEventListener('click', () => loadTxIntoRegisterForm(b.dataset.id, 'edit'));
  });

  tbody.querySelectorAll('.dup-tx-btn').forEach(b => {
    b.addEventListener('click', () => loadTxIntoRegisterForm(b.dataset.id, 'duplicate'));
  });

  tbody.querySelectorAll('.del-tx-btn').forEach(b => {
    b.addEventListener('click', () => deleteTxById(b.dataset.id));
  });

  initColumnResizers('movimientos-table');
}

function updateMovActionBar() {
  const hasSel = Boolean(selectedTxId);
  const editBtn = $('mov-edit-btn');
  const dupBtn = $('mov-duplicate-btn');
  const delBtn = $('mov-delete-btn');
  const infoEl = $('mov-selection-info');
  if (!editBtn || !dupBtn || !delBtn || !infoEl) return;

  editBtn.disabled = !hasSel;
  dupBtn.disabled = !hasSel;
  delBtn.disabled = !hasSel;

  if (!hasSel) {
    infoEl.textContent = 'Haz clic en un movimiento para seleccionarlo · Doble clic para editar';
    return;
  }

  const tx = state.transactions.find(t => t.id === selectedTxId);
  if (!tx) {
    infoEl.textContent = 'Haz clic en un movimiento para seleccionarlo · Doble clic para editar';
    return;
  }

  const acc = state.accounts.find(a => a.id === tx.sourceAccountId);
  const curr = acc ? acc.currency : state.baseCurrency;
  const label = tx.payee || (tx.type === 'transfer' ? 'Transferencia' : 'Movimiento');
  infoEl.textContent = `Seleccionado: ${label} · ${tx.date} (${formatCurrency(tx.amount, curr)})`;
}

function loadTxIntoRegisterForm(txId, mode = 'edit') {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;

  const isDuplicate = mode === 'duplicate';
  editingTxId = isDuplicate ? null : tx.id;
  currentTxType = tx.type;

  document.querySelectorAll('.tx-type-tab').forEach(t => t.classList.toggle('active', t.dataset.txType === tx.type));
  switchTab('registrar');
  $('tx-payee-autofill-hint').classList.add('hidden');
  $('tx-source-account').value = tx.sourceAccountId;
  if (tx.destAccountId) $('tx-dest-account').value = tx.destAccountId;
  $('tx-amount').value = tx.amount;
  if (tx.categoryId) $('tx-category').value = tx.categoryId;
  populateSubcategoriesSelect();
  if (tx.subcategory) $('tx-subcategory').value = tx.subcategory;
  $('tx-payee').value = tx.payee || '';
  $('tx-date').value = isDuplicate ? todayStr() : tx.date;
  $('tx-date-preset').value = isDuplicate ? '0' : 'custom';
  $('tx-status').value = isDuplicate && tx.status === 'void' ? 'reconciled' : tx.status;
  $('tx-note').value = tx.note || '';
  updateTransferFxUI();
  updateFutureDateNotice();

  if (tx.receivedAmount !== null && tx.receivedAmount !== undefined) {
    $('tx-received-amount').value = tx.receivedAmount;
  }

  if (isDuplicate) {
    $('tx-submit-btn').textContent = 'Guardar Movimiento';
    $('tx-cancel-edit-btn').classList.add('hidden');
    showToast('Movimiento duplicado con fecha de hoy. Revisa y guarda.', 'info');
  } else {
    $('tx-submit-btn').textContent = 'Actualizar Movimiento';
    $('tx-cancel-edit-btn').classList.remove('hidden');
  }
  setTimeout(() => $('tx-amount').focus(), 60);
}

function deleteTxById(txId) {
  if (!txId) return;
  if (!confirm('¿Eliminar este movimiento?')) return;
  state.transactions = state.transactions.filter(t => t.id !== txId);
  if (selectedTxId === txId) selectedTxId = null;
  if (editingTxId === txId) {
    editingTxId = null;
    $('register-form').reset();
    $('tx-date').value = todayStr();
    $('tx-date-preset').value = '0';
    $('tx-submit-btn').textContent = 'Guardar Movimiento';
    $('tx-cancel-edit-btn').classList.add('hidden');
  }
  saveState(state);
  renderAll();
  showToast('Movimiento eliminado y balances recalculados', 'info');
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
      if (!isTransactionActive(tx) || tx.type !== 'expense') return;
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
        <div class="budget-cat-name"><span>${escapeHtml(cat.name)}</span></div>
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
    if (!isTransactionActive(tx) || tx.type === 'transfer') return;
    if ((tx.date || '').slice(0, 7) !== selectedMonth) return;
    const acc = accMap[tx.sourceAccountId];
    const curr = acc ? acc.currency : base;
    const val = convertCurrency(tx.amount, curr, base, state.rates);
    if (tx.type === 'income') monthInc += val;
    else if (tx.type === 'expense') {
      monthExp += val;
      const cat = catMap[tx.categoryId];
      const key = cat ? cat.name : 'Sin categoría';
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
        <span><strong>#${idx + 1}</strong> ${escapeHtml(name)}</span>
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

  // Gestor de Cuentas
  const accList = $('accounts-manager-list');
  accList.innerHTML = '';
  if (!state.accounts.length) {
    accList.innerHTML = '<p class="text-muted">Sin cuentas registradas.</p>';
  } else {
    state.accounts.forEach(acc => {
      const bal = getAccountBalance(acc.id);
      const item = document.createElement('div');
      item.className = 'cat-manager-item';
      item.innerHTML = `
        <div>
          <div style="font-weight:600;">${escapeHtml(acc.name)} <span class="badge badge-blue">${escapeHtml(acc.currency)}</span></div>
          <div class="mini-item-sub">${escapeHtml(acc.type)} · Saldo: ${formatCurrency(bal, acc.currency)}</div>
        </div>
        <div class="action-btns">
          <button type="button" class="icon-btn edit-acc-mgr-btn" data-id="${acc.id}" title="Editar cuenta">✏️</button>
          <button type="button" class="icon-btn del-acc-mgr-btn" data-id="${acc.id}" title="Eliminar cuenta">🗑️</button>
        </div>
      `;
      accList.appendChild(item);
    });
  }

  accList.querySelectorAll('.edit-acc-mgr-btn').forEach(b => {
    b.addEventListener('click', () => openAccountModal(b.dataset.id));
  });
  accList.querySelectorAll('.del-acc-mgr-btn').forEach(b => {
    b.addEventListener('click', () => {
      if (!confirm('¿Eliminar esta cuenta? Sus movimientos asociados permanecerán en el historial.')) return;
      state.accounts = state.accounts.filter(a => a.id !== b.dataset.id);
      saveState(state);
      renderAll();
      showToast('Cuenta eliminada', 'info');
    });
  });

  // Gestor De Categoría (sin ícono)
  const list = $('categories-manager-list');
  list.innerHTML = '';
  state.categories.forEach(cat => {
    const item = document.createElement('div');
    item.className = 'cat-manager-item';
    item.innerHTML = `
      <div>
        <div style="font-weight:600;">${escapeHtml(cat.name)} <span class="badge ${cat.type === 'income' ? 'badge-emerald' : 'badge-red'}">${cat.type === 'income' ? 'Ingreso' : 'Gasto'}</span></div>
        <div class="mini-item-sub">${(cat.subcategories || []).map(escapeHtml).join(', ') || 'Sin subcategorías'}</div>
      </div>
      <div class="action-btns">
        <button type="button" class="icon-btn edit-cat-btn" data-id="${cat.id}" title="Editar categoría">✏️</button>
        <button type="button" class="icon-btn del-cat-btn" data-id="${cat.id}" title="Eliminar categoría">🗑️</button>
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
      const delId = b.dataset.id;
      state.categories = state.categories.filter(c => c.id !== delId);
      if (state.budgets && state.budgets[delId] !== undefined) {
        delete state.budgets[delId];
      }
      if (Array.isArray(state.beneficiaries)) {
        state.beneficiaries = state.beneficiaries.map(ben =>
          ben.defaultCategoryId === delId
            ? { ...ben, defaultCategoryId: '', defaultSubcategory: '' }
            : ben
        );
      }
      saveState(state);
      renderAll();
      showToast('Categoría eliminada', 'info');
    });
  });

  // Gestor De Beneficiarios (sin ícono, con categoría y subcategoría por defecto)
  const benList = $('beneficiaries-manager-list');
  benList.innerHTML = '';
  const catMap = Object.fromEntries(state.categories.map(c => [c.id, c]));
  const beneficiaries = state.beneficiaries || [];

  if (!beneficiaries.length) {
    benList.innerHTML = '<p class="text-muted">Sin beneficiarios registrados.</p>';
  } else {
    beneficiaries.forEach(ben => {
      const cat = catMap[ben.defaultCategoryId];
      const catText = cat
        ? `${cat.name}${ben.defaultSubcategory ? ` / ${ben.defaultSubcategory}` : ''}`
        : 'Sin categoría por defecto';
      const item = document.createElement('div');
      item.className = 'cat-manager-item';
      item.innerHTML = `
        <div>
          <div style="font-weight:600;">${escapeHtml(ben.name)}</div>
          <div class="mini-item-sub">Por defecto: ${escapeHtml(catText)}</div>
        </div>
        <div class="action-btns">
          <button type="button" class="btn btn-secondary btn-sm assign-ben-btn" data-id="${ben.id}" title="Asignar categoría y subcategoría por defecto">Categoría</button>
          <button type="button" class="icon-btn edit-ben-btn" data-id="${ben.id}" title="Editar beneficiario">✏️</button>
          <button type="button" class="icon-btn del-ben-btn" data-id="${ben.id}" title="Eliminar beneficiario">🗑️</button>
        </div>
      `;
      benList.appendChild(item);
    });
  }

  benList.querySelectorAll('.assign-ben-btn, .edit-ben-btn').forEach(b => {
    b.addEventListener('click', () => openBeneficiaryModal(b.dataset.id));
  });
  benList.querySelectorAll('.del-ben-btn').forEach(b => {
    b.addEventListener('click', () => {
      if (!confirm('¿Eliminar este beneficiario?')) return;
      state.beneficiaries = (state.beneficiaries || []).filter(x => x.id !== b.dataset.id);
      saveState(state);
      renderAll();
      showToast('Beneficiario eliminado', 'info');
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
    $('cat-type').value = cat.type;
    $('cat-subcategories').value = (cat.subcategories || []).join(', ');
  } else {
    $('category-modal-title').textContent = 'Nueva Categoría';
    $('category-form').reset();
    $('cat-id').value = '';
  }
  modal.classList.remove('hidden');
}

function populateBeneficiaryModalSubcategories(selectedSub = '') {
  const catId = $('ben-default-category').value;
  const subSel = $('ben-default-subcategory');
  subSel.innerHTML = '<option value="">— General —</option>';
  const cat = state.categories.find(c => c.id === catId);
  if (cat && Array.isArray(cat.subcategories)) {
    cat.subcategories.forEach(s => subSel.add(new Option(s, s)));
  }
  if (selectedSub && Array.from(subSel.options).some(o => o.value === selectedSub)) {
    subSel.value = selectedSub;
  }
}

function openBeneficiaryModal(benId = null) {
  const catSel = $('ben-default-category');
  catSel.innerHTML = '<option value="">— Sin categoría por defecto —</option>';
  state.categories.forEach(c => {
    catSel.add(new Option(`${c.name} (${c.type === 'income' ? 'Ingreso' : 'Gasto'})`, c.id));
  });

  if (benId) {
    const ben = (state.beneficiaries || []).find(b => b.id === benId);
    if (!ben) return;
    $('beneficiary-modal-title').textContent = 'Editar Beneficiario';
    $('ben-id').value = ben.id;
    $('ben-name').value = ben.name;
    catSel.value = ben.defaultCategoryId || '';
    populateBeneficiaryModalSubcategories(ben.defaultSubcategory || '');
  } else {
    $('beneficiary-modal-title').textContent = 'Nuevo Beneficiario';
    $('beneficiary-form').reset();
    $('ben-id').value = '';
    populateBeneficiaryModalSubcategories();
  }
  $('beneficiary-modal').classList.remove('hidden');
}

// ================= SPREADSHEET IMPORTER =================
function extParseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v || '').replace(/[^\d.,\-]/g, '').trim();
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.split(',').pop().length === 2 ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  return parseFloat(s) || 0;
}

function extParseDate(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(s);
  return !isNaN(d) ? d.toISOString().slice(0, 10) : todayStr();
}

// ================= EVENT LISTENERS =================
function bindEvents() {
  document.querySelectorAll('.nav-pill').forEach(pill => {
    pill.addEventListener('click', () => switchTab(pill.dataset.tab));
  });

  $('view-all-tx-btn').addEventListener('click', () => switchTab('movimientos'));
  $('new-account-btn').addEventListener('click', () => openAccountModal());

  // Movimientos action bar
  $('mov-new-btn').addEventListener('click', () => {
    editingTxId = null;
    currentTxType = 'expense';
    document.querySelectorAll('.tx-type-tab').forEach(t => t.classList.toggle('active', t.dataset.txType === 'expense'));
    $('register-form').reset();
    $('tx-date').value = todayStr();
    $('tx-date-preset').value = '0';
    $('tx-submit-btn').textContent = 'Guardar Movimiento';
    $('tx-cancel-edit-btn').classList.add('hidden');
    $('tx-payee-autofill-hint').classList.add('hidden');
    updateFutureDateNotice();
    switchTab('registrar');
  });
  $('mov-edit-btn').addEventListener('click', () => {
    if (selectedTxId) loadTxIntoRegisterForm(selectedTxId, 'edit');
  });
  $('mov-duplicate-btn').addEventListener('click', () => {
    if (selectedTxId) loadTxIntoRegisterForm(selectedTxId, 'duplicate');
  });
  $('mov-delete-btn').addEventListener('click', () => {
    if (selectedTxId) deleteTxById(selectedTxId);
  });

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
  $('tx-payee').addEventListener('input', applyBeneficiaryDefaults);
  $('tx-payee').addEventListener('change', applyBeneficiaryDefaults);

  $('tx-date-preset').addEventListener('change', e => {
    const v = e.target.value;
    if (v !== 'custom') {
      $('tx-date').value = offsetDateStr(Number(v));
      updateFutureDateNotice();
    }
  });

  $('tx-date').addEventListener('change', () => {
    $('tx-date-preset').value = 'custom';
    updateFutureDateNotice();
  });

  $('tx-cancel-edit-btn').addEventListener('click', () => {
    editingTxId = null;
    $('register-form').reset();
    $('tx-date').value = todayStr();
    $('tx-date-preset').value = '0';
    $('tx-submit-btn').textContent = 'Guardar Movimiento';
    $('tx-cancel-edit-btn').classList.add('hidden');
    $('tx-payee-autofill-hint').classList.add('hidden');
    updateFutureDateNotice();
  });

  $('register-form').addEventListener('submit', e => {
    e.preventDefault();
    if (!state.accounts.length) {
      showToast('Crea al menos una cuenta en Gestión primero', 'error');
      return;
    }
    const srcId = $('tx-source-account').value;
    const dstId = currentTxType === 'transfer' ? $('tx-dest-account').value : null;
    if (currentTxType === 'transfer' && srcId === dstId) {
      showToast('La cuenta origen y destino no pueden ser la misma', 'error');
      return;
    }

    const txDate = $('tx-date').value || todayStr();
    const isFut = txDate > todayStr();
    const payeeName = $('tx-payee').value.trim();
    const catId = currentTxType === 'transfer' ? null : ($('tx-category').value || null);
    const subcat = currentTxType === 'transfer' ? '' : $('tx-subcategory').value;

    const tx = {
      id: editingTxId || uid('tx'),
      type: currentTxType,
      sourceAccountId: srcId,
      destAccountId: dstId,
      amount: Number($('tx-amount').value),
      receivedAmount: currentTxType === 'transfer' && !$('transfer-fx-box').classList.contains('hidden')
        ? Number($('tx-received-amount').value) || Number($('tx-amount').value)
        : null,
      categoryId: catId,
      subcategory: subcat,
      payee: payeeName,
      date: txDate,
      status: isFut ? 'pending' : $('tx-status').value,
      note: $('tx-note').value.trim()
    };

    if (editingTxId) {
      const idx = state.transactions.findIndex(t => t.id === editingTxId);
      if (idx !== -1) state.transactions[idx] = tx;
      state.transactions = sortByDateDesc(state.transactions);
      editingTxId = null;
      $('tx-submit-btn').textContent = 'Guardar Movimiento';
      $('tx-cancel-edit-btn').classList.add('hidden');
      showToast(isFut ? 'Movimiento actualizado como programado (inactivo hasta su fecha)' : 'Movimiento actualizado');
    } else {
      state.transactions.push(tx);
      state.transactions = sortByDateDesc(state.transactions);
      showToast(isFut ? 'Movimiento futuro programado (inactivo hasta su fecha)' : 'Movimiento guardado');
    }

    saveState(state);

    // Verificar si el beneficiario no existe para preguntar si desea agregarlo
    if (currentTxType !== 'transfer' && payeeName) {
      const exists = (state.beneficiaries || []).some(b => b.name.toLowerCase() === payeeName.toLowerCase());
      if (!exists) {
        pendingBeneficiaryCandidate = {
          name: payeeName,
          defaultCategoryId: catId || '',
          defaultSubcategory: subcat || ''
        };
        const catObj = state.categories.find(c => c.id === catId);
        $('ask-ben-name').textContent = payeeName;
        $('ask-ben-cat-info').textContent = catObj
          ? `Categoría por defecto: ${catObj.name}${subcat ? ' / ' + subcat : ''}`
          : 'Sin categoría seleccionada';
        $('ask-beneficiary-modal').classList.remove('hidden');
      }
    }

    $('tx-amount').value = '';
    $('tx-payee').value = '';
    $('tx-note').value = '';
    $('tx-received-amount').value = '';
    $('tx-payee-autofill-hint').classList.add('hidden');
    $('tx-amount').focus();
    renderAll();
  });

  $('ask-ben-no-btn').addEventListener('click', () => {
    pendingBeneficiaryCandidate = null;
    $('ask-beneficiary-modal').classList.add('hidden');
  });

  $('ask-ben-yes-btn').addEventListener('click', () => {
    if (pendingBeneficiaryCandidate) {
      if (!Array.isArray(state.beneficiaries)) state.beneficiaries = [];
      state.beneficiaries.push({
        id: uid('ben'),
        ...pendingBeneficiaryCandidate
      });
      saveState(state);
      renderAll();
      showToast(`Beneficiario "${pendingBeneficiaryCandidate.name}" agregado`);
      pendingBeneficiaryCandidate = null;
    }
    $('ask-beneficiary-modal').classList.add('hidden');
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

  // Gestión: Moneda & Tasas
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
    } catch {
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

  // Categoría (sin ícono)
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

  // Beneficiarios (sin ícono, con categoría y subcategoría por defecto)
  $('add-beneficiary-btn').addEventListener('click', () => openBeneficiaryModal());
  $('ben-default-category').addEventListener('change', () => populateBeneficiaryModalSubcategories());
  $('beneficiary-form').addEventListener('submit', e => {
    e.preventDefault();
    const id = $('ben-id').value;
    const name = $('ben-name').value.trim();
    if (!name) return;
    if (!Array.isArray(state.beneficiaries)) state.beneficiaries = [];

    const duplicate = state.beneficiaries.some(
      b => b.name.toLowerCase() === name.toLowerCase() && b.id !== id
    );
    if (duplicate) {
      showToast('Ya existe un beneficiario con ese nombre', 'error');
      return;
    }

    const payload = {
      id: id || uid('ben'),
      name,
      defaultCategoryId: $('ben-default-category').value,
      defaultSubcategory: $('ben-default-subcategory').value
    };
    if (id) {
      const idx = state.beneficiaries.findIndex(b => b.id === id);
      if (idx !== -1) state.beneficiaries[idx] = payload;
    } else {
      state.beneficiaries.push(payload);
    }
    saveState(state);
    $('beneficiary-modal').classList.add('hidden');
    renderAll();
    showToast(id ? 'Beneficiario actualizado' : 'Beneficiario creado');
  });

  // Export JSON / CSV
  $('export-json-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `finadmin-respaldo-${todayStr()}.json`;
    a.click();
    showToast('Respaldo JSON descargado');
  });

  $('export-csv-btn').addEventListener('click', () => {
    const csv = exportTransactionsToCSV(state);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `finadmin-movimientos-${todayStr()}.csv`;
    a.click();
    showToast('Archivo CSV exportado');
  });

  // Import JSON
  const importJsonData = raw => {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed.accounts || !parsed.transactions) throw new Error('Estructura inválida');
      state = {
        ...parsed,
        beneficiaries: Array.isArray(parsed.beneficiaries) ? parsed.beneficiaries : []
      };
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

  // Import CSV / Excel (SheetJS)
  $('open-import-spreadsheet-btn').addEventListener('click', () => {
    if (!state.accounts.length) return showToast('Crea una cuenta en Gestión primero', 'error');
    $('import-spreadsheet-file').click();
  });

  $('import-spreadsheet-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      return showToast('Cargando librería Excel/CSV, intenta en un segundo...', 'info');
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const wb = window.XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
        .filter(r => r.some(c => String(c).trim() !== ''));
      if (rows.length < 2) return showToast('Archivo sin datos válidos', 'error');

      extImportedHeaders = rows[0].map((h, i) => String(h).trim() || `Col ${i + 1}`);
      extImportedRows = rows.slice(1);

      $('import-file-info').textContent = `${file.name} · ${extImportedRows.length} filas detectadas`;
      $('import-preview-head').innerHTML = `<tr>${extImportedHeaders.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`;
      $('import-preview-body').innerHTML = extImportedRows.slice(0, 5)
        .map(r => `<tr>${extImportedHeaders.map((_, i) => `<td>${escapeHtml(r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : (r[i] ?? ''))}</td>`).join('')}</tr>`)
        .join('');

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

  $('confirm-import-spreadsheet-btn').addEventListener('click', () => {
    const accId = $('map-target-account').value;
    const status = $('map-default-status').value || 'reconciled';
    const dIdx = Number($('map-col-date').value);
    const pIdx = Number($('map-col-payee').value);
    const cIdx = Number($('map-col-category').value);
    const aIdx = Number($('map-col-amount').value);
    const crIdx = Number($('map-col-credit').value);
    const dbIdx = Number($('map-col-debit').value);

    if (dIdx < 0 || (aIdx < 0 && crIdx < 0 && dbIdx < 0)) {
      return showToast('Selecciona Fecha y Monto (o Crédito/Débito)', 'error');
    }

    let added = 0;
    extImportedRows.forEach(r => {
      let type = 'expense';
      let amt = 0;
      if (crIdx >= 0 || dbIdx >= 0) {
        const cr = crIdx >= 0 ? Math.abs(extParseNum(r[crIdx])) : 0;
        const db = dbIdx >= 0 ? Math.abs(extParseNum(r[dbIdx])) : 0;
        if (cr > 0) { type = 'income'; amt = cr; }
        else if (db > 0) { type = 'expense'; amt = db; }
      } else {
        const v = extParseNum(r[aIdx]);
        if (v > 0) { type = 'income'; amt = v; }
        else if (v < 0) { type = 'expense'; amt = Math.abs(v); }
      }
      if (amt <= 0) return;

      const catName = cIdx >= 0 ? String(r[cIdx] || '').toLowerCase().trim() : '';
      const cat = state.categories.find(c => c.name.toLowerCase() === catName) || state.categories.find(c => c.type === type);

      state.transactions.push({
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
    state.transactions = sortByDateDesc(state.transactions);
    saveState(state);
    $('import-spreadsheet-modal').classList.add('hidden');
    $('import-spreadsheet-file').value = '';
    renderAll();
    showToast(`¡${added} movimientos importados!`);
  });

  // Import Money Manager EX (.mmb / .db / .sqlite)
  $('open-import-mmb-btn').addEventListener('click', () => {
    $('import-mmb-file').click();
  });

  $('import-mmb-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        showToast('Leyendo base de datos MMEX (.mmb)...', 'info');
        const { nextState, summary } = await importMMEXDatabase(ev.target.result, state);
        nextState.transactions = sortByDateDesc(nextState.transactions);
        state = nextState;
        saveState(state);
        renderAll();
        const skippedMsg = summary.skipped ? ` (${summary.skipped} duplicados omitidos)` : '';
        showToast(
          `MMEX importado: +${summary.accounts} cuentas, +${summary.categories} categorías, +${summary.beneficiaries} beneficiarios, +${summary.transactions} movimientos${skippedMsg}.`
        );
      } catch (err) {
        showToast(err.message || 'Error al leer archivo .mmb', 'error');
      } finally {
        $('import-mmb-file').value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  });

  // PDF Report
  $('download-pdf-btn').addEventListener('click', () => {
    try {
      const selectedMonth = $('reports-month-input').value || currentMonthStr();
      generateExecutivePDFReport(state, selectedMonth);
      showToast('Descargando Reporte PDF...');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Risk Zone (Double confirmation)
  $('load-demo-btn').addEventListener('click', () => {
    if (!confirm('¿Cargar datos de demostración? Esto reemplazará tus datos actuales.')) return;
    if (!confirm('Confirmación final: ¿Seguro que deseas sobrescribir con datos demo?')) return;
    selectedTxId = null;
    state = createDemoState();
    saveState(state);
    renderAll();
    showToast('Datos de demostración cargados');
  });

  $('clear-transactions-btn').addEventListener('click', () => {
    if (!confirm('⚠️ ¿Deseas eliminar TODOS los movimientos registrados?\n\nSe conservarán intactas tus cuentas, categorías, subcategorías, presupuestos y beneficiarios.')) return;
    state.transactions = [];
    selectedTxId = null;
    editingTxId = null;
    $('register-form').reset();
    $('tx-date').value = todayStr();
    $('tx-date-preset').value = '0';
    $('tx-submit-btn').textContent = 'Guardar Movimiento';
    $('tx-cancel-edit-btn').classList.add('hidden');
    saveState(state);
    renderAll();
    showToast('Todos los movimientos fueron eliminados; cuentas y catálogos conservados', 'info');
  });

  $('clear-all-btn').addEventListener('click', () => {
    if (!confirm('⚠️ ¿Borrar TODO el historial, cuentas, beneficiarios y presupuestos?')) return;
    if (!confirm('Última advertencia: Esta acción no se puede deshacer. ¿Continuar?')) return;
    selectedTxId = null;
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
