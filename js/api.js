/**
 * Aruntala Caffe POS — Klien API Google Apps Script (CORS-safe + Batch Sync)
 * Menggunakan POST Content-Type: text/plain;charset=utf-8 agar tidak memicu
 * preflight OPTIONS CORS di Google Apps Script Web App.
 */
(function (ns) {
  var isSyncing = false;
  var listeners = [];

  function onStatusChange(fn) {
    listeners.push(fn);
  }

  function emit(status) {
    listeners.forEach(function (fn) {
      try { fn(status); } catch (e) {}
    });
  }

  async function isConfigured() {
    var cfg = await ns.db.getDeviceConfig();
    return Boolean(cfg.apiUrl && cfg.apiUrl.trim() && cfg.apiToken && cfg.apiToken.trim());
  }

  async function postJson(action, payload, timeoutMs) {
    var cfg = await ns.db.getDeviceConfig();
    if (!cfg.apiUrl || !cfg.apiToken) {
      return { ok: false, offline: true, error: 'URL API / Secret Token belum dikonfigurasi.' };
    }
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs || 20000);
    try {
      var body = Object.assign({ action: action, token: cfg.apiToken.trim() }, payload || {});
      var res = await fetch(cfg.apiUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) {
        return { ok: false, error: 'HTTP ' + res.status };
      }
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      return { ok: false, offline: true, error: err.name === 'AbortError' ? 'Timeout koneksi server' : err.message };
    }
  }

  async function ping() {
    if (!navigator.onLine) {
      emit({ online: false, reason: 'browser-offline' });
      return { ok: false, offline: true };
    }
    var configured = await isConfigured();
    if (!configured) {
      emit({ online: true, standalone: true });
      return { ok: true, standalone: true };
    }
    var res = await postJson('ping', {}, 8000);
    emit({ online: Boolean(res && res.ok), standalone: false, serverTime: res && res.serverTime });
    return res;
  }

  async function forceRefreshMenu() {
    var configured = await isConfigured();
    if (!configured) {
      return { ok: false, error: 'Isi URL Web App Apps Script & Secret Token di menu Pengaturan terlebih dahulu.' };
    }
    var res = await postJson('bootstrap', {}, 25000);
    if (res && res.ok) {
      await ns.db.applyServerBootstrap(res);
      emit({ online: true, standalone: false, refreshed: true });
    }
    return res;
  }

  /**
   * Kirim seluruh antrean sync_queue dalam 1 request BATCH ke Google Apps Script
   */
  async function flushQueue() {
    if (isSyncing) return { ok: false, busy: true };
    if (!navigator.onLine) {
      emit({ online: false });
      return { ok: false, offline: true };
    }
    var configured = await isConfigured();
    if (!configured) {
      return { ok: false, standalone: true };
    }
    var queue = await ns.db.getAll('sync_queue');
    if (queue.length === 0) {
      return { ok: true, syncedCount: 0, remaining: 0 };
    }

    isSyncing = true;
    emit({ syncing: true });
    try {
      // Urutkan kronologis agar shift_open / checkout terkirim sebelum shift_close / void
      queue.sort(function (a, b) {
        return String(a.created_at).localeCompare(String(b.created_at));
      });
      var batch = queue.slice(0, 40); // maksimal 40 item per batch agar di bawah batas 6 menit GAS
      var res = await postJson('batchSync', { items: batch }, 45000);
      if (!res || !res.ok || !Array.isArray(res.results)) {
        emit({ online: false });
        return res || { ok: false, error: 'Respons batch tidak valid' };
      }

      var syncedIds = {};
      for (var i = 0; i < res.results.length; i++) {
        var r = res.results[i];
        if (r.result && r.result.ok) {
          await ns.db.del('sync_queue', r.queue_id);
          syncedIds[r.queue_id] = true;
          // Perbarui timestamp synced_at pada transaksi lokal
          if (r.type === 'checkout' && r.result.tx_id) {
            var tx = await ns.db.get('transactions', r.result.tx_id);
            if (tx) {
              tx.synced_at = r.result.synced_at || ns.db.nowWIB();
              await ns.db.put('transactions', tx);
            }
          }
          // Perbarui angka resmi dari server saat blind close berhasil sinkron
          if (r.type === 'shift_close' && r.result.shift_id) {
            var shf = await ns.db.get('shifts', r.result.shift_id);
            if (shf && r.result.estimasi_kas !== undefined) {
              shf.estimasi_kas = r.result.estimasi_kas;
              shf.selisih = r.result.selisih;
              shf.synced_at = ns.db.nowWIB();
              await ns.db.put('shifts', shf);
            }
          }
        } else {
          // Catat error terakhir pada item yang gagal
          var failedItem = batch.find(function (b) { return b.queue_id === r.queue_id; });
          if (failedItem) {
            failedItem.attempts = (failedItem.attempts || 0) + 1;
            failedItem.last_error = (r.result && r.result.error) || 'Gagal sync';
            await ns.db.put('sync_queue', failedItem);
          }
        }
      }

      var remaining = (await ns.db.getAll('sync_queue')).length;
      if (Object.keys(syncedIds).length > 0) {
        await ns.db.put('meta', { key: 'lastSyncAt', value: ns.db.nowWIB() });
      }
      emit({ online: true, syncing: false, remaining: remaining });
      return {
        ok: true,
        syncedCount: Object.keys(syncedIds).length,
        remaining: remaining
      };
    } finally {
      isSyncing = false;
    }
  }

  function startAutoSync() {
    window.addEventListener('online', function () {
      flushQueue().then(function () { ping(); });
    });
    window.addEventListener('offline', function () {
      emit({ online: false });
    });
    // Coba flush berkala setiap 45 detik bila ada antrean
    setInterval(async function () {
      if (!navigator.onLine) return;
      var q = await ns.db.getAll('sync_queue');
      if (q.length > 0) flushQueue();
    }, 45000);
  }

  ns.api = {
    onStatusChange: onStatusChange,
    isConfigured: isConfigured,
    postJson: postJson,
    ping: ping,
    forceRefreshMenu: forceRefreshMenu,
    flushQueue: flushQueue,
    startAutoSync: startAutoSync
  };
})(window.Aruntala = window.Aruntala || {});
