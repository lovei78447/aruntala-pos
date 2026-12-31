/**
 * Aruntala Caffe POS — Aplikasi Utama (SPA Offline-First PWA)
 * Mengelola Login PIN, RBAC, Buka Shift, Kasir Split-Screen, KDS Real-time,
 * Open Bill / Hold Order, Void/Refund PIN, Inventori BOM/HPP/Substitusi,
 * Blind Close Shift, Petty Cash, Member/Promo, Laporan Owner, Audit Log & Sync.
 */
(function (ns) {
  var db = ns.db;
  var ui = ns.ui;
  var api = ns.api;
  var printer = ns.printer;
  var esc = ui.esc;
  var rp = ui.rp;

  // =========================================================================
  // STATE UTAMA
  // =========================================================================
  var S = {
    view: 'login', // login | pos | orders | kds | inventory | shift | report | settings
    user: null,
    selectedLoginUserId: null,
    loginPin: '',
    loginError: '',

    settings: {},
    deviceConfig: {},
    users: [],
    menu: [],
    modifiers: [],
    bahan: [],
    resep: [],
    members: [],
    promos: [],
    suppliers: [],
    shifts: [],
    kas_laci: [],
    transactions: [],
    detail_items: [],
    log_stok: [],
    audit_log: [],
    sync_queue: [],

    online: navigator.onLine,
    syncing: false,
    apiConfigured: false,
    lastSyncAt: '',

    // Kasir state
    activeCategory: 'Semua',
    searchQuery: '',
    kanal: 'DINE_IN', // DINE_IN | TAKEAWAY | DELIVERY
    mejaNama: 'Meja 01',
    editingTxId: null,
    cart: [],
    discountMode: 'NOMINAL', // PERCENT | NOMINAL
    discountValue: 0,
    discountReason: '',
    discountApproverId: '',
    appliedPromo: null,
    selectedMember: null,
    redeemPoints: 0,

    // Sub-tabs
    ordersTab: 'OPEN', // OPEN | PAID | VOID
    kdsStation: 'ALL', // ALL | BAR | KITCHEN
    kdsShowServed: false,
    invTab: 'stok',    // stok | resep | ops | log
    reportTab: 'rekap', // rekap | menu | crm | supplier | audit
    reportStart: db.todayWIB(),
    reportEnd: db.todayWIB(),
    reportData: null,

    // Shift Blind Close UI
    lastClosedSummary: null,
    blindKasFisik: 0,
    blindNotes: '',
    kasDenominations: { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0, 1000: 0 },
    lastKdsCount: 0
  };

  var kdsTimerHandle = null;

  // Matriks RBAC
  var RBAC = {
    OWNER: ['pos', 'orders', 'kds', 'inventory', 'shift', 'report', 'settings'],
    MANAGER: ['pos', 'orders', 'kds', 'inventory', 'shift', 'report'],
    CASHIER: ['pos', 'orders', 'kds', 'shift'],
    BARISTA: ['kds']
  };

  function canAccess(view) {
    if (!S.user) return false;
    var role = String(S.user.role || '').toUpperCase();
    return (RBAC[role] || []).indexOf(view) !== -1;
  }

  function isManagerOrOwner() {
    if (!S.user) return false;
    var r = String(S.user.role).toUpperCase();
    return r === 'OWNER' || r === 'MANAGER';
  }

  function getActiveShift() {
    return S.shifts.find(function (s) { return s.status === 'OPEN'; }) || null;
  }

  function getUserName(uid) {
    var u = S.users.find(function (x) { return x.user_id === uid; });
    return u ? u.nama : (uid || '-');
  }

  function getBahanMap() {
    var m = {};
    S.bahan.forEach(function (b) { m[b.bahan_id] = b; });
    return m;
  }

  function getModMap() {
    var m = {};
    S.modifiers.forEach(function (x) { m[x.modifier_id] = x; });
    return m;
  }

  function getMenuById(id) {
    return S.menu.find(function (m) { return m.menu_id === id; }) || null;
  }

  function getUnitPrice(menuItem, kanal) {
    var k = kanal || S.kanal;
    return k === 'DELIVERY' ? Number(menuItem.harga_ojol) : Number(menuItem.harga_normal);
  }

  function getLowStockItems() {
    return S.bahan.filter(function (b) { return b.aktif && Number(b.stok_sistem) <= Number(b.stok_min); });
  }

  // =========================================================================
  // LOAD DATA DARI INDEXEDDB
  // =========================================================================
  async function reloadState() {
    S.settings = await db.getSettingsMap();
    S.deviceConfig = await db.getDeviceConfig();
    S.apiConfigured = await api.isConfigured();
    S.users = await db.getAll('users');
    S.menu = await db.getAll('menu');
    S.modifiers = await db.getAll('modifiers');
    S.bahan = await db.getAll('bahan');
    S.resep = await db.getAll('resep');
    S.members = await db.getAll('members');
    S.promos = await db.getAll('promos');
    S.suppliers = await db.getAll('suppliers');
    S.shifts = (await db.getAll('shifts')).sort(function (a, b) {
      return String(b.jam_buka).localeCompare(String(a.jam_buka));
    });
    S.kas_laci = (await db.getAll('kas_laci')).sort(function (a, b) {
      return String(b.waktu).localeCompare(String(a.waktu));
    });
    S.transactions = (await db.getAll('transactions')).sort(function (a, b) {
      return String(b.waktu_buat).localeCompare(String(a.waktu_buat));
    });
    S.detail_items = await db.getAll('detail_items');
    S.log_stok = (await db.getAll('log_stok')).sort(function (a, b) {
      return String(b.waktu).localeCompare(String(a.waktu));
    });
    S.audit_log = (await db.getAll('audit_log')).sort(function (a, b) {
      return String(b.waktu).localeCompare(String(a.waktu));
    });
    S.sync_queue = await db.getAll('sync_queue');
    var ls = await db.get('meta', 'lastSyncAt');
    S.lastSyncAt = ls ? ls.value : '';

    if (!S.selectedLoginUserId && S.users.length > 0) {
      var defUser = S.users.find(function (u) { return u.aktif; }) || S.users[0];
      S.selectedLoginUserId = defUser.user_id;
    }

    // Cek item KDS aktif untuk chime
    var kdsActive = S.detail_items.filter(function (d) { return d.status_kds === 'QUEUED'; }).length;
    if (S.lastKdsCount > 0 && kdsActive > S.lastKdsCount && S.deviceConfig.kdsChime && S.view === 'kds') {
      ui.playChime('kds');
    }
    S.lastKdsCount = kdsActive;
  }

  async function refreshReportData() {
    if (S.online && S.apiConfigured) {
      var res = await api.postJson('rekap', { start: S.reportStart, end: S.reportEnd }, 15000);
      if (res && res.ok && res.rekap) {
        S.reportData = res.rekap;
        return;
      }
    }
    S.reportData = await db.computeLocalRekap(S.reportStart, S.reportEnd);
  }

  async function appendLocalAudit(pelakuId, approverId, aksi, referensi, nilaiLama, nilaiBaru, alasan, syncNow) {
    var rec = {
      log_id: db.genId('AUD'),
      waktu: db.nowWIB(),
      pelaku_id: pelakuId || (S.user ? S.user.user_id : ''),
      approver_id: approverId || '',
      aksi: aksi,
      referensi: referensi || '',
      nilai_lama: String(nilaiLama || ''),
      nilai_baru: String(nilaiBaru || ''),
      alasan: alasan || ''
    };
    await db.put('audit_log', rec);
    await db.enqueueSync('audit', rec);
    if (syncNow) api.flushQueue();
    await reloadState();
  }

  // =========================================================================
  // KALKULASI KERANJANG, PAJAK, SERVICE CHARGE, PROMO, & PEMBULATAN TUNAI
  // =========================================================================
  function isPromoActiveNow(promo) {
    if (!promo || !promo.aktif) return false;
    var now = db.nowWIB().slice(11, 16);
    var start = promo.jam_mulai || '00:00';
    var end = promo.jam_selesai || '23:59';
    return now >= start && now <= end;
  }

  function computeCartTotals(includeCashRounding) {
    var subtotal = 0;
    var itemDiscountTotal = 0;
    S.cart.forEach(function (line) {
      var unitTotal = (Number(line.harga_satuan) || 0) + (Number(line.harga_modifier) || 0);
      var gross = unitTotal * line.qty;
      subtotal += gross;
      itemDiscountTotal += Math.min(gross, Number(line.diskon_item) || 0);
    });

    var afterItemDisc = Math.max(0, subtotal - itemDiscountTotal);
    var notaDisc = 0;
    if (S.appliedPromo && afterItemDisc >= (Number(S.appliedPromo.min_belanja) || 0)) {
      if (S.appliedPromo.tipe === 'PERCENT') {
        notaDisc = Math.round(afterItemDisc * (Number(S.appliedPromo.nilai) / 100));
      } else {
        notaDisc = Math.round(Number(S.appliedPromo.nilai) || 0);
      }
    } else if (S.discountValue > 0) {
      if (S.discountMode === 'PERCENT') {
        notaDisc = Math.round(afterItemDisc * (Math.min(100, S.discountValue) / 100));
      } else {
        notaDisc = Math.round(S.discountValue);
      }
    }

    var poinValue = Number(S.settings.nilai_tukar_poin) || 1000;
    var redeemNominal = S.selectedMember ? Math.min(afterItemDisc - notaDisc, S.redeemPoints * poinValue) : 0;
    if (redeemNominal < 0) redeemNominal = 0;

    var diskonTotal = Math.min(subtotal, itemDiscountTotal + notaDisc + redeemNominal);
    var netBase = Math.max(0, subtotal - diskonTotal);

    var scPct = Number(S.settings.service_charge_percent) || 0;
    var taxPct = Number(S.settings.tax_percent) || 0;
    var taxInclusive = String(S.settings.tax_inclusive || 'FALSE').toUpperCase() === 'TRUE';

    var serviceCharge = Math.round(netBase * (scPct / 100));
    var taxBase = netBase + serviceCharge;
    var pajak = 0;
    var preRound = taxBase;
    if (taxPct > 0) {
      if (taxInclusive) {
        pajak = Math.round(taxBase - (taxBase / (1 + taxPct / 100)));
        preRound = taxBase;
      } else {
        pajak = Math.round(taxBase * (taxPct / 100));
        preRound = taxBase + pajak;
      }
    }

    var step = Number(S.settings.pembulatan_tunai) || 100;
    var pembulatan = 0;
    if (includeCashRounding && step > 1) {
      var rounded = Math.round(preRound / step) * step;
      pembulatan = rounded - preRound;
    }

    return {
      subtotal: Math.round(subtotal),
      itemDiscountTotal: Math.round(itemDiscountTotal),
      notaDisc: Math.round(notaDisc),
      redeemNominal: Math.round(redeemNominal),
      diskonTotal: Math.round(diskonTotal),
      serviceCharge: Math.round(serviceCharge),
      pajak: Math.round(pajak),
      preRound: Math.round(preRound),
      pembulatan: Math.round(pembulatan),
      grandTotal: Math.round(preRound + pembulatan)
    };
  }

  function clearCart() {
    S.cart = [];
    S.editingTxId = null;
    S.mejaNama = S.kanal === 'DINE_IN' ? 'Meja 01' : (S.kanal === 'DELIVERY' ? 'Ojol-01' : 'Walk-in');
    S.discountValue = 0;
    S.discountReason = '';
    S.discountApproverId = '';
    S.appliedPromo = null;
    S.selectedMember = null;
    S.redeemPoints = 0;
  }

  function recalculateCartPricesForKanal() {
    S.cart.forEach(function (line) {
      var m = getMenuById(line.menu_id);
      if (m) line.harga_satuan = getUnitPrice(m, S.kanal);
      var unit = line.harga_satuan + line.harga_modifier;
      line.subtotal_item = Math.max(0, unit * line.qty - (line.diskon_item || 0));
    });
  }

  function addItemQuick(menuId) {
    var m = getMenuById(menuId);
    if (!m || !m.tersedia) {
      ui.toast('Menu sedang Sold Out.', 'warn');
      return;
    }
    var existing = S.cart.find(function (l) {
      return l.menu_id === menuId && l.modifier_ids.length === 0 && !l.catatan_barista && !l.diskon_item;
    });
    if (existing) {
      existing.qty += 1;
      existing.subtotal_item = Math.max(0, (existing.harga_satuan + existing.harga_modifier) * existing.qty - (existing.diskon_item || 0));
    } else {
      var price = getUnitPrice(m, S.kanal);
      S.cart.push({
        line_id: db.genId('LN'),
        menu_id: m.menu_id,
        nama_menu_snapshot: m.nama_tampil,
        station: m.station,
        foto_url: m.foto_url,
        qty: 1,
        harga_satuan: price,
        modifier_ids: [],
        modifier_text: '',
        harga_modifier: 0,
        diskon_item: 0,
        diskon_item_alasan: '',
        subtotal_item: price,
        catatan_barista: ''
      });
    }
    render();
  }

  function adjustMenuQty(menuId, delta) {
    var idx = -1;
    for (var i = S.cart.length - 1; i >= 0; i--) {
      if (S.cart[i].menu_id === menuId) { idx = i; break; }
    }
    if (idx === -1 && delta > 0) {
      addItemQuick(menuId);
      return;
    }
    if (idx === -1) return;
    S.cart[idx].qty += delta;
    if (S.cart[idx].qty <= 0) {
      S.cart.splice(idx, 1);
    } else {
      var l = S.cart[idx];
      l.subtotal_item = Math.max(0, (l.harga_satuan + l.harga_modifier) * l.qty - (l.diskon_item || 0));
    }
    render();
  }

  // =========================================================================
  // MODAL HELPERS
  // =========================================================================
  function showModal(html, onBind) {
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-backdrop" data-m-bg="1">' + html + '</div>';
    root.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', closeModal);
    });
    if (typeof onBind === 'function') onBind(root);
  }

  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  // =========================================================================
  // RENDER UTAMA
  // =========================================================================
  function render() {
    var app = document.getElementById('app');
    if (S.view === 'login' || !S.user) {
      stopKdsTimer();
      app.innerHTML = renderLogin();
      bindLogin();
      return;
    }

    if (S.view === 'kds') startKdsTimer(); else stopKdsTimer();

    app.innerHTML =
      '<div class="workspace-shell">' +
      renderRail() +
      '<div class="main-area">' +
      renderTopbar() +
      renderActiveView() +
      '</div></div>';

    bindShell();
    bindActiveView();
  }

  // =========================================================================
  // 1. LOGIN SCREEN (Branded Aruntala Caffe)
  // =========================================================================
  function renderLogin() {
    var activeUsers = S.users.filter(function (u) { return u.aktif; });
    var selUser = activeUsers.find(function (u) { return u.user_id === S.selectedLoginUserId; }) || activeUsers[0];
    var dots = '';
    for (var i = 0; i < 6; i++) {
      dots += '<span class="pin-dot ' + (i < S.loginPin.length ? 'filled' : '') + '"></span>';
    }
    var showHint = String(S.settings.show_demo_pin_hint || 'TRUE').toUpperCase() === 'TRUE';

    return '<div class="login-shell">' +
      '<div class="login-brand">' +
      '<div class="login-logo-row">' +
      '<img src="assets/icons/logo.svg" alt="Aruntala Caffe">' +
      '<div><h2 class="login-brand-name">' + esc(S.settings.nama_kafe || 'Aruntala Caffe') + '</h2>' +
      '<p class="login-brand-sub">Point of Sale · Offline-First</p></div></div>' +
      '<div class="login-hero-copy">' +
      '<h1>Operasional Kasir, Bar &amp; Stok Lebih Terkendali.</h1>' +
      '<p>Pilih akun staf lalu masukkan PIN 4–6 digit menggunakan numpad sentuh. Seluruh transaksi tetap aman tersimpan di perangkat saat Wi-Fi terputus.</p>' +
      '<div class="login-users-grid">' +
      activeUsers.map(function (u) {
        return '<button class="login-user-card ' + (selUser && selUser.user_id === u.user_id ? 'active' : '') + '" data-sel-user="' + esc(u.user_id) + '">' +
          '<div class="login-user-avatar">' + esc(ui.initials(u.nama)) + '</div>' +
          '<div class="login-user-info"><strong>' + esc(u.nama) + '</strong><span>' + esc(u.role) + '</span></div></button>';
      }).join('') +
      '</div></div>' +
      '<div class="login-meta-bar">' +
      '<span>Perangkat: <strong>' + esc(S.settings.kode_perangkat || 'T1') + '</strong> · WIB (Asia/Jakarta)</span>' +
      '<span>' + (S.online ? '🟢 Online' : '🟡 Offline') + ' · Antrean: ' + S.sync_queue.length + '</span>' +
      '</div></div>' +
      '<div class="login-pin-panel">' +
      '<div class="login-pin-card">' +
      '<h2>Masuk sebagai ' + esc(selUser ? selUser.nama : '-') + '</h2>' +
      '<p class="subtitle">Role: <strong>' + esc(selUser ? selUser.role : '-') + '</strong> · Masukkan PIN 4–6 digit</p>' +
      '<div class="pin-dots">' + dots + '</div>' +
      '<div class="pin-error">' + esc(S.loginError) + '</div>' +
      '<div class="numpad-grid">' +
      ['7', '8', '9', '4', '5', '6', '1', '2', '3'].map(function (d) {
        return '<button class="numpad-key" data-login-k="' + d + '">' + d + '</button>';
      }).join('') +
      '<button class="numpad-key fn" data-login-k="clear">C</button>' +
      '<button class="numpad-key" data-login-k="0">0</button>' +
      '<button class="numpad-key fn" data-login-k="back">⌫</button>' +
      '</div>' +
      '<button class="btn btn-primary btn-lg" style="width:100%;" data-login-submit="1">Masuk ke Sistem</button>' +
      (showHint ? '<div class="pin-demo-hint"><strong>PIN Demo (ganti di Google Sheets sebelum go-live):</strong><br>Owner: <code>991122</code> · Manager: <code>445566</code> · Kasir: <code>112233</code> · Barista: <code>778899</code></div>' : '') +
      '</div></div></div>';
  }

  function bindLogin() {
    document.querySelectorAll('[data-sel-user]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        S.selectedLoginUserId = btn.dataset.selUser;
        S.loginPin = '';
        S.loginError = '';
        render();
      });
    });
    document.querySelectorAll('[data-login-k]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var k = btn.dataset.loginK;
        S.loginError = '';
        if (k === 'clear') S.loginPin = '';
        else if (k === 'back') S.loginPin = S.loginPin.slice(0, -1);
        else if (S.loginPin.length < 6) S.loginPin += k;
        render();
      });
    });
    var sub = document.querySelector('[data-login-submit]');
    if (sub) sub.addEventListener('click', attemptLogin);
  }

  async function attemptLogin() {
    var user = S.users.find(function (u) { return u.user_id === S.selectedLoginUserId && u.aktif; });
    if (!user) return;
    if (S.loginPin.length < 4) {
      S.loginError = 'PIN minimal 4 digit.';
      render();
      return;
    }
    var hashed = await ns.crypto.hashPin(S.loginPin, S.settings.pin_salt);
    if (String(user.pin_hash).toLowerCase() !== hashed.toLowerCase()) {
      S.loginError = 'PIN tidak sesuai. Silakan coba lagi.';
      S.loginPin = '';
      render();
      return;
    }
    S.user = user;
    S.loginPin = '';
    S.loginError = '';
    S.view = user.role === 'BARISTA' ? 'kds' : 'pos';
    ui.toast('Selamat datang, ' + user.nama + '!', 'ok');
    if (user.role !== 'BARISTA' && !getActiveShift()) {
      render();
      openOpenShiftModal(true);
      return;
    }
    render();
  }

  // =========================================================================
  // 2. RAIL NAV & TOP BAR
  // =========================================================================
  function renderRail() {
    var openCount = S.transactions.filter(function (t) { return t.status === 'OPEN'; }).length;
    var kdsCount = S.detail_items.filter(function (d) { return d.status_kds === 'QUEUED' || d.status_kds === 'PREPARING'; }).length;
    var lowCount = getLowStockItems().length;

    var navItems = [
      { id: 'pos', label: 'Kasir', icon: ui.ICONS.pos },
      { id: 'orders', label: 'Nota', icon: ui.ICONS.orders, badge: openCount },
      { id: 'kds', label: 'KDS', icon: ui.ICONS.kds, badge: kdsCount },
      { id: 'inventory', label: 'Stok', icon: ui.ICONS.inventory, badge: lowCount },
      { id: 'shift', label: 'Shift', icon: ui.ICONS.shift },
      { id: 'report', label: 'Laporan', icon: ui.ICONS.report },
      { id: 'settings', label: 'Atur', icon: ui.ICONS.settings }
    ].filter(function (it) { return canAccess(it.id); });

    return '<aside class="nav-rail">' +
      '<div class="rail-brand"><img src="assets/icons/logo.svg" alt="Aruntala"></div>' +
      '<nav class="rail-nav">' +
      navItems.map(function (it) {
        return '<button class="rail-btn ' + (S.view === it.id ? 'active' : '') + '" data-nav="' + it.id + '" title="' + it.label + '">' +
          it.icon + '<span>' + it.label + '</span>' +
          (it.badge > 0 ? '<span class="rail-badge">' + it.badge + '</span>' : '') +
          '</button>';
      }).join('') +
      '</nav>' +
      '<div class="rail-footer">' +
      '<button class="rail-btn" id="btn-logout" title="Keluar / Ganti User">' + ui.ICONS.logout + '<span>Keluar</span></button>' +
      '</div></aside>';
  }

  function renderTopbar() {
    var pending = S.sync_queue.length;
    var isConnOk = S.online && pending === 0;
    var statusText = S.syncing
      ? 'Menyinkronkan...'
      : (isConnOk
        ? (S.apiConfigured ? 'Terhubung' : 'Mode Lokal')
        : (pending > 0 ? 'Offline · ' + pending + ' nota' : 'Offline'));
    var lowCount = getLowStockItems().length;
    var activeShift = getActiveShift();
    var titles = {
      pos: 'Kasir',
      orders: 'Open Bills & Riwayat',
      kds: 'Kitchen / Bar Display (KDS)',
      inventory: 'Inventori, Resep & HPP',
      shift: 'Shift, Kas Laci & Blind Close',
      report: 'Laporan Owner & Master Data',
      settings: 'Pengaturan, Printer & Sync'
    };

    return '<header class="topbar">' +
      '<div class="topbar-title">' + esc(titles[S.view] || 'Aruntala POS') + '</div>' +
      (S.view === 'pos'
        ? '<div class="search-wrap">' + ui.ICONS.search +
          '<input id="pos-search" class="search-input" type="search" placeholder="Cari menu atau SKU..." value="' + esc(S.searchQuery) + '">' +
          (S.searchQuery ? '<button class="search-clear" id="pos-search-clear">&times;</button>' : '') +
          '</div>'
        : '') +
      '<div class="topbar-spacer"></div>' +
      (activeShift && S.user.role !== 'BARISTA'
        ? '<button class="chip-btn applied" id="btn-shift-pill">Shift Aktif</button>'
        : (S.user.role !== 'BARISTA' ? '<button class="btn btn-warning btn-sm" id="btn-shift-pill">Buka Shift</button>' : '')) +
      '<button class="status-pill ' + (isConnOk ? 'online' : 'offline') + '" id="btn-sync-pill" title="Klik untuk sinkronkan antrean">' +
      '<span class="status-dot"></span><span>' + esc(statusText) + '</span></button>' +
      (canAccess('inventory')
        ? '<button class="icon-action-btn" id="btn-low-stock" title="Peringatan stok menipis">' + ui.ICONS.bell +
          (lowCount > 0 ? '<span class="dot-badge">' + lowCount + '</span>' : '') + '</button>'
        : '') +
      '<button class="cashier-pill" id="btn-user-menu">' +
      '<div class="cashier-avatar">' + esc(ui.initials(S.user.nama)) + '</div>' +
      '<div class="cashier-meta"><strong>' + esc(S.user.nama) + '</strong><span>' + esc(S.user.role) + ' · ' + esc(S.settings.kode_perangkat || 'T1') + '</span></div>' +
      '</button></header>';
  }

  function bindShell() {
    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var target = btn.dataset.nav;
        if (!canAccess(target)) return;
        S.view = target;
        if (target === 'report') await refreshReportData();
        render();
      });
    });
    var lo = document.getElementById('btn-logout');
    if (lo) lo.addEventListener('click', function () {
      S.user = null;
      S.view = 'login';
      render();
    });
    var sp = document.getElementById('btn-shift-pill');
    if (sp) sp.addEventListener('click', function () {
      if (getActiveShift()) { S.view = 'shift'; render(); }
      else openOpenShiftModal(false);
    });
    var syncPill = document.getElementById('btn-sync-pill');
    if (syncPill) syncPill.addEventListener('click', async function () {
      if (!S.apiConfigured) {
        if (canAccess('settings')) { S.view = 'settings'; render(); }
        ui.toast('Hubungkan URL Apps Script di Pengaturan untuk sync ke Google Sheets.', 'warn');
        return;
      }
      ui.toast('Mengirim antrean offline (batch)...');
      var res = await api.flushQueue();
      await reloadState();
      if (res && res.ok) ui.toast('Tersinkron: ' + (res.syncedCount || 0) + ' item. Sisa: ' + (res.remaining || 0), 'ok');
      else ui.toast('Sync gagal: ' + ((res && res.error) || 'Offline'), 'warn');
      render();
    });
    var ls = document.getElementById('btn-low-stock');
    if (ls) ls.addEventListener('click', function () {
      S.view = 'inventory'; S.invTab = 'stok'; render();
    });
    var um = document.getElementById('btn-user-menu');
    if (um) um.addEventListener('click', function () {
      S.user = null; S.view = 'login'; render();
    });
  }

  function renderActiveView() {
    switch (S.view) {
      case 'pos': return renderPosView();
      case 'orders': return renderOrdersView();
      case 'kds': return renderKdsView();
      case 'inventory': return renderInventoryView();
      case 'shift': return renderShiftView();
      case 'report': return renderReportView();
      case 'settings': return renderSettingsView();
      default: return renderPosView();
    }
  }

  function bindActiveView() {
    switch (S.view) {
      case 'pos': return bindPosView();
      case 'orders': return bindOrdersView();
      case 'kds': return bindKdsView();
      case 'inventory': return bindInventoryView();
      case 'shift': return bindShiftView();
      case 'report': return bindReportView();
      case 'settings': return bindSettingsView();
    }
  }

  // =========================================================================
  // 3. FRONT-OFFICE KASIR (SPLIT-SCREEN 65% / 35%)
  // =========================================================================
  function renderPosView() {
    var activeMenu = S.menu.filter(function (m) { return m.aktif; });
    var cats = ['Semua'];
    activeMenu.forEach(function (m) {
      if (cats.indexOf(m.kategori) === -1) cats.push(m.kategori);
    });

    var q = S.searchQuery.trim().toLowerCase();
    var filtered = activeMenu.filter(function (m) {
      var okCat = S.activeCategory === 'Semua' || m.kategori === S.activeCategory;
      var okQ = !q || m.nama_tampil.toLowerCase().includes(q) || m.sku.toLowerCase().includes(q);
      return okCat && okQ;
    });

    var qtyInCart = {};
    S.cart.forEach(function (l) { qtyInCart[l.menu_id] = (qtyInCart[l.menu_id] || 0) + l.qty; });

    var totals = computeCartTotals(false);
    var activePromosNow = S.promos.filter(isPromoActiveNow);

    return '<div class="pos-split">' +
      // KIRI 65%: Kategori & Grid Menu
      '<section class="pos-catalog">' +
      '<div class="category-strip">' +
      cats.map(function (c) {
        var cnt = c === 'Semua' ? activeMenu.length : activeMenu.filter(function (m) { return m.kategori === c; }).length;
        return '<button class="cat-pill ' + (S.activeCategory === c ? 'active' : '') + '" data-cat="' + esc(c) + '">' +
          '<div class="cat-icon">' + ui.catIcon(c) + '</div>' +
          '<div class="cat-text"><strong>' + esc(c) + '</strong><span>' + cnt + ' menu</span></div></button>';
      }).join('') +
      '</div>' +
      '<div class="menu-scroll"><div class="menu-grid">' +
      filtered.map(function (m) {
        var inCart = qtyInCart[m.menu_id] || 0;
        var price = getUnitPrice(m, S.kanal);
        return '<article class="menu-card ' + (inCart > 0 ? 'in-cart' : '') + ' ' + (!m.tersedia ? 'sold-out' : '') + '">' +
          '<div class="menu-img-wrap" data-open-mod="' + esc(m.menu_id) + '">' +
          '<img src="' + esc(m.foto_url || 'assets/img/kopsu.jpg') + '" alt="' + esc(m.nama_tampil) + '" loading="lazy">' +
          '<span class="menu-station-tag">' + esc(m.station) + '</span>' +
          (!m.tersedia ? '<div class="menu-sold-badge"><span>SOLD OUT</span></div>' : '') +
          '</div>' +
          '<div class="menu-body">' +
          '<h4 class="menu-title" data-open-mod="' + esc(m.menu_id) + '" style="cursor:pointer;">' + esc(m.nama_tampil) + '</h4>' +
          '<div class="menu-meta">' + esc(m.sku) + ' · ' + esc(m.kategori) + '</div>' +
          '<div class="menu-footer">' +
          '<div class="menu-price">' + rp(price) + (S.kanal === 'DELIVERY' ? '<small>Harga Ojol</small>' : '') + '</div>' +
          (!m.tersedia
            ? '<button class="btn btn-sm btn-outline" disabled>Habis</button>'
            : (inCart > 0
              ? '<div class="card-stepper">' +
                '<button class="step-btn" data-menu-dec="' + esc(m.menu_id) + '">−</button>' +
                '<span class="step-qty">' + inCart + '</span>' +
                '<button class="step-btn plus" data-menu-inc="' + esc(m.menu_id) + '">+</button>' +
                '</div>'
              : '<button class="add-btn" data-open-mod="' + esc(m.menu_id) + '">Tambah</button>')) +
          '</div></div></article>';
      }).join('') +
      (filtered.length === 0 ? '<div class="cart-empty" style="grid-column:1/-1;">Tidak ada menu cocok dengan pencarian.</div>' : '') +
      '</div></div></section>' +

      // KANAN 35%: Keranjang & Checkout
      '<aside class="pos-cart">' +
      '<div class="cart-header">' +
      '<div class="cart-header-info">' +
      '<div class="label">' + (S.editingTxId ? 'Edit Open Bill' : 'Detail Pesanan') + '</div>' +
      '<h3>' + esc(S.mejaNama || 'Walk-in') + '</h3>' +
      '<div class="sub">' + (S.selectedMember ? 'Member: ' + esc(S.selectedMember.nama) + ' (' + S.selectedMember.total_poin + ' poin)' : 'Pelanggan Umum') + '</div>' +
      '</div>' +
      '<button class="icon-action-btn" id="btn-edit-order-meta" title="Ubah meja / nama pelanggan">' + ui.ICONS.edit + '</button>' +
      '</div>' +

      '<div class="kanal-tabs">' +
      [['DINE_IN', 'Dine-in'], ['TAKEAWAY', 'Takeaway'], ['DELIVERY', 'Ojol']].map(function (kv) {
        return '<button class="kanal-tab ' + (S.kanal === kv[0] ? 'active' : '') + '" data-kanal="' + kv[0] + '">' + kv[1] + '</button>';
      }).join('') +
      '</div>' +

      '<div class="cart-quick-chips">' +
      '<button class="chip-btn ' + (S.selectedMember ? 'applied' : '') + '" id="btn-pick-member">' +
      (S.selectedMember ? '★ ' + esc(S.selectedMember.nama.split(' ')[0]) : '+ Member') + '</button>' +
      '<button class="chip-btn ' + (S.appliedPromo ? 'applied' : '') + '" id="btn-pick-promo">' +
      (S.appliedPromo ? '🏷 ' + esc(S.appliedPromo.kode) : '+ Promo' + (activePromosNow.length ? ' (' + activePromosNow.length + ')' : '')) + '</button>' +
      '<button class="chip-btn ' + (S.discountValue > 0 ? 'applied' : '') + '" id="btn-manual-disc">' +
      (S.discountValue > 0 ? 'Diskon ' + (S.discountMode === 'PERCENT' ? S.discountValue + '%' : rp(S.discountValue)) : '+ Diskon') + '</button>' +
      (S.cart.length > 0 ? '<button class="chip-btn" id="btn-clear-cart" style="color:var(--danger);">Kosongkan</button>' : '') +
      '</div>' +

      '<div class="cart-items">' +
      (S.cart.length === 0
        ? '<div class="cart-empty"><strong>Keranjang kosong</strong><span>Sentuh menu di kiri untuk memilih varian, gula, es, susu Oat/Soy &amp; catatan barista.</span></div>'
        : S.cart.map(function (line, idx) {
          return '<div class="cart-item">' +
            '<div>' +
            '<div class="cart-item-title">' + esc(line.nama_menu_snapshot) + '</div>' +
            (line.modifier_text ? '<div class="cart-item-mods">' + esc(line.modifier_text) + '</div>' : '') +
            (line.catatan_barista ? '<div class="cart-item-note">! ' + esc(line.catatan_barista) + '</div>' : '') +
            (line.diskon_item > 0 ? '<div class="cart-item-mods" style="color:var(--ok);">Diskon item: -' + rp(line.diskon_item) + '</div>' : '') +
            '<div class="cart-item-row">' +
            '<div class="card-stepper">' +
            '<button class="step-btn" data-line-dec="' + idx + '">−</button>' +
            '<button class="step-qty" data-line-qty="' + idx + '" title="Ubah via Numpad">' + line.qty + '</button>' +
            '<button class="step-btn plus" data-line-inc="' + idx + '">+</button>' +
            '</div>' +
            '<span class="cart-item-price">' + rp(line.subtotal_item) + '</span>' +
            '</div></div>' +
            '<img class="cart-item-thumb" src="' + esc(line.foto_url || 'assets/img/kopsu.jpg') + '" alt="" data-line-edit="' + idx + '" style="cursor:pointer;">' +
            '</div>';
        }).join('')) +
      '</div>' +

      '<div class="cart-summary">' +
      '<div class="sum-row"><span>Subtotal (' + S.cart.reduce(function (a, b) { return a + b.qty; }, 0) + ' item)</span><span>' + rp(totals.subtotal) + '</span></div>' +
      (totals.diskonTotal > 0 ? '<div class="sum-row discount"><span>Diskon / Promo / Poin</span><span>-' + rp(totals.diskonTotal) + '</span></div>' : '') +
      (totals.serviceCharge > 0 ? '<div class="sum-row"><span>Service (' + esc(S.settings.service_charge_percent) + '%)</span><span>' + rp(totals.serviceCharge) + '</span></div>' : '') +
      (Number(S.settings.tax_percent) > 0 ? '<div class="sum-row"><span>Pajak PB1 (' + esc(S.settings.tax_percent) + '% ' + (String(S.settings.tax_inclusive).toUpperCase() === 'TRUE' ? 'inkl.' : '') + ')</span><span>' + rp(totals.pajak) + '</span></div>' : '') +
      '<div class="sum-row total"><span>Total Tagihan</span><span>' + rp(totals.grandTotal) + '</span></div>' +
      '</div>' +

      '<div class="cart-actions">' +
      '<button class="btn btn-outline btn-lg" id="btn-hold-bill" ' + (S.cart.length === 0 ? 'disabled' : '') + '>Hold Bill</button>' +
      '<button class="btn btn-primary btn-lg" id="btn-checkout" ' + (S.cart.length === 0 ? 'disabled' : '') + '>Bayar · ' + rp(totals.grandTotal) + '</button>' +
      '</div></aside></div>';
  }

  function bindPosView() {
    var search = document.getElementById('pos-search');
    if (search) {
      search.addEventListener('input', function () {
        S.searchQuery = search.value;
        var pos = search.selectionStart;
        render();
        var s2 = document.getElementById('pos-search');
        if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
      });
    }
    var sc = document.getElementById('pos-search-clear');
    if (sc) sc.addEventListener('click', function () { S.searchQuery = ''; render(); });

    document.querySelectorAll('[data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () { S.activeCategory = btn.dataset.cat; render(); });
    });
    document.querySelectorAll('[data-open-mod]').forEach(function (el) {
      el.addEventListener('click', function () { openModifierModal(el.dataset.openMod, null); });
    });
    document.querySelectorAll('[data-menu-inc]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); adjustMenuQty(btn.dataset.menuInc, 1); });
    });
    document.querySelectorAll('[data-menu-dec]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); adjustMenuQty(btn.dataset.menuDec, -1); });
    });
    document.querySelectorAll('[data-kanal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        S.kanal = btn.dataset.kanal;
        if (S.kanal === 'DELIVERY' && S.mejaNama.startsWith('Meja')) S.mejaNama = 'Ojol-01';
        else if (S.kanal === 'TAKEAWAY' && S.mejaNama.startsWith('Meja')) S.mejaNama = 'Walk-in';
        else if (S.kanal === 'DINE_IN' && !S.mejaNama.startsWith('Meja')) S.mejaNama = 'Meja 01';
        recalculateCartPricesForKanal();
        render();
      });
    });
    document.querySelectorAll('[data-line-dec]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = Number(btn.dataset.lineDec);
        S.cart[i].qty -= 1;
        if (S.cart[i].qty <= 0) S.cart.splice(i, 1);
        else {
          var l = S.cart[i];
          l.subtotal_item = Math.max(0, (l.harga_satuan + l.harga_modifier) * l.qty - (l.diskon_item || 0));
        }
        render();
      });
    });
    document.querySelectorAll('[data-line-inc]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = Number(btn.dataset.lineInc);
        var l = S.cart[i];
        l.qty += 1;
        l.subtotal_item = Math.max(0, (l.harga_satuan + l.harga_modifier) * l.qty - (l.diskon_item || 0));
        render();
      });
    });
    document.querySelectorAll('[data-line-qty]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var i = Number(btn.dataset.lineQty);
        var res = await ui.openNumpad({ title: 'Jumlah Item', subtitle: S.cart[i].nama_menu_snapshot, initialValue: String(S.cart[i].qty), maxLen: 3 });
        if (res === null) return;
        var q = Math.round(Number(res) || 0);
        if (q <= 0) S.cart.splice(i, 1);
        else {
          var l = S.cart[i];
          l.qty = q;
          l.subtotal_item = Math.max(0, (l.harga_satuan + l.harga_modifier) * l.qty - (l.diskon_item || 0));
        }
        render();
      });
    });
    document.querySelectorAll('[data-line-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = Number(el.dataset.lineEdit);
        openModifierModal(S.cart[i].menu_id, i);
      });
    });

    document.getElementById('btn-edit-order-meta').addEventListener('click', openOrderMetaModal);
    document.getElementById('btn-pick-member').addEventListener('click', openMemberPickerModal);
    document.getElementById('btn-pick-promo').addEventListener('click', openPromoPickerModal);
    document.getElementById('btn-manual-disc').addEventListener('click', openManualDiscountModal);
    var cc = document.getElementById('btn-clear-cart');
    if (cc) cc.addEventListener('click', function () { clearCart(); render(); });
    var hb = document.getElementById('btn-hold-bill');
    if (hb) hb.addEventListener('click', function () { saveTransaction('OPEN'); });
    var co = document.getElementById('btn-checkout');
    if (co) co.addEventListener('click', openPaymentModal);
  }

  // Modal Ubah Meja / Nama Pelanggan
  function openOrderMetaModal() {
    showModal(
      '<div class="modal-box narrow">' +
      '<div class="modal-head"><h3>Meja / Nama Pelanggan</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
      '<div class="modal-body">' +
      '<div class="field"><label>Nomor Meja / Nama / Kode Ojol</label><input id="inp-meja" class="input" value="' + esc(S.mejaNama) + '" placeholder="Misal: Meja 04 / Budi / GoFood-123"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;">' +
      ['Meja 01', 'Meja 02', 'Meja 03', 'Meja 04', 'Meja 05', 'Outdoor 1', 'Walk-in', 'GoFood', 'GrabFood'].map(function (t) {
        return '<button class="chip-btn" data-quick-meja="' + t + '">' + t + '</button>';
      }).join('') +
      '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close-modal>Batal</button><button class="btn btn-primary" id="btn-save-meja">Simpan</button></div></div>',
      function (root) {
        root.querySelectorAll('[data-quick-meja]').forEach(function (b) {
          b.addEventListener('click', function () { root.querySelector('#inp-meja').value = b.dataset.quickMeja; });
        });
        root.querySelector('#btn-save-meja').addEventListener('click', function () {
          S.mejaNama = root.querySelector('#inp-meja').value.trim() || 'Walk-in';
          closeModal();
          render();
        });
      }
    );
  }

  // Modal Modifier, Substitusi Susu, Diskon Item & Catatan Barista
  function openModifierModal(menuId, editLineIndex) {
    var m = getMenuById(menuId);
    if (!m || (!m.tersedia && editLineIndex === null)) {
      ui.toast('Menu ini sedang Sold Out.', 'warn');
      return;
    }
    var existing = editLineIndex !== null ? S.cart[editLineIndex] : null;
    var selectedIds = existing ? existing.modifier_ids.slice() : [];
    var qty = existing ? existing.qty : 1;
    var note = existing ? existing.catatan_barista : '';
    var itemDisc = existing ? (existing.diskon_item || 0) : 0;
    var itemDiscReason = existing ? (existing.diskon_item_alasan || '') : '';

    var groups = {};
    S.modifiers.filter(function (x) { return x.tersedia; }).forEach(function (x) {
      if (!groups[x.grup]) groups[x.grup] = [];
      groups[x.grup].push(x);
    });

    // Untuk menu KITCHEN, tampilkan hanya Add-On opsional (bukan gula/es/susu)
    var groupOrder = m.station === 'BAR'
      ? ['Level Gula', 'Level Es', 'Jenis Susu', 'Add-On'].filter(function (g) { return groups[g]; })
      : [];
    // Set default pilihan awal untuk BAR menu baru
    if (!existing && m.station === 'BAR') {
      if (groups['Level Gula']) selectedIds.push(groups['Level Gula'][0].modifier_id);
      if (groups['Level Es'] && !m.nama_tampil.toLowerCase().includes('hot')) selectedIds.push(groups['Level Es'][0].modifier_id);
      if (groups['Jenis Susu']) {
        var usesMilk = S.resep.some(function (r) { return r.menu_id === m.menu_id && r.bahan_id === 'BHN-SUSU'; });
        if (usesMilk) selectedIds.push(groups['Jenis Susu'][0].modifier_id);
      }
    }

    function renderModModal() {
      var modMap = getModMap();
      var bahanMap = getBahanMap();
      var modPrice = selectedIds.reduce(function (acc, id) {
        return acc + (modMap[id] ? Number(modMap[id].harga_tambah) || 0 : 0);
      }, 0);
      var basePrice = getUnitPrice(m, S.kanal);
      var lineTotal = Math.max(0, (basePrice + modPrice) * qty - itemDisc);
      var recipeCalc = db.calculateItemRecipeAndHpp(m.menu_id, qty, selectedIds, bahanMap, modMap, S.resep);
      var hasSub = selectedIds.some(function (id) { return modMap[id] && modMap[id].replaces_bahan_id; });

      showModal(
        '<div class="modal-box">' +
        '<div class="modal-head"><div><h3>' + esc(m.nama_tampil) + '</h3>' +
        '<div style="font-size:12px;color:var(--ink-muted);">' + esc(m.sku) + ' · Station ' + esc(m.station) + ' · Harga ' + rp(basePrice) + '</div></div>' +
        '<button class="modal-close" data-close-modal>&times;</button></div>' +
        '<div class="modal-body">' +
        groupOrder.map(function (gName) {
          var isMulti = gName === 'Add-On';
          return '<div><div class="mod-group-title">' + esc(gName) + (isMulti ? ' (Opsional, bisa pilih banyak)' : '') + '</div>' +
            '<div class="mod-chips">' +
            groups[gName].map(function (opt) {
              var active = selectedIds.indexOf(opt.modifier_id) !== -1;
              return '<button class="mod-chip ' + (active ? 'active' : '') + '" data-mod-opt="' + esc(opt.modifier_id) + '" data-mod-grp="' + esc(gName) + '">' +
                '<strong>' + esc(opt.nama_opsi) + '</strong>' +
                '<span>' + (opt.harga_tambah > 0 ? '+' + rp(opt.harga_tambah) : 'Gratis') + (opt.replaces_bahan_id ? ' · Substitusi' : '') + '</span></button>';
            }).join('') +
            '</div></div>';
        }).join('') +
        (hasSub ? '<div class="alert-banner" style="font-size:12px;">Substitusi aktif: pemotongan <strong>Fresh Milk</strong> otomatis dilewati dan diganti bahan susu pilihan.</div>' : '') +
        '<div class="form-grid">' +
        '<div class="field"><label>Catatan Barista / Dapur</label><input id="inp-mod-note" class="input" value="' + esc(note) + '" placeholder="Misal: less sweet, pisah es, tanpa keju"></div>' +
        '<div class="field"><label>Jumlah (Qty)</label><div style="display:flex;gap:8px;align-items:center;">' +
        '<button class="btn btn-outline" id="mod-qty-dec" style="width:48px;">−</button>' +
        '<button class="readonly-num-trigger" id="mod-qty-num" style="justify-content:center;">' + qty + '</button>' +
        '<button class="btn btn-primary" id="mod-qty-inc" style="width:48px;">+</button></div></div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg-subtle);padding:10px 12px;border-radius:12px;border:1px solid var(--border);">' +
        '<div><span style="font-size:12px;color:var(--ink-muted);display:block;">Diskon Item: <strong>' + (itemDisc > 0 ? '-' + rp(itemDisc) : 'Rp0') + '</strong></span>' +
        '<span style="font-size:11px;color:var(--ink-muted);">Estimasi HPP: ' + rp(recipeCalc.lineHpp) + '</span></div>' +
        '<button class="btn btn-sm btn-outline" id="btn-item-disc">Atur Diskon Item</button></div>' +
        '</div>' +
        '<div class="modal-foot" style="justify-content:space-between;">' +
        (editLineIndex !== null ? '<button class="btn btn-danger-outline" id="btn-mod-del">Hapus Item</button>' : '<span></span>') +
        '<div style="display:flex;gap:10px;"><button class="btn btn-outline" data-close-modal>Batal</button>' +
        '<button class="btn btn-primary" id="btn-mod-save">' + (editLineIndex !== null ? 'Simpan' : 'Tambah') + ' · ' + rp(lineTotal) + '</button></div>' +
        '</div></div>',
        function (root) {
          root.querySelectorAll('[data-mod-opt]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              var id = btn.dataset.modOpt;
              var grp = btn.dataset.modGrp;
              note = root.querySelector('#inp-mod-note').value;
              if (grp === 'Add-On') {
                var pos = selectedIds.indexOf(id);
                if (pos === -1) selectedIds.push(id); else selectedIds.splice(pos, 1);
              } else {
                selectedIds = selectedIds.filter(function (x) {
                  var obj = modMap[x];
                  return !obj || obj.grup !== grp;
                });
                selectedIds.push(id);
              }
              renderModModal();
            });
          });
          root.querySelector('#mod-qty-dec').addEventListener('click', function () {
            note = root.querySelector('#inp-mod-note').value;
            qty = Math.max(1, qty - 1);
            renderModModal();
          });
          root.querySelector('#mod-qty-inc').addEventListener('click', function () {
            note = root.querySelector('#inp-mod-note').value;
            qty += 1;
            renderModModal();
          });
          root.querySelector('#mod-qty-num').addEventListener('click', async function () {
            note = root.querySelector('#inp-mod-note').value;
            var r = await ui.openNumpad({ title: 'Qty ' + m.nama_tampil, initialValue: String(qty), maxLen: 3 });
            if (r !== null) qty = Math.max(1, Math.round(Number(r) || 1));
            renderModModal();
          });
          root.querySelector('#btn-item-disc').addEventListener('click', async function () {
            note = root.querySelector('#inp-mod-note').value;
            if (!isManagerOrOwner()) {
              var auth = await ui.requestManagerPin({ title: 'Otorisasi Diskon Item', message: 'Kasir membutuhkan PIN OWNER/MANAGER untuk diskon manual per item.' });
              if (!auth) return;
            }
            var val = await ui.openNumpad({ title: 'Nominal Diskon Item (Rp)', initialValue: String(itemDisc), currency: true });
            if (val === null) return;
            itemDisc = Math.max(0, Math.round(Number(val) || 0));
            itemDiscReason = itemDisc > 0 ? 'Diskon manual item' : '';
            renderModModal();
          });
          var delBtn = root.querySelector('#btn-mod-del');
          if (delBtn) delBtn.addEventListener('click', function () {
            S.cart.splice(editLineIndex, 1);
            closeModal();
            render();
          });
          root.querySelector('#btn-mod-save').addEventListener('click', function () {
            note = root.querySelector('#inp-mod-note').value.trim();
            var modText = selectedIds.map(function (id) { return modMap[id] ? modMap[id].nama_opsi : ''; }).filter(Boolean).join(', ');
            var payload = {
              line_id: existing ? existing.line_id : db.genId('LN'),
              menu_id: m.menu_id,
              nama_menu_snapshot: m.nama_tampil,
              station: m.station,
              foto_url: m.foto_url,
              qty: qty,
              harga_satuan: basePrice,
              modifier_ids: selectedIds,
              modifier_text: modText,
              harga_modifier: modPrice,
              diskon_item: itemDisc,
              diskon_item_alasan: itemDiscReason,
              subtotal_item: lineTotal,
              catatan_barista: note
            };
            if (editLineIndex !== null) S.cart[editLineIndex] = payload;
            else S.cart.push(payload);
            closeModal();
            render();
          });
        }
      );
    }
    renderModModal();
  }

  // Modal Member Picker + Tambah Member Cepat + Tukar Poin / Stamp
  function openMemberPickerModal() {
    var stampTarget = Number(S.settings.stamp_target) || 10;
    var poinVal = Number(S.settings.nilai_tukar_poin) || 1000;
    var q = '';
    function draw() {
      var list = S.members.filter(function (m) {
        return !q || m.nama.toLowerCase().includes(q.toLowerCase()) || String(m.no_wa).includes(q);
      });
      showModal(
        '<div class="modal-box">' +
        '<div class="modal-head"><h3>Member &amp; Loyalitas</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
        '<div class="modal-body">' +
        '<input id="mbr-search" class="input" placeholder="Cari nama atau nomor WA..." value="' + esc(q) + '">' +
        (S.selectedMember
          ? '<div class="alert-banner" style="background:var(--ok-bg);border-color:#86EFAC;color:var(--ok);">' +
            '<div><strong>' + esc(S.selectedMember.nama) + '</strong> · ' + S.selectedMember.total_poin + ' poin · Stamp ' + (S.selectedMember.total_kunjungan % stampTarget) + '/' + stampTarget + '</div>' +
            '<div style="display:flex;gap:6px;">' +
            '<button class="btn btn-sm btn-success" id="btn-redeem-poin">Tukar Poin (' + S.redeemPoints + ')</button>' +
            '<button class="btn btn-sm btn-outline" id="btn-clear-mbr">Lepas</button></div></div>'
          : '') +
        '<div style="max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">' +
        list.map(function (m) {
          var isFreeStamp = m.total_kunjungan > 0 && m.total_kunjungan % stampTarget === 0;
          return '<button class="cart-item" style="grid-template-columns:1fr auto;text-align:left;" data-pick-mbr="' + esc(m.member_id) + '">' +
            '<div><strong>' + esc(m.nama) + '</strong><div class="cart-item-mods">' + esc(m.no_wa) + ' · ' + m.total_kunjungan + ' kunjungan' + (isFreeStamp ? ' · 🎁 Stamp 10 Gratis!' : '') + '</div></div>' +
            '<span class="badge badge-brand">' + m.total_poin + ' poin</span></button>';
        }).join('') +
        '</div>' +
        '<div class="card" style="padding:12px;">' +
        '<div class="mod-group-title">Daftar Member Baru</div>' +
        '<div class="form-grid-3">' +
        '<input id="new-mbr-nama" class="input" placeholder="Nama lengkap">' +
        '<input id="new-mbr-wa" class="input" placeholder="0812xxxx">' +
        '<button class="btn btn-dark" id="btn-add-mbr">Tambah</button></div></div>' +
        '<div style="font-size:11.5px;color:var(--ink-muted);">1 poin tiap belanja ' + rp(S.settings.poin_per_nominal || 10000) + ' · 1 poin = potongan ' + rp(poinVal) + '</div>' +
        '</div></div>',
        function (root) {
          var s = root.querySelector('#mbr-search');
          s.addEventListener('input', function () {
            var pos = s.selectionStart;
            q = s.value;
            draw();
            var s2 = document.getElementById('mbr-search');
            if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
          });
          root.querySelectorAll('[data-pick-mbr]').forEach(function (b) {
            b.addEventListener('click', function () {
              S.selectedMember = S.members.find(function (m) { return m.member_id === b.dataset.pickMbr; }) || null;
              S.redeemPoints = 0;
              closeModal();
              render();
            });
          });
          var clr = root.querySelector('#btn-clear-mbr');
          if (clr) clr.addEventListener('click', function () { S.selectedMember = null; S.redeemPoints = 0; closeModal(); render(); });
          var rdm = root.querySelector('#btn-redeem-poin');
          if (rdm) rdm.addEventListener('click', async function () {
            var res = await ui.openNumpad({ title: 'Tukar Poin Member', subtitle: 'Maks: ' + S.selectedMember.total_poin + ' poin (' + rp(poinVal) + '/poin)', initialValue: String(S.redeemPoints) });
            if (res === null) return;
            S.redeemPoints = Math.min(S.selectedMember.total_poin, Math.max(0, Math.round(Number(res) || 0)));
            closeModal();
            render();
          });
          root.querySelector('#btn-add-mbr').addEventListener('click', async function () {
            var nama = root.querySelector('#new-mbr-nama').value.trim();
            var wa = root.querySelector('#new-mbr-wa').value.trim();
            if (!nama || !wa) { ui.toast('Nama dan No. WA wajib diisi.', 'warn'); return; }
            var mbr = { member_id: db.genId('MBR'), nama: nama, no_wa: wa, tgl_lahir: '', total_poin: 0, total_kunjungan: 0 };
            await db.put('members', mbr);
            await db.enqueueSync('member_upsert', mbr);
            await reloadState();
            S.selectedMember = mbr;
            ui.toast('Member baru ditambahkan & dipilih.', 'ok');
            closeModal();
            render();
          });
        }
      );
    }
    draw();
  }

  // Modal Promo / Voucher / Happy Hour
  function openPromoPickerModal() {
    var totals = computeCartTotals(false);
    showModal(
      '<div class="modal-box narrow">' +
      '<div class="modal-head"><h3>Promo &amp; Happy Hour</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
      '<div class="modal-body">' +
      S.promos.filter(function (p) { return p.aktif; }).map(function (p) {
        var inTime = isPromoActiveNow(p);
        var okMin = totals.subtotal >= (Number(p.min_belanja) || 0);
        return '<button class="cart-item" style="grid-template-columns:1fr auto;text-align:left;" data-pick-promo="' + esc(p.promo_id) + '">' +
          '<div><strong>' + esc(p.kode) + '</strong> — ' + esc(p.nama_promo) +
          '<div class="cart-item-mods">Min ' + rp(p.min_belanja) + ' · Jam ' + esc(p.jam_mulai) + '–' + esc(p.jam_selesai) + ' WIB</div></div>' +
          '<span class="badge ' + (inTime && okMin ? 'badge-ok' : 'badge-neutral') + '">' + (inTime && okMin ? 'Pakai' : (!inTime ? 'Di luar jam' : 'Min kurang')) + '</span></button>';
      }).join('') +
      (S.appliedPromo ? '<button class="btn btn-danger-outline" id="btn-rm-promo">Lepas Promo</button>' : '') +
      '</div></div>',
      function (root) {
        root.querySelectorAll('[data-pick-promo]').forEach(function (b) {
          b.addEventListener('click', function () {
            var p = S.promos.find(function (x) { return x.promo_id === b.dataset.pickPromo; });
            if (!p) return;
            if (!isPromoActiveNow(p)) { ui.toast('Promo belum masuk jam berlaku (' + p.jam_mulai + '–' + p.jam_selesai + ').', 'warn'); return; }
            if (totals.subtotal < p.min_belanja) { ui.toast('Minimal belanja ' + rp(p.min_belanja) + '.', 'warn'); return; }
            S.appliedPromo = p;
            S.discountValue = 0;
            S.discountReason = 'Promo ' + p.kode;
            closeModal();
            render();
          });
        });
        var rm = root.querySelector('#btn-rm-promo');
        if (rm) rm.addEventListener('click', function () { S.appliedPromo = null; S.discountReason = ''; closeModal(); render(); });
      }
    );
  }

  // Modal Diskon Manual Nota (Wajib Alasan + PIN Atasan bila CASHIER)
  async function openManualDiscountModal() {
    var approverId = '';
    if (!isManagerOrOwner()) {
      var auth = await ui.requestManagerPin({ title: 'Otorisasi Diskon Manual', message: 'Kasir membutuhkan PIN OWNER/MANAGER untuk diskon manual nota.' });
      if (!auth) return;
      approverId = auth.user.user_id;
    }
    var mode = S.discountMode;
    var val = S.discountValue;
    var reason = S.discountReason;

    function draw() {
      showModal(
        '<div class="modal-box narrow">' +
        '<div class="modal-head"><h3>Diskon Manual Nota</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
        '<div class="modal-body">' +
        '<div class="kanal-tabs" style="grid-template-columns:1fr 1fr;">' +
        '<button class="kanal-tab ' + (mode === 'PERCENT' ? 'active' : '') + '" data-dm="PERCENT">Persen (%)</button>' +
        '<button class="kanal-tab ' + (mode === 'NOMINAL' ? 'active' : '') + '" data-dm="NOMINAL">Nominal (Rp)</button>' +
        '</div>' +
        '<div class="field"><label>Nilai Diskon</label><button class="readonly-num-trigger" id="dm-val-btn"><span>' + (mode === 'PERCENT' ? val + '%' : rp(val)) + '</span><span>⌨</span></button></div>' +
        '<div class="field"><label>Alasan Wajib</label><input id="dm-reason" class="input" value="' + esc(reason) + '" placeholder="Misal: Komplain keterlambatan / Teman Owner"></div>' +
        '</div>' +
        '<div class="modal-foot"><button class="btn btn-danger-outline" id="dm-clear">Hapus</button><button class="btn btn-primary" id="dm-save">Terapkan</button></div></div>',
        function (root) {
          root.querySelectorAll('[data-dm]').forEach(function (b) {
            b.addEventListener('click', function () { reason = root.querySelector('#dm-reason').value; mode = b.dataset.dm; draw(); });
          });
          root.querySelector('#dm-val-btn').addEventListener('click', async function () {
            reason = root.querySelector('#dm-reason').value;
            var r = await ui.openNumpad({ title: mode === 'PERCENT' ? 'Diskon (%)' : 'Diskon (Rp)', initialValue: String(val), currency: mode === 'NOMINAL' });
            if (r !== null) val = Math.max(0, Number(r) || 0);
            draw();
          });
          root.querySelector('#dm-clear').addEventListener('click', function () {
            S.discountValue = 0; S.discountReason = ''; S.discountApproverId = '';
            closeModal(); render();
          });
          root.querySelector('#dm-save').addEventListener('click', function () {
            reason = root.querySelector('#dm-reason').value.trim();
            if (val > 0 && !reason) { ui.toast('Alasan diskon manual wajib diisi.', 'warn'); return; }
            S.appliedPromo = null;
            S.discountMode = mode;
            S.discountValue = mode === 'PERCENT' ? Math.min(100, val) : val;
            S.discountReason = reason;
            S.discountApproverId = approverId || (S.user ? S.user.user_id : '');
            closeModal(); render();
          });
        }
      );
    }
    draw();
  }

  // Modal Pembayaran Multi-Metode, Split Payment, Pembulatan Tunai & Validasi QRIS Statis
  function openPaymentModal() {
    if (!getActiveShift()) {
      ui.toast('Buka shift terlebih dahulu sebelum menerima pembayaran.', 'warn');
      openOpenShiftModal(false);
      return;
    }
    var methods = ['CASH', 'QRIS', 'DEBIT', 'TRANSFER', 'EWALLET'];
    var activeMethod = 'CASH';
    var splitMode = false;
    var splits = { CASH: 0, QRIS: 0, DEBIT: 0, TRANSFER: 0, EWALLET: 0 };
    var cashReceived = computeCartTotals(true).grandTotal;
    var qrisConfirmed = false;
    var qrisRrn = '';

    function draw() {
      var hasCash = splitMode ? splits.CASH > 0 : activeMethod === 'CASH';
      var hasQris = splitMode ? splits.QRIS > 0 : activeMethod === 'QRIS';
      var totals = computeCartTotals(hasCash);
      var target = totals.grandTotal;
      var splitTotal = Object.keys(splits).reduce(function (a, k) { return a + splits[k]; }, 0);
      var splitRemain = target - splitTotal;
      var change = !splitMode && activeMethod === 'CASH' ? Math.max(0, cashReceived - target) : 0;
      var canSubmit = true;
      var blockMsg = '';

      if (hasQris && !qrisConfirmed) {
        canSubmit = false;
        blockMsg = 'Centang konfirmasi dana QRIS statis sudah masuk sebelum menyelesaikan.';
      } else if (splitMode && splitRemain !== 0) {
        canSubmit = false;
        blockMsg = splitRemain > 0 ? 'Sisa pembayaran split kurang ' + rp(splitRemain) : 'Nominal split berlebih ' + rp(-splitRemain);
      } else if (!splitMode && activeMethod === 'CASH' && cashReceived < target) {
        canSubmit = false;
        blockMsg = 'Uang tunai diterima kurang dari total tagihan.';
      }

      showModal(
        '<div class="modal-box wide">' +
        '<div class="modal-head"><div><h3>Pembayaran</h3><div style="font-size:12px;color:var(--ink-muted);">' + esc(S.kanal) + ' · ' + esc(S.mejaNama) + (hasCash && totals.pembulatan !== 0 ? ' · Pembulatan tunai ' + rp(totals.pembulatan) : '') + '</div></div>' +
        '<div style="display:flex;gap:8px;align-items:center;"><button class="btn btn-sm ' + (splitMode ? 'btn-dark' : 'btn-outline') + '" id="btn-toggle-split">' + (splitMode ? 'Mode Split Aktif' : 'Split Payment') + '</button>' +
        '<button class="modal-close" data-close-modal>&times;</button></div></div>' +
        '<div class="modal-body">' +
        '<div class="kpi-card accent" style="display:flex;justify-content:space-between;align-items:center;">' +
        '<div><div class="kpi-label">Total Yang Harus Dibayar</div><div class="kpi-value" style="font-size:28px;">' + rp(target) + '</div></div>' +
        '<div style="text-align:right;font-size:12px;color:var(--ink-secondary);">Subtotal ' + rp(totals.subtotal) +
        (totals.diskonTotal > 0 ? '<br>Diskon -' + rp(totals.diskonTotal) : '') +
        (totals.pembulatan !== 0 ? '<br>Pembulatan ' + rp(totals.pembulatan) : '') + '</div></div>' +

        (!splitMode
          ? '<div class="pay-method-grid">' +
            methods.map(function (m) {
              return '<button class="pay-method-btn ' + (activeMethod === m ? 'active' : '') + '" data-pm="' + m + '">' + m + '</button>';
            }).join('') + '</div>' +
            (activeMethod === 'CASH'
              ? '<div class="field"><label>Uang Tunai Diterima (Numpad)</label>' +
                '<button class="readonly-num-trigger" id="btn-cash-numpad"><span>' + rp(cashReceived) + '</span><span>Ubah ⌨</span></button></div>' +
                '<div class="quick-cash-row">' +
                '<button class="btn btn-soft" data-qc="' + target + '">Uang Pas</button>' +
                '<button class="btn btn-outline" data-qc="50000">Rp50.000</button>' +
                '<button class="btn btn-outline" data-qc="100000">Rp100.000</button>' +
                '<button class="btn btn-outline" data-qc="' + (Math.ceil(target / 10000) * 10000) + '">' + rp(Math.ceil(target / 10000) * 10000) + '</button>' +
                '</div>' +
                '<div class="sum-row total" style="padding:10px 14px;background:var(--ok-bg);border-radius:12px;border:1px solid #86EFAC;">' +
                '<span>Kembalian</span><span style="color:var(--ok);">' + rp(change) + '</span></div>'
              : '')
          : '<div style="display:flex;flex-direction:column;gap:8px;">' +
            methods.map(function (m) {
              return '<div style="display:grid;grid-template-columns:110px 1fr auto;gap:8px;align-items:center;">' +
                '<strong>' + m + '</strong>' +
                '<button class="readonly-num-trigger" data-split-np="' + m + '"><span>' + rp(splits[m]) + '</span><span>⌨</span></button>' +
                '<button class="btn btn-sm btn-outline" data-split-fill="' + m + '">Sisa</button></div>';
            }).join('') +
            '<div class="alert-banner ' + (splitRemain === 0 ? '' : 'danger') + '" style="' + (splitRemain === 0 ? 'background:var(--ok-bg);border-color:#86EFAC;color:var(--ok);' : '') + '">' +
            '<span>Teralokasi: <strong>' + rp(splitTotal) + '</strong></span><span>' + (splitRemain === 0 ? 'Pas!' : 'Sisa: ' + rp(splitRemain)) + '</span></div></div>') +

        (hasQris
          ? '<div class="qris-box">' +
            '<div style="font-size:12px;font-weight:800;color:#92400E;">VALIDASI KEAMANAN QRIS STATIS — ' + esc(S.settings.qris_merchant_name || 'ARUNTALA CAFFE') + '</div>' +
            '<label class="qris-check"><input type="checkbox" id="chk-qris" ' + (qrisConfirmed ? 'checked' : '') + '>' +
            '<span>Dana sudah masuk di mutasi/notifikasi merchant atau Soundbox</span></label>' +
            '<div class="field"><label style="color:#78350F;">Nomor Referensi / RRN (opsional, 4–6 digit)</label>' +
            '<input id="inp-qris-rrn" class="input" maxlength="12" value="' + esc(qrisRrn) + '" placeholder="Misal: 482910"></div></div>'
          : '') +

        (blockMsg ? '<div style="font-size:12.5px;font-weight:700;color:var(--danger);">' + esc(blockMsg) + '</div>' : '') +
        '</div>' +
        '<div class="modal-foot"><button class="btn btn-outline" data-close-modal>Batal</button>' +
        '<button class="btn btn-primary btn-lg" id="btn-pay-confirm" ' + (!canSubmit ? 'disabled' : '') + '>Selesaikan Transaksi</button></div></div>',
        function (root) {
          var tgl = root.querySelector('#btn-toggle-split');
          tgl.addEventListener('click', function () {
            splitMode = !splitMode;
            if (splitMode) {
              splits = { CASH: 0, QRIS: 0, DEBIT: 0, TRANSFER: 0, EWALLET: 0 };
              splits.CASH = Math.min(20000, target);
              splits.QRIS = Math.max(0, target - splits.CASH);
            }
            draw();
          });
          root.querySelectorAll('[data-pm]').forEach(function (b) {
            b.addEventListener('click', function () {
              activeMethod = b.dataset.pm;
              if (activeMethod === 'CASH') cashReceived = computeCartTotals(true).grandTotal;
              draw();
            });
          });
          var cnp = root.querySelector('#btn-cash-numpad');
          if (cnp) cnp.addEventListener('click', async function () {
            var r = await ui.openNumpad({ title: 'Uang Tunai Diterima', initialValue: String(cashReceived), currency: true });
            if (r !== null) cashReceived = Math.max(0, Math.round(Number(r) || 0));
            draw();
          });
          root.querySelectorAll('[data-qc]').forEach(function (b) {
            b.addEventListener('click', function () { cashReceived = Number(b.dataset.qc); draw(); });
          });
          root.querySelectorAll('[data-split-np]').forEach(function (b) {
            b.addEventListener('click', async function () {
              var m = b.dataset.splitNp;
              var r = await ui.openNumpad({ title: 'Nominal ' + m, initialValue: String(splits[m]), currency: true });
              if (r !== null) splits[m] = Math.max(0, Math.round(Number(r) || 0));
              draw();
            });
          });
          root.querySelectorAll('[data-split-fill]').forEach(function (b) {
            b.addEventListener('click', function () {
              var m = b.dataset.splitFill;
              var others = Object.keys(splits).reduce(function (a, k) { return k === m ? a : a + splits[k]; }, 0);
              var need = computeCartTotals(m === 'CASH' || splits.CASH > 0).grandTotal;
              splits[m] = Math.max(0, need - others);
              draw();
            });
          });
          var chk = root.querySelector('#chk-qris');
          if (chk) chk.addEventListener('change', function () {
            qrisConfirmed = chk.checked;
            var rrn = root.querySelector('#inp-qris-rrn');
            if (rrn) qrisRrn = rrn.value.trim();
            draw();
          });
          var rrnInp = root.querySelector('#inp-qris-rrn');
          if (rrnInp) rrnInp.addEventListener('input', function () { qrisRrn = rrnInp.value.trim(); });

          root.querySelector('#btn-pay-confirm').addEventListener('click', async function () {
            var rincian = '';
            if (splitMode) {
              rincian = methods.filter(function (m) { return splits[m] > 0; }).map(function (m) { return m + ':' + splits[m]; }).join('|');
            } else {
              rincian = activeMethod + ':' + target;
            }
            await saveTransaction('PAID', {
              rincian_bayar: rincian,
              uang_diterima: hasCash ? (splitMode ? splits.CASH : cashReceived) : target,
              kembalian: !splitMode && activeMethod === 'CASH' ? change : 0,
              qris_rrn: hasQris ? qrisRrn : '',
              hasCash: hasCash
            });
          });
        }
      );
    }
    draw();
  }

  /**
   * Simpan transaksi (OPEN atau PAID), potong stok lokal BOM + substitusi, enqueue sync_queue
   */
  async function saveTransaction(status, payInfo) {
    payInfo = payInfo || {};
    var activeShift = getActiveShift();
    var now = db.nowWIB();
    var isPaid = status === 'PAID';
    var hasCash = Boolean(payInfo.hasCash);
    var totals = computeCartTotals(isPaid && hasCash);
    var existingTx = S.editingTxId ? await db.get('transactions', S.editingTxId) : null;
    var nums = existingTx ? { no_struk: existingTx.no_struk, no_antrean: existingTx.no_antrean } : await db.nextNumbers(S.settings);
    var txId = existingTx ? existingTx.tx_id : ns.crypto.uuidv4();

    var bahanMap = getBahanMap();
    var modMap = getModMap();
    var totalHpp = 0;
    var detailRows = [];
    var stockMap = {};

    S.cart.forEach(function (line) {
      var calc = db.calculateItemRecipeAndHpp(line.menu_id, line.qty, line.modifier_ids, bahanMap, modMap, S.resep);
      totalHpp += calc.lineHpp;
      detailRows.push({
        detail_id: db.genId('DTL'),
        tx_id: txId,
        menu_id: line.menu_id,
        nama_menu_snapshot: line.nama_menu_snapshot,
        qty: line.qty,
        harga_satuan: line.harga_satuan,
        modifier_ids: line.modifier_ids,
        modifier_text: line.modifier_text,
        harga_modifier: line.harga_modifier,
        diskon_item: line.diskon_item || 0,
        subtotal_item: line.subtotal_item,
        hpp_item: calc.lineHpp,
        catatan_barista: line.catatan_barista || '',
        status_kds: 'QUEUED'
      });
      if (isPaid) {
        calc.deductions.forEach(function (d) {
          stockMap[d.bahan_id] = (stockMap[d.bahan_id] || 0) + d.qty;
        });
      }
    });

    var poinPer = Math.max(1000, Number(S.settings.poin_per_nominal) || 10000);
    var poinDidapat = isPaid && S.selectedMember ? Math.floor(totals.grandTotal / poinPer) : 0;

    var txRecord = {
      tx_id: txId,
      no_struk: nums.no_struk,
      no_antrean: nums.no_antrean,
      shift_id: activeShift ? activeShift.shift_id : '',
      waktu_buat: existingTx ? existingTx.waktu_buat : now,
      waktu_bayar: isPaid ? now : '',
      kanal: S.kanal,
      meja_nama: S.mejaNama || 'Walk-in',
      kasir_id: S.user.user_id,
      status: status,
      subtotal: totals.subtotal,
      diskon_total: totals.diskonTotal,
      alasan_diskon: S.discountReason || '',
      pajak: totals.pajak,
      pembulatan: totals.pembulatan,
      grand_total: totals.grandTotal,
      total_hpp: totalHpp,
      rincian_bayar: isPaid ? (payInfo.rincian_bayar || '') : '',
      uang_diterima: isPaid ? (payInfo.uang_diterima || 0) : 0,
      kembalian: isPaid ? (payInfo.kembalian || 0) : 0,
      alasan_void: '',
      approver_id: S.discountApproverId || '',
      synced_at: '',
      service_charge: totals.serviceCharge,
      qris_rrn: payInfo.qris_rrn || '',
      member_id: S.selectedMember ? S.selectedMember.member_id : '',
      promo_kode: S.appliedPromo ? S.appliedPromo.kode : '',
      poin_dipakai: S.selectedMember ? S.redeemPoints : 0,
      poin_didapat: poinDidapat,
      refund_tunai: 0
    };

    // Simpan lokal ke IndexedDB
    await db.put('transactions', txRecord);
    if (existingTx) {
      var oldDetails = S.detail_items.filter(function (d) { return d.tx_id === txId; });
      for (var od = 0; od < oldDetails.length; od++) {
        await db.del('detail_items', oldDetails[od].detail_id);
      }
    }
    for (var di = 0; di < detailRows.length; di++) {
      await db.put('detail_items', detailRows[di]);
    }

    // Kurangi stok lokal sementara saat PAID (konsisten saat offline)
    if (isPaid) {
      var bKeys = Object.keys(stockMap);
      for (var bi = 0; bi < bKeys.length; bi++) {
        var bId = bKeys[bi];
        var bObj = await db.get('bahan', bId);
        if (bObj) {
          bObj.stok_sistem = Math.round((Number(bObj.stok_sistem) - stockMap[bId]) * 100) / 100;
          await db.put('bahan', bObj);
        }
        await db.put('log_stok', {
          log_id: db.genId('LOG'),
          waktu: now,
          bahan_id: bId,
          tipe: 'SALE',
          qty_ubah: -Math.round(stockMap[bId] * 100) / 100,
          ref_id: txId,
          harga_beli_satuan: 0,
          catatan: 'Pemakaian ' + txRecord.no_struk,
          user_id: S.user.user_id
        });
      }
      if (S.selectedMember) {
        var mbr = await db.get('members', S.selectedMember.member_id);
        if (mbr) {
          mbr.total_poin = Math.max(0, mbr.total_poin - S.redeemPoints + poinDidapat);
          mbr.total_kunjungan = (Number(mbr.total_kunjungan) || 0) + 1;
          await db.put('members', mbr);
        }
      }
    }

    // Masukkan ke antrean sync batch
    await db.enqueueSync('checkout', Object.assign({}, txRecord, { items: detailRows }));
    clearCart();
    closeModal();
    await reloadState();
    render();

    if (S.deviceConfig.soundEnabled) ui.playChime('pay');
    ui.toast(isPaid ? 'Transaksi ' + txRecord.no_struk + ' selesai! Antrean ' + txRecord.no_antrean : 'Open Bill ' + txRecord.no_struk + ' disimpan.', 'ok');

    // Sync otomatis jika online & API terkonfigurasi
    if (S.online && S.apiConfigured) {
      api.flushQueue().then(function () { reloadState().then(render); });
    }

    if (isPaid) {
      openReceiptCenterModal(txRecord, detailRows, 'customer');
      if (S.deviceConfig.autoPrintCustomer && S.deviceConfig.printerMode !== 'browser') {
        printer.dispatchPrint('customer', txRecord, detailRows, S.settings, S.deviceConfig, { kasirNama: S.user.nama }).catch(function () {});
      }
    }
  }

  // Modal Pusat Cetak Struk, Check Bill, Reprint COPY, Tiket Bar/Kitchen & E-Receipt WA
  function openReceiptCenterModal(tx, items, defaultMode) {
    var mode = defaultMode || 'customer';
    var barItems = items.filter(function (it) {
      var m = getMenuById(it.menu_id);
      return !m || m.station === 'BAR';
    });
    var kitchenItems = items.filter(function (it) {
      var m = getMenuById(it.menu_id);
      return m && m.station === 'KITCHEN';
    });

    function draw() {
      var curItems = mode === 'ticket_bar' ? barItems : (mode === 'ticket_kitchen' ? kitchenItems : items);
      var html = printer.buildReceiptHtml(mode, tx, curItems, S.settings, {
        paperWidth: S.deviceConfig.paperWidth || 58,
        kasirNama: getUserName(tx.kasir_id)
      });
      var isCash = printer.hasCashPayment(tx);
      var waText = printer.buildWhatsAppReceipt(tx, items, S.settings);

      showModal(
        '<div class="modal-box wide">' +
        '<div class="modal-head"><div><h3>Struk &amp; Tiket — ' + esc(tx.no_struk) + '</h3>' +
        '<div style="font-size:12px;color:var(--ink-muted);">Antrean ' + esc(tx.no_antrean) + (isCash && mode === 'customer' ? ' · Laci RJ11 terbuka otomatis untuk tunai' : '') + '</div></div>' +
        '<button class="modal-close" data-close-modal>&times;</button></div>' +
        '<div class="modal-body">' +
        '<div class="tabs-bar">' +
        '<button class="tab-pill ' + (mode === 'customer' ? 'active' : '') + '" data-rm="customer">Struk Pelanggan</button>' +
        '<button class="tab-pill ' + (mode === 'checkbill' ? 'active' : '') + '" data-rm="checkbill">Check Bill</button>' +
        '<button class="tab-pill ' + (mode === 'copy' ? 'active' : '') + '" data-rm="copy">Reprint COPY</button>' +
        (barItems.length ? '<button class="tab-pill ' + (mode === 'ticket_bar' ? 'active' : '') + '" data-rm="ticket_bar">Tiket Bar (' + barItems.length + ')</button>' : '') +
        (kitchenItems.length ? '<button class="tab-pill ' + (mode === 'ticket_kitchen' ? 'active' : '') + '" data-rm="ticket_kitchen">Tiket Kitchen (' + kitchenItems.length + ')</button>' : '') +
        '</div>' +
        '<div class="receipt-preview-wrap">' + html + '</div>' +
        '</div>' +
        '<div class="modal-foot" style="justify-content:space-between;flex-wrap:wrap;">' +
        '<div style="display:flex;gap:8px;">' +
        '<button class="btn btn-outline" id="btn-wa-copy">Salin E-Receipt WA</button>' +
        '<button class="btn btn-success" id="btn-wa-send">Kirim WhatsApp</button>' +
        '</div>' +
        '<div style="display:flex;gap:8px;">' +
        '<button class="btn btn-outline" data-close-modal>Tutup</button>' +
        '<button class="btn btn-primary" id="btn-do-print">' + ui.ICONS.print + ' Cetak (' + (S.deviceConfig.paperWidth || 58) + 'mm)</button>' +
        '</div></div></div>',
        function (root) {
          root.querySelectorAll('[data-rm]').forEach(function (b) {
            b.addEventListener('click', function () { mode = b.dataset.rm; draw(); });
          });
          root.querySelector('#btn-wa-copy').addEventListener('click', async function () {
            await ui.copyText(waText);
            ui.toast('E-receipt disalin! Siap ditempel ke WhatsApp pelanggan.', 'ok');
          });
          root.querySelector('#btn-wa-send').addEventListener('click', function () {
            window.open('https://wa.me/?text=' + encodeURIComponent(waText), '_blank');
          });
          root.querySelector('#btn-do-print').addEventListener('click', async function () {
            try {
              if (mode === 'copy') {
                await appendLocalAudit(S.user.user_id, '', 'REPRINT_STRUK', tx.no_struk, '', 'COPY', 'Cetak ulang struk pelanggan', true);
              }
              await printer.dispatchPrint(mode, tx, curItems, S.settings, S.deviceConfig, { kasirNama: getUserName(tx.kasir_id) });
              ui.toast('Perintah cetak dikirim (' + (S.deviceConfig.printerMode || 'browser') + ').', 'ok');
            } catch (err) {
              ui.toast('Gagal cetak langsung: ' + err.message + '. Menampilkan preview browser.', 'warn');
              printer.printHtmlBrowser(html);
            }
          });
        }
      );
    }
    draw();
  }

  // =========================================================================
  // 4. OPEN BILLS & RIWAYAT TRANSAKSI (VOID / REFUND PIN)
  // =========================================================================
  function renderOrdersView() {
    var list = S.transactions.filter(function (t) {
      if (S.ordersTab === 'OPEN') return t.status === 'OPEN';
      if (S.ordersTab === 'PAID') return t.status === 'PAID';
      return t.status === 'VOIDED' || t.status === 'REFUNDED' || t.status === 'PARTIAL_REFUND';
    });

    return '<div class="page-scroll">' +
      '<div class="page-header-row"><div><h2>Open Bills &amp; Riwayat Transaksi</h2><p>Kelola pesanan tertahan, Check Bill sementara, reprint COPY, dan Void/Refund dengan PIN atasan.</p></div>' +
      '<div class="tabs-bar">' +
      '<button class="tab-pill ' + (S.ordersTab === 'OPEN' ? 'active' : '') + '" data-ot="OPEN">Open Bills (' + S.transactions.filter(function (t) { return t.status === 'OPEN'; }).length + ')</button>' +
      '<button class="tab-pill ' + (S.ordersTab === 'PAID' ? 'active' : '') + '" data-ot="PAID">Lunas (' + S.transactions.filter(function (t) { return t.status === 'PAID'; }).length + ')</button>' +
      '<button class="tab-pill ' + (S.ordersTab === 'VOID' ? 'active' : '') + '" data-ot="VOID">Void / Refund</button>' +
      '</div></div>' +
      '<div class="card"><div class="table-wrap"><table class="data-table">' +
      '<thead><tr><th>Struk / Antrean</th><th>Waktu</th><th>Kanal / Meja</th><th>Status</th><th>Pembayaran</th><th class="num">Total</th><th>Aksi</th></tr></thead><tbody>' +
      list.map(function (t) {
        var bCls = t.status === 'PAID' ? 'badge-ok' : (t.status === 'OPEN' ? 'badge-warn' : 'badge-danger');
        return '<tr>' +
          '<td><strong class="mono">' + esc(t.no_struk) + '</strong><br><span class="badge badge-neutral">' + esc(t.no_antrean) + '</span>' + (t.synced_at ? '' : ' <span class="badge badge-warn">Pending</span>') + '</td>' +
          '<td class="mono">' + esc((t.waktu_bayar || t.waktu_buat || '').slice(0, 16)) + '</td>' +
          '<td>' + esc(t.kanal) + '<br><small style="color:var(--ink-muted);">' + esc(t.meja_nama) + '</small></td>' +
          '<td><span class="badge ' + bCls + '">' + esc(t.status) + '</span>' + (t.alasan_void ? '<br><small style="color:var(--danger);">' + esc(t.alasan_void) + '</small>' : '') + '</td>' +
          '<td class="mono">' + esc(t.rincian_bayar || '-') + (t.qris_rrn ? '<br><small>RRN: ' + esc(t.qris_rrn) + '</small>' : '') + '</td>' +
          '<td class="num"><strong>' + rp(t.grand_total) + '</strong></td>' +
          '<td><div style="display:flex;gap:6px;flex-wrap:wrap;">' +
          (t.status === 'OPEN'
            ? '<button class="btn btn-sm btn-primary" data-resume-tx="' + esc(t.tx_id) + '">Buka di Kasir</button>' +
              '<button class="btn btn-sm btn-outline" data-print-tx="' + esc(t.tx_id) + '" data-pmode="checkbill">Check Bill</button>'
            : '<button class="btn btn-sm btn-outline" data-print-tx="' + esc(t.tx_id) + '" data-pmode="copy">Reprint</button>') +
          (t.status === 'OPEN' || t.status === 'PAID'
            ? '<button class="btn btn-sm btn-danger-outline" data-void-tx="' + esc(t.tx_id) + '">Void/Refund</button>' : '') +
          '</div></td></tr>';
      }).join('') +
      (list.length === 0 ? '<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);padding:24px;">Belum ada transaksi di kategori ini.</td></tr>' : '') +
      '</tbody></table></div></div></div>';
  }

  function bindOrdersView() {
    document.querySelectorAll('[data-ot]').forEach(function (b) {
      b.addEventListener('click', function () { S.ordersTab = b.dataset.ot; render(); });
    });
    document.querySelectorAll('[data-resume-tx]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tx = S.transactions.find(function (t) { return t.tx_id === b.dataset.resumeTx; });
        if (!tx) return;
        var items = S.detail_items.filter(function (d) { return d.tx_id === tx.tx_id; });
        S.editingTxId = tx.tx_id;
        S.kanal = tx.kanal || 'DINE_IN';
        S.mejaNama = tx.meja_nama || 'Meja 01';
        S.cart = items.map(function (d) {
          var m = getMenuById(d.menu_id);
          return {
            line_id: d.detail_id,
            menu_id: d.menu_id,
            nama_menu_snapshot: d.nama_menu_snapshot,
            station: m ? m.station : 'BAR',
            foto_url: m ? m.foto_url : 'assets/img/kopsu.jpg',
            qty: d.qty,
            harga_satuan: d.harga_satuan,
            modifier_ids: Array.isArray(d.modifier_ids) ? d.modifier_ids : [],
            modifier_text: d.modifier_text || '',
            harga_modifier: d.harga_modifier || 0,
            diskon_item: d.diskon_item || 0,
            subtotal_item: d.subtotal_item,
            catatan_barista: d.catatan_barista || ''
          };
        });
        S.view = 'pos';
        render();
      });
    });
    document.querySelectorAll('[data-print-tx]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tx = S.transactions.find(function (t) { return t.tx_id === b.dataset.printTx; });
        if (!tx) return;
        var items = S.detail_items.filter(function (d) { return d.tx_id === tx.tx_id; });
        openReceiptCenterModal(tx, items, b.dataset.pmode);
      });
    });
    document.querySelectorAll('[data-void-tx]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tx = S.transactions.find(function (t) { return t.tx_id === b.dataset.voidTx; });
        if (tx) openVoidRefundModal(tx);
      });
    });
  }

  function openVoidRefundModal(tx) {
    var mode = tx.status === 'OPEN' ? 'VOIDED' : 'VOIDED';
    var refundTunai = tx.status === 'PAID' ? db.parseCashFromRincian(tx.rincian_bayar) : 0;
    showModal(
      '<div class="modal-box narrow">' +
      '<div class="modal-head"><h3>Void / Refund — ' + esc(tx.no_struk) + '</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
      '<div class="modal-body">' +
      '<div class="alert-banner danger" style="font-size:12px;">Tidak ada hapus nota permanen. Wajib alasan tertulis + otorisasi PIN OWNER/MANAGER dan tercatat di Audit_Log.</div>' +
      '<div class="field"><label>Jenis Tindakan</label><select id="vr-mode" class="select">' +
      '<option value="VOIDED">VOIDED (Batalkan nota)</option>' +
      (tx.status === 'PAID' ? '<option value="REFUNDED">REFUNDED (Pengembalian penuh)</option><option value="PARTIAL_REFUND">PARTIAL_REFUND (Sebagian)</option>' : '') +
      '</select></div>' +
      '<div class="field"><label>Alasan Wajib</label><textarea id="vr-reason" class="textarea" placeholder="Misal: Salah input varian / Pesanan dibatalkan pelanggan"></textarea></div>' +
      (tx.status === 'PAID'
        ? '<label class="qris-check" style="color:var(--ink);"><input type="checkbox" id="vr-stock" checked><span>Kembalikan stok bahan baku ke Log_Stok (VOID_RETURN)</span></label>' +
          '<div class="field"><label>Nominal Refund Tunai dari Laci (Rp, untuk Blind Close)</label>' +
          '<input id="vr-cash" class="input" type="number" value="' + refundTunai + '"></div>'
        : '') +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close-modal>Batal</button>' +
      '<button class="btn btn-danger" id="vr-submit">Otorisasi PIN &amp; Proses</button></div></div>',
      function (root) {
        root.querySelector('#vr-submit').addEventListener('click', async function () {
          var alasan = root.querySelector('#vr-reason').value.trim();
          var selMode = root.querySelector('#vr-mode').value;
          var retStock = root.querySelector('#vr-stock') ? root.querySelector('#vr-stock').checked : false;
          var refCash = root.querySelector('#vr-cash') ? Math.max(0, Math.round(Number(root.querySelector('#vr-cash').value) || 0)) : 0;
          if (!alasan) { ui.toast('Alasan void/refund wajib diisi.', 'warn'); return; }

          var auth = await ui.requestManagerPin({
            title: 'Otorisasi ' + selMode,
            message: 'Masukkan PIN OWNER/MANAGER untuk memproses ' + tx.no_struk + ' (' + rp(tx.grand_total) + ').'
          });
          if (!auth) return;

          var now = db.nowWIB();
          var oldStatus = tx.status;
          tx.status = selMode;
          tx.alasan_void = alasan;
          tx.approver_id = auth.user.user_id;
          tx.refund_tunai = refCash;
          await db.put('transactions', tx);

          if (retStock && oldStatus === 'PAID') {
            var relatedLogs = S.log_stok.filter(function (l) { return l.ref_id === tx.tx_id && l.tipe === 'SALE'; });
            for (var i = 0; i < relatedLogs.length; i++) {
              var l = relatedLogs[i];
              var qtyBack = Math.abs(Number(l.qty_ubah) || 0);
              var bObj = await db.get('bahan', l.bahan_id);
              if (bObj) {
                bObj.stok_sistem = Math.round((Number(bObj.stok_sistem) + qtyBack) * 100) / 100;
                await db.put('bahan', bObj);
              }
              await db.put('log_stok', {
                log_id: db.genId('LOG'),
                waktu: now,
                bahan_id: l.bahan_id,
                tipe: 'VOID_RETURN',
                qty_ubah: qtyBack,
                ref_id: tx.tx_id,
                harga_beli_satuan: 0,
                catatan: 'Pengembalian ' + selMode + ' ' + tx.no_struk,
                user_id: S.user.user_id
              });
            }
          }

          await appendLocalAudit(S.user.user_id, auth.user.user_id, selMode, tx.no_struk, oldStatus, selMode + (retStock ? ' [Stok kembali]' : ''), alasan, false);
          await db.enqueueSync('void_refund', {
            tx_id: tx.tx_id,
            mode: selMode,
            alasan: alasan,
            return_stock: retStock,
            refund_tunai: refCash,
            approver_id: auth.user.user_id,
            approver_pin: auth.pin,
            pelaku_id: S.user.user_id
          });
          if (S.online && S.apiConfigured) api.flushQueue();
          closeModal();
          await reloadState();
          ui.toast('Transaksi ' + tx.no_struk + ' diubah menjadi ' + selMode + '.', 'ok');
          render();
        });
      }
    );
  }

  // =========================================================================
  // 5. KITCHEN / BAR DISPLAY SYSTEM (KDS)
  // =========================================================================
  function startKdsTimer() {
    if (kdsTimerHandle) return;
    kdsTimerHandle = setInterval(function () {
      document.querySelectorAll('[data-kds-start]').forEach(function (el) {
        var started = new Date(el.dataset.kdsStart.replace(' ', 'T') + '+07:00').getTime();
        var diffSec = Math.max(0, Math.floor((Date.now() - started) / 1000));
        var mm = String(Math.floor(diffSec / 60)).padStart(2, '0');
        var ss = String(diffSec % 60).padStart(2, '0');
        el.textContent = mm + ':' + ss;
        var card = el.closest('.kds-card');
        if (card) {
          card.classList.toggle('late-warn', diffSec >= 300 && diffSec < 600);
          card.classList.toggle('late-danger', diffSec >= 600);
        }
      });
    }, 1000);
  }

  function stopKdsTimer() {
    if (kdsTimerHandle) { clearInterval(kdsTimerHandle); kdsTimerHandle = null; }
  }

  function renderKdsView() {
    var txMap = {};
    S.transactions.forEach(function (t) {
      if (t.status === 'OPEN' || t.status === 'PAID') txMap[t.tx_id] = t;
    });
    var groups = {};
    S.detail_items.forEach(function (d) {
      var tx = txMap[d.tx_id];
      if (!tx) return;
      if (!S.kdsShowServed && d.status_kds === 'SERVED') return;
      var m = getMenuById(d.menu_id);
      var st = m ? m.station : 'BAR';
      if (S.kdsStation !== 'ALL' && st !== S.kdsStation) return;
      if (!groups[tx.tx_id]) groups[tx.tx_id] = { tx: tx, items: [] };
      groups[tx.tx_id].items.push(Object.assign({}, d, { station: st }));
    });
    var orders = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) {
      return String(a.tx.waktu_buat).localeCompare(String(b.tx.waktu_buat));
    });

    var nextMap = { QUEUED: 'PREPARING', PREPARING: 'READY', READY: 'SERVED' };
    var nextLabel = { QUEUED: 'Mulai Buat', PREPARING: 'Tandai Ready', READY: 'Served' };

    return '<div class="page-scroll">' +
      '<div class="page-header-row"><div><h2>Antrean Bar &amp; Dapur (' + orders.length + ' pesanan)</h2><p>Timer berubah kuning pada 5 menit dan merah di atas 10 menit.</p></div>' +
      '<div class="tabs-bar">' +
      ['ALL', 'BAR', 'KITCHEN'].map(function (s) {
        return '<button class="tab-pill ' + (S.kdsStation === s ? 'active' : '') + '" data-kds-st="' + s + '">' + (s === 'ALL' ? 'Semua Station' : s) + '</button>';
      }).join('') +
      '<button class="tab-pill ' + (S.kdsShowServed ? 'active' : '') + '" id="btn-kds-served">' + (S.kdsShowServed ? 'Sembunyikan Served' : 'Tampilkan Served') + '</button>' +
      '</div></div>' +
      (orders.length === 0
        ? '<div class="card" style="text-align:center;padding:48px;color:var(--ink-muted);"><strong>Belum ada pesanan aktif.</strong><p>Pesanan baru dari Kasir akan langsung muncul di sini dengan nomor antrean otomatis.</p></div>'
        : '<div class="kds-grid">' +
          orders.map(function (g) {
            return '<div class="kds-card">' +
              '<div class="kds-card-head">' +
              '<div><div class="kds-queue">' + esc(g.tx.no_antrean) + '</div>' +
              '<div class="kds-meta">' + esc(g.tx.kanal) + ' · ' + esc(g.tx.meja_nama) + '</div></div>' +
              '<div class="kds-timer" data-kds-start="' + esc(g.tx.waktu_buat) + '">00:00</div></div>' +
              '<div class="kds-items">' +
              g.items.map(function (it) {
                var nxt = nextMap[it.status_kds];
                var bCls = it.status_kds === 'READY' ? 'badge-ok' : (it.status_kds === 'PREPARING' ? 'badge-warn' : 'badge-info');
                return '<div class="kds-item-row">' +
                  '<div class="kds-item-top"><div><div class="kds-item-name">' + it.qty + 'x ' + esc(it.nama_menu_snapshot) + '</div>' +
                  (it.modifier_text ? '<div class="kds-item-mods">' + esc(it.modifier_text) + '</div>' : '') + '</div>' +
                  '<span class="badge ' + bCls + '">' + esc(it.status_kds) + '</span></div>' +
                  (it.catatan_barista ? '<div class="kds-item-note">! ' + esc(it.catatan_barista) + '</div>' : '') +
                  (nxt ? '<button class="btn btn-sm ' + (nxt === 'READY' ? 'btn-success' : (nxt === 'PREPARING' ? 'btn-warning' : 'btn-dark')) + '" data-kds-adv="' + esc(it.detail_id) + '" data-kds-to="' + nxt + '">' + nextLabel[it.status_kds] + '</button>' : '') +
                  '</div>';
              }).join('') +
              '</div></div>';
          }).join('') + '</div>') +
      '</div>';
  }

  function bindKdsView() {
    document.querySelectorAll('[data-kds-st]').forEach(function (b) {
      b.addEventListener('click', function () { S.kdsStation = b.dataset.kdsSt; render(); });
    });
    document.getElementById('btn-kds-served').addEventListener('click', function () {
      S.kdsShowServed = !S.kdsShowServed; render();
    });
    document.querySelectorAll('[data-kds-adv]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var did = b.dataset.kdsAdv;
        var to = b.dataset.kdsTo;
        var row = await db.get('detail_items', did);
        if (!row) return;
        row.status_kds = to;
        await db.put('detail_items', row);
        await db.enqueueSync('kds_update', { detail_id: did, status_kds: to });
        if (S.online && S.apiConfigured) api.flushQueue();
        await reloadState();
        render();
      });
    });
  }

  // =========================================================================
  // 6. INVENTORI, RESEP (BOM), HPP & OPERASIONAL STOK
  // =========================================================================
  function renderInventoryView() {
    var lowItems = getLowStockItems();
    return '<div class="page-scroll">' +
      '<div class="page-header-row"><div><h2>Inventori, Resep (BOM) &amp; HPP</h2><p>Konversi satuan beli ke satuan pakai terkecil, peringatan stok menipis, dan log satu pintu.</p></div>' +
      '<div class="tabs-bar">' +
      '<button class="tab-pill ' + (S.invTab === 'stok' ? 'active' : '') + '" data-it="stok">Stok Bahan &amp; Sold Out</button>' +
      '<button class="tab-pill ' + (S.invTab === 'resep' ? 'active' : '') + '" data-it="resep">Resep &amp; HPP</button>' +
      '<button class="tab-pill ' + (S.invTab === 'ops' ? 'active' : '') + '" data-it="ops">Purchase / Waste / Opname</button>' +
      '<button class="tab-pill ' + (S.invTab === 'log' ? 'active' : '') + '" data-it="log">Log Stok</button>' +
      '</div></div>' +
      (lowItems.length > 0
        ? '<div class="alert-banner danger"><span><strong>Peringatan Stok Menipis (' + lowItems.length + ' bahan):</strong> ' +
          lowItems.map(function (b) { return esc(b.nama_bahan) + ' (' + ui.num(b.stok_sistem) + ' ' + esc(b.satuan_pakai) + ')'; }).join(' · ') +
          '</span><button class="btn btn-sm btn-danger" id="btn-go-purchase">Restock</button></div>'
        : '') +
      (S.invTab === 'stok' ? renderInvStokTab() :
        S.invTab === 'resep' ? renderInvResepTab() :
        S.invTab === 'ops' ? renderInvOpsTab() : renderInvLogTab()) +
      '</div>';
  }

  function renderInvStokTab() {
    return '<div class="card"><h3 class="card-title">Daftar Bahan Baku (Satuan Terkecil)</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>ID</th><th>Nama Bahan</th><th>Konversi Beli</th><th class="num">Stok Sistem</th><th class="num">Min</th><th class="num">Harga Avg / Unit</th><th>Status</th></tr></thead><tbody>' +
      S.bahan.map(function (b) {
        var low = Number(b.stok_sistem) <= Number(b.stok_min);
        return '<tr class="' + (low ? 'row-low' : '') + '">' +
          '<td class="mono">' + esc(b.bahan_id) + '</td>' +
          '<td><strong>' + esc(b.nama_bahan) + '</strong></td>' +
          '<td>1 ' + esc(b.satuan_beli) + ' = ' + ui.num(b.konversi) + ' ' + esc(b.satuan_pakai) + '</td>' +
          '<td class="num"><strong>' + ui.num(b.stok_sistem) + ' ' + esc(b.satuan_pakai) + '</strong></td>' +
          '<td class="num">' + ui.num(b.stok_min) + ' ' + esc(b.satuan_pakai) + '</td>' +
          '<td class="num">Rp' + Number(b.harga_satuan_avg).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td>' +
          '<td><span class="badge ' + (low ? 'badge-danger' : 'badge-ok') + '">' + (low ? 'Menipis' : 'Aman') + '</span></td></tr>';
      }).join('') +
      '</tbody></table></div></div>' +

      '<div class="card"><h3 class="card-title">Toggle Cepat Mark as Sold Out (Menu)</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>SKU</th><th>Nama Menu</th><th>Station</th><th class="num">Harga Normal</th><th>Ketersediaan</th></tr></thead><tbody>' +
      S.menu.filter(function (m) { return m.aktif; }).map(function (m) {
        return '<tr><td class="mono">' + esc(m.sku) + '</td><td><strong>' + esc(m.nama_tampil) + '</strong></td>' +
          '<td>' + esc(m.station) + '</td><td class="num">' + rp(m.harga_normal) + '</td>' +
          '<td><button class="btn btn-sm ' + (m.tersedia ? 'btn-success' : 'btn-danger') + '" data-toggle-sold="' + esc(m.menu_id) + '">' +
          (m.tersedia ? 'Tersedia — Tandai Habis' : 'SOLD OUT — Aktifkan') + '</button></td></tr>';
      }).join('') +
      '</tbody></table></div></div>';
  }

  function renderInvResepTab() {
    var bMap = getBahanMap();
    var modMap = getModMap();
    var oatMod = S.modifiers.find(function (x) { return x.nama_opsi === 'Oat Milk'; });
    return '<div class="card"><h3 class="card-title">Resep (BOM) &amp; Estimasi HPP per SKU (Termasuk Preview Substitusi Oat Milk)</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Menu</th><th>Komposisi Bahan</th><th class="num">Harga Normal</th><th class="num">HPP Normal</th><th class="num">Margin</th><th class="num">HPP Oat Milk</th>' + (S.user.role === 'OWNER' ? '<th>Aksi</th>' : '') + '</tr></thead><tbody>' +
      S.menu.filter(function (m) { return m.aktif; }).map(function (m) {
        var norm = db.calculateItemRecipeAndHpp(m.menu_id, 1, [], bMap, modMap, S.resep);
        var usesMilk = S.resep.some(function (r) { return r.menu_id === m.menu_id && r.bahan_id === 'BHN-SUSU'; });
        var oat = usesMilk && oatMod ? db.calculateItemRecipeAndHpp(m.menu_id, 1, [oatMod.modifier_id], bMap, modMap, S.resep) : null;
        var margin = m.harga_normal > 0 ? Math.round(((m.harga_normal - norm.unitHpp) / m.harga_normal) * 100) : 0;
        var bomText = S.resep.filter(function (r) { return r.menu_id === m.menu_id; }).map(function (r) {
          var b = bMap[r.bahan_id];
          return (b ? b.nama_bahan : r.bahan_id) + ' ' + r.takaran_pakai + (b ? b.satuan_pakai : '');
        }).join(', ');
        return '<tr><td><strong>' + esc(m.nama_tampil) + '</strong><br><small class="mono">' + esc(m.sku) + '</small></td>' +
          '<td style="max-width:300px;font-size:12px;">' + esc(bomText || 'Belum ada resep') + '</td>' +
          '<td class="num">' + rp(m.harga_normal) + '</td>' +
          '<td class="num"><strong>' + rp(norm.unitHpp) + '</strong></td>' +
          '<td class="num"><span class="badge ' + (margin >= 55 ? 'badge-ok' : 'badge-warn') + '">' + margin + '%</span></td>' +
          '<td class="num">' + (oat ? rp(oat.unitHpp) + '<br><small style="color:var(--ink-muted);">+' + rp(oatMod.harga_tambah) + ' jual</small>' : '-') + '</td>' +
          (S.user.role === 'OWNER' ? '<td><button class="btn btn-sm btn-outline" data-edit-resep="' + esc(m.menu_id) + '">Edit Resep</button></td>' : '') + '</tr>';
      }).join('') +
      '</tbody></table></div></div>';
  }

  function renderInvOpsTab() {
    var bOpts = S.bahan.map(function (b) {
      return '<option value="' + esc(b.bahan_id) + '">' + esc(b.nama_bahan) + ' (Stok: ' + ui.num(b.stok_sistem) + ' ' + esc(b.satuan_pakai) + ' · 1 ' + esc(b.satuan_beli) + '=' + b.konversi + ' ' + esc(b.satuan_pakai) + ')</option>';
    }).join('');
    return '<div class="form-grid">' +
      '<div class="card"><h3 class="card-title">PURCHASE (Restock + Update Avg HPP)</h3>' +
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
      '<div class="field"><label>Bahan Baku</label><select id="pur-bahan" class="select">' + bOpts + '</select></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>Jumlah Beli (Satuan Beli)</label><input id="pur-qty" class="input" type="number" step="0.1" value="1"></div>' +
      '<div class="field"><label>Total Harga Nota (Rp)</label><input id="pur-total" class="input" type="number" value="270000"></div>' +
      '</div>' +
      '<div class="field"><label>Link Foto Nota (Google Drive / URL)</label><input id="pur-nota" class="input" placeholder="https://drive.google.com/..."></div>' +
      '<div class="field"><label>Catatan</label><input id="pur-note" class="input" placeholder="Nama supplier / no. faktur"></div>' +
      '<button class="btn btn-success" id="btn-save-purchase">Simpan Restock PURCHASE</button></div></div>' +

      '<div class="card"><h3 class="card-title">WASTE / CALIBRATION / STOCK OPNAME</h3>' +
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
      '<div class="field"><label>Tipe Operasi</label><select id="op-tipe" class="select">' +
      '<option value="OPNAME">STOCK OPNAME (Input Stok Fisik)</option>' +
      '<option value="WASTE">WASTE (Buang / Rusak / Tumpah)</option>' +
      '<option value="CALIBRATION">CALIBRATION (Uji Espresso Dial-in)</option>' +
      '</select></div>' +
      '<div class="field"><label>Bahan Baku</label><select id="op-bahan" class="select">' + bOpts + '</select></div>' +
      '<div class="field"><label id="op-val-lbl">Stok Fisik Aktual (Satuan Pakai)</label><input id="op-val" class="input" type="number" step="0.1" value="0"></div>' +
      '<div class="field"><label>Catatan Wajib</label><input id="op-note" class="input" placeholder="Contoh: Kalibrasi pagi 3 shot / Susu basi"></div>' +
      '<button class="btn btn-warning" id="btn-save-op">Simpan Operasi Stok</button></div></div></div>';
  }

  function renderInvLogTab() {
    var bMap = getBahanMap();
    return '<div class="card"><h3 class="card-title">Buku Besar Log_Stok (100 terbaru)</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Waktu</th><th>Bahan</th><th>Tipe</th><th class="num">Qty Ubah</th><th>Ref</th><th>Catatan</th></tr></thead><tbody>' +
      S.log_stok.slice(0, 100).map(function (l) {
        var b = bMap[l.bahan_id];
        var cls = l.qty_ubah < 0 ? 'badge-danger' : 'badge-ok';
        return '<tr><td class="mono">' + esc(String(l.waktu).slice(0, 16)) + '</td>' +
          '<td>' + esc(b ? b.nama_bahan : l.bahan_id) + '</td>' +
          '<td><span class="badge ' + cls + '">' + esc(l.tipe) + '</span></td>' +
          '<td class="num"><strong>' + (l.qty_ubah > 0 ? '+' : '') + ui.num(l.qty_ubah) + ' ' + esc(b ? b.satuan_pakai : '') + '</strong></td>' +
          '<td class="mono">' + esc(l.ref_id) + '</td><td style="font-size:12px;">' + esc(l.catatan) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function bindInventoryView() {
    document.querySelectorAll('[data-it]').forEach(function (b) {
      b.addEventListener('click', function () { S.invTab = b.dataset.it; render(); });
    });
    var gp = document.getElementById('btn-go-purchase');
    if (gp) gp.addEventListener('click', function () { S.invTab = 'ops'; render(); });

    document.querySelectorAll('[data-edit-resep]').forEach(function (b) {
      b.addEventListener('click', function () { openEditResepModal(b.dataset.editResep); });
    });

    document.querySelectorAll('[data-toggle-sold]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var m = await db.get('menu', b.dataset.toggleSold);
        if (!m) return;
        m.tersedia = !m.tersedia;
        await db.put('menu', m);
        await db.enqueueSync('sold_out', { menu_id: m.menu_id, tersedia: m.tersedia, user_id: S.user.user_id });
        await appendLocalAudit(S.user.user_id, '', 'TOGGLE_SOLD_OUT', m.menu_id, String(!m.tersedia), String(m.tersedia), m.nama_tampil, true);
        await reloadState();
        ui.toast(m.nama_tampil + (m.tersedia ? ' kembali tersedia.' : ' ditandai SOLD OUT.'), m.tersedia ? 'ok' : 'warn');
        render();
      });
    });

    var purBtn = document.getElementById('btn-save-purchase');
    if (purBtn) purBtn.addEventListener('click', async function () {
      var bId = document.getElementById('pur-bahan').value;
      var qtyBeli = Number(document.getElementById('pur-qty').value) || 0;
      var totalRp = Number(document.getElementById('pur-total').value) || 0;
      var nota = document.getElementById('pur-nota').value.trim();
      var note = document.getElementById('pur-note').value.trim();
      var b = await db.get('bahan', bId);
      if (!b || qtyBeli <= 0) { ui.toast('Jumlah beli harus > 0.', 'warn'); return; }
      var qtyPakai = qtyBeli * (Number(b.konversi) || 1);
      var hargaUnit = totalRp > 0 ? Math.round((totalRp / qtyPakai) * 100) / 100 : Number(b.harga_satuan_avg);
      var oldStok = Math.max(0, Number(b.stok_sistem));
      var newAvg = Math.round((((oldStok * Number(b.harga_satuan_avg)) + (qtyPakai * hargaUnit)) / (oldStok + qtyPakai)) * 100) / 100;
      b.stok_sistem = Math.round((Number(b.stok_sistem) + qtyPakai) * 100) / 100;
      b.harga_satuan_avg = newAvg;
      await db.put('bahan', b);
      var log = {
        log_id: db.genId('LOG'), waktu: db.nowWIB(), bahan_id: bId, tipe: 'PURCHASE',
        qty_ubah: qtyPakai, ref_id: 'PUR-' + db.todayWIB(), harga_beli_satuan: hargaUnit,
        catatan: note + (nota ? ' | Nota: ' + nota : ''), user_id: S.user.user_id, link_foto_nota: nota
      };
      await db.put('log_stok', log);
      await db.enqueueSync('stock_op', log);
      if (S.online && S.apiConfigured) api.flushQueue();
      await reloadState();
      ui.toast('Restock +' + ui.num(qtyPakai) + ' ' + b.satuan_pakai + ' tersimpan. Harga avg baru: Rp' + newAvg, 'ok');
      render();
    });

    var opTipe = document.getElementById('op-tipe');
    if (opTipe) opTipe.addEventListener('change', function () {
      var lbl = document.getElementById('op-val-lbl');
      lbl.textContent = opTipe.value === 'OPNAME' ? 'Stok Fisik Aktual (Satuan Pakai)' : 'Jumlah Keluar (Satuan Pakai)';
    });
    var opBtn = document.getElementById('btn-save-op');
    if (opBtn) opBtn.addEventListener('click', async function () {
      var tipe = document.getElementById('op-tipe').value;
      var bId = document.getElementById('op-bahan').value;
      var val = Number(document.getElementById('op-val').value);
      var note = document.getElementById('op-note').value.trim();
      var b = await db.get('bahan', bId);
      if (!b || !note) { ui.toast('Bahan baku dan catatan wajib diisi.', 'warn'); return; }
      var oldStok = Number(b.stok_sistem);
      var qtyUbah = tipe === 'OPNAME' ? Math.round((val - oldStok) * 100) / 100 : -Math.abs(val);
      b.stok_sistem = Math.round((oldStok + qtyUbah) * 100) / 100;
      await db.put('bahan', b);
      var selisihRp = Math.round(qtyUbah * Number(b.harga_satuan_avg));
      var log = {
        log_id: db.genId('LOG'), waktu: db.nowWIB(), bahan_id: bId, tipe: tipe,
        qty_ubah: qtyUbah, stok_fisik: val, ref_id: tipe + '-' + db.todayWIB(),
        harga_beli_satuan: 0, catatan: note + (tipe === 'OPNAME' ? ' (Sistem ' + oldStok + ' → Fisik ' + val + ', Selisih ' + rp(selisihRp) + ')' : ''),
        user_id: S.user.user_id
      };
      await db.put('log_stok', log);
      await db.enqueueSync('stock_op', log);
      if (tipe === 'OPNAME') {
        await appendLocalAudit(S.user.user_id, '', 'STOCK_OPNAME', bId, String(oldStok), String(val), log.catatan, false);
      }
      if (S.online && S.apiConfigured) api.flushQueue();
      await reloadState();
      ui.toast(tipe + ' tersimpan (' + (qtyUbah >= 0 ? '+' : '') + ui.num(qtyUbah) + ' ' + b.satuan_pakai + ').', 'ok');
      render();
    });
  }

  // =========================================================================
  // 7. SHIFT, PETTY CASH (KAS LACI) & BLIND CLOSE
  // =========================================================================
  function openOpenShiftModal(fromLogin) {
    var denoms = { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0, 1000: 0 };
    var modalAwal = 300000;
    function calcSum() {
      return Object.keys(denoms).reduce(function (a, d) { return a + (Number(d) * denoms[d]); }, 0);
    }
    function draw() {
      showModal(
        '<div class="modal-box">' +
        '<div class="modal-head"><h3>Buka Shift Baru</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
        '<div class="modal-body">' +
        '<div class="field"><label>Modal Awal Laci (Rp)</label>' +
        '<button class="readonly-num-trigger" id="sh-modal-np"><span>' + rp(modalAwal) + '</span><span>Numpad ⌨</span></button></div>' +
        '<div class="mod-group-title">Opsional: Hitung Rincian Pecahan Modal</div>' +
        '<div class="form-grid-3">' +
        Object.keys(denoms).sort(function (a, b) { return b - a; }).map(function (d) {
          return '<button class="mod-chip" data-den="' + d + '"><strong>' + rp(d) + '</strong><span>' + denoms[d] + ' lbr = ' + rp(d * denoms[d]) + '</span></button>';
        }).join('') +
        '</div></div>' +
        '<div class="modal-foot"><button class="btn btn-outline" data-close-modal>' + (fromLogin ? 'Nanti' : 'Batal') + '</button>' +
        '<button class="btn btn-primary" id="btn-confirm-open-shift">Buka Shift Sekarang</button></div></div>',
        function (root) {
          root.querySelector('#sh-modal-np').addEventListener('click', async function () {
            var r = await ui.openNumpad({ title: 'Modal Awal Laci (Rp)', initialValue: String(modalAwal), currency: true });
            if (r !== null) modalAwal = Math.max(0, Math.round(Number(r) || 0));
            draw();
          });
          root.querySelectorAll('[data-den]').forEach(function (b) {
            b.addEventListener('click', async function () {
              var d = b.dataset.den;
              var r = await ui.openNumpad({ title: 'Jumlah Lembar ' + rp(d), initialValue: String(denoms[d]) });
              if (r !== null) {
                denoms[d] = Math.max(0, Math.round(Number(r) || 0));
                modalAwal = calcSum();
              }
              draw();
            });
          });
          root.querySelector('#btn-confirm-open-shift').addEventListener('click', async function () {
            var breakTxt = Object.keys(denoms).filter(function (d) { return denoms[d] > 0; }).map(function (d) { return rp(d) + 'x' + denoms[d]; }).join(', ');
            var sh = {
              shift_id: db.genId('SHF'),
              tanggal: db.todayWIB(),
              user_id: S.user.user_id,
              jam_buka: db.nowWIB(),
              jam_tutup: '',
              modal_awal: modalAwal,
              kas_masuk: 0,
              kas_keluar: 0,
              estimasi_kas: '',
              kas_fisik_input: '',
              selisih: '',
              status: 'OPEN',
              catatan: breakTxt ? 'Pecahan awal: ' + breakTxt : ''
            };
            await db.put('shifts', sh);
            await db.enqueueSync('shift_open', sh);
            // Reset nomor antrean harian pada shift baru jika berbeda tanggal
            if (S.online && S.apiConfigured) api.flushQueue();
            closeModal();
            await reloadState();
            ui.toast('Shift ' + sh.shift_id + ' dibuka dengan modal ' + rp(modalAwal) + '.', 'ok');
            render();
          });
        }
      );
    }
    draw();
  }

  function renderShiftView() {
    var activeShift = getActiveShift();
    var kasNow = activeShift ? S.kas_laci.filter(function (k) { return k.shift_id === activeShift.shift_id; }) : [];
    var denTotal = Object.keys(S.kasDenominations).reduce(function (a, d) { return a + Number(d) * S.kasDenominations[d]; }, 0);

    return '<div class="page-scroll">' +
      '<div class="page-header-row"><div><h2>Shift, Petty Cash &amp; Blind Close</h2>' +
      '<p>Pada mode Blind Close, angka ekspektasi sistem sengaja disembunyikan sampai kasir mengirim hitungan fisik.</p></div>' +
      (!activeShift ? '<button class="btn btn-primary" id="btn-open-shift-main">Buka Shift Baru</button>' : '') +
      '</div>' +

      (S.lastClosedSummary
        ? '<div class="card" style="border:2px solid var(--ok);background:#F0FDF4;">' +
          '<div class="card-title"><span>Ringkasan Tutup Shift — ' + esc(S.lastClosedSummary.shift_id) + '</span>' +
          '<button class="btn btn-sm btn-success" id="btn-copy-shift-wa">Salin Laporan WA Owner</button></div>' +
          '<div class="kpi-grid">' +
          '<div class="kpi-card"><div class="kpi-label">Modal Awal</div><div class="kpi-value">' + rp(S.lastClosedSummary.modal_awal) + '</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Estimasi Kas Sistem</div><div class="kpi-value">' + rp(S.lastClosedSummary.estimasi_kas) + '</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Kas Fisik Diinput</div><div class="kpi-value">' + rp(S.lastClosedSummary.kas_fisik_input) + '</div></div>' +
          '<div class="kpi-card ' + (S.lastClosedSummary.selisih === 0 ? 'profit' : '') + '"><div class="kpi-label">Selisih</div><div class="kpi-value" style="color:' + (S.lastClosedSummary.selisih === 0 ? 'var(--ok)' : 'var(--danger)') + ';">' + rp(S.lastClosedSummary.selisih) + '</div></div>' +
          '</div>' +
          '<div style="font-size:12.5px;color:var(--ink-secondary);margin-top:10px;">' +
          'Tunai Masuk Penjualan: <strong>' + rp(S.lastClosedSummary.total_bayar_tunai) + '</strong> · Petty Cash IN: <strong>' + rp(S.lastClosedSummary.kas_masuk) + '</strong> · Petty Cash OUT: <strong>' + rp(S.lastClosedSummary.kas_keluar) + '</strong> · Refund Tunai: <strong>' + rp(S.lastClosedSummary.refund_tunai) + '</strong></div></div>'
        : '') +

      (activeShift
        ? '<div class="form-grid">' +
          // Petty Cash Kas_Laci
          '<div class="card"><h3 class="card-title">Catat Petty Cash (Kas_Laci)</h3>' +
          '<div style="display:flex;flex-direction:column;gap:10px;">' +
          '<div class="form-grid">' +
          '<div class="field"><label>Tipe</label><select id="kas-tipe" class="select"><option value="OUT">OUT (Keluar)</option><option value="IN">IN (Masuk)</option></select></div>' +
          '<div class="field"><label>Kategori</label><select id="kas-kat" class="select"><option>Es Batu</option><option>Gas / Listrik</option><option>Tisu / Kebersihan</option><option>Air Galon</option><option>Modal Tambahan</option><option>Setor Owner</option><option>Lainnya</option></select></div>' +
          '</div>' +
          '<div class="field"><label>Nominal (Rp)</label><input id="kas-nom" class="input" type="number" placeholder="Contoh: 25000"></div>' +
          '<div class="field"><label>Keterangan Wajib</label><input id="kas-ket" class="input" placeholder="Misal: Beli 2 sak es kristal warung depan"></div>' +
          '<div class="field"><label>Link Foto Nota (opsional)</label><input id="kas-foto" class="input" placeholder="https://drive.google.com/..."></div>' +
          '<button class="btn btn-dark" id="btn-save-kas">Simpan Kas Laci</button></div>' +
          '<div class="table-wrap" style="margin-top:14px;"><table class="data-table"><thead><tr><th>Jam</th><th>Tipe</th><th>Kategori</th><th class="num">Nominal</th><th>Keterangan</th></tr></thead><tbody>' +
          kasNow.map(function (k) {
            return '<tr><td class="mono">' + esc(k.waktu.slice(11, 16)) + '</td><td><span class="badge ' + (k.tipe === 'IN' ? 'badge-ok' : 'badge-danger') + '">' + k.tipe + '</span></td>' +
              '<td>' + esc(k.kategori) + '</td><td class="num">' + rp(k.nominal) + '</td><td>' + esc(k.keterangan) + '</td></tr>';
          }).join('') +
          (kasNow.length === 0 ? '<tr><td colspan="5" style="text-align:center;color:var(--ink-muted);">Belum ada petty cash di shift ini.</td></tr>' : '') +
          '</tbody></table></div></div>' +

          // Blind Close Shift
          '<div class="card" style="border:2px solid var(--brand-border);">' +
          '<h3 class="card-title"><span>Tutup Shift (Blind Close)</span><span class="badge badge-warn">Ekspektasi Disembunyikan</span></h3>' +
          '<p style="font-size:12.5px;color:var(--ink-muted);margin-top:0;">Shift: <strong class="mono">' + esc(activeShift.shift_id) + '</strong> · Dibuka ' + esc(activeShift.jam_buka.slice(0, 16)) + ' WIB<br>Hitung seluruh uang fisik di dalam laci saat ini, lalu masukkan melalui numpad.</p>' +
          '<div class="field"><label>Total Kas Fisik di Laci (Rp)</label>' +
          '<button class="readonly-num-trigger" id="btn-blind-np"><span>' + rp(S.blindKasFisik) + '</span><span>Numpad ⌨</span></button></div>' +
          '<div class="mod-group-title" style="margin-top:10px;">Bantu Hitung Pecahan Uang (Otomatis Jumlah = ' + rp(denTotal) + ')</div>' +
          '<div class="form-grid-3">' +
          Object.keys(S.kasDenominations).sort(function (a, b) { return b - a; }).map(function (d) {
            return '<button class="mod-chip" data-bden="' + d + '"><strong>' + rp(d) + '</strong><span>' + S.kasDenominations[d] + ' lbr</span></button>';
          }).join('') +
          '</div>' +
          '<div class="field" style="margin-top:10px;"><label>Catatan Penutupan</label><textarea id="blind-notes" class="textarea" placeholder="Catatan kondisi laci / kejadian penting shift">' + esc(S.blindNotes) + '</textarea></div>' +
          '<button class="btn btn-primary btn-lg" style="width:100%;margin-top:12px;" id="btn-submit-blind-close">Kirim &amp; Tutup Shift (Blind Close)</button>' +
          '</div></div>'
        : '<div class="card" style="text-align:center;padding:36px;"><strong>Tidak ada shift yang sedang terbuka.</strong><p style="color:var(--ink-muted);">Buka shift terlebih dahulu untuk mencatat transaksi dan petty cash.</p></div>') +

      '<div class="card"><h3 class="card-title">Riwayat Shift</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Shift ID</th><th>Tanggal</th><th>Petugas</th><th>Status</th><th class="num">Modal Awal</th><th class="num">Kas Fisik</th><th class="num">Selisih</th></tr></thead><tbody>' +
      S.shifts.slice(0, 20).map(function (sh) {
        var hideExpect = sh.status === 'OPEN';
        return '<tr><td class="mono">' + esc(sh.shift_id) + '</td><td class="mono">' + esc(sh.tanggal) + '</td><td>' + esc(getUserName(sh.user_id)) + '</td>' +
          '<td><span class="badge ' + (sh.status === 'OPEN' ? 'badge-ok' : 'badge-neutral') + '">' + esc(sh.status) + '</span></td>' +
          '<td class="num">' + (hideExpect ? '—' : rp(sh.modal_awal)) + '</td>' +
          '<td class="num">' + (hideExpect ? '—' : rp(sh.kas_fisik_input)) + '</td>' +
          '<td class="num">' + (hideExpect ? '—' : '<strong style="color:' + (Number(sh.selisih) === 0 ? 'var(--ok)' : 'var(--danger)') + ';">' + rp(sh.selisih) + '</strong>') + '</td></tr>';
      }).join('') + '</tbody></table></div></div></div>';
  }

  function bindShiftView() {
    var openBtn = document.getElementById('btn-open-shift-main');
    if (openBtn) openBtn.addEventListener('click', function () { openOpenShiftModal(false); });

    var copyBtn = document.getElementById('btn-copy-shift-wa');
    if (copyBtn) copyBtn.addEventListener('click', async function () {
      var s = S.lastClosedSummary;
      var txt = [
        '*LAPORAN TUTUP SHIFT — ' + (S.settings.nama_kafe || 'ARUNTALA CAFFE') + '*',
        'Shift: ' + s.shift_id,
        'Kasir: ' + S.user.nama,
        'Waktu Tutup: ' + s.jam_tutup + ' WIB',
        '------------------------',
        'Modal Awal: ' + rp(s.modal_awal),
        'Penjualan Tunai: ' + rp(s.total_bayar_tunai),
        'Kas Masuk: ' + rp(s.kas_masuk),
        'Kas Keluar: ' + rp(s.kas_keluar),
        'Refund Tunai: ' + rp(s.refund_tunai),
        'Estimasi Kas Sistem: ' + rp(s.estimasi_kas),
        'Kas Fisik Hitung: ' + rp(s.kas_fisik_input),
        '*Selisih: ' + rp(s.selisih) + '*',
        'Total Struk: ' + s.jumlah_struk + ' | Omzet: ' + rp(s.total_omzet)
      ].join('\n');
      await ui.copyText(txt);
      ui.toast('Laporan tutup shift disalin, siap dikirim ke WhatsApp Owner.', 'ok');
    });

    var saveKas = document.getElementById('btn-save-kas');
    if (saveKas) saveKas.addEventListener('click', async function () {
      var activeShift = getActiveShift();
      if (!activeShift) return;
      var nom = Math.abs(Math.round(Number(document.getElementById('kas-nom').value) || 0));
      var ket = document.getElementById('kas-ket').value.trim();
      if (nom <= 0 || !ket) { ui.toast('Nominal dan keterangan wajib diisi.', 'warn'); return; }
      var rec = {
        kas_id: db.genId('KAS'),
        shift_id: activeShift.shift_id,
        waktu: db.nowWIB(),
        tipe: document.getElementById('kas-tipe').value,
        kategori: document.getElementById('kas-kat').value,
        nominal: nom,
        keterangan: ket,
        user_id: S.user.user_id,
        link_foto_nota: document.getElementById('kas-foto').value.trim()
      };
      await db.put('kas_laci', rec);
      await db.enqueueSync('kas_laci', rec);
      await appendLocalAudit(S.user.user_id, '', 'KAS_LACI_' + rec.tipe, rec.kas_id, '', rp(nom), ket, false);
      if (S.online && S.apiConfigured) api.flushQueue();
      await reloadState();
      ui.toast('Petty cash ' + rec.tipe + ' ' + rp(nom) + ' tercatat.', 'ok');
      render();
    });

    var bnp = document.getElementById('btn-blind-np');
    if (bnp) bnp.addEventListener('click', async function () {
      var r = await ui.openNumpad({ title: 'Total Kas Fisik di Laci (Rp)', initialValue: String(S.blindKasFisik), currency: true });
      if (r !== null) S.blindKasFisik = Math.max(0, Math.round(Number(r) || 0));
      render();
    });

    document.querySelectorAll('[data-bden]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var d = b.dataset.bden;
        var r = await ui.openNumpad({ title: 'Lembar ' + rp(d), initialValue: String(S.kasDenominations[d]) });
        if (r !== null) {
          S.kasDenominations[d] = Math.max(0, Math.round(Number(r) || 0));
          S.blindKasFisik = Object.keys(S.kasDenominations).reduce(function (a, k) { return a + Number(k) * S.kasDenominations[k]; }, 0);
        }
        render();
      });
    });

    var subClose = document.getElementById('btn-submit-blind-close');
    if (subClose) subClose.addEventListener('click', async function () {
      var activeShift = getActiveShift();
      if (!activeShift) return;
      S.blindNotes = (document.getElementById('blind-notes') && document.getElementById('blind-notes').value.trim()) || '';
      var kasMasuk = 0, kasKeluar = 0;
      S.kas_laci.filter(function (k) { return k.shift_id === activeShift.shift_id; }).forEach(function (k) {
        if (k.tipe === 'IN') kasMasuk += Number(k.nominal) || 0;
        else kasKeluar += Number(k.nominal) || 0;
      });
      var totalTunai = 0, refundTunai = 0, totalOmzet = 0, jumlahStruk = 0;
      S.transactions.filter(function (t) { return t.shift_id === activeShift.shift_id; }).forEach(function (t) {
        if (t.status === 'PAID') {
          totalTunai += db.parseCashFromRincian(t.rincian_bayar);
          totalOmzet += Number(t.grand_total) || 0;
          jumlahStruk++;
        } else if (t.status === 'REFUNDED' || t.status === 'PARTIAL_REFUND') {
          refundTunai += Number(t.refund_tunai) || 0;
        }
      });

      var estimasiKas = Number(activeShift.modal_awal) + totalTunai + kasMasuk - kasKeluar - refundTunai;
      var selisih = S.blindKasFisik - estimasiKas;
      var jamTutup = db.nowWIB();

      activeShift.jam_tutup = jamTutup;
      activeShift.kas_masuk = kasMasuk;
      activeShift.kas_keluar = kasKeluar;
      activeShift.estimasi_kas = estimasiKas;
      activeShift.kas_fisik_input = S.blindKasFisik;
      activeShift.selisih = selisih;
      activeShift.status = 'CLOSED';
      activeShift.catatan = [activeShift.catatan, S.blindNotes].filter(Boolean).join(' | ');
      await db.put('shifts', activeShift);

      await db.enqueueSync('shift_close', {
        shift_id: activeShift.shift_id,
        kas_fisik_input: S.blindKasFisik,
        user_id: S.user.user_id,
        jam_tutup: jamTutup,
        catatan: S.blindNotes
      });
      await appendLocalAudit(S.user.user_id, '', 'BLIND_CLOSE_SHIFT', activeShift.shift_id, 'Est ' + rp(estimasiKas), 'Fisik ' + rp(S.blindKasFisik) + ' | Selisih ' + rp(selisih), S.blindNotes || 'Blind close', false);

      S.lastClosedSummary = {
        shift_id: activeShift.shift_id,
        jam_tutup: jamTutup,
        modal_awal: Number(activeShift.modal_awal),
        total_bayar_tunai: totalTunai,
        kas_masuk: kasMasuk,
        kas_keluar: kasKeluar,
        refund_tunai: refundTunai,
        estimasi_kas: estimasiKas,
        kas_fisik_input: S.blindKasFisik,
        selisih: selisih,
        total_omzet: totalOmzet,
        jumlah_struk: jumlahStruk
      };
      S.blindKasFisik = 0;
      S.blindNotes = '';
      S.kasDenominations = { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0, 1000: 0 };

      if (S.online && S.apiConfigured) {
        var sr = await api.flushQueue();
        if (sr && sr.ok) {
          await reloadState();
          var refreshed = S.shifts.find(function (x) { return x.shift_id === activeShift.shift_id; });
          if (refreshed && refreshed.estimasi_kas !== '') {
            S.lastClosedSummary.estimasi_kas = Number(refreshed.estimasi_kas);
            S.lastClosedSummary.selisih = Number(refreshed.selisih);
          }
        }
      }
      await reloadState();
      ui.toast('Shift berhasil ditutup (Blind Close). Selisih: ' + rp(S.lastClosedSummary.selisih), 'ok');
      render();
    });
  }

  // =========================================================================
  // 8. LAPORAN OWNER, MENU/RESEP, CRM, SUPPLIER & AUDIT LOG
  // =========================================================================
  function renderReportView() {
    var tabs = [
      { id: 'rekap', label: 'Rekap Harian' },
      { id: 'menu', label: 'Menu & Harga' },
      { id: 'crm', label: 'Member & Promo' },
      { id: 'supplier', label: 'Supplier' },
      { id: 'audit', label: 'Audit Log' }
    ].filter(function (t) {
      if (S.user.role === 'MANAGER' && (t.id === 'audit')) return false;
      return true;
    });

    return '<div class="page-scroll">' +
      '<div class="page-header-row"><div><h2>Laporan Owner &amp; Master Data</h2><p>Data dibaca dari Google Sheets Rekap_Harian (atau komputasi lokal IndexedDB saat offline).</p></div>' +
      '<div class="tabs-bar">' +
      tabs.map(function (t) {
        return '<button class="tab-pill ' + (S.reportTab === t.id ? 'active' : '') + '" data-rt="' + t.id + '">' + t.label + '</button>';
      }).join('') +
      '</div></div>' +
      (S.reportTab === 'rekap' ? renderRekapTab() :
        S.reportTab === 'menu' ? renderMasterMenuTab() :
        S.reportTab === 'crm' ? renderCrmTab() :
        S.reportTab === 'supplier' ? renderSupplierTab() : renderAuditTab()) +
      '</div>';
  }

  function renderRekapTab() {
    var r = S.reportData || {
      omzetKotor: 0, totalDiskon: 0, totalPajak: 0, omzetBersih: 0, totalHpp: 0, labaKotor: 0, marginPercent: 0,
      strukPaid: 0, strukVoid: 0, aov: 0, byKanal: {}, byMetode: {}, byHour: {}, top10: [], slowMoving: []
    };
    var hours = [];
    var maxHourVal = 1;
    for (var h = 7; h <= 22; h++) {
      var key = String(h).padStart(2, '0');
      var cnt = (r.byHour && r.byHour[key]) ? r.byHour[key].count : 0;
      if (cnt > maxHourVal) maxHourVal = cnt;
      hours.push({ h: key, cnt: cnt, total: (r.byHour && r.byHour[key]) ? r.byHour[key].total : 0 });
    }

    return '<div class="card"><div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap;">' +
      '<div class="field"><label>Tanggal Mulai</label><input id="rep-start" class="input" type="date" value="' + esc(S.reportStart) + '"></div>' +
      '<div class="field"><label>Tanggal Akhir</label><input id="rep-end" class="input" type="date" value="' + esc(S.reportEnd) + '"></div>' +
      '<button class="btn btn-primary" id="btn-rep-apply">Tampilkan</button>' +
      '<button class="btn btn-outline" id="btn-rep-csv">Ekspor CSV</button>' +
      '<button class="btn btn-outline" id="btn-rep-pdf">Cetak / PDF</button>' +
      '<button class="btn btn-success" id="btn-rep-wa">Salin Ringkasan WA</button></div></div>' +

      '<div class="kpi-grid">' +
      '<div class="kpi-card accent"><div class="kpi-label">Omzet Bersih (Grand Total)</div><div class="kpi-value">' + rp(r.omzetBersih) + '</div><div class="kpi-sub">Kotor: ' + rp(r.omzetKotor) + '</div></div>' +
      '<div class="kpi-card profit"><div class="kpi-label">Estimasi Laba Kotor</div><div class="kpi-value">' + rp(r.labaKotor) + '</div><div class="kpi-sub">Margin ' + r.marginPercent + '% · HPP ' + rp(r.totalHpp) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">Jumlah Struk / AOV</div><div class="kpi-value">' + r.strukPaid + ' struk</div><div class="kpi-sub">AOV: ' + rp(r.aov) + ' · Void: ' + r.strukVoid + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">Diskon &amp; Pajak PB1</div><div class="kpi-value">' + rp(r.totalDiskon) + '</div><div class="kpi-sub">Pajak: ' + rp(r.totalPajak) + '</div></div>' +
      '</div>' +

      '<div class="form-grid">' +
      '<div class="card"><h3 class="card-title">Rincian per Kanal &amp; Metode Bayar</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Kanal</th><th class="num">Struk</th><th class="num">Omzet</th></tr></thead><tbody>' +
      ['DINE_IN', 'TAKEAWAY', 'DELIVERY'].map(function (k) {
        var o = (r.byKanal && r.byKanal[k]) || { count: 0, total: 0 };
        return '<tr><td><strong>' + k + '</strong></td><td class="num">' + o.count + '</td><td class="num">' + rp(o.total) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="table-wrap" style="margin-top:12px;"><table class="data-table"><thead><tr><th>Metode Bayar (Termasuk Split)</th><th class="num">Nominal</th></tr></thead><tbody>' +
      ['CASH', 'QRIS', 'DEBIT', 'TRANSFER', 'EWALLET'].map(function (m) {
        return '<tr><td><strong>' + m + '</strong></td><td class="num">' + rp((r.byMetode && r.byMetode[m]) || 0) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +

      '<div class="card"><h3 class="card-title">Jam Ramai (Peak Hour 07:00–22:00 WIB)</h3>' +
      '<div class="bar-chart">' +
      hours.map(function (x) {
        var pct = Math.max(4, Math.round((x.cnt / maxHourVal) * 100));
        return '<div class="bar-col" title="' + x.h + ':00 — ' + x.cnt + ' struk (' + rp(x.total) + ')">' +
          '<span class="bar-val">' + (x.cnt > 0 ? x.cnt : '') + '</span>' +
          '<div class="bar-fill" style="height:' + (x.cnt > 0 ? pct : 3) + '%;opacity:' + (x.cnt > 0 ? '1' : '0.18') + ';"></div>' +
          '<span class="bar-lbl">' + x.h + '</span></div>';
      }).join('') + '</div></div></div>' +

      '<div class="form-grid">' +
      '<div class="card"><h3 class="card-title">Top 10 Menu Terlaris</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Menu</th><th class="num">Qty</th><th class="num">Omzet</th></tr></thead><tbody>' +
      (r.top10 || []).map(function (it) {
        return '<tr><td>' + esc(it.nama) + '</td><td class="num"><strong>' + it.qty + '</strong></td><td class="num">' + rp(it.omzet) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +
      '<div class="card"><h3 class="card-title">Menu Slow Moving</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Menu</th><th class="num">Qty</th><th class="num">Omzet</th></tr></thead><tbody>' +
      (r.slowMoving || []).map(function (it) {
        return '<tr><td>' + esc(it.nama) + '</td><td class="num">' + it.qty + '</td><td class="num">' + rp(it.omzet) + '</td></tr>';
      }).join('') + '</tbody></table></div></div></div>';
  }

  function renderMasterMenuTab() {
    return '<div class="card"><div class="card-title"><span>Master Menu (Soft Delete — aktif = FALSE)</span>' +
      (S.user.role === 'OWNER' ? '<button class="btn btn-sm btn-primary" id="btn-add-menu">+ Tambah SKU</button>' : '') + '</div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>SKU</th><th>Nama</th><th>Kategori</th><th>Station</th><th class="num">Normal</th><th class="num">Ojol</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' +
      S.menu.map(function (m) {
        return '<tr><td class="mono">' + esc(m.sku) + '</td><td><strong>' + esc(m.nama_tampil) + '</strong></td><td>' + esc(m.kategori) + '</td><td>' + esc(m.station) + '</td>' +
          '<td class="num">' + rp(m.harga_normal) + '</td><td class="num">' + rp(m.harga_ojol) + '</td>' +
          '<td><span class="badge ' + (m.aktif ? (m.tersedia ? 'badge-ok' : 'badge-warn') : 'badge-neutral') + '">' + (m.aktif ? (m.tersedia ? 'Aktif' : 'Sold Out') : 'Nonaktif') + '</span></td>' +
          '<td><button class="btn btn-sm btn-outline" data-edit-menu="' + esc(m.menu_id) + '">Edit</button></td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function renderCrmTab() {
    return '<div class="form-grid">' +
      '<div class="card"><h3 class="card-title">Member (' + S.members.length + ')</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Nama</th><th>No. WA</th><th class="num">Poin</th><th class="num">Kunjungan</th></tr></thead><tbody>' +
      S.members.map(function (m) {
        return '<tr><td><strong>' + esc(m.nama) + '</strong></td><td class="mono">' + esc(m.no_wa) + '</td><td class="num">' + m.total_poin + '</td><td class="num">' + m.total_kunjungan + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +
      '<div class="card"><h3 class="card-title">Promo &amp; Happy Hour</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Kode</th><th>Nama</th><th>Nilai</th><th>Jam WIB</th><th>Status</th></tr></thead><tbody>' +
      S.promos.map(function (p) {
        return '<tr><td class="mono"><strong>' + esc(p.kode) + '</strong></td><td>' + esc(p.nama_promo) + '</td>' +
          '<td>' + (p.tipe === 'PERCENT' ? p.nilai + '%' : rp(p.nilai)) + '</td><td class="mono">' + esc(p.jam_mulai + '-' + p.jam_selesai) + '</td>' +
          '<td><span class="badge ' + (p.aktif ? 'badge-ok' : 'badge-neutral') + '">' + (p.aktif ? 'Aktif' : 'Off') + '</span></td></tr>';
      }).join('') + '</tbody></table></div></div></div>';
  }

  function renderSupplierTab() {
    return '<div class="card"><h3 class="card-title">Daftar Supplier</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>ID</th><th>Supplier</th><th>Kontak</th><th>No. WA</th><th>Catatan</th></tr></thead><tbody>' +
      S.suppliers.map(function (s) {
        return '<tr><td class="mono">' + esc(s.supplier_id) + '</td><td><strong>' + esc(s.nama_supplier) + '</strong></td><td>' + esc(s.kontak) + '</td><td class="mono">' + esc(s.no_wa) + '</td><td>' + esc(s.catatan) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function renderAuditTab() {
    return '<div class="card"><h3 class="card-title">Audit_Log (Append-Only — 150 terbaru)</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Waktu</th><th>Aksi</th><th>Pelaku</th><th>Approver</th><th>Ref</th><th>Perubahan</th><th>Alasan</th></tr></thead><tbody>' +
      S.audit_log.slice(0, 150).map(function (a) {
        return '<tr><td class="mono">' + esc(String(a.waktu).slice(0, 16)) + '</td><td><span class="badge badge-info">' + esc(a.aksi) + '</span></td>' +
          '<td>' + esc(getUserName(a.pelaku_id)) + '</td><td>' + esc(a.approver_id ? getUserName(a.approver_id) : '-') + '</td>' +
          '<td class="mono">' + esc(a.referensi) + '</td><td style="font-size:12px;">' + esc(a.nilai_lama) + ' → ' + esc(a.nilai_baru) + '</td><td style="font-size:12px;">' + esc(a.alasan) + '</td></tr>';
      }).join('') +
      (S.audit_log.length === 0 ? '<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);">Belum ada entri audit log.</td></tr>' : '') +
      '</tbody></table></div></div>';
  }

  function bindReportView() {
    document.querySelectorAll('[data-rt]').forEach(function (b) {
      b.addEventListener('click', function () { S.reportTab = b.dataset.rt; render(); });
    });
    var apply = document.getElementById('btn-rep-apply');
    if (apply) apply.addEventListener('click', async function () {
      S.reportStart = document.getElementById('rep-start').value;
      S.reportEnd = document.getElementById('rep-end').value;
      await refreshReportData();
      render();
    });
    var csvBtn = document.getElementById('btn-rep-csv');
    if (csvBtn) csvBtn.addEventListener('click', function () {
      var rows = S.transactions.filter(function (t) {
        var d = String(t.waktu_bayar || t.waktu_buat).slice(0, 10);
        return d >= S.reportStart && d <= S.reportEnd;
      });
      var csv = ui.toCsv(rows, ['tx_id', 'no_struk', 'no_antrean', 'waktu_bayar', 'kanal', 'meja_nama', 'status', 'subtotal', 'diskon_total', 'pajak', 'pembulatan', 'grand_total', 'total_hpp', 'rincian_bayar', 'qris_rrn']);
      ui.downloadFile('aruntala-laporan-' + S.reportStart + '_' + S.reportEnd + '.csv', csv, 'text/csv;charset=utf-8');
      ui.toast('File CSV berhasil diunduh.', 'ok');
    });
    var pdfBtn = document.getElementById('btn-rep-pdf');
    if (pdfBtn) pdfBtn.addEventListener('click', function () {
      var r = S.reportData;
      var html = '<div style="padding:18px;font-family:sans-serif;">' +
        '<h2>Laporan Aruntala Caffe (' + esc(S.reportStart) + ' s/d ' + esc(S.reportEnd) + ')</h2>' +
        '<p>Omzet Kotor: ' + rp(r.omzetKotor) + ' | Diskon: ' + rp(r.totalDiskon) + ' | Pajak: ' + rp(r.totalPajak) + '</p>' +
        '<h3>Omzet Bersih: ' + rp(r.omzetBersih) + ' | HPP: ' + rp(r.totalHpp) + ' | Laba Kotor: ' + rp(r.labaKotor) + ' (' + r.marginPercent + '%)</h3>' +
        '<p>Jumlah Struk PAID: ' + r.strukPaid + ' | AOV: ' + rp(r.aov) + ' | Void/Refund: ' + r.strukVoid + '</p></div>';
      printer.printHtmlBrowser(html);
    });
    var waBtn = document.getElementById('btn-rep-wa');
    if (waBtn) waBtn.addEventListener('click', async function () {
      var r = S.reportData;
      var txt = [
        '*RINGKASAN OMZET — ' + (S.settings.nama_kafe || 'ARUNTALA CAFFE') + '*',
        'Periode: ' + S.reportStart + ' s/d ' + S.reportEnd,
        '------------------------',
        'Omzet Bersih: *' + rp(r.omzetBersih) + '*',
        'Total HPP: ' + rp(r.totalHpp),
        'Laba Kotor: *' + rp(r.labaKotor) + '* (' + r.marginPercent + '%)',
        'Struk Lunas: ' + r.strukPaid + ' | AOV: ' + rp(r.aov),
        'Diskon: ' + rp(r.totalDiskon) + ' | Void: ' + r.strukVoid,
        'Cash: ' + rp((r.byMetode && r.byMetode.CASH) || 0) + ' | QRIS: ' + rp((r.byMetode && r.byMetode.QRIS) || 0),
        'Top Menu: ' + (r.top10 && r.top10[0] ? r.top10[0].nama + ' (' + r.top10[0].qty + 'x)' : '-')
      ].join('\n');
      await ui.copyText(txt);
      ui.toast('Ringkasan laporan Owner disalin untuk WhatsApp.', 'ok');
    });

    var addMenu = document.getElementById('btn-add-menu');
    if (addMenu) addMenu.addEventListener('click', function () { openEditMenuModal(null); });
    document.querySelectorAll('[data-edit-menu]').forEach(function (b) {
      b.addEventListener('click', function () { openEditMenuModal(b.dataset.editMenu); });
    });
  }

  function openEditMenuModal(menuId) {
    var m = menuId ? getMenuById(menuId) : {
      menu_id: '', sku: '', kategori: 'Kopi', station: 'BAR', nama_tampil: '',
      harga_normal: 25000, harga_ojol: 30000, tersedia: true, aktif: true, foto_url: 'assets/img/kopsu.jpg'
    };
    showModal(
      '<div class="modal-box">' +
      '<div class="modal-head"><h3>' + (menuId ? 'Edit Menu' : 'Tambah SKU Baru') + '</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label>SKU</label><input id="em-sku" class="input" value="' + esc(m.sku) + '"></div>' +
      '<div class="field"><label>Kategori</label><input id="em-kat" class="input" value="' + esc(m.kategori) + '"></div>' +
      '<div class="field col-span-2"><label>Nama Tampil (1 baris = 1 varian SKU)</label><input id="em-nama" class="input" value="' + esc(m.nama_tampil) + '"></div>' +
      '<div class="field"><label>Harga Normal (Rp)</label><input id="em-hn" class="input" type="number" value="' + m.harga_normal + '"></div>' +
      '<div class="field"><label>Harga Ojol (Rp)</label><input id="em-ho" class="input" type="number" value="' + m.harga_ojol + '"></div>' +
      '<div class="field"><label>Station</label><select id="em-st" class="select"><option value="BAR" ' + (m.station === 'BAR' ? 'selected' : '') + '>BAR</option><option value="KITCHEN" ' + (m.station === 'KITCHEN' ? 'selected' : '') + '>KITCHEN</option></select></div>' +
      '<div class="field"><label>Status Aktif (Soft Delete)</label><select id="em-aktif" class="select"><option value="true" ' + (m.aktif ? 'selected' : '') + '>Aktif</option><option value="false" ' + (!m.aktif ? 'selected' : '') + '>Nonaktif (Disembunyikan)</option></select></div>' +
      '<div class="field col-span-2"><label>Foto URL / Path Lokal</label><input id="em-foto" class="input" value="' + esc(m.foto_url) + '"></div>' +
      '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close-modal>Batal</button><button class="btn btn-primary" id="em-save">Simpan Menu</button></div></div>',
      function (root) {
        root.querySelector('#em-save').addEventListener('click', async function () {
          var oldPrice = m.harga_normal + '/' + m.harga_ojol;
          var updated = {
            menu_id: m.menu_id || db.genId('MNU'),
            sku: root.querySelector('#em-sku').value.trim() || db.genId('SKU'),
            kategori: root.querySelector('#em-kat').value.trim() || 'Kopi',
            station: root.querySelector('#em-st').value,
            nama_tampil: root.querySelector('#em-nama').value.trim(),
            harga_normal: Math.round(Number(root.querySelector('#em-hn').value) || 0),
            harga_ojol: Math.round(Number(root.querySelector('#em-ho').value) || 0),
            tersedia: m.tersedia,
            aktif: root.querySelector('#em-aktif').value === 'true',
            foto_url: root.querySelector('#em-foto').value.trim() || 'assets/img/kopsu.jpg'
          };
          if (!updated.nama_tampil) { ui.toast('Nama menu wajib diisi.', 'warn'); return; }
          await db.put('menu', updated);
          var newPrice = updated.harga_normal + '/' + updated.harga_ojol;
          if (menuId && oldPrice !== newPrice) {
            await appendLocalAudit(S.user.user_id, '', 'UBAH_HARGA_MENU', updated.menu_id, oldPrice, newPrice, updated.nama_tampil, false);
          }
          if (S.online && S.apiConfigured) {
            api.postJson('upsertMenu', { data: Object.assign({ user_id: S.user.user_id }, updated) });
          }
          closeModal();
          await reloadState();
          ui.toast('Menu tersimpan.', 'ok');
          render();
        });
      }
    );
  }

  function openEditResepModal(menuId) {
    var m = getMenuById(menuId);
    if (!m) return;
    var lines = S.resep.filter(function (r) { return r.menu_id === menuId; }).map(function (r) {
      return { bahan_id: r.bahan_id, takaran_pakai: Number(r.takaran_pakai) || 0 };
    });
    function draw() {
      var opts = S.bahan.map(function (b) {
        return '<option value="' + esc(b.bahan_id) + '">' + esc(b.nama_bahan) + ' (' + esc(b.satuan_pakai) + ')</option>';
      }).join('');
      showModal(
        '<div class="modal-box">' +
        '<div class="modal-head"><h3>Edit Resep (BOM) — ' + esc(m.nama_tampil) + '</h3><button class="modal-close" data-close-modal>&times;</button></div>' +
        '<div class="modal-body">' +
        lines.map(function (ln, idx) {
          var selOpts = S.bahan.map(function (b) {
            return '<option value="' + esc(b.bahan_id) + '" ' + (b.bahan_id === ln.bahan_id ? 'selected' : '') + '>' + esc(b.nama_bahan) + ' (' + esc(b.satuan_pakai) + ')</option>';
          }).join('');
          return '<div style="display:grid;grid-template-columns:1.8fr 1fr auto;gap:8px;align-items:center;">' +
            '<select class="select" data-rb="' + idx + '">' + selOpts + '</select>' +
            '<input class="input" type="number" step="0.1" data-rq="' + idx + '" value="' + ln.takaran_pakai + '">' +
            '<button class="btn btn-sm btn-danger-outline" data-rdel="' + idx + '">Hapus</button></div>';
        }).join('') +
        '<div style="display:grid;grid-template-columns:1.8fr 1fr auto;gap:8px;align-items:center;border-top:1px dashed var(--border);padding-top:10px;">' +
        '<select id="rb-new" class="select">' + opts + '</select>' +
        '<input id="rq-new" class="input" type="number" step="0.1" placeholder="Takaran" value="1">' +
        '<button class="btn btn-sm btn-dark" id="rb-add">+ Tambah</button></div>' +
        '</div>' +
        '<div class="modal-foot"><button class="btn btn-outline" data-close-modal>Batal</button>' +
        '<button class="btn btn-primary" id="rb-save">Simpan Resep</button></div></div>',
        function (root) {
          function syncInputs() {
            root.querySelectorAll('[data-rb]').forEach(function (el) { lines[Number(el.dataset.rb)].bahan_id = el.value; });
            root.querySelectorAll('[data-rq]').forEach(function (el) { lines[Number(el.dataset.rq)].takaran_pakai = Number(el.value) || 0; });
          }
          root.querySelectorAll('[data-rdel]').forEach(function (b) {
            b.addEventListener('click', function () { syncInputs(); lines.splice(Number(b.dataset.rdel), 1); draw(); });
          });
          root.querySelector('#rb-add').addEventListener('click', function () {
            syncInputs();
            var bid = root.querySelector('#rb-new').value;
            var qty = Number(root.querySelector('#rq-new').value) || 0;
            if (qty > 0) lines.push({ bahan_id: bid, takaran_pakai: qty });
            draw();
          });
          root.querySelector('#rb-save').addEventListener('click', async function () {
            syncInputs();
            var validLines = lines.filter(function (l) { return l.bahan_id && l.takaran_pakai > 0; });
            var kept = S.resep.filter(function (r) { return r.menu_id !== menuId; }).map(function (r) {
              return { menu_id: r.menu_id, bahan_id: r.bahan_id, takaran_pakai: r.takaran_pakai };
            });
            validLines.forEach(function (l) { kept.push({ menu_id: menuId, bahan_id: l.bahan_id, takaran_pakai: l.takaran_pakai }); });
            await db.replaceAll('resep', kept.map(function (r, idx) { return Object.assign({ id: idx + 1 }, r); }));
            await appendLocalAudit(S.user.user_id, '', 'UPDATE_RESEP', menuId, '', validLines.length + ' bahan', m.nama_tampil, false);
            if (S.online && S.apiConfigured) {
              api.postJson('upsertResep', { data: { menu_id: menuId, lines: validLines, user_id: S.user.user_id } });
            }
            closeModal();
            await reloadState();
            ui.toast('Resep BOM berhasil diperbarui & HPP dihitung ulang.', 'ok');
            render();
          });
        }
      );
    }
    draw();
  }

  // =========================================================================
  // 9. PENGATURAN, PRINTER THERMAL, SYNC & MODE DARURAT
  // =========================================================================
  function renderSettingsView() {
    var cfg = S.deviceConfig;
    var st = S.settings;
    return '<div class="page-scroll">' +
      '<div class="form-grid">' +
      // Koneksi Google Apps Script
      '<div class="card"><h3 class="card-title">Koneksi Backend Google Apps Script</h3>' +
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
      '<div class="field"><label>URL Web App Apps Script (exec)</label><input id="set-api-url" class="input" value="' + esc(cfg.apiUrl) + '" placeholder="https://script.google.com/macros/s/.../exec"></div>' +
      '<div class="field"><label>Secret Token (API_SECRET_TOKEN)</label><input id="set-api-token" class="input" type="password" value="' + esc(cfg.apiToken) + '" placeholder="ARTL-..."></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>Kode Perangkat (no_struk)</label><input id="set-dev-code" class="input" value="' + esc(st.kode_perangkat) + '"></div>' +
      '<div class="field"><label>Prefix Antrean</label><input id="set-prefix" class="input" value="' + esc(st.prefix_antrean) + '"></div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
      '<button class="btn btn-primary" id="btn-save-api">Simpan Koneksi</button>' +
      '<button class="btn btn-outline" id="btn-test-ping">Tes Ping</button>' +
      '<button class="btn btn-soft" id="btn-force-refresh">' + ui.ICONS.sync + ' Sinkronkan Menu</button>' +
      '</div>' +
      '<div style="font-size:12px;color:var(--ink-muted);">Sinkronisasi terakhir: <strong>' + esc(S.lastSyncAt || 'Belum pernah') + '</strong> · Antrean pending: <strong>' + S.sync_queue.length + ' item</strong></div>' +
      '</div></div>' +

      // Printer Thermal & Laci Uang RJ11
      '<div class="card"><h3 class="card-title">Printer Thermal &amp; Laci Uang RJ11</h3>' +
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
      '<div class="form-grid">' +
      '<div class="field"><label>Mode Cetak</label><select id="set-pmode" class="select">' +
      '<option value="browser" ' + (cfg.printerMode === 'browser' ? 'selected' : '') + '>Preview Browser (window.print)</option>' +
      '<option value="rawbt" ' + (cfg.printerMode === 'rawbt' ? 'selected' : '') + '>RawBT Android (ESC/POS Intent — Bebas Mixed Content)</option>' +
      '<option value="webusb" ' + (cfg.printerMode === 'webusb' ? 'selected' : '') + '>WebUSB OTG Langsung</option>' +
      '<option value="webbluetooth" ' + (cfg.printerMode === 'webbluetooth' ? 'selected' : '') + '>WebBluetooth BLE</option>' +
      '<option value="bridge" ' + (cfg.printerMode === 'bridge' ? 'selected' : '') + '>Print Bridge Lokal HTTPS/LAN</option>' +
      '</select></div>' +
      '<div class="field"><label>Lebar Kertas</label><select id="set-pwidth" class="select">' +
      '<option value="58" ' + (Number(cfg.paperWidth) === 58 ? 'selected' : '') + '>58mm (32 karakter)</option>' +
      '<option value="80" ' + (Number(cfg.paperWidth) === 80 ? 'selected' : '') + '>80mm (48 karakter)</option>' +
      '</select></div></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>IP Printer LAN (Bridge)</label><input id="set-pip" class="input" value="' + esc(cfg.printerIp) + '"></div>' +
      '<div class="field"><label>URL Print Bridge Lokal</label><input id="set-pbridge" class="input" value="' + esc(cfg.bridgeUrl) + '"></div>' +
      '</div>' +
      '<label class="qris-check" style="color:var(--ink);font-size:12.5px;"><input type="checkbox" id="set-kick-cash" ' + (cfg.autoKickDrawerCash ? 'checked' : '') + '><span>Buka laci uang RJ11 otomatis KHUSUS pembayaran tunai</span></label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
      '<button class="btn btn-primary" id="btn-save-printer">Simpan Printer</button>' +
      '<button class="btn btn-outline" id="btn-test-print">Test Struk</button>' +
      '<button class="btn btn-warning" id="btn-manual-drawer">Buka Laci Manual</button>' +
      '</div></div></div>' +

      // Pengaturan Kafe, Pajak, Pembulatan & Struk
      '<div class="card"><h3 class="card-title">Pengaturan Kafe, Pajak &amp; Struk</h3>' +
      '<div class="form-grid">' +
      '<div class="field col-span-2"><label>Nama Kafe</label><input id="st-nama" class="input" value="' + esc(st.nama_kafe) + '"></div>' +
      '<div class="field col-span-2"><label>Alamat</label><input id="st-alamat" class="input" value="' + esc(st.alamat) + '"></div>' +
      '<div class="field"><label>No. WA Kafe</label><input id="st-wa" class="input" value="' + esc(st.no_wa) + '"></div>' +
      '<div class="field"><label>Pajak PB1 (%)</label><input id="st-tax" class="input" type="number" step="0.5" value="' + esc(st.tax_percent) + '"></div>' +
      '<div class="field"><label>Pajak Inklusif?</label><select id="st-tax-inc" class="select"><option value="FALSE" ' + (String(st.tax_inclusive).toUpperCase() !== 'TRUE' ? 'selected' : '') + '>FALSE (Eksklusif)</option><option value="TRUE" ' + (String(st.tax_inclusive).toUpperCase() === 'TRUE' ? 'selected' : '') + '>TRUE (Termasuk di harga)</option></select></div>' +
      '<div class="field"><label>Service Charge (%)</label><input id="st-sc" class="input" type="number" step="0.5" value="' + esc(st.service_charge_percent) + '"></div>' +
      '<div class="field"><label>Pembulatan Tunai (Rp)</label><select id="st-round" class="select"><option value="100" ' + (st.pembulatan_tunai === '100' ? 'selected' : '') + '>Kelipatan Rp100</option><option value="500" ' + (st.pembulatan_tunai === '500' ? 'selected' : '') + '>Kelipatan Rp500</option><option value="1" ' + (st.pembulatan_tunai === '1' ? 'selected' : '') + '>Tidak dibulatkan</option></select></div>' +
      '<div class="field"><label>Tampilkan Hint PIN Demo?</label><select id="st-hint" class="select"><option value="TRUE" ' + (String(st.show_demo_pin_hint).toUpperCase() === 'TRUE' ? 'selected' : '') + '>TRUE (Testing)</option><option value="FALSE" ' + (String(st.show_demo_pin_hint).toUpperCase() !== 'TRUE' ? 'selected' : '') + '>FALSE (Produksi)</option></select></div>' +
      '<div class="field col-span-2"><label>Pesan Wi-Fi / Promo Bawah Struk</label><input id="st-wifi" class="input" value="' + esc(st.pesan_wifi_promo) + '"></div>' +
      '<div class="field col-span-2"><label>Footer Struk</label><textarea id="st-footer" class="textarea">' + esc(st.footer_struk) + '</textarea></div>' +
      '</div><button class="btn btn-primary" style="margin-top:10px;" id="btn-save-cafe">Simpan Pengaturan Kafe</button></div>' +

      // Mode Darurat & Cadangan Data Lokal
      '<div class="card" style="border:2px solid #FDE68A;background:#FFFBEB;"><h3 class="card-title">Mode Darurat, Antrean Offline &amp; Backup</h3>' +
      '<p style="font-size:12.5px;color:#78350F;margin-top:0;">Gunakan tombol di bawah untuk menyelamatkan data lokal apabila server/internet gangguan lama.</p>' +
      '<div style="display:flex;flex-direction:column;gap:8px;">' +
      '<button class="btn btn-dark" id="btn-flush-now">Kirim Antrean Offline Sekarang (Batch: ' + S.sync_queue.length + ')</button>' +
      '<button class="btn btn-outline" id="btn-export-json">Ekspor Cadangan JSON Lengkap</button>' +
      '<button class="btn btn-outline" id="btn-copy-json">Salin JSON Cadangan ke Clipboard</button>' +
      '<button class="btn btn-outline" id="btn-export-tx-csv">Ekspor Transaksi Lokal CSV</button>' +
      '<button class="btn btn-danger-outline" id="btn-reset-demo">Reset Data Demo Lokal</button>' +
      '</div></div></div></div>';
  }

  function bindSettingsView() {
    document.getElementById('btn-save-api').addEventListener('click', async function () {
      S.deviceConfig.apiUrl = document.getElementById('set-api-url').value.trim();
      S.deviceConfig.apiToken = document.getElementById('set-api-token').value.trim();
      S.settings.kode_perangkat = document.getElementById('set-dev-code').value.trim() || 'T1';
      S.settings.prefix_antrean = document.getElementById('set-prefix').value.trim() || 'A';
      await db.saveDeviceConfig(S.deviceConfig);
      await db.saveSettingsMap(S.settings);
      await reloadState();
      ui.toast('Konfigurasi koneksi API tersimpan.', 'ok');
      render();
    });
    document.getElementById('btn-test-ping').addEventListener('click', async function () {
      var res = await api.ping();
      if (res && res.ok && !res.standalone) ui.toast('Terhubung ke server GAS! WIB: ' + res.serverTime, 'ok');
      else if (res && res.standalone) ui.toast('Isi URL & Secret Token terlebih dahulu.', 'warn');
      else ui.toast('Ping gagal: ' + ((res && res.error) || 'Offline'), 'error');
    });
    document.getElementById('btn-force-refresh').addEventListener('click', async function () {
      ui.toast('Menarik menu, resep & pengaturan terbaru dari Google Sheets...');
      var res = await api.forceRefreshMenu();
      if (res && res.ok) {
        await reloadState();
        ui.toast('Menu & master data berhasil disegarkan tanpa clear cache!', 'ok');
        render();
      } else {
        ui.toast('Gagal refresh menu: ' + ((res && res.error) || 'Offline'), 'warn');
      }
    });
    document.getElementById('btn-save-printer').addEventListener('click', async function () {
      S.deviceConfig.printerMode = document.getElementById('set-pmode').value;
      S.deviceConfig.paperWidth = Number(document.getElementById('set-pwidth').value) || 58;
      S.deviceConfig.printerIp = document.getElementById('set-pip').value.trim();
      S.deviceConfig.bridgeUrl = document.getElementById('set-pbridge').value.trim();
      S.deviceConfig.autoKickDrawerCash = document.getElementById('set-kick-cash').checked;
      await db.saveDeviceConfig(S.deviceConfig);
      ui.toast('Pengaturan printer disimpan.', 'ok');
    });
    document.getElementById('btn-test-print').addEventListener('click', function () {
      var sampleTx = {
        no_struk: 'TEST-001', no_antrean: 'A-000', waktu_bayar: db.nowWIB(), kanal: 'DINE_IN', meja_nama: 'Meja Test',
        kasir_id: S.user.user_id, subtotal: 22000, diskon_total: 0, pajak: 0, pembulatan: 0, grand_total: 22000,
        rincian_bayar: 'CASH:25000', uang_diterima: 25000, kembalian: 3000
      };
      var sampleItems = [{ nama_menu_snapshot: 'Kopsu Aruntala - Iced Regular', qty: 1, harga_satuan: 22000, harga_modifier: 0, modifier_text: 'Less Sugar, Oat Milk', subtotal_item: 22000 }];
      openReceiptCenterModal(sampleTx, sampleItems, 'customer');
    });
    document.getElementById('btn-manual-drawer').addEventListener('click', async function () {
      await appendLocalAudit(S.user.user_id, '', 'MANUAL_OPEN_DRAWER', 'RJ11', '', 'OPEN', 'Buka laci tanpa transaksi', true);
      try {
        await printer.dispatchPrint('drawer_only', { rincian_bayar: 'CASH:1' }, [], S.settings, S.deviceConfig, {});
        ui.toast('Sinyal buka laci dikirim & tercatat di Audit_Log.', 'ok');
      } catch (err) {
        ui.toast('Tercatat di Audit_Log. Printer langsung gagal: ' + err.message, 'warn');
      }
    });
    document.getElementById('btn-save-cafe').addEventListener('click', async function () {
      S.settings.nama_kafe = document.getElementById('st-nama').value.trim();
      S.settings.alamat = document.getElementById('st-alamat').value.trim();
      S.settings.no_wa = document.getElementById('st-wa').value.trim();
      S.settings.tax_percent = document.getElementById('st-tax').value;
      S.settings.tax_inclusive = document.getElementById('st-tax-inc').value;
      S.settings.service_charge_percent = document.getElementById('st-sc').value;
      S.settings.pembulatan_tunai = document.getElementById('st-round').value;
      S.settings.show_demo_pin_hint = document.getElementById('st-hint').value;
      S.settings.pesan_wifi_promo = document.getElementById('st-wifi').value.trim();
      S.settings.footer_struk = document.getElementById('st-footer').value;
      await db.saveSettingsMap(S.settings);
      if (S.online && S.apiConfigured) {
        api.postJson('updateSettings', { data: { user_id: S.user.user_id, settings: S.settings } });
      }
      ui.toast('Pengaturan kafe tersimpan.', 'ok');
      render();
    });
    document.getElementById('btn-flush-now').addEventListener('click', async function () {
      var res = await api.flushQueue();
      await reloadState();
      if (res && res.ok) ui.toast('Batch sync selesai: ' + (res.syncedCount || 0) + ' tersinkron.', 'ok');
      else ui.toast('Gagal sync: ' + ((res && res.error) || 'Offline'), 'warn');
      render();
    });
    document.getElementById('btn-export-json').addEventListener('click', async function () {
      var data = await db.exportAllBackup();
      ui.downloadFile('aruntala-pos-backup-' + db.todayWIB() + '.json', JSON.stringify(data, null, 2), 'application/json');
      ui.toast('Backup JSON berhasil diunduh.', 'ok');
    });
    document.getElementById('btn-copy-json').addEventListener('click', async function () {
      var data = await db.exportAllBackup();
      await ui.copyText(JSON.stringify(data));
      ui.toast('JSON cadangan darurat disalin ke clipboard.', 'ok');
    });
    document.getElementById('btn-export-tx-csv').addEventListener('click', function () {
      var csv = ui.toCsv(S.transactions, ['tx_id', 'no_struk', 'no_antrean', 'shift_id', 'waktu_buat', 'waktu_bayar', 'kanal', 'meja_nama', 'status', 'subtotal', 'diskon_total', 'pajak', 'pembulatan', 'grand_total', 'total_hpp', 'rincian_bayar', 'qris_rrn', 'synced_at']);
      ui.downloadFile('aruntala-transaksi-lokal-' + db.todayWIB() + '.csv', csv, 'text/csv;charset=utf-8');
      ui.toast('CSV transaksi lokal diunduh.', 'ok');
    });
    document.getElementById('btn-reset-demo').addEventListener('click', async function () {
      var auth = await ui.requestManagerPin({ title: 'Konfirmasi Reset Data Lokal', message: 'Masukkan PIN OWNER untuk mereset IndexedDB lokal ke seed awal.', roles: ['OWNER'] });
      if (!auth) return;
      await db.resetToSeed();
      clearCart();
      await reloadState();
      ui.toast('Data lokal telah direset ke seed awal.', 'ok');
      render();
    });
  }

  // =========================================================================
  // BOOTSTRAP PWA
  // =========================================================================
  async function boot() {
    try {
      await db.openDB();
      await db.seedIfEmpty();
      await reloadState();

      api.onStatusChange(async function (st) {
        if (st.online !== undefined) S.online = Boolean(st.online);
        if (st.syncing !== undefined) S.syncing = Boolean(st.syncing);
        if (st.refreshed) await reloadState();
        else S.sync_queue = await db.getAll('sync_queue');
        var ae = document.activeElement;
        var typing = ae && ae.matches && ae.matches('input,textarea,select');
        if (S.view !== 'login' && !typing) render();
      });
      api.startAutoSync();

      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      }

      render();
      if (S.apiConfigured) {
        api.ping().then(function (r) {
          if (r && r.ok) api.flushQueue();
        });
      }
    } catch (err) {
      document.getElementById('app').innerHTML = '<div class="boot-screen"><h2>Gagal Memuat Aruntala POS</h2><p>' + esc(err.message) + '</p></div>';
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})(window.Aruntala = window.Aruntala || {});
