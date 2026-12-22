import { uid } from './storage.js';

let sqlPromise = null;

async function getSqlEngine() {
  if (typeof window.initSqlJs === 'undefined') {
    throw new Error('La librería SQLite (sql.js) aún no ha cargado. Verifica tu conexión a internet.');
  }
  if (!sqlPromise) {
    sqlPromise = window.initSqlJs({
      locateFile: file => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${file}`
    });
  }
  return sqlPromise;
}

function queryRows(db, sql) {
  const res = db.exec(sql);
  if (!res || !res.length) return [];
  const { columns, values } = res[0];
  return values.map(row => {
    const obj = {};
    columns.forEach((col, i) => {
      obj[col.toUpperCase()] = row[i];
    });
    return obj;
  });
}

function normalizeCurrencyCode(rawSymbolOrName, fallback = 'DOP') {
  const s = String(rawSymbolOrName || '').toUpperCase();
  if (s.includes('USD') || s.includes('US$') || s.includes('DOLLAR')) return 'USD';
  if (s.includes('EUR') || s.includes('€') || s.includes('EURO')) return 'EUR';
  if (s.includes('DOP') || s.includes('RD$') || s.includes('PESO DOMINICANO')) return 'DOP';
  return fallback;
}

function mapAccountType(mmexType) {
  const t = String(mmexType || '').toLowerCase();
  if (t.includes('cash') || t.includes('efectivo')) return 'Efectivo';
  if (t.includes('credit') || t.includes('tarjeta')) return 'Tarjeta de Crédito';
  if (t.includes('invest') || t.includes('term') || t.includes('stock')) return 'Inversiones';
  if (t.includes('saving') || t.includes('ahorro')) return 'Cuenta de Ahorros';
  return 'Cuenta Corriente';
}

function mapTxStatus(mmexStatus) {
  const s = String(mmexStatus || '').toUpperCase();
  if (s === 'V') return 'void';
  if (s === 'R' || s === 'F') return 'reconciled';
  return 'pending';
}

function buildTxFingerprint(tx) {
  return [
    tx.date || '',
    tx.type || '',
    tx.sourceAccountId || '',
    tx.destAccountId || '',
    Number(tx.amount || 0).toFixed(2),
    String(tx.payee || '').trim().toLowerCase()
  ].join('|');
}

/**
 * Importa una base de datos SQLite de Money Manager EX (.mmb / .db / .sqlite)
 * sin duplicar cuentas, categorías, beneficiarios ni movimientos existentes.
 */
export async function importMMEXDatabase(arrayBuffer, currentState) {
  const SQL = await getSqlEngine();
  const db = new SQL.Database(new Uint8Array(arrayBuffer));

  try {
    const tables = new Set(
      queryRows(db, "SELECT name FROM sqlite_master WHERE type='table'").map(r => String(r.NAME).toUpperCase())
    );

    if (!tables.has('ACCOUNTLIST_V1') || !tables.has('CHECKINGACCOUNT_V1')) {
      throw new Error('El archivo no parece ser una base de datos válida de Money Manager EX (.mmb).');
    }

    // Copias profundas para no mutar currentState en caso de error
    const newAccounts = currentState.accounts.map(a => ({ ...a }));
    const newCategories = currentState.categories.map(c => ({
      ...c,
      subcategories: Array.isArray(c.subcategories) ? [...c.subcategories] : []
    }));
    const newBeneficiaries = (currentState.beneficiaries || []).map(b => ({ ...b }));
    const newTransactions = currentState.transactions.map(t => ({ ...t }));

    // 1. Currencies
    const currMap = {};
    if (tables.has('CURRENCYFORMATS_V1')) {
      queryRows(db, 'SELECT * FROM CURRENCYFORMATS_V1').forEach(c => {
        currMap[c.CURRENCYID] = normalizeCurrencyCode(
          `${c.CURRENCY_SYMBOL || ''} ${c.CURRENCYNAME || ''} ${c.PFX_SYMBOL || ''}`,
          currentState.baseCurrency
        );
      });
    }

    // 2. Accounts
    const accIdMap = {};
    queryRows(db, 'SELECT * FROM ACCOUNTLIST_V1').forEach(a => {
      const aName = String(a.ACCOUNTNAME || 'Cuenta MMEX').trim();
      const existing = newAccounts.find(x => x.name.toLowerCase() === aName.toLowerCase());
      if (existing) {
        accIdMap[a.ACCOUNTID] = existing.id;
      } else {
        const newId = uid('acc');
        accIdMap[a.ACCOUNTID] = newId;
        newAccounts.push({
          id: newId,
          name: aName,
          type: mapAccountType(a.ACCOUNTTYPE),
          currency: currMap[a.CURRENCYID] || currentState.baseCurrency,
          initialBalance: Number(a.INITIALBAL) || 0
        });
      }
    });

    // 3. Categories & Subcategories (soporta MMEX antiguo SUBCATEGORY_V1 y nuevo PARENTID)
    const catIdMap = {};
    const subNameMap = {};
    const newlyCreatedCatIds = new Set();

    if (tables.has('CATEGORY_V1')) {
      const rawCats = queryRows(db, 'SELECT * FROM CATEGORY_V1');
      const parents = rawCats.filter(c => c.PARENTID === undefined || c.PARENTID === null || Number(c.PARENTID) <= 0);
      const children = rawCats.filter(c => c.PARENTID !== undefined && c.PARENTID !== null && Number(c.PARENTID) > 0);

      parents.forEach(c => {
        const cName = String(c.CATEGNAME || 'Sin Categoría').trim();
        const existing = newCategories.find(x => x.name.toLowerCase() === cName.toLowerCase());
        if (existing) {
          catIdMap[c.CATEGID] = existing.id;
        } else {
          const newId = uid('cat');
          catIdMap[c.CATEGID] = newId;
          newlyCreatedCatIds.add(newId);
          newCategories.push({
            id: newId,
            name: cName,
            type: 'expense',
            subcategories: []
          });
        }
      });

      children.forEach(sub => {
        const parentFinId = catIdMap[sub.PARENTID];
        const parentObj = newCategories.find(x => x.id === parentFinId);
        const subName = String(sub.CATEGNAME || '').trim();
        if (parentObj && subName) {
          if (!parentObj.subcategories.some(s => s.toLowerCase() === subName.toLowerCase())) {
            parentObj.subcategories.push(subName);
          }
          catIdMap[sub.CATEGID] = parentFinId;
          subNameMap[`${sub.CATEGID}:-1`] = subName;
          subNameMap[`${sub.PARENTID}:${sub.CATEGID}`] = subName;
        }
      });
    }

    if (tables.has('SUBCATEGORY_V1')) {
      queryRows(db, 'SELECT * FROM SUBCATEGORY_V1').forEach(s => {
        const parentFinId = catIdMap[s.CATEGID];
        const parentObj = newCategories.find(x => x.id === parentFinId);
        const subName = String(s.SUBCATEGNAME || '').trim();
        if (parentObj && subName && !parentObj.subcategories.some(x => x.toLowerCase() === subName.toLowerCase())) {
          parentObj.subcategories.push(subName);
        }
        if (subName) {
          subNameMap[`${s.CATEGID}:${s.SUBCATEGID}`] = subName;
        }
      });
    }

    // 4. Beneficiaries (PAYEE_V1)
    const payeeNameMap = {};
    if (tables.has('PAYEE_V1')) {
      queryRows(db, 'SELECT * FROM PAYEE_V1').forEach(p => {
        const pName = String(p.PAYEENAME || '').trim();
        if (!pName) return;
        payeeNameMap[p.PAYEEID] = pName;
        const exists = newBeneficiaries.some(b => b.name.toLowerCase() === pName.toLowerCase());
        if (!exists) {
          newBeneficiaries.push({
            id: uid('ben'),
            name: pName,
            defaultCategoryId: catIdMap[p.CATEGID] || '',
            defaultSubcategory: subNameMap[`${p.CATEGID}:${p.SUBCATEGID}`] || ''
          });
        }
      });
    }

    // 4b. Split Transactions (SPLITTRANSACTIONS_V1) si existen
    const splitPrimaryMap = {};
    if (tables.has('SPLITTRANSACTIONS_V1')) {
      queryRows(db, 'SELECT * FROM SPLITTRANSACTIONS_V1').forEach(sp => {
        const existing = splitPrimaryMap[sp.TRANSID];
        const amt = Math.abs(Number(sp.SPLITTRANSAMOUNT) || 0);
        if (!existing || amt > existing.amt) {
          splitPrimaryMap[sp.TRANSID] = {
            categId: sp.CATEGID,
            subCategId: sp.SUBCATEGID,
            amt
          };
        }
      });
    }

    // 5. Transactions (CHECKINGACCOUNT_V1) con deduplicación
    const existingExternalIds = new Set(
      newTransactions.map(t => t.externalId).filter(Boolean)
    );
    const existingFingerprints = new Set(newTransactions.map(buildTxFingerprint));

    let importedTxCount = 0;
    let skippedTxCount = 0;
    const rawTxs = queryRows(db, 'SELECT * FROM CHECKINGACCOUNT_V1');

    rawTxs.forEach(t => {
      const code = String(t.TRANSCODE || '').toLowerCase();
      let type = 'expense';
      if (code === 'deposit') type = 'income';
      else if (code === 'transfer') type = 'transfer';

      const sourceAccountId = accIdMap[t.ACCOUNTID];
      if (!sourceAccountId) return;

      const destAccountId = type === 'transfer' ? (accIdMap[t.TOACCOUNTID] || null) : null;
      const splitInfo = Number(t.CATEGID) <= 0 ? splitPrimaryMap[t.TRANSID] : null;
      const effectiveCatId = splitInfo ? splitInfo.categId : t.CATEGID;
      const effectiveSubId = splitInfo ? splitInfo.subCategId : t.SUBCATEGID;

      const catId = type === 'transfer' ? null : (catIdMap[effectiveCatId] || null);
      const subName = subNameMap[`${effectiveCatId}:${effectiveSubId}`] || subNameMap[`${effectiveCatId}:-1`] || '';

      if (type === 'income' && catId && newlyCreatedCatIds.has(catId)) {
        const catObj = newCategories.find(c => c.id === catId);
        if (catObj && catObj.type === 'expense') {
          catObj.type = 'income';
        }
      }

      const rawDate = String(t.TRANSDATE || '').slice(0, 10);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);
      const payee = payeeNameMap[t.PAYEEID] || (type === 'transfer' ? 'Transferencia MMEX' : 'Importado MMEX');
      const amount = Math.abs(Number(t.TRANSAMOUNT) || 0);
      const extId = t.TRANSID !== undefined && t.TRANSID !== null ? `mmex_${t.TRANSID}` : null;

      const candidate = {
        id: uid('tx'),
        externalId: extId,
        type,
        sourceAccountId,
        destAccountId,
        amount,
        receivedAmount: type === 'transfer' ? Math.abs(Number(t.TOTRANSAMOUNT) || amount) : null,
        categoryId: catId,
        subcategory: subName,
        payee,
        date,
        status: mapTxStatus(t.STATUS),
        note: String(t.NOTES || '').trim()
      };

      const fp = buildTxFingerprint(candidate);
      if ((extId && existingExternalIds.has(extId)) || existingFingerprints.has(fp)) {
        skippedTxCount++;
        return;
      }

      if (extId) existingExternalIds.add(extId);
      existingFingerprints.add(fp);
      newTransactions.push(candidate);
      importedTxCount++;
    });

    return {
      nextState: {
        ...currentState,
        accounts: newAccounts,
        categories: newCategories,
        beneficiaries: newBeneficiaries,
        transactions: newTransactions
      },
      summary: {
        accounts: newAccounts.length - currentState.accounts.length,
        categories: newCategories.length - currentState.categories.length,
        beneficiaries: newBeneficiaries.length - (currentState.beneficiaries || []).length,
        transactions: importedTxCount,
        skipped: skippedTxCount
      }
    };
  } finally {
    db.close();
  }
}
