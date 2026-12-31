/**
 * Aruntala Caffe POS — Komponen UI Reusable, Ikon SVG Offline, Numpad Sentuh & Otorisasi PIN
 */
(function (ns) {
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function rp(n) {
    var val = Math.round(Number(n) || 0);
    var sign = val < 0 ? '-' : '';
    return sign + 'Rp' + Math.abs(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function num(n) {
    var v = Number(n) || 0;
    return v.toLocaleString('id-ID', { maximumFractionDigits: 2 });
  }

  function initials(name) {
    return String(name || 'AC').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
  }

  // Kumpulan ikon SVG offline (zero external icon fonts)
  var ICONS = {
    pos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/></svg>',
    orders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>',
    kds: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="18" x2="12" y2="21"/><path d="M7 11l3 3 7-7"/></svg>',
    inventory: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    shift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
    report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>',
    all: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    coffee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 110 8h-1"/><path d="M3 8h14v9a4 4 0 01-4 4H7a4 4 0 01-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>',
    drink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2 5"/><path d="M6 8h12l-1.5 13h-9z"/><path d="M7 13h10"/></svg>',
    snack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16a1 1 0 011 1 8 8 0 01-18 0 1 1 0 011-1z"/><path d="M7 11c0-3 2-5 5-5s5 2 5 5"/></svg>',
    cake: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16v8H4z"/><path d="M4 16h16"/><path d="M12 8V5"/><circle cx="12" cy="4" r="1"/><path d="M6 12c0-2.5 2.7-4 6-4s6 1.5 6 4"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
    sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>'
  };

  function catIcon(kategori) {
    var k = String(kategori || '').toLowerCase();
    if (k === 'semua') return ICONS.all;
    if (k.includes('kopi') && !k.includes('non')) return ICONS.coffee;
    if (k.includes('non') || k.includes('tea') || k.includes('teh')) return ICONS.drink;
    if (k.includes('dessert') || k.includes('cake')) return ICONS.cake;
    return ICONS.snack;
  }

  function toast(msg, type) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 3200);
  }

  /**
   * Numpad Sentuh Internal Layar (tanpa keyboard sistem tablet)
   * opts: { title, initialValue, currency, decimal, maxLen, allowNegative }
   */
  function openNumpad(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var root = document.getElementById('numpad-root');
      var val = opts.initialValue !== undefined && opts.initialValue !== null && opts.initialValue !== ''
        ? String(opts.initialValue)
        : '';

      function formatDisplay(v) {
        if (!v) return opts.currency ? 'Rp0' : '0';
        if (opts.password) return '•'.repeat(v.length);
        if (opts.currency) return rp(v);
        return v;
      }

      function close(result) {
        root.innerHTML = '';
        resolve(result);
      }

      function render() {
        var extraKey = opts.decimal ? '.' : (opts.password ? '' : '000');
        root.innerHTML =
          '<div class="modal-backdrop numpad-backdrop" data-np-bg="1">' +
          '<div class="modal-box narrow">' +
          '<div class="modal-head"><h3>' + esc(opts.title || 'Masukkan Angka') + '</h3>' +
          '<button class="modal-close" data-np="cancel">&times;</button></div>' +
          '<div class="modal-body">' +
          (opts.subtitle ? '<div style="font-size:12.5px;color:var(--ink-muted);text-align:center;">' + esc(opts.subtitle) + '</div>' : '') +
          '<div class="numpad-display">' + esc(formatDisplay(val)) + '</div>' +
          '<div class="numpad-grid">' +
          ['7', '8', '9', '4', '5', '6', '1', '2', '3'].map(function (d) {
            return '<button class="numpad-key" data-k="' + d + '">' + d + '</button>';
          }).join('') +
          (extraKey
            ? '<button class="numpad-key fn" data-k="' + extraKey + '">' + extraKey + '</button>'
            : '<button class="numpad-key fn" data-k="clear">C</button>') +
          '<button class="numpad-key" data-k="0">0</button>' +
          '<button class="numpad-key fn" data-k="back">⌫</button>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1.6fr;gap:10px;">' +
          '<button class="btn btn-outline" data-np="clear">Reset</button>' +
          '<button class="btn btn-primary" data-np="ok">OK / Terapkan</button>' +
          '</div>' +
          '</div></div></div>';

        root.querySelector('[data-np-bg]').addEventListener('click', function (e) {
          if (e.target.dataset.npBg) close(null);
        });
        root.querySelector('[data-np="cancel"]').addEventListener('click', function () { close(null); });
        root.querySelector('[data-np="clear"]').addEventListener('click', function () { val = ''; render(); });
        root.querySelector('[data-np="ok"]').addEventListener('click', function () {
          close(val === '' ? (opts.password ? '' : '0') : val);
        });
        root.querySelectorAll('[data-k]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var k = btn.dataset.k;
            if (k === 'clear') val = '';
            else if (k === 'back') val = val.slice(0, -1);
            else if (k === '.') {
              if (!val.includes('.')) val = (val || '0') + '.';
            } else {
              if (opts.maxLen && (val + k).length > opts.maxLen) return;
              if (val === '0' && k !== '.') val = k === '000' ? '0' : k;
              else val += k;
            }
            render();
          });
        });
      }
      render();
    });
  }

  /**
   * Modal Otorisasi PIN Atasan (OWNER / MANAGER)
   * Mengembalikan { user, pin } atau null jika batal
   */
  function requestManagerPin(opts) {
    opts = opts || {};
    var roles = opts.roles || ['OWNER', 'MANAGER'];
    return new Promise(function (resolve) {
      var root = document.getElementById('numpad-root');
      var pin = '';
      var errorMsg = '';

      function close(res) {
        root.innerHTML = '';
        resolve(res);
      }

      async function verify() {
        if (pin.length < 4) {
          errorMsg = 'PIN minimal 4 digit.';
          render();
          return;
        }
        var settings = await ns.db.getSettingsMap();
        var users = await ns.db.getAll('users');
        var hashed = await ns.crypto.hashPin(pin, settings.pin_salt);
        var match = users.find(function (u) {
          return u.aktif && roles.indexOf(String(u.role).toUpperCase()) !== -1
            && String(u.pin_hash).toLowerCase() === hashed.toLowerCase();
        });
        if (!match) {
          errorMsg = 'PIN salah atau role tidak memiliki izin (' + roles.join('/') + ').';
          pin = '';
          render();
          return;
        }
        close({ user: match, pin: pin });
      }

      function render() {
        var dots = '';
        for (var i = 0; i < 6; i++) {
          dots += '<span class="pin-dot ' + (i < pin.length ? 'filled' : '') + '"></span>';
        }
        root.innerHTML =
          '<div class="modal-backdrop numpad-backdrop">' +
          '<div class="modal-box narrow">' +
          '<div class="modal-head"><h3>' + esc(opts.title || 'Otorisasi PIN Atasan') + '</h3>' +
          '<button class="modal-close" data-mp="cancel">&times;</button></div>' +
          '<div class="modal-body" style="align-items:center;">' +
          '<div style="font-size:13px;color:var(--ink-secondary);text-align:center;">' + esc(opts.message || 'Masukkan PIN OWNER atau MANAGER untuk melanjutkan.') + '</div>' +
          '<div class="pin-dots">' + dots + '</div>' +
          '<div class="pin-error">' + esc(errorMsg) + '</div>' +
          '<div class="numpad-grid">' +
          ['7', '8', '9', '4', '5', '6', '1', '2', '3'].map(function (d) {
            return '<button class="numpad-key" data-pk="' + d + '">' + d + '</button>';
          }).join('') +
          '<button class="numpad-key fn" data-pk="clear">C</button>' +
          '<button class="numpad-key" data-pk="0">0</button>' +
          '<button class="numpad-key fn" data-pk="back">⌫</button>' +
          '</div>' +
          '<button class="btn btn-primary" style="width:100%;" data-mp="ok">Verifikasi PIN</button>' +
          '</div></div></div>';

        root.querySelector('[data-mp="cancel"]').addEventListener('click', function () { close(null); });
        root.querySelector('[data-mp="ok"]').addEventListener('click', verify);
        root.querySelectorAll('[data-pk]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var k = btn.dataset.pk;
            errorMsg = '';
            if (k === 'clear') pin = '';
            else if (k === 'back') pin = pin.slice(0, -1);
            else if (pin.length < 6) pin += k;
            render();
          });
        });
      }
      render();
    });
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function toCsv(rows, columns) {
    var escCell = function (v) {
      var s = String(v === null || v === undefined ? '' : v);
      if (/[",\n;]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    var lines = [columns.map(escCell).join(',')];
    rows.forEach(function (r) {
      lines.push(columns.map(function (c) { return escCell(r[c]); }).join(','));
    });
    return '\uFEFF' + lines.join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) {}
    document.body.removeChild(ta);
    return ok;
  }

  // Bunyi chime lembut WebAudio (tanpa file mp3 eksternal)
  function playChime(type) {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(type === 'kds' ? 880 : 660, ctx.currentTime);
      if (type === 'kds') osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch (e) {}
  }

  ns.ui = {
    esc: esc,
    rp: rp,
    num: num,
    initials: initials,
    ICONS: ICONS,
    catIcon: catIcon,
    toast: toast,
    openNumpad: openNumpad,
    requestManagerPin: requestManagerPin,
    downloadFile: downloadFile,
    toCsv: toCsv,
    copyText: copyText,
    playChime: playChime
  };
})(window.Aruntala = window.Aruntala || {});
