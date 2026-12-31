/**
 * Aruntala Caffe POS — Layer Penyimpanan Lokal IndexedDB + Engine Operasional Offline
 * Menyimpan seluruh master menu, modifier, bahan baku, resep BOM, log stok,
 * shift, kas laci, transaksi, detail KDS, audit log, dan antrean sync_queue.
 */
(function (ns) {
  var DB_NAME = 'AruntalaPOS_IDB';
  var DB_VERSION = 1;
  var dbInstance = null;

  var STORE_CONFIGS = [
    { name: 'meta', keyPath: 'key' },
    { name: 'pengaturan', keyPath: 'key' },
    { name: 'users', keyPath: 'user_id' },
    { name: 'menu', keyPath: 'menu_id' },
    { name: 'modifiers', keyPath: 'modifier_id' },
    { name: 'bahan', keyPath: 'bahan_id' },
    { name: 'resep', keyPath: 'id', autoIncrement: true },
    { name: 'members', keyPath: 'member_id' },
    { name: 'promos', keyPath: 'promo_id' },
    { name: 'suppliers', keyPath: 'supplier_id' },
    { name: 'shifts', keyPath: 'shift_id' },
    { name: 'kas_laci', keyPath: 'kas_id' },
    { name: 'transactions', keyPath: 'tx_id' },
    { name: 'detail_items', keyPath: 'detail_id' },
    { name: 'log_stok', keyPath: 'log_id' },
    { name: 'audit_log', keyPath: 'log_id' },
    { name: 'sync_queue', keyPath: 'queue_id' }
  ];

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        STORE_CONFIGS.forEach(function (cfg) {
          if (!db.objectStoreNames.contains(cfg.name)) {
            db.createObjectStore(cfg.name, { keyPath: cfg.keyPath, autoIncrement: Boolean(cfg.autoIncrement) });
          }
        });
      };
      req.onsuccess = function (e) {
        dbInstance = e.target.result;
        resolve(dbInstance);
      };
      req.onerror = function (e) {
        reject(e.target.error || new Error('Gagal membuka IndexedDB'));
      };
    });
  }

  function txStore(storeName, mode) {
    return openDB().then(function (db) {
      return db.transaction(storeName, mode || 'readonly').objectStore(storeName);
    });
  }

  function getAll(storeName) {
    return txStore(storeName, 'readonly').then(function (store) {
      return new Promise(function (resolve, reject) {
        var req = store.getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function get(storeName, key) {
    return txStore(storeName, 'readonly').then(function (store) {
      return new Promise(function (resolve, reject) {
        var req = store.get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function put(storeName, value) {
    return txStore(storeName, 'readwrite').then(function (store) {
      return new Promise(function (resolve, reject) {
        var req = store.put(value);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function del(storeName, key) {
    return txStore(storeName, 'readwrite').then(function (store) {
      return new Promise(function (resolve, reject) {
        var req = store.delete(key);
        req.onsuccess = function () { resolve(true); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function clear(storeName) {
    return txStore(storeName, 'readwrite').then(function (store) {
      return new Promise(function (resolve, reject) {
        var req = store.clear();
        req.onsuccess = function () { resolve(true); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function replaceAll(storeName, items) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tr = db.transaction(storeName, 'readwrite');
        var store = tr.objectStore(storeName);
        store.clear();
        (items || []).forEach(function (it) { store.put(it); });
        tr.oncomplete = function () { resolve(true); };
        tr.onerror = function () { reject(tr.error); };
      });
    });
  }

  // Timezone WIB helper (Asia/Jakarta, UTC+7)
  function nowWIBParts(dateObj) {
    var d = dateObj || new Date();
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false
    }).formatToParts(d);
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    if (map.hour === '24') map.hour = '00';
    return map;
  }

  function nowWIB(dateObj) {
    var p = nowWIBParts(dateObj);
    return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ':' + p.second;
  }

  function todayWIB(dateObj) {
    var p = nowWIBParts(dateObj);
    return p.year + '-' + p.month + '-' + p.day;
  }

  function shortDateWIB(dateObj) {
    var p = nowWIBParts(dateObj);
    return p.year.slice(-2) + p.month + p.day;
  }

  function genId(prefix) {
    var rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    return prefix + '-' + shortDateWIB() + '-' + rand;
  }

  async function seedIfEmpty() {
    var existingMenu = await getAll('menu');
    if (existingMenu.length > 0) return false;

    var pengaturanArr = Object.keys(ns.DEFAULT_SETTINGS).map(function (k) {
      return { key: k, value: ns.DEFAULT_SETTINGS[k] };
    });
    await replaceAll('pengaturan', pengaturanArr);
    await put('meta', { key: 'deviceConfig', value: Object.assign({}, ns.DEFAULT_DEVICE_CONFIG) });
    await replaceAll('users', ns.SEED.users);
    await replaceAll('menu', ns.SEED.menu);
    await replaceAll('modifiers', ns.SEED.modifiers);
    await replaceAll('bahan', ns.SEED.bahan);
    await replaceAll('resep', ns.SEED.resep.map(function (r, idx) {
      return Object.assign({ id: idx + 1 }, r);
    }));
    await replaceAll('members', ns.SEED.members);
    await replaceAll('promos', ns.SEED.promos);
    await replaceAll('suppliers', ns.SEED.suppliers);

    // Log stok awal sesuai seed bahan baku
    var ts = nowWIB();
    var initLogs = ns.SEED.bahan.map(function (b, idx) {
      return {
        log_id: 'LOG-INIT-' + String(idx + 1).padStart(3, '0'),
        waktu: ts,
        bahan_id: b.bahan_id,
        tipe: 'PURCHASE',
        qty_ubah: b.stok_sistem,
        ref_id: 'STOK-AWAL',
        harga_beli_satuan: b.harga_satuan_avg,
        catatan: 'Stok awal pembukaan Aruntala Caffe',
        user_id: 'USR-OWNER'
      };
    });
    await replaceAll('log_stok', initLogs);
    return true;
  }

  async function resetToSeed() {
    var names = ['pengaturan', 'users', 'menu', 'modifiers', 'bahan', 'resep', 'members', 'promos', 'suppliers', 'shifts', 'kas_laci', 'transactions', 'detail_items', 'log_stok', 'audit_log', 'sync_queue'];
    for (var i = 0; i < names.length; i++) {
      await clear(names[i]);
    }
    await seedIfEmpty();
  }

  async function getSettingsMap() {
    var rows = await getAll('pengaturan');
    var map = Object.assign({}, ns.DEFAULT_SETTINGS);
    rows.forEach(function (r) { map[r.key] = String(r.value); });
    return map;
  }

  async function saveSettingsMap(map) {
    var entries = Object.keys(map).map(function (k) {
      return { key: k, value: String(map[k]) };
    });
    await replaceAll('pengaturan', entries);
  }

  async function getDeviceConfig() {
    var rec = await get('meta', 'deviceConfig');
    return Object.assign({}, ns.DEFAULT_DEVICE_CONFIG, rec ? rec.value : {});
  }

  async function saveDeviceConfig(cfg) {
    await put('meta', { key: 'deviceConfig', value: Object.assign({}, ns.DEFAULT_DEVICE_CONFIG, cfg) });
  }

  // Nomor antrean (A-001) & struk (T1-261231-001) reset otomatis setiap tanggal WIB baru / shift
  async function nextNumbers(settings) {
    var today = todayWIB();
    var shortD = shortDateWIB();
    var prefixQ = (settings.prefix_antrean || 'A').trim() || 'A';
    var devCode = (settings.kode_perangkat || 'T1').trim() || 'T1';
    var rec = await get('meta', 'counters');
    var counters = (rec && rec.value) || { date: today, seq: 0 };
    if (counters.date !== today) {
      counters = { date: today, seq: 0 };
    }
    counters.seq += 1;
    await put('meta', { key: 'counters', value: counters });
    var pad = String(counters.seq).padStart(3, '0');
    return {
      no_antrean: prefixQ + '-' + pad,
      no_struk: devCode + '-' + shortD + '-' + pad
    };
  }

  async function enqueueSync(type, data) {
    var item = {
      queue_id: ns.crypto.uuidv4(),
      type: type,
      data: data,
      created_at: nowWIB(),
      attempts: 0,
      last_error: ''
    };
    await put('sync_queue', item);
    return item;
  }

  async function applyServerBootstrap(payload) {
    if (!payload || !payload.ok) return;
    if (payload.pengaturan) {
      await saveSettingsMap(Object.assign({}, ns.DEFAULT_SETTINGS, payload.pengaturan));
    }
    if (Array.isArray(payload.users)) await replaceAll('users', payload.users);
    if (Array.isArray(payload.menu)) await replaceAll('menu', payload.menu);
    if (Array.isArray(payload.modifiers)) await replaceAll('modifiers', payload.modifiers);
    if (Array.isArray(payload.bahan)) await replaceAll('bahan', payload.bahan);
    if (Array.isArray(payload.resep)) {
      await replaceAll('resep', payload.resep.map(function (r, idx) {
        return { id: idx + 1, menu_id: r.menu_id, bahan_id: r.bahan_id, takaran_pakai: Number(r.takaran_pakai) || 0 };
      }));
    }
    if (Array.isArray(payload.members)) await replaceAll('members', payload.members);
    if (Array.isArray(payload.promos)) await replaceAll('promos', payload.promos);
    if (Array.isArray(payload.suppliers)) await replaceAll('suppliers', payload.suppliers);

    // Pertahankan data lokal yang belum tersinkron agar tidak tertimpa sebelum batchSync selesai
    var queue = await getAll('sync_queue');
    var pendingTxIds = {};
    var pendingShiftIds = {};
    queue.forEach(function (q) {
      if (q.type === 'checkout' && q.data && q.data.tx_id) pendingTxIds[q.data.tx_id] = true;
      if (q.type === 'void_refund' && q.data && q.data.tx_id) pendingTxIds[q.data.tx_id] = true;
      if ((q.type === 'shift_open' || q.type === 'shift_close') && q.data && q.data.shift_id) pendingShiftIds[q.data.shift_id] = true;
    });

    if (Array.isArray(payload.shifts)) {
      for (var s = 0; s < payload.shifts.length; s++) {
        if (!pendingShiftIds[payload.shifts[s].shift_id]) await put('shifts', payload.shifts[s]);
      }
    }
    if (Array.isArray(payload.kas_laci)) {
      for (var k = 0; k < payload.kas_laci.length; k++) await put('kas_laci', payload.kas_laci[k]);
    }
    if (Array.isArray(payload.transactions)) {
      for (var t = 0; t < payload.transactions.length; t++) {
        if (!pendingTxIds[payload.transactions[t].tx_id]) await put('transactions', payload.transactions[t]);
      }
    }
    if (Array.isArray(payload.detail_items)) {
      for (var d = 0; d < payload.detail_items.length; d++) {
        if (!pendingTxIds[payload.detail_items[d].tx_id]) await put('detail_items', payload.detail_items[d]);
      }
    }
    if (Array.isArray(payload.log_stok)) {
      for (var l = 0; l < payload.log_stok.length; l++) await put('log_stok', payload.log_stok[l]);
    }
    if (Array.isArray(payload.audit_log)) {
      for (var a = 0; a < payload.audit_log.length; a++) await put('audit_log', payload.audit_log[a]);
    }
    await put('meta', { key: 'lastSyncAt', value: nowWIB() });
  }

  /**
   * Kalkulasi pemakaian BOM Resep + Modifier + Substitusi (replaces_bahan_id) & HPP snapshot
   */
  function calculateItemRecipeAndHpp(menuId, qty, selectedModIds, bahanMap, modMap, resepList) {
    var baseLines = resepList.filter(function (r) { return r.menu_id === menuId; });
    var replacedSet = {};
    var replacedQtyMap = {};
    var deductions = [];
    var unitHpp = 0;

    (selectedModIds || []).forEach(function (mid) {
      var mod = modMap[mid];
      if (mod && mod.replaces_bahan_id) {
        replacedSet[mod.replaces_bahan_id] = true;
      }
    });

    baseLines.forEach(function (rec) {
      if (replacedSet[rec.bahan_id]) {
        replacedQtyMap[rec.bahan_id] = Number(rec.takaran_pakai) || 0;
        return; // Lewati pemotongan bahan lama (contoh: Fresh Milk)
      }
      var b = bahanMap[rec.bahan_id];
      var cost = b ? (Number(b.harga_satuan_avg) || 0) : 0;
      var q = Number(rec.takaran_pakai) || 0;
      unitHpp += cost * q;
      deductions.push({
        bahan_id: rec.bahan_id,
        nama_bahan: b ? b.nama_bahan : rec.bahan_id,
        qty: q * qty,
        satuan: b ? b.satuan_pakai : '',
        cost: cost * q * qty,
        isSubstitution: false
      });
    });

    (selectedModIds || []).forEach(function (mid) {
      var mod = modMap[mid];
      if (!mod || !mod.bahan_id) return;
      var useQty = Number(mod.takaran_pakai) > 0
        ? Number(mod.takaran_pakai)
        : (mod.replaces_bahan_id && replacedQtyMap[mod.replaces_bahan_id] ? replacedQtyMap[mod.replaces_bahan_id] : 0);
      if (useQty <= 0) return;
      var bm = bahanMap[mod.bahan_id];
      var costMod = bm ? (Number(bm.harga_satuan_avg) || 0) : 0;
      unitHpp += costMod * useQty;
      deductions.push({
        bahan_id: mod.bahan_id,
        nama_bahan: bm ? bm.nama_bahan : mod.bahan_id,
        qty: useQty * qty,
        satuan: bm ? bm.satuan_pakai : '',
        cost: costMod * useQty * qty,
        isSubstitution: Boolean(mod.replaces_bahan_id),
        replaced_id: mod.replaces_bahan_id || ''
      });
    });

    return {
      unitHpp: Math.round(unitHpp),
      lineHpp: Math.round(unitHpp * qty),
      deductions: deductions
    };
  }

  function parseCashFromRincian(rincian) {
    if (!rincian) return 0;
    var total = 0;
    String(rincian).split('|').forEach(function (part) {
      var kv = part.split(':');
      if (kv.length >= 2 && kv[0].trim().toUpperCase() === 'CASH') {
        total += Math.round(Number(kv[1]) || 0);
      }
    });
    return total;
  }

  async function computeLocalRekap(startDate, endDate) {
    var low = String(startDate).slice(0, 10) + ' 00:00:00';
    var high = String(endDate).slice(0, 10) + ' 23:59:59';
    var txs = await getAll('transactions');
    var details = await getAll('detail_items');
    var menus = await getAll('menu');

    var omzetKotor = 0, totalDiskon = 0, totalPajak = 0, totalService = 0;
    var totalPembulatan = 0, omzetBersih = 0, totalHpp = 0, strukPaid = 0, strukVoid = 0;
    var byKanal = { DINE_IN: { count: 0, total: 0 }, TAKEAWAY: { count: 0, total: 0 }, DELIVERY: { count: 0, total: 0 } };
    var byMetode = { CASH: 0, QRIS: 0, DEBIT: 0, TRANSFER: 0, EWALLET: 0 };
    var byHour = {};
    var paidTxIds = {};

    txs.forEach(function (t) {
      var st = String(t.status || '').toUpperCase();
      if ((st === 'VOIDED' || st === 'REFUNDED') && t.waktu_buat >= low && t.waktu_buat <= high) {
        strukVoid++;
        return;
      }
      if (st !== 'PAID' || !t.waktu_bayar || t.waktu_bayar < low || t.waktu_bayar > high) return;

      paidTxIds[t.tx_id] = true;
      strukPaid++;
      omzetKotor += Math.round(Number(t.subtotal) || 0);
      totalDiskon += Math.round(Number(t.diskon_total) || 0);
      totalPajak += Math.round(Number(t.pajak) || 0);
      totalService += Math.round(Number(t.service_charge) || 0);
      totalPembulatan += Math.round(Number(t.pembulatan) || 0);
      omzetBersih += Math.round(Number(t.grand_total) || 0);
      totalHpp += Math.round(Number(t.total_hpp) || 0);

      var kn = String(t.kanal || 'DINE_IN').toUpperCase();
      if (!byKanal[kn]) byKanal[kn] = { count: 0, total: 0 };
      byKanal[kn].count++;
      byKanal[kn].total += Math.round(Number(t.grand_total) || 0);

      String(t.rincian_bayar || '').split('|').forEach(function (p) {
        var kv = p.split(':');
        if (kv.length >= 2) {
          var mk = kv[0].trim().toUpperCase();
          byMetode[mk] = (byMetode[mk] || 0) + Math.round(Number(kv[1]) || 0);
        }
      });

      var hh = t.waktu_bayar.length >= 13 ? t.waktu_bayar.slice(11, 13) : '00';
      if (!byHour[hh]) byHour[hh] = { count: 0, total: 0 };
      byHour[hh].count++;
      byHour[hh].total += Math.round(Number(t.grand_total) || 0);
    });

    var itemAgg = {};
    menus.forEach(function (m) {
      if (!m.aktif) return;
      itemAgg[m.nama_tampil] = { nama: m.nama_tampil, qty: 0, omzet: 0, hpp: 0 };
    });
    details.forEach(function (d) {
      if (!paidTxIds[d.tx_id]) return;
      if (!itemAgg[d.nama_menu_snapshot]) {
        itemAgg[d.nama_menu_snapshot] = { nama: d.nama_menu_snapshot, qty: 0, omzet: 0, hpp: 0 };
      }
      itemAgg[d.nama_menu_snapshot].qty += Number(d.qty) || 0;
      itemAgg[d.nama_menu_snapshot].omzet += Number(d.subtotal_item) || 0;
      itemAgg[d.nama_menu_snapshot].hpp += Number(d.hpp_item) || 0;
    });

    var arr = Object.keys(itemAgg).map(function (k) { return itemAgg[k]; });
    var labaKotor = omzetBersih - totalPajak - totalService - totalHpp;
    return {
      startDate: startDate,
      endDate: endDate,
      omzetKotor: omzetKotor,
      totalDiskon: totalDiskon,
      totalPajak: totalPajak,
      totalService: totalService,
      totalPembulatan: totalPembulatan,
      omzetBersih: omzetBersih,
      totalHpp: totalHpp,
      labaKotor: labaKotor,
      marginPercent: (omzetKotor - totalDiskon) > 0 ? Math.round((labaKotor / (omzetKotor - totalDiskon)) * 1000) / 10 : 0,
      strukPaid: strukPaid,
      strukVoid: strukVoid,
      aov: strukPaid > 0 ? Math.round(omzetBersih / strukPaid) : 0,
      byKanal: byKanal,
      byMetode: byMetode,
      byHour: byHour,
      top10: arr.slice().sort(function (a, b) { return b.qty - a.qty; }).slice(0, 10),
      slowMoving: arr.slice().sort(function (a, b) { return a.qty - b.qty; }).slice(0, 10)
    };
  }

  async function exportAllBackup() {
    var stores = ['pengaturan', 'menu', 'modifiers', 'bahan', 'resep', 'members', 'promos', 'suppliers', 'shifts', 'kas_laci', 'transactions', 'detail_items', 'log_stok', 'audit_log', 'sync_queue'];
    var out = { exported_at: nowWIB(), app: 'Aruntala Caffe POS' };
    for (var i = 0; i < stores.length; i++) {
      out[stores[i]] = await getAll(stores[i]);
    }
    return out;
  }

  ns.db = {
    openDB: openDB,
    getAll: getAll,
    get: get,
    put: put,
    del: del,
    clear: clear,
    replaceAll: replaceAll,
    seedIfEmpty: seedIfEmpty,
    resetToSeed: resetToSeed,
    getSettingsMap: getSettingsMap,
    saveSettingsMap: saveSettingsMap,
    getDeviceConfig: getDeviceConfig,
    saveDeviceConfig: saveDeviceConfig,
    nextNumbers: nextNumbers,
    enqueueSync: enqueueSync,
    applyServerBootstrap: applyServerBootstrap,
    calculateItemRecipeAndHpp: calculateItemRecipeAndHpp,
    parseCashFromRincian: parseCashFromRincian,
    computeLocalRekap: computeLocalRekap,
    exportAllBackup: exportAllBackup,
    nowWIB: nowWIB,
    todayWIB: todayWIB,
    genId: genId
  };
})(window.Aruntala = window.Aruntala || {});
