/**
 * Aruntala Caffe POS — Engine Cetak Struk Thermal, Tiket Bar/Dapur, Laci RJ11 & E-Receipt WA
 * Mendukung:
 * - Browser Print Preview (58mm / 80mm CSS @media print)
 * - RawBT Android Intent (solusi bebas popup & bebas mixed-content untuk printer Bluetooth/LAN/USB)
 * - WebUSB ESC/POS langsung dari Chrome Android/Desktop
 * - WebBluetooth (BLE GATT) thermal printer
 * - Print Bridge lokal HTTPS/HTTP (misal server ESC/POS lokal di jaringan kafe)
 * - Laci uang RJ11 (ESC p 0 25 250) terbuka otomatis KHUSUS pembayaran tunai
 */
(function (ns) {
  function fmtRp(n) {
    var val = Math.round(Number(n) || 0);
    var sign = val < 0 ? '-' : '';
    return sign + 'Rp' + Math.abs(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function padLR(left, right, width) {
    var l = String(left || '');
    var r = String(right || '');
    var space = width - l.length - r.length;
    if (space < 1) {
      l = l.slice(0, Math.max(0, width - r.length - 1));
      space = 1;
    }
    return l + ' '.repeat(space) + r;
  }

  function centerLine(text, width) {
    var t = String(text || '');
    if (t.length >= width) return t;
    var pad = Math.floor((width - t.length) / 2);
    return ' '.repeat(pad) + t;
  }

  function hrLine(width) {
    return '-'.repeat(width);
  }

  function parseRincian(rincian) {
    if (!rincian) return [];
    return String(rincian).split('|').map(function (p) {
      var kv = p.split(':');
      return { metode: (kv[0] || '').trim().toUpperCase(), nominal: Math.round(Number(kv[1]) || 0) };
    }).filter(function (x) { return x.metode && x.nominal > 0; });
  }

  function hasCashPayment(tx) {
    return parseRincian(tx.rincian_bayar).some(function (p) { return p.metode === 'CASH'; });
  }

  /**
   * Bangun string ESC/POS mentah dalam Uint8Array
   * mode: 'customer' | 'checkbill' | 'copy' | 'ticket_bar' | 'ticket_kitchen' | 'drawer_only'
   */
  function buildEscPosBytes(mode, tx, items, settings, opts) {
    opts = opts || {};
    var width = Number(opts.paperWidth) === 80 ? 48 : 32;
    var bytes = [];
    var push = function (arr) { for (var i = 0; i < arr.length; i++) bytes.push(arr[i]); };
    var pushText = function (str) {
      var s = String(str || '').replace(/[^\x20-\x7E\n]/g, ' ');
      for (var i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
    };
    var line = function (str) { pushText((str || '') + '\n'); };
    var init = function () { push([0x1B, 0x40]); };
    var align = function (n) { push([0x1B, 0x61, n]); }; // 0=left,1=center,2=right
    var bold = function (on) { push([0x1B, 0x45, on ? 1 : 0]); };
    var dbl = function (on) { push([0x1D, 0x21, on ? 0x11 : 0x00]); };
    var cut = function () { push([0x1B, 0x64, 0x04, 0x1D, 0x56, 0x42, 0x00]); };
    var kickDrawer = function () { push([0x1B, 0x70, 0x00, 0x19, 0xFA]); };

    init();
    if (mode === 'drawer_only') {
      kickDrawer();
      return new Uint8Array(bytes);
    }

    if (mode === 'ticket_bar' || mode === 'ticket_kitchen') {
      var stLabel = mode === 'ticket_bar' ? 'TIKET BAR' : 'TIKET KITCHEN';
      align(1);
      bold(true); dbl(true); line(stLabel); dbl(false);
      line('ANTREAN: ' + (tx.no_antrean || '-'));
      bold(false);
      align(0);
      line(hrLine(width));
      line(padLR('Kanal: ' + (tx.kanal || ''), tx.meja_nama || '-', width));
      line(padLR('Struk: ' + (tx.no_struk || 'OPEN'), (tx.waktu_buat || '').slice(11, 16), width));
      line(hrLine(width));
      (items || []).forEach(function (it) {
        bold(true); line(it.qty + 'x ' + it.nama_menu_snapshot); bold(false);
        if (it.modifier_text) line('   + ' + it.modifier_text);
        if (it.catatan_barista) line('   ! CATATAN: ' + it.catatan_barista);
      });
      line(hrLine(width));
      align(1); line('Aruntala Caffe KDS');
      cut();
      return new Uint8Array(bytes);
    }

    // Header Aruntala Caffe
    align(1);
    bold(true); dbl(true); line(settings.nama_kafe || 'Aruntala Caffe'); dbl(false); bold(false);
    if (settings.header_struk) line(settings.header_struk);
    if (settings.alamat) line(settings.alamat);
    if (settings.no_wa) line('WA: ' + settings.no_wa);

    if (mode === 'checkbill') {
      line('');
      bold(true); line('*** TAGIHAN SEMENTARA ***'); line('BELUM LUNAS'); bold(false);
    } else if (mode === 'copy') {
      line('');
      bold(true); line('=== COPY / CETAK ULANG ==='); bold(false);
    }

    align(0);
    line(hrLine(width));
    line(padLR('No: ' + (tx.no_struk || '-'), tx.no_antrean ? 'Antrean ' + tx.no_antrean : '', width));
    line(padLR('Waktu', (tx.waktu_bayar || tx.waktu_buat || '').slice(0, 16), width));
    line(padLR('Kanal: ' + (tx.kanal || 'DINE_IN'), tx.meja_nama || '-', width));
    if (opts.kasirNama) line('Kasir: ' + opts.kasirNama);
    line(hrLine(width));

    (items || []).forEach(function (it) {
      var unitTotal = (Number(it.harga_satuan) || 0) + (Number(it.harga_modifier) || 0);
      line(it.nama_menu_snapshot);
      if (it.modifier_text) line('  ' + it.modifier_text);
      if (it.catatan_barista) line('  Catatan: ' + it.catatan_barista);
      line(padLR('  ' + it.qty + ' x ' + fmtRp(unitTotal), fmtRp(it.subtotal_item), width));
      if (Number(it.diskon_item) > 0) {
        line(padLR('  Diskon item', '-' + fmtRp(it.diskon_item), width));
      }
    });

    line(hrLine(width));
    line(padLR('Subtotal', fmtRp(tx.subtotal), width));
    if (Number(tx.diskon_total) > 0) line(padLR('Diskon', '-' + fmtRp(tx.diskon_total), width));
    if (Number(tx.service_charge) > 0) line(padLR('Service', fmtRp(tx.service_charge), width));
    if (Number(tx.pajak) > 0) line(padLR('Pajak PB1', fmtRp(tx.pajak), width));
    if (Number(tx.pembulatan) !== 0) line(padLR('Pembulatan', fmtRp(tx.pembulatan), width));
    bold(true); line(padLR('TOTAL', fmtRp(tx.grand_total), width)); bold(false);

    if (mode !== 'checkbill') {
      line(hrLine(width));
      parseRincian(tx.rincian_bayar).forEach(function (p) {
        line(padLR('Bayar ' + p.metode, fmtRp(p.nominal), width));
      });
      if (tx.qris_rrn) line('Ref QRIS: ' + tx.qris_rrn);
      if (Number(tx.uang_diterima) > 0) line(padLR('Tunai Diterima', fmtRp(tx.uang_diterima), width));
      if (Number(tx.kembalian) > 0) line(padLR('Kembalian', fmtRp(tx.kembalian), width));
    }

    line(hrLine(width));
    align(1);
    if (settings.pesan_wifi_promo) line(settings.pesan_wifi_promo);
    if (settings.footer_struk) {
      String(settings.footer_struk).split('\n').forEach(function (fl) { line(fl); });
    }
    line(centerLine('--- Aruntala Caffe ---', width));

    // Buka laci RJ11 HANYA pada struk pembayaran asli tunai (bukan copy/checkbill/ticket)
    if (mode === 'customer' && opts.kickDrawer && hasCashPayment(tx)) {
      kickDrawer();
    }
    cut();
    return new Uint8Array(bytes);
  }

  /**
   * Render HTML preview struk thermal (juga dipakai untuk window.print())
   */
  function buildReceiptHtml(mode, tx, items, settings, opts) {
    opts = opts || {};
    var wClass = Number(opts.paperWidth) === 80 ? 'w80' : 'w58';
    var rowsHtml = (items || []).map(function (it) {
      var unitTotal = (Number(it.harga_satuan) || 0) + (Number(it.harga_modifier) || 0);
      return '<div style="margin-bottom:5px;">'
        + '<div class="receipt-item-name">' + escHtml(it.nama_menu_snapshot) + '</div>'
        + (it.modifier_text ? '<div class="receipt-item-sub">+ ' + escHtml(it.modifier_text) + '</div>' : '')
        + (it.catatan_barista ? '<div class="receipt-item-sub">! ' + escHtml(it.catatan_barista) + '</div>' : '')
        + (mode === 'ticket_bar' || mode === 'ticket_kitchen'
          ? '<div class="receipt-row bold"><span>Qty: ' + it.qty + 'x</span><span></span></div>'
          : '<div class="receipt-row"><span>' + it.qty + ' x ' + fmtRp(unitTotal) + '</span><span>' + fmtRp(it.subtotal_item) + '</span></div>'
            + (Number(it.diskon_item) > 0 ? '<div class="receipt-row"><span>&nbsp;&nbsp;Diskon item</span><span>-' + fmtRp(it.diskon_item) + '</span></div>' : ''))
        + '</div>';
    }).join('');

    if (mode === 'ticket_bar' || mode === 'ticket_kitchen') {
      return '<div class="receipt-paper ' + wClass + '">'
        + '<div class="receipt-center">'
        + '<div class="receipt-title">' + (mode === 'ticket_bar' ? 'TIKET BAR' : 'TIKET KITCHEN') + '</div>'
        + '<div style="font-size:20px;font-weight:900;margin:4px 0;">' + escHtml(tx.no_antrean || '-') + '</div>'
        + '</div>'
        + '<hr class="receipt-hr">'
        + '<div class="receipt-row"><span>Kanal</span><strong>' + escHtml(tx.kanal || 'DINE_IN') + '</strong></div>'
        + '<div class="receipt-row"><span>Meja/Nama</span><strong>' + escHtml(tx.meja_nama || '-') + '</strong></div>'
        + '<div class="receipt-row"><span>Struk</span><span>' + escHtml(tx.no_struk || 'OPEN') + '</span></div>'
        + '<div class="receipt-row"><span>Jam</span><span>' + escHtml((tx.waktu_buat || '').slice(11, 16)) + ' WIB</span></div>'
        + '<hr class="receipt-hr">'
        + rowsHtml
        + '<hr class="receipt-hr">'
        + '<div class="receipt-center" style="font-size:10px;">Aruntala Caffe — Order Ticket</div>'
        + '</div>';
    }

    var wm = '';
    if (mode === 'checkbill') wm = '<div class="receipt-watermark">TAGIHAN SEMENTARA — BELUM LUNAS</div>';
    else if (mode === 'copy') wm = '<div class="receipt-watermark">COPY / CETAK ULANG</div>';
    else if (tx.status === 'VOIDED' || tx.status === 'REFUNDED') wm = '<div class="receipt-watermark">' + escHtml(tx.status) + '</div>';

    var payHtml = '';
    if (mode !== 'checkbill') {
      payHtml = '<hr class="receipt-hr">'
        + parseRincian(tx.rincian_bayar).map(function (p) {
          return '<div class="receipt-row"><span>Bayar ' + escHtml(p.metode) + '</span><span>' + fmtRp(p.nominal) + '</span></div>';
        }).join('')
        + (tx.qris_rrn ? '<div class="receipt-row"><span>Ref QRIS/RRN</span><span>' + escHtml(tx.qris_rrn) + '</span></div>' : '')
        + (Number(tx.uang_diterima) > 0 ? '<div class="receipt-row"><span>Tunai Diterima</span><span>' + fmtRp(tx.uang_diterima) + '</span></div>' : '')
        + (Number(tx.kembalian) > 0 ? '<div class="receipt-row bold"><span>Kembalian</span><span>' + fmtRp(tx.kembalian) + '</span></div>' : '');
    }

    var footerLines = String(settings.footer_struk || '').split('\n').map(escHtml).join('<br>');

    return '<div class="receipt-paper ' + wClass + '">'
      + '<div class="receipt-brand-header">'
      + '<img src="assets/icons/logo.svg" alt="Aruntala">'
      + '<div class="receipt-title">' + escHtml(settings.nama_kafe || 'Aruntala Caffe') + '</div>'
      + (settings.header_struk ? '<div class="receipt-center" style="font-size:10.5px;">' + escHtml(settings.header_struk) + '</div>' : '')
      + (settings.alamat ? '<div class="receipt-center" style="font-size:10.5px;">' + escHtml(settings.alamat) + '</div>' : '')
      + (settings.no_wa ? '<div class="receipt-center" style="font-size:10.5px;">WA: ' + escHtml(settings.no_wa) + '</div>' : '')
      + '</div>'
      + wm
      + '<hr class="receipt-hr">'
      + '<div class="receipt-row"><span>No. Struk</span><span>' + escHtml(tx.no_struk || '-') + '</span></div>'
      + '<div class="receipt-row"><span>Antrean</span><strong>' + escHtml(tx.no_antrean || '-') + '</strong></div>'
      + '<div class="receipt-row"><span>Waktu</span><span>' + escHtml((tx.waktu_bayar || tx.waktu_buat || '').slice(0, 16)) + '</span></div>'
      + '<div class="receipt-row"><span>Kanal</span><span>' + escHtml(tx.kanal || 'DINE_IN') + (tx.meja_nama ? ' · ' + escHtml(tx.meja_nama) : '') + '</span></div>'
      + (opts.kasirNama ? '<div class="receipt-row"><span>Kasir</span><span>' + escHtml(opts.kasirNama) + '</span></div>' : '')
      + '<hr class="receipt-hr">'
      + rowsHtml
      + '<hr class="receipt-hr">'
      + '<div class="receipt-row"><span>Subtotal</span><span>' + fmtRp(tx.subtotal) + '</span></div>'
      + (Number(tx.diskon_total) > 0 ? '<div class="receipt-row"><span>Diskon' + (tx.promo_kode ? ' (' + escHtml(tx.promo_kode) + ')' : '') + '</span><span>-' + fmtRp(tx.diskon_total) + '</span></div>' : '')
      + (Number(tx.service_charge) > 0 ? '<div class="receipt-row"><span>Service Charge</span><span>' + fmtRp(tx.service_charge) + '</span></div>' : '')
      + (Number(tx.pajak) > 0 ? '<div class="receipt-row"><span>Pajak PB1</span><span>' + fmtRp(tx.pajak) + '</span></div>' : '')
      + (Number(tx.pembulatan) !== 0 ? '<div class="receipt-row"><span>Pembulatan Tunai</span><span>' + fmtRp(tx.pembulatan) + '</span></div>' : '')
      + '<div class="receipt-row bold" style="font-size:14px;margin-top:4px;"><span>TOTAL</span><span>' + fmtRp(tx.grand_total) + '</span></div>'
      + payHtml
      + '<hr class="receipt-hr">'
      + (settings.pesan_wifi_promo ? '<div class="receipt-center" style="font-weight:700;margin-bottom:4px;">' + escHtml(settings.pesan_wifi_promo) + '</div>' : '')
      + '<div class="receipt-center" style="font-size:10.5px;">' + footerLines + '</div>'
      + '</div>';
  }

  /**
   * Format e-receipt ringkas siap kirim ke WhatsApp pelanggan
   */
  function buildWhatsAppReceipt(tx, items, settings) {
    var lines = [
      '*' + (settings.nama_kafe || 'Aruntala Caffe') + '*',
      settings.alamat || '',
      '------------------------',
      'No. Struk: ' + (tx.no_struk || '-'),
      'Antrean: ' + (tx.no_antrean || '-'),
      'Waktu: ' + (tx.waktu_bayar || tx.waktu_buat || '').slice(0, 16) + ' WIB',
      'Kanal: ' + (tx.kanal || 'DINE_IN') + (tx.meja_nama ? ' (' + tx.meja_nama + ')' : ''),
      '------------------------'
    ];
    (items || []).forEach(function (it) {
      lines.push(it.qty + 'x ' + it.nama_menu_snapshot + ' — ' + fmtRp(it.subtotal_item));
      if (it.modifier_text) lines.push('   _' + it.modifier_text + '_');
    });
    lines.push('------------------------');
    lines.push('Subtotal: ' + fmtRp(tx.subtotal));
    if (Number(tx.diskon_total) > 0) lines.push('Diskon: -' + fmtRp(tx.diskon_total));
    if (Number(tx.service_charge) > 0) lines.push('Service: ' + fmtRp(tx.service_charge));
    if (Number(tx.pajak) > 0) lines.push('Pajak PB1: ' + fmtRp(tx.pajak));
    if (Number(tx.pembulatan) !== 0) lines.push('Pembulatan: ' + fmtRp(tx.pembulatan));
    lines.push('*TOTAL: ' + fmtRp(tx.grand_total) + '*');
    if (tx.rincian_bayar) lines.push('Pembayaran: ' + tx.rincian_bayar);
    if (Number(tx.kembalian) > 0) lines.push('Kembalian: ' + fmtRp(tx.kembalian));
    if (Number(tx.poin_didapat) > 0) lines.push('Poin didapat: +' + tx.poin_didapat + ' poin');
    lines.push('');
    if (settings.pesan_wifi_promo) lines.push(settings.pesan_wifi_promo);
    lines.push(settings.footer_struk || 'Terima kasih!');
    return lines.filter(Boolean).join('\n');
  }

  function bytesToBase64(uint8) {
    var bin = '';
    for (var i = 0; i < uint8.length; i++) bin += String.fromCharCode(uint8[i]);
    return btoa(bin);
  }

  async function sendViaWebUSB(bytes) {
    if (!navigator.usb) throw new Error('Browser tidak mendukung WebUSB (gunakan Chrome Android/Desktop).');
    var dev = await navigator.usb.requestDevice({ filters: [] });
    await dev.open();
    if (dev.configuration === null) await dev.selectConfiguration(1);
    var iface = dev.configuration.interfaces[0];
    await dev.claimInterface(iface.interfaceNumber);
    var ep = iface.alternate.endpoints.find(function (e) { return e.direction === 'out'; });
    if (!ep) throw new Error('Endpoint OUT printer USB tidak ditemukan.');
    await dev.transferOut(ep.endpointNumber, bytes);
    await dev.close();
  }

  async function sendViaWebBluetooth(bytes) {
    if (!navigator.bluetooth) throw new Error('Browser tidak mendukung WebBluetooth.');
    var device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', '49535343-fe7d-4ae5-8fa9-9fafd205e455']
    });
    var server = await device.gatt.connect();
    var services = await server.getPrimaryServices();
    var char = null;
    for (var s = 0; s < services.length; s++) {
      var chars = await services[s].getCharacteristics();
      char = chars.find(function (c) { return c.properties.write || c.properties.writeWithoutResponse; });
      if (char) break;
    }
    if (!char) throw new Error('Characteristic tulis GATT printer Bluetooth tidak ditemukan.');
    var chunkSize = 100;
    for (var i = 0; i < bytes.length; i += chunkSize) {
      await char.writeValue(bytes.slice(i, i + chunkSize));
    }
    device.gatt.disconnect();
  }

  async function sendViaBridge(bytes, cfg) {
    var payload = {
      ip: cfg.printerIp || '192.168.1.100',
      port: Number(cfg.printerPort) || 9100,
      data_base64: bytesToBase64(bytes)
    };
    var res = await fetch(cfg.bridgeUrl || 'http://127.0.0.1:9100/print', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Print bridge mengembalikan HTTP ' + res.status);
  }

  function printHtmlBrowser(html) {
    var printArea = document.getElementById('print-area');
    if (!printArea) return;
    printArea.innerHTML = html;
    window.print();
  }

  async function dispatchPrint(mode, tx, items, settings, cfg, opts) {
    opts = opts || {};
    var width = Number(cfg.paperWidth) || 58;
    var kick = mode === 'customer' && Boolean(cfg.autoKickDrawerCash) && hasCashPayment(tx);
    var pMode = cfg.printerMode || 'browser';

    if (pMode === 'browser' && mode !== 'drawer_only') {
      printHtmlBrowser(buildReceiptHtml(mode, tx, items, settings, { paperWidth: width, kasirNama: opts.kasirNama }));
      return { ok: true, mode: 'browser' };
    }

    var bytes = buildEscPosBytes(mode, tx, items, settings, { paperWidth: width, kasirNama: opts.kasirNama, kickDrawer: kick });

    if (pMode === 'rawbt') {
      var b64 = bytesToBase64(bytes);
      window.location.href = 'rawbt:base64,' + b64;
      return { ok: true, mode: 'rawbt' };
    }
    if (pMode === 'webusb') {
      await sendViaWebUSB(bytes);
      return { ok: true, mode: 'webusb' };
    }
    if (pMode === 'webbluetooth') {
      await sendViaWebBluetooth(bytes);
      return { ok: true, mode: 'webbluetooth' };
    }
    if (pMode === 'bridge') {
      await sendViaBridge(bytes, cfg);
      return { ok: true, mode: 'bridge' };
    }
    return { ok: true, mode: pMode };
  }

  ns.printer = {
    buildEscPosBytes: buildEscPosBytes,
    buildReceiptHtml: buildReceiptHtml,
    buildWhatsAppReceipt: buildWhatsAppReceipt,
    dispatchPrint: dispatchPrint,
    printHtmlBrowser: printHtmlBrowser,
    hasCashPayment: hasCashPayment,
    parseRincian: parseRincian
  };
})(window.Aruntala = window.Aruntala || {});
