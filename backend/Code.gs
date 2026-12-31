/**
 * Aruntala Caffe POS — Google Apps Script Backend API
 * Runtime: V8 | Timezone: Asia/Jakarta (WIB)
 * Deployment: Web App (Execute as: Me, Who has access: Anyone)
 *
 * Fitur utama:
 * - setupDB(): inisialisasi 13 tab inti + 3 tab opsional, format Plain Text,
 *   formula SUMIF stok_sistem, formula Rekap_Harian, dan seed data awal.
 * - Keamanan: Secret Token di PropertiesService + LockService pada setiap tulis.
 * - CORS-safe: frontend mengirim POST Content-Type: text/plain;charset=utf-8.
 * - batchSync(): kirim antrean offline secara batch & idempotent (berbasis tx_id UUID).
 * - Checkout + BOM Resep + substitusi bahan (replaces_bahan_id) + HPP snapshot.
 * - Void/Refund terkontrol dengan verifikasi PIN OWNER/MANAGER & VOID_RETURN.
 * - Blind Close Shift dengan perhitungan estimasi_kas eksklusif di server.
 * - Trigger backup otomatis mingguan ke folder Google Drive.
 */

var TIMEZONE = 'Asia/Jakarta';
var DB_NAME = 'Aruntala_Caffe_POS_DB';
var DEFAULT_PIN_SALT = 'aruntala-caffe-v1';

var TABS = {
  PENGATURAN: 'Pengaturan',
  USERS: 'Users',
  MENU: 'Menu',
  MODIFIER: 'Modifier',
  BAHAN: 'Bahan_Baku',
  RESEP: 'Resep',
  LOG_STOK: 'Log_Stok',
  SHIFT: 'Shift',
  KAS_LACI: 'Kas_Laci',
  TRANSAKSI: 'Transaksi',
  DETAIL_ITEM: 'Detail_Item',
  AUDIT_LOG: 'Audit_Log',
  REKAP_HARIAN: 'Rekap_Harian',
  MEMBER: 'Member',
  PROMO: 'Promo',
  SUPPLIER: 'Supplier'
};

var HEADERS = {
  Pengaturan: ['key', 'value', 'keterangan'],
  Users: ['user_id', 'nama', 'role', 'pin_hash', 'aktif'],
  Menu: ['menu_id', 'sku', 'kategori', 'station', 'nama_tampil', 'harga_normal', 'harga_ojol', 'tersedia', 'aktif', 'foto_url'],
  Modifier: ['modifier_id', 'grup', 'nama_opsi', 'harga_tambah', 'bahan_id', 'takaran_pakai', 'replaces_bahan_id', 'tersedia'],
  Bahan_Baku: ['bahan_id', 'nama_bahan', 'satuan_pakai', 'satuan_beli', 'konversi', 'stok_sistem', 'stok_min', 'harga_satuan_avg', 'aktif'],
  Resep: ['menu_id', 'bahan_id', 'takaran_pakai'],
  Log_Stok: ['log_id', 'waktu', 'bahan_id', 'tipe', 'qty_ubah', 'ref_id', 'harga_beli_satuan', 'catatan', 'user_id'],
  Shift: ['shift_id', 'tanggal', 'user_id', 'jam_buka', 'jam_tutup', 'modal_awal', 'kas_masuk', 'kas_keluar', 'estimasi_kas', 'kas_fisik_input', 'selisih', 'status', 'catatan'],
  Kas_Laci: ['kas_id', 'shift_id', 'waktu', 'tipe', 'kategori', 'nominal', 'keterangan', 'user_id', 'link_foto_nota'],
  Transaksi: [
    'tx_id', 'no_struk', 'no_antrean', 'shift_id', 'waktu_buat', 'waktu_bayar',
    'kanal', 'meja_nama', 'kasir_id', 'status', 'subtotal', 'diskon_total',
    'alasan_diskon', 'pajak', 'pembulatan', 'grand_total', 'total_hpp',
    'rincian_bayar', 'uang_diterima', 'kembalian', 'alasan_void', 'approver_id',
    'synced_at',
    // Kolom operasional tambahan (X..AD) agar kolom A..W tetap sesuai skema inti
    'service_charge', 'qris_rrn', 'member_id', 'promo_kode', 'poin_dipakai', 'poin_didapat', 'refund_tunai'
  ],
  Detail_Item: [
    'detail_id', 'tx_id', 'menu_id', 'nama_menu_snapshot', 'qty', 'harga_satuan',
    'modifier_text', 'harga_modifier', 'diskon_item', 'subtotal_item', 'hpp_item',
    'catatan_barista', 'status_kds'
  ],
  Audit_Log: ['log_id', 'waktu', 'pelaku_id', 'approver_id', 'aksi', 'referensi', 'nilai_lama', 'nilai_baru', 'alasan'],
  Member: ['member_id', 'nama', 'no_wa', 'tgl_lahir', 'total_poin', 'total_kunjungan'],
  Promo: ['promo_id', 'kode', 'nama_promo', 'tipe', 'nilai', 'min_belanja', 'jam_mulai', 'jam_selesai', 'aktif'],
  Supplier: ['supplier_id', 'nama_supplier', 'kontak', 'no_wa', 'catatan', 'aktif']
};

/**
 * Helper: format waktu WIB (Asia/Jakarta) konsisten YYYY-MM-DD HH:mm:ss
 */
function nowWIB() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
}

function todayWIB() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
}

function toPlainText(val) {
  if (val === null || val === undefined) return '';
  return "'" + String(val);
}

function stripQuote(val) {
  var s = val === null || val === undefined ? '' : String(val);
  return s.charAt(0) === "'" ? s.substring(1) : s;
}

function toInt(val) {
  var n = Math.round(Number(val) || 0);
  return isNaN(n) ? 0 : n;
}

function toFloat(val) {
  var n = Number(val);
  return isNaN(n) ? 0 : n;
}

function toBool(val) {
  if (typeof val === 'boolean') return val;
  var s = String(val || '').trim().toUpperCase();
  return s === 'TRUE' || s === '1' || s === 'YES' || s === 'YA';
}

function generateId(prefix) {
  var rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  var ts = Utilities.formatDate(new Date(), TIMEZONE, 'yyMMddHHmmss');
  return prefix + '-' + ts + '-' + rand;
}

/**
 * Helper: SHA-256 + salt -> lowercase hex
 */
function hashPin(pin, salt) {
  var usedSalt = salt || getSettingValue('pin_salt') || DEFAULT_PIN_SALT;
  var raw = usedSalt + ':' + String(pin || '').trim();
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  var out = [];
  for (var i = 0; i < digest.length; i++) {
    var b = digest[i] < 0 ? digest[i] + 256 : digest[i];
    var hex = b.toString(16);
    out.push(hex.length === 1 ? '0' + hex : hex);
  }
  return out.join('');
}

/**
 * Ambil Spreadsheet database utama
 */
function getSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var ssId = props.getProperty('SPREADSHEET_ID');
  if (ssId) {
    try {
      return SpreadsheetApp.openById(ssId);
    } catch (err) {
      Logger.log('Gagal membuka SPREADSHEET_ID tersimpan: ' + err.message);
    }
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty('SPREADSHEET_ID', active.getId());
    return active;
  }
  var created = SpreadsheetApp.create(DB_NAME);
  created.setSpreadsheetTimeZone(TIMEZONE);
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function getOrCreateSheet(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  return sh;
}

/**
 * Ambil atau buat API Secret Token di PropertiesService
 */
function getApiToken() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('API_SECRET_TOKEN');
  if (!token) {
    token = 'ARTL-' + Utilities.getUuid().replace(/-/g, '').substring(0, 24).toUpperCase();
    props.setProperty('API_SECRET_TOKEN', token);
  }
  return token;
}

function regenerateApiToken() {
  var props = PropertiesService.getScriptProperties();
  var token = 'ARTL-' + Utilities.getUuid().replace(/-/g, '').substring(0, 24).toUpperCase();
  props.setProperty('API_SECRET_TOKEN', token);
  Logger.log('Token API baru (simpan di Pengaturan POS tablet): ' + token);
  return token;
}

function verifyToken(token) {
  var expected = getApiToken();
  return Boolean(token) && String(token).trim() === expected;
}

/**
 * Konversi isi sheet menjadi array objek
 */
function sheetToObjects(sh) {
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var isEmpty = row.every(function (cell) { return cell === '' || cell === null; });
    if (isEmpty) continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var val = row[c];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
      }
      obj[headers[c]] = val;
    }
    obj._rowIndex = r + 1;
    rows.push(obj);
  }
  return rows;
}

function getSettingValue(key) {
  var ss = getSpreadsheet();
  var sh = ss.getSheetByName(TABS.PENGATURAN);
  if (!sh) return '';
  var rows = sheetToObjects(sh);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].key) === key) {
      return String(rows[i].value);
    }
  }
  return '';
}

function appendAuditRow(ss, pelakuId, approverId, aksi, referensi, nilaiLama, nilaiBaru, alasan) {
  var sh = getOrCreateSheet(ss, TABS.AUDIT_LOG);
  var logId = generateId('AUD');
  sh.appendRow([
    toPlainText(logId),
    toPlainText(nowWIB()),
    toPlainText(pelakuId || ''),
    toPlainText(approverId || ''),
    toPlainText(aksi || ''),
    toPlainText(referensi || ''),
    toPlainText(typeof nilaiLama === 'object' ? JSON.stringify(nilaiLama) : String(nilaiLama || '')),
    toPlainText(typeof nilaiBaru === 'object' ? JSON.stringify(nilaiBaru) : String(nilaiBaru || '')),
    toPlainText(alasan || '')
  ]);
  return logId;
}

function findUserById(ss, userId) {
  var users = sheetToObjects(getOrCreateSheet(ss, TABS.USERS));
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].user_id) === String(userId)) {
      return users[i];
    }
  }
  return null;
}

function verifyApproverPin(ss, approverPin, approverId, requiredRoles) {
  var roles = requiredRoles || ['OWNER', 'MANAGER'];
  var users = sheetToObjects(getOrCreateSheet(ss, TABS.USERS));
  var salt = getSettingValue('pin_salt') || DEFAULT_PIN_SALT;
  var targetHash = hashPin(approverPin, salt);
  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    if (!toBool(u.aktif)) continue;
    var role = String(u.role || '').toUpperCase();
    if (roles.indexOf(role) === -1) continue;
    if (approverId && String(u.user_id) !== String(approverId)) continue;
    if (stripQuote(u.pin_hash).toLowerCase() === targetHash.toLowerCase()) {
      return u;
    }
  }
  return null;
}

/**
 * =========================================================================
 * 1. INISIALISASI DATABASE OTOMATIS (setupDB)
 * =========================================================================
 */
function setupDB() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet();
    ss.setSpreadsheetTimeZone(TIMEZONE);

    // Buat semua tab & header
    var headerKeys = Object.keys(HEADERS);
    for (var i = 0; i < headerKeys.length; i++) {
      var tabName = headerKeys[i];
      var sh = getOrCreateSheet(ss, tabName);
      if (sh.getLastRow() === 0) {
        sh.getRange(1, 1, 1, HEADERS[tabName].length).setValues([HEADERS[tabName]]);
      } else {
        // Pastikan header selalu lengkap tanpa menghapus data lama
        var existingCols = sh.getLastColumn();
        if (existingCols < HEADERS[tabName].length) {
          sh.getRange(1, 1, 1, HEADERS[tabName].length).setValues([HEADERS[tabName]]);
        }
      }
      formatHeaderRow(sh, HEADERS[tabName].length);
      sh.setFrozenRows(1);
    }

    // Format kolom Plain Text wajib (no_wa, sku, no_antrean, pin_hash, waktu, ID)
    applyPlainTextColumns(ss);

    // Seed data awal hanya bila tab masih kosong
    seedPengaturan(ss);
    seedUsers(ss);
    seedBahanBaku(ss);
    seedMenu(ss);
    seedModifier(ss);
    seedResep(ss);
    seedInitialStockLog(ss);
    seedOptionalTabs(ss);

    // Inisialisasi formula tab Rekap_Harian
    buildRekapHarianSheet(ss);

    // Hapus Sheet1 bawaan bila masih kosong dan tab inti sudah ada
    var defaultSheet = ss.getSheetByName('Sheet1');
    if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
      ss.deleteSheet(defaultSheet);
    }

    // Proteksi peringatan pada Audit_Log & baris header
    applyBasicProtections(ss);

    // Pastikan API Secret Token tersedia
    var token = getApiToken();
    Logger.log('=== SETUP SELESAI: Aruntala Caffe POS DB ===');
    Logger.log('Spreadsheet ID: ' + ss.getId());
    Logger.log('Spreadsheet URL: ' + ss.getUrl());
    Logger.log('API_SECRET_TOKEN (salin ke tablet Pengaturan): ' + token);
    Logger.log('Timezone: ' + ss.getSpreadsheetTimeZone());
    return {
      ok: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      token: token,
      timezone: ss.getSpreadsheetTimeZone()
    };
  } finally {
    lock.releaseLock();
  }
}

function formatHeaderRow(sh, numCols) {
  var rng = sh.getRange(1, 1, 1, numCols);
  rng.setBackground('#2C1B18');
  rng.setFontColor('#FFFFFF');
  rng.setFontWeight('bold');
  rng.setVerticalAlignment('middle');
  sh.setRowHeight(1, 30);
}

function applyPlainTextColumns(ss) {
  var map = {
    Pengaturan: ['A:B'],
    Users: ['A:A', 'D:D'],
    Menu: ['A:B'],
    Modifier: ['A:A', 'E:E', 'G:G'],
    Bahan_Baku: ['A:A'],
    Resep: ['A:B'],
    Log_Stok: ['A:C', 'F:F', 'I:I'],
    Shift: ['A:E'],
    Kas_Laci: ['A:C', 'H:H'],
    Transaksi: ['A:F', 'H:I', 'M:M', 'R:R', 'U:W', 'Y:AA'],
    Detail_Item: ['A:C', 'G:G', 'L:M'],
    Audit_Log: ['A:F'],
    Member: ['A:A', 'C:D'],
    Promo: ['A:B', 'G:H'],
    Supplier: ['A:A', 'D:D']
  };
  Object.keys(map).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) return;
    map[name].forEach(function (colRange) {
      sh.getRange(colRange).setNumberFormat('@');
    });
  });

  // Format angka integer & desimal
  var bahanSh = ss.getSheetByName(TABS.BAHAN);
  if (bahanSh) {
    bahanSh.getRange('E2:G').setNumberFormat('#,##0.##');
    bahanSh.getRange('H2:H').setNumberFormat('#,##0.00');
  }
}

function applyBasicProtections(ss) {
  try {
    var auditSh = ss.getSheetByName(TABS.AUDIT_LOG);
    if (auditSh && auditSh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length === 0) {
      var p = auditSh.protect().setDescription('Audit_Log append-only — jangan edit/hapus manual');
      p.setWarningOnly(true);
    }
    var rekapSh = ss.getSheetByName(TABS.REKAP_HARIAN);
    if (rekapSh && rekapSh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length === 0) {
      var pr = rekapSh.protect().setDescription('Rekap_Harian berisi rumus otomatis — ubah hanya sel B2 dan D2');
      pr.setWarningOnly(true);
    }
  } catch (err) {
    Logger.log('Info proteksi: ' + err.message);
  }
}

function seedPengaturan(ss) {
  var sh = ss.getSheetByName(TABS.PENGATURAN);
  if (sh.getLastRow() >= 2) return;
  var rows = [
    ['nama_kafe', 'Aruntala Caffe', 'Nama resmi kafe pada struk & e-receipt'],
    ['alamat', 'Jl. Senja Aruntala No. 18, Bandung', 'Alamat kafe untuk header struk'],
    ['no_wa', toPlainText('081234567890'), 'Nomor WhatsApp resmi kafe (Plain Text)'],
    ['pesan_wifi_promo', 'Wi-Fi: AruntalaGuest | Pass: kopisenja2026', 'Info Wi-Fi / promo bawah struk'],
    ['tax_percent', '0', 'Persentase pajak PB1 (default 0)'],
    ['tax_inclusive', 'FALSE', 'TRUE jika harga menu sudah termasuk pajak'],
    ['service_charge_percent', '0', 'Persentase service charge opsional'],
    ['pembulatan_tunai', '100', 'Kelipatan pembulatan khusus pembayaran tunai (100 atau 500)'],
    ['prefix_antrean', 'A', 'Prefix nomor antrean harian'],
    ['kode_perangkat', 'T1', 'Kode unik perangkat kasir untuk nomor struk'],
    ['header_struk', 'Aruntala Caffe — Specialty Coffee & Pastry', 'Teks tambahan header struk'],
    ['footer_struk', 'Terima kasih telah berkunjung!\nFollow IG @aruntalacaffe', 'Pesan penutup struk'],
    ['pin_salt', DEFAULT_PIN_SALT, 'Salt SHA-256 untuk hash PIN pengguna (jangan ubah setelah operasional)'],
    ['qris_merchant_name', 'ARUNTALA CAFFE', 'Nama merchant QRIS statis untuk verifikasi kasir'],
    ['stamp_target', '10', 'Target kunjungan/beli untuk bonus stamp gratis'],
    ['poin_per_nominal', '10000', 'Nominal belanja untuk mendapatkan 1 poin member'],
    ['nilai_tukar_poin', '1000', 'Nilai potongan Rupiah per 1 poin member'],
    ['auto_backup_folder', 'Aruntala_Caffe_POS_Backup', 'Nama folder Google Drive backup mingguan'],
    ['show_demo_pin_hint', 'TRUE', 'Tampilkan petunjuk PIN demo di halaman login (set FALSE saat go-live)']
  ];
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
}

function seedUsers(ss) {
  var sh = ss.getSheetByName(TABS.USERS);
  if (sh.getLastRow() >= 2) return;
  var salt = getSettingValue('pin_salt') || DEFAULT_PIN_SALT;
  // PIN default (wajib diganti saat operasional):
  // OWNER: 991122 | MANAGER: 445566 | CASHIER: 112233 | BARISTA: 778899
  var rows = [
    [toPlainText('USR-OWNER'), 'Ardian (Owner)', 'OWNER', toPlainText(hashPin('991122', salt)), true],
    [toPlainText('USR-MGR'), 'Siti Rahma (Manager)', 'MANAGER', toPlainText(hashPin('445566', salt)), true],
    [toPlainText('USR-CSH'), 'Budi Santoso (Kasir)', 'CASHIER', toPlainText(hashPin('112233', salt)), true],
    [toPlainText('USR-BAR'), 'Dina Putri (Barista)', 'BARISTA', toPlainText(hashPin('778899', salt)), true]
  ];
  sh.getRange(2, 1, rows.length, 5).setValues(rows);
}

function seedBahanBaku(ss) {
  var sh = ss.getSheetByName(TABS.BAHAN);
  if (sh.getLastRow() >= 2) return;
  var items = [
    ['BHN-KOPI', 'Biji Kopi House Blend', 'g', 'kg', 1000, 500, 220.00, true],
    ['BHN-BEANS-SO', 'Biji Kopi Single Origin', 'g', 'bag 200g', 200, 200, 600.00, true],
    ['BHN-SUSU', 'Fresh Milk UHT', 'ml', 'karton 12L', 12000, 3000, 22.50, true],
    ['BHN-OAT', 'Oat Milk Barista', 'ml', 'karton 6L', 6000, 2000, 48.00, true],
    ['BHN-SOY', 'Soy Milk Barista', 'ml', 'karton 6L', 6000, 1500, 32.00, true],
    ['BHN-AREN', 'Sirup Gula Aren', 'ml', 'jerigen 5L', 5000, 1000, 38.00, true],
    ['BHN-MTC', 'Bubuk Matcha Ceremonial', 'g', 'pack 500g', 500, 120, 450.00, true],
    ['BHN-CHC', 'Bubuk Cokelat Signature', 'g', 'pack 1kg', 1000, 200, 160.00, true],
    ['BHN-TEA', 'Teh Hitam Premium', 'g', 'pack 500g', 500, 100, 140.00, true],
    ['BHN-LYC', 'Sirup Leci & Buah', 'ml', 'botol 750ml', 750, 250, 95.00, true],
    ['BHN-WHIP', 'Whipped Cream', 'g', 'botol 500g', 500, 100, 110.00, true],
    ['BHN-CUP-R', 'Cup Iced Regular 12oz', 'pcs', 'pack 50', 50, 40, 850.00, true],
    ['BHN-CUP-L', 'Cup Iced Large 16oz', 'pcs', 'pack 50', 50, 40, 1050.00, true],
    ['BHN-CUP-H', 'Paper Cup Hot 8oz', 'pcs', 'pack 50', 50, 30, 1100.00, true],
    ['BHN-LID', 'Lid & Sedotan Set', 'pcs', 'pack 100', 100, 60, 450.00, true],
    ['BHN-ES', 'Es Batu Kristal', 'g', 'sak 5kg', 5000, 2000, 3.00, true],
    ['BHN-CRS', 'Butter Croissant Bake-off', 'pcs', 'box 20', 20, 8, 9500.00, true],
    ['BHN-PSG', 'Pisang & Topping Keju', 'pcs', 'pack 10', 10, 6, 6500.00, true],
    ['BHN-KTG', 'Kentang & Truffle Oil', 'g', 'pack 2kg', 2000, 600, 55.00, true],
    ['BHN-TRM', 'Tiramisu Cake Slice', 'pcs', 'loyang 12', 12, 4, 14000.00, true]
  ];
  var rows = items.map(function (it, idx) {
    var rowNum = idx + 2;
    return [
      toPlainText(it[0]), it[1], it[2], it[3], it[4],
      '=SUMIF(Log_Stok!$C$2:$C,A' + rowNum + ',Log_Stok!$E$2:$E)',
      it[5], it[6], it[7]
    ];
  });
  sh.getRange(2, 1, rows.length, 9).setValues(rows);
}

function seedMenu(ss) {
  var sh = ss.getSheetByName(TABS.MENU);
  if (sh.getLastRow() >= 2) return;
  var rows = [
    [toPlainText('MNU-01'), toPlainText('SKU-KPS-IR'), 'Kopi', 'BAR', 'Kopsu Aruntala - Iced Regular', 22000, 27000, true, true, 'assets/img/kopsu.jpg'],
    [toPlainText('MNU-02'), toPlainText('SKU-KPS-IL'), 'Kopi', 'BAR', 'Kopsu Aruntala - Iced Large', 27000, 33000, true, true, 'assets/img/kopsu.jpg'],
    [toPlainText('MNU-03'), toPlainText('SKU-LAT-HR'), 'Kopi', 'BAR', 'Caffe Latte - Hot Regular', 28000, 34000, true, true, 'assets/img/latte.svg'],
    [toPlainText('MNU-04'), toPlainText('SKU-AMR-IR'), 'Kopi', 'BAR', 'Americano - Iced Regular', 20000, 25000, true, true, 'assets/img/americano.jpg'],
    [toPlainText('MNU-05'), toPlainText('SKU-V60-H'), 'Kopi', 'BAR', 'V60 Manual Brew - Hot', 30000, 36000, true, true, 'assets/img/v60.jpg'],
    [toPlainText('MNU-06'), toPlainText('SKU-MTC-IR'), 'Non-Kopi', 'BAR', 'Matcha Latte - Iced Regular', 30000, 36000, true, true, 'assets/img/matcha.jpg'],
    [toPlainText('MNU-07'), toPlainText('SKU-CHC-IR'), 'Non-Kopi', 'BAR', 'Chocolate Signature - Iced', 28000, 34000, true, true, 'assets/img/chocolate.jpg'],
    [toPlainText('MNU-08'), toPlainText('SKU-LCT-IL'), 'Non-Kopi', 'BAR', 'Lychee Tea - Iced Large', 22000, 27000, true, true, 'assets/img/lychee-tea.jpg'],
    [toPlainText('MNU-09'), toPlainText('SKU-CRS-01'), 'Makanan Ringan', 'KITCHEN', 'Butter Croissant', 24000, 30000, true, true, 'assets/img/croissant.jpg'],
    [toPlainText('MNU-10'), toPlainText('SKU-PSG-01'), 'Makanan Ringan', 'KITCHEN', 'Pisang Goreng Keju', 20000, 25000, true, true, 'assets/img/pisang-keju.svg'],
    [toPlainText('MNU-11'), toPlainText('SKU-KTG-01'), 'Makanan Ringan', 'KITCHEN', 'Kentang Goreng Truffle', 25000, 31000, true, true, 'assets/img/fries.svg'],
    [toPlainText('MNU-12'), toPlainText('SKU-TRM-01'), 'Dessert', 'KITCHEN', 'Tiramisu Cake', 32000, 39000, true, true, 'assets/img/tiramisu.svg']
  ];
  sh.getRange(2, 1, rows.length, 10).setValues(rows);
}

function seedModifier(ss) {
  var sh = ss.getSheetByName(TABS.MODIFIER);
  if (sh.getLastRow() >= 2) return;
  var rows = [
    [toPlainText('MOD-GULA-N'), 'Level Gula', 'Normal Sugar', 0, '', 0, '', true],
    [toPlainText('MOD-GULA-L'), 'Level Gula', 'Less Sugar', 0, '', 0, '', true],
    [toPlainText('MOD-GULA-0'), 'Level Gula', 'No Sugar', 0, '', 0, '', true],
    [toPlainText('MOD-ES-N'), 'Level Es', 'Normal Ice', 0, '', 0, '', true],
    [toPlainText('MOD-ES-L'), 'Level Es', 'Less Ice', 0, '', 0, '', true],
    [toPlainText('MOD-ES-0'), 'Level Es', 'No Ice', 0, '', 0, '', true],
    [toPlainText('MOD-SUSU-F'), 'Jenis Susu', 'Fresh Milk', 0, '', 0, '', true],
    [toPlainText('MOD-SUSU-O'), 'Jenis Susu', 'Oat Milk', 8000, toPlainText('BHN-OAT'), 150, toPlainText('BHN-SUSU'), true],
    [toPlainText('MOD-SUSU-S'), 'Jenis Susu', 'Soy Milk', 6000, toPlainText('BHN-SOY'), 150, toPlainText('BHN-SUSU'), true],
    [toPlainText('MOD-ADD-SHOT'), 'Add-On', 'Extra Shot Espresso', 7000, toPlainText('BHN-KOPI'), 18, '', true],
    [toPlainText('MOD-ADD-AREN'), 'Add-On', 'Extra Sirup Aren', 4000, toPlainText('BHN-AREN'), 20, '', true],
    [toPlainText('MOD-ADD-WHIP'), 'Add-On', 'Whipped Cream', 5000, toPlainText('BHN-WHIP'), 30, '', true]
  ];
  sh.getRange(2, 1, rows.length, 8).setValues(rows);
}

function seedResep(ss) {
  var sh = ss.getSheetByName(TABS.RESEP);
  if (sh.getLastRow() >= 2) return;
  var rows = [
    // MNU-01 Kopsu Iced Regular
    ['MNU-01', 'BHN-KOPI', 18], ['MNU-01', 'BHN-SUSU', 150], ['MNU-01', 'BHN-AREN', 25],
    ['MNU-01', 'BHN-CUP-R', 1], ['MNU-01', 'BHN-LID', 1], ['MNU-01', 'BHN-ES', 150],
    // MNU-02 Kopsu Iced Large
    ['MNU-02', 'BHN-KOPI', 22], ['MNU-02', 'BHN-SUSU', 200], ['MNU-02', 'BHN-AREN', 35],
    ['MNU-02', 'BHN-CUP-L', 1], ['MNU-02', 'BHN-LID', 1], ['MNU-02', 'BHN-ES', 180],
    // MNU-03 Caffe Latte Hot Regular
    ['MNU-03', 'BHN-KOPI', 18], ['MNU-03', 'BHN-SUSU', 180], ['MNU-03', 'BHN-CUP-H', 1],
    // MNU-04 Americano Iced Regular
    ['MNU-04', 'BHN-KOPI', 18], ['MNU-04', 'BHN-CUP-R', 1], ['MNU-04', 'BHN-LID', 1], ['MNU-04', 'BHN-ES', 160],
    // MNU-05 V60 Manual Brew Hot
    ['MNU-05', 'BHN-BEANS-SO', 15], ['MNU-05', 'BHN-CUP-H', 1],
    // MNU-06 Matcha Latte Iced Regular
    ['MNU-06', 'BHN-MTC', 8], ['MNU-06', 'BHN-SUSU', 150], ['MNU-06', 'BHN-AREN', 15],
    ['MNU-06', 'BHN-CUP-R', 1], ['MNU-06', 'BHN-LID', 1], ['MNU-06', 'BHN-ES', 150],
    // MNU-07 Chocolate Signature Iced
    ['MNU-07', 'BHN-CHC', 25], ['MNU-07', 'BHN-SUSU', 150], ['MNU-07', 'BHN-AREN', 10],
    ['MNU-07', 'BHN-CUP-R', 1], ['MNU-07', 'BHN-LID', 1], ['MNU-07', 'BHN-ES', 150],
    // MNU-08 Lychee Tea Iced Large
    ['MNU-08', 'BHN-TEA', 6], ['MNU-08', 'BHN-LYC', 35], ['MNU-08', 'BHN-CUP-L', 1],
    ['MNU-08', 'BHN-LID', 1], ['MNU-08', 'BHN-ES', 180],
    // Makanan & Dessert
    ['MNU-09', 'BHN-CRS', 1],
    ['MNU-10', 'BHN-PSG', 1],
    ['MNU-11', 'BHN-KTG', 180],
    ['MNU-12', 'BHN-TRM', 1]
  ].map(function (r) {
    return [toPlainText(r[0]), toPlainText(r[1]), r[2]];
  });
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
}

function seedInitialStockLog(ss) {
  var sh = ss.getSheetByName(TABS.LOG_STOK);
  if (sh.getLastRow() >= 2) return;
  var ts = nowWIB();
  // Catatan: Oat Milk & Tiramisu sengaja di bawah/dekat stok_min agar peringatan stok tampil
  var initial = [
    ['BHN-KOPI', 3000, 220],
    ['BHN-BEANS-SO', 600, 600],
    ['BHN-SUSU', 12000, 22.5],
    ['BHN-OAT', 1800, 48],
    ['BHN-SOY', 3000, 32],
    ['BHN-AREN', 5000, 38],
    ['BHN-MTC', 500, 450],
    ['BHN-CHC', 1000, 160],
    ['BHN-TEA', 500, 140],
    ['BHN-LYC', 750, 95],
    ['BHN-WHIP', 500, 110],
    ['BHN-CUP-R', 150, 850],
    ['BHN-CUP-L', 150, 1050],
    ['BHN-CUP-H', 100, 1100],
    ['BHN-LID', 300, 450],
    ['BHN-ES', 10000, 3],
    ['BHN-CRS', 24, 9500],
    ['BHN-PSG', 16, 6500],
    ['BHN-KTG', 2000, 55],
    ['BHN-TRM', 4, 14000]
  ];
  var rows = initial.map(function (it, i) {
    var idx = String(i + 1).padStart ? String(i + 1).padStart(3, '0') : ('000' + (i + 1)).slice(-3);
    return [
      toPlainText('LOG-INIT-' + idx),
      toPlainText(ts),
      toPlainText(it[0]),
      'PURCHASE',
      it[1],
      toPlainText('STOK-AWAL'),
      it[2],
      'Stok awal pembukaan database Aruntala Caffe',
      toPlainText('USR-OWNER')
    ];
  });
  sh.getRange(2, 1, rows.length, 9).setValues(rows);
}

function seedOptionalTabs(ss) {
  var memSh = ss.getSheetByName(TABS.MEMBER);
  if (memSh.getLastRow() < 2) {
    memSh.getRange(2, 1, 3, 6).setValues([
      [toPlainText('MBR-001'), 'Nadia Kusuma', toPlainText('081298765432'), toPlainText('1996-05-14'), 12, 8],
      [toPlainText('MBR-002'), 'Raka Pratama', toPlainText('085611223344'), toPlainText('1994-11-02'), 5, 4],
      [toPlainText('MBR-003'), 'Alya Maharani', toPlainText('082133445566'), toPlainText('1999-08-21'), 20, 10]
    ]);
  }
  var prmSh = ss.getSheetByName(TABS.PROMO);
  if (prmSh.getLastRow() < 2) {
    prmSh.getRange(2, 1, 3, 9).setValues([
      [toPlainText('PRM-01'), toPlainText('HAPPY15'), 'Happy Hour Sore 15%', 'PERCENT', 15, 40000, toPlainText('14:00'), toPlainText('17:00'), true],
      [toPlainText('PRM-02'), toPlainText('ARUNTALA10K'), 'Potongan Rp10.000 Min 60rb', 'NOMINAL', 10000, 60000, toPlainText('00:00'), toPlainText('23:59'), true],
      [toPlainText('PRM-03'), toPlainText('NGOPIPAGI'), 'Diskon Kopi Pagi 10%', 'PERCENT', 10, 25000, toPlainText('07:00'), toPlainText('10:30'), true]
    ]);
  }
  var supSh = ss.getSheetByName(TABS.SUPPLIER);
  if (supSh.getLastRow() < 2) {
    supSh.getRange(2, 1, 3, 6).setValues([
      [toPlainText('SUP-01'), 'Roastery Nusantara', 'Pak Hendra', toPlainText('081223344556'), 'Biji kopi house blend & single origin', true],
      [toPlainText('SUP-02'), 'Dairy & Oat Distribusi', 'Ibu Lina', toPlainText('081355667788'), 'Fresh Milk, Oat Milk, Soy Milk', true],
      [toPlainText('SUP-03'), 'KemasKopi Indonesia', 'Andi', toPlainText('085788990011'), 'Cup, lid, sedotan, paper bag', true]
    ]);
  }
}

/**
 * Bangun formula lengkap tab Rekap_Harian
 */
function buildRekapHarianSheet(ss) {
  var sh = getOrCreateSheet(ss, TABS.REKAP_HARIAN);
  sh.clear();

  // Header judul
  sh.getRange('A1:K1').merge().setValue('REKAP HARIAN & ANALITIK — ARUNTALA CAFFE POS')
    .setBackground('#7B2E3E').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(13)
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(1, 34);

  // Filter tanggal
  sh.getRange('A2').setValue('Tanggal Mulai').setFontWeight('bold');
  sh.getRange('B2').setFormula('=TODAY()').setNumberFormat('yyyy-mm-dd').setBackground('#FFF8E7');
  sh.getRange('C2').setValue('Tanggal Akhir').setFontWeight('bold');
  sh.getRange('D2').setFormula('=TODAY()').setNumberFormat('yyyy-mm-dd').setBackground('#FFF8E7');
  sh.getRange('E2').setValue('Batas WIB:').setFontColor('#666666');
  sh.getRange('F2').setFormula('=TEXT(B2,"yyyy-mm-dd")&" 00:00:00"').setFontColor('#666666');
  sh.getRange('G2').setFormula('=TEXT(D2,"yyyy-mm-dd")&" 23:59:59"').setFontColor('#666666');

  // Section 1: Ringkasan Keuangan
  sh.getRange('A4:B4').setValues([['RINGKASAN KEUANGAN', 'NILAI (Rp / %)']])
    .setBackground('#2C1B18').setFontColor('#FFFFFF').setFontWeight('bold');
  var kpiRows = [
    ['Omzet Kotor (Subtotal PAID)', '=SUMIFS(Transaksi!$K$2:$K,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Total Diskon', '=SUMIFS(Transaksi!$L$2:$L,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Total Pajak (PB1)', '=SUMIFS(Transaksi!$N$2:$N,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Service Charge', '=SUMIFS(Transaksi!$X$2:$X,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Pembulatan Tunai', '=SUMIFS(Transaksi!$O$2:$O,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Omzet Bersih (Grand Total)', '=SUMIFS(Transaksi!$P$2:$P,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Total HPP (COGS)', '=SUMIFS(Transaksi!$Q$2:$Q,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Estimasi Laba Kotor', '=B10-B7-B8-B11'],
    ['Margin Laba Kotor (%)', '=IFERROR(B12/(B5-B6),0)'],
    ['Jumlah Struk PAID', '=COUNTIFS(Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'],
    ['Average Order Value (AOV)', '=IFERROR(B10/B14,0)'],
    ['Struk VOID / REFUND', '=COUNTIFS(Transaksi!$J$2:$J,"VOIDED",Transaksi!$E$2:$E,">="&$F$2,Transaksi!$E$2:$E,"<="&$G$2)+COUNTIFS(Transaksi!$J$2:$J,"REFUNDED",Transaksi!$E$2:$E,">="&$F$2,Transaksi!$E$2:$E,"<="&$G$2)']
  ];
  sh.getRange(5, 1, kpiRows.length, 2).setValues(kpiRows);
  sh.getRange('B5:B12').setNumberFormat('"Rp "#,##0');
  sh.getRange('B13').setNumberFormat('0.0%');
  sh.getRange('B14').setNumberFormat('#,##0');
  sh.getRange('B15').setNumberFormat('"Rp "#,##0');
  sh.getRange('B16').setNumberFormat('#,##0');
  sh.getRange('A10:B10').setFontWeight('bold').setBackground('#F7ECEF');
  sh.getRange('A12:B12').setFontWeight('bold').setBackground('#E8F5E9');

  // Section 2: Kanal Penjualan
  sh.getRange('A19:C19').setValues([['KANAL', 'STRUK', 'OMZET (Rp)']])
    .setBackground('#2C1B18').setFontColor('#FFFFFF').setFontWeight('bold');
  var kanals = ['DINE_IN', 'TAKEAWAY', 'DELIVERY'];
  for (var k = 0; k < kanals.length; k++) {
    var r = 20 + k;
    sh.getRange(r, 1, 1, 3).setValues([[
      kanals[k],
      '=COUNTIFS(Transaksi!$J$2:$J,"PAID",Transaksi!$G$2:$G,A' + r + ',Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)',
      '=SUMIFS(Transaksi!$P$2:$P,Transaksi!$J$2:$J,"PAID",Transaksi!$G$2:$G,A' + r + ',Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)'
    ]]);
  }
  sh.getRange('B20:B22').setNumberFormat('#,##0');
  sh.getRange('C20:C22').setNumberFormat('"Rp "#,##0');

  // Section 3: Metode Bayar (mendukung split payment CASH:20000|QRIS:35000)
  sh.getRange('A25:B25').setValues([['METODE BAYAR', 'NOMINAL (Rp)']])
    .setBackground('#2C1B18').setFontColor('#FFFFFF').setFontWeight('bold');
  var methods = ['CASH', 'QRIS', 'DEBIT', 'TRANSFER', 'EWALLET'];
  for (var m = 0; m < methods.length; m++) {
    var mr = 26 + m;
    sh.getRange(mr, 1, 1, 2).setValues([[
      methods[m],
      '=IFERROR(SUMPRODUCT((Transaksi!$J$2:$J="PAID")*(Transaksi!$F$2:$F>=$F$2)*(Transaksi!$F$2:$F<=$G$2)*IFERROR(VALUE(REGEXEXTRACT(Transaksi!$R$2:$R,A' + mr + '&":(\\d+)")),0)),0)'
    ]]);
  }
  sh.getRange('B26:B30').setNumberFormat('"Rp "#,##0');

  // Section 4: Jam Ramai (Peak Hour 07-22)
  sh.getRange('E4:G4').setValues([['JAM', 'STRUK', 'OMZET (Rp)']])
    .setBackground('#2C1B18').setFontColor('#FFFFFF').setFontWeight('bold');
  for (var h = 7; h <= 22; h++) {
    var hr = 5 + (h - 7);
    var hh = h < 10 ? '0' + h : String(h);
    sh.getRange(hr, 5, 1, 3).setValues([[
      toPlainText(hh),
      '=IFERROR(SUMPRODUCT((Transaksi!$J$2:$J="PAID")*(Transaksi!$F$2:$F>=$F$2)*(Transaksi!$F$2:$F<=$G$2)*(MID(Transaksi!$F$2:$F,12,2)=E' + hr + ')),0)',
      '=IFERROR(SUMPRODUCT((Transaksi!$J$2:$J="PAID")*(Transaksi!$F$2:$F>=$F$2)*(Transaksi!$F$2:$F<=$G$2)*(MID(Transaksi!$F$2:$F,12,2)=E' + hr + ')*Transaksi!$P$2:$P),0)'
    ]]);
  }
  sh.getRange('F5:F20').setNumberFormat('#,##0');
  sh.getRange('G5:G20').setNumberFormat('"Rp "#,##0');

  // Section 5: Top 10 Menu Terlaris
  sh.getRange('I4:K4').merge().setValue('TOP 10 MENU TERLARIS')
    .setBackground('#2C1B18').setFontColor('#FFFFFF').setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange('I5').setFormula(
    '=IFERROR(QUERY(FILTER({Detail_Item!$D$2:$D,Detail_Item!$E$2:$E,Detail_Item!$J$2:$J},COUNTIFS(Transaksi!$A$2:$A,Detail_Item!$B$2:$B,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)>0),"SELECT Col1, SUM(Col2), SUM(Col3) WHERE Col1 <> \'\' GROUP BY Col1 ORDER BY SUM(Col2) DESC LIMIT 10 LABEL Col1 \'Menu\', SUM(Col2) \'Qty\', SUM(Col3) \'Omzet\'",0),"Belum ada data transaksi PAID")'
  );
  sh.getRange('K6:K15').setNumberFormat('"Rp "#,##0');

  // Section 6: 10 Menu Slow Moving
  sh.getRange('I18:K18').merge().setValue('MENU SLOW MOVING (TERENDAH)')
    .setBackground('#2C1B18').setFontColor('#FFFFFF').setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange('I19').setFormula(
    '=IFERROR(QUERY(FILTER({Detail_Item!$D$2:$D,Detail_Item!$E$2:$E,Detail_Item!$J$2:$J},COUNTIFS(Transaksi!$A$2:$A,Detail_Item!$B$2:$B,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)>0),"SELECT Col1, SUM(Col2), SUM(Col3) WHERE Col1 <> \'\' GROUP BY Col1 ORDER BY SUM(Col2) ASC LIMIT 10 LABEL Col1 \'Menu\', SUM(Col2) \'Qty\', SUM(Col3) \'Omzet\'",0),"Belum ada data transaksi PAID")'
  );
  sh.getRange('K20:K29').setNumberFormat('"Rp "#,##0');

  // Lebar kolom rapi
  sh.setColumnWidth(1, 240);
  sh.setColumnWidth(2, 160);
  sh.setColumnWidth(3, 140);
  sh.setColumnWidth(4, 120);
  sh.setColumnWidth(5, 65);
  sh.setColumnWidth(6, 75);
  sh.setColumnWidth(7, 130);
  sh.setColumnWidth(8, 25);
  sh.setColumnWidth(9, 250);
  sh.setColumnWidth(10, 70);
  sh.setColumnWidth(11, 135);
}

/**
 * =========================================================================
 * 2. HTTP ROUTERS (doGet & doPost — CORS-safe)
 * =========================================================================
 */
function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = String(params.action || 'ping');
    var token = params.token || '';

    if (!verifyToken(token)) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED: Secret token tidak valid.' });
    }

    var ss = getSpreadsheet();
    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        app: 'Aruntala Caffe POS API',
        serverTime: nowWIB(),
        timezone: TIMEZONE
      });
    }
    if (action === 'bootstrap' || action === 'syncMenu') {
      return jsonResponse(buildBootstrapPayload(ss));
    }
    if (action === 'rekap') {
      var start = params.start || todayWIB();
      var end = params.end || todayWIB();
      return jsonResponse({ ok: true, rekap: computeRekap(ss, start, end) });
    }
    return jsonResponse({ ok: false, error: 'Action GET tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message, stack: String(err.stack || '') });
  }
}

function doPost(e) {
  var body = {};
  try {
    var raw = (e && e.postData && e.postData.contents) || '{}';
    body = JSON.parse(raw);
  } catch (parseErr) {
    return jsonResponse({ ok: false, error: 'Body JSON tidak valid: ' + parseErr.message });
  }

  if (!verifyToken(body.token)) {
    return jsonResponse({ ok: false, error: 'UNAUTHORIZED: Secret token tidak valid.' });
  }

  var action = String(body.action || '');
  var lock = LockService.getScriptLock();
  try {
    // Setiap operasi tulis dilindungi ScriptLock agar transaksi bersamaan aman
    lock.waitLock(30000);
    var ss = getSpreadsheet();
    var result;

    switch (action) {
      case 'ping':
        result = { ok: true, serverTime: nowWIB(), timezone: TIMEZONE };
        break;
      case 'bootstrap':
      case 'syncMenu':
        result = buildBootstrapPayload(ss);
        break;
      case 'checkout':
        result = processCheckout(ss, body.data || {});
        break;
      case 'batchSync':
        result = processBatchSync(ss, body.items || []);
        break;
      case 'voidRefund':
        result = processVoidRefund(ss, body.data || {});
        break;
      case 'openShift':
        result = processOpenShift(ss, body.data || {});
        break;
      case 'blindCloseShift':
        result = processBlindCloseShift(ss, body.data || {});
        break;
      case 'recordKasLaci':
        result = processRecordKasLaci(ss, body.data || {});
        break;
      case 'recordStockOp':
        result = processRecordStockOp(ss, body.data || {});
        break;
      case 'updateKdsStatus':
        result = processUpdateKdsStatus(ss, body.data || {});
        break;
      case 'toggleSoldOut':
        result = processToggleSoldOut(ss, body.data || {});
        break;
      case 'upsertMenu':
        result = processUpsertMenu(ss, body.data || {});
        break;
      case 'upsertResep':
        result = processUpsertResep(ss, body.data || {});
        break;
      case 'upsertMember':
        result = processUpsertMember(ss, body.data || {});
        break;
      case 'upsertPromo':
        result = processUpsertPromo(ss, body.data || {});
        break;
      case 'upsertSupplier':
        result = processUpsertSupplier(ss, body.data || {});
        break;
      case 'updateSettings':
        result = processUpdateSettings(ss, body.data || {});
        break;
      case 'logAudit':
        var d = body.data || {};
        var audId = appendAuditRow(ss, d.pelaku_id, d.approver_id, d.aksi, d.referensi, d.nilai_lama, d.nilai_baru, d.alasan);
        result = { ok: true, log_id: audId };
        break;
      case 'rekap':
        result = { ok: true, rekap: computeRekap(ss, body.start || todayWIB(), body.end || todayWIB()) };
        break;
      default:
        result = { ok: false, error: 'Action POST tidak dikenal: ' + action };
    }
    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message, action: action });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

/**
 * =========================================================================
 * 3. BOOTSTRAP DATA UNTUK PWA (Offline Cache & Force Refresh Menu)
 * =========================================================================
 */
function buildBootstrapPayload(ss) {
  var pengaturanRows = sheetToObjects(getOrCreateSheet(ss, TABS.PENGATURAN));
  var pengaturan = {};
  pengaturanRows.forEach(function (r) {
    pengaturan[String(r.key)] = stripQuote(r.value);
  });

  var users = sheetToObjects(getOrCreateSheet(ss, TABS.USERS)).map(function (u) {
    return {
      user_id: stripQuote(u.user_id),
      nama: String(u.nama),
      role: String(u.role).toUpperCase(),
      pin_hash: stripQuote(u.pin_hash),
      aktif: toBool(u.aktif)
    };
  });

  var menu = sheetToObjects(getOrCreateSheet(ss, TABS.MENU)).map(function (m) {
    return {
      menu_id: stripQuote(m.menu_id),
      sku: stripQuote(m.sku),
      kategori: String(m.kategori),
      station: String(m.station || 'BAR').toUpperCase(),
      nama_tampil: String(m.nama_tampil),
      harga_normal: toInt(m.harga_normal),
      harga_ojol: toInt(m.harga_ojol),
      tersedia: toBool(m.tersedia),
      aktif: toBool(m.aktif),
      foto_url: String(m.foto_url || '')
    };
  });

  var modifiers = sheetToObjects(getOrCreateSheet(ss, TABS.MODIFIER)).map(function (m) {
    return {
      modifier_id: stripQuote(m.modifier_id),
      grup: String(m.grup),
      nama_opsi: String(m.nama_opsi),
      harga_tambah: toInt(m.harga_tambah),
      bahan_id: stripQuote(m.bahan_id || ''),
      takaran_pakai: toFloat(m.takaran_pakai),
      replaces_bahan_id: stripQuote(m.replaces_bahan_id || ''),
      tersedia: toBool(m.tersedia)
    };
  });

  var bahan = sheetToObjects(getOrCreateSheet(ss, TABS.BAHAN)).map(function (b) {
    return {
      bahan_id: stripQuote(b.bahan_id),
      nama_bahan: String(b.nama_bahan),
      satuan_pakai: String(b.satuan_pakai),
      satuan_beli: String(b.satuan_beli),
      konversi: toFloat(b.konversi),
      stok_sistem: toFloat(b.stok_sistem),
      stok_min: toFloat(b.stok_min),
      harga_satuan_avg: toFloat(b.harga_satuan_avg),
      aktif: toBool(b.aktif)
    };
  });

  var resep = sheetToObjects(getOrCreateSheet(ss, TABS.RESEP)).map(function (r) {
    return {
      menu_id: stripQuote(r.menu_id),
      bahan_id: stripQuote(r.bahan_id),
      takaran_pakai: toFloat(r.takaran_pakai)
    };
  });

  var members = sheetToObjects(getOrCreateSheet(ss, TABS.MEMBER)).map(function (m) {
    return {
      member_id: stripQuote(m.member_id),
      nama: String(m.nama),
      no_wa: stripQuote(m.no_wa),
      tgl_lahir: stripQuote(m.tgl_lahir || ''),
      total_poin: toInt(m.total_poin),
      total_kunjungan: toInt(m.total_kunjungan)
    };
  });

  var promos = sheetToObjects(getOrCreateSheet(ss, TABS.PROMO)).map(function (p) {
    return {
      promo_id: stripQuote(p.promo_id),
      kode: stripQuote(p.kode).toUpperCase(),
      nama_promo: String(p.nama_promo),
      tipe: String(p.tipe).toUpperCase(),
      nilai: toInt(p.nilai),
      min_belanja: toInt(p.min_belanja),
      jam_mulai: stripQuote(p.jam_mulai || '00:00'),
      jam_selesai: stripQuote(p.jam_selesai || '23:59'),
      aktif: toBool(p.aktif)
    };
  });

  var suppliers = sheetToObjects(getOrCreateSheet(ss, TABS.SUPPLIER)).map(function (s) {
    return {
      supplier_id: stripQuote(s.supplier_id),
      nama_supplier: String(s.nama_supplier),
      kontak: String(s.kontak),
      no_wa: stripQuote(s.no_wa),
      catatan: String(s.catatan || ''),
      aktif: toBool(s.aktif)
    };
  });

  var allShifts = sheetToObjects(getOrCreateSheet(ss, TABS.SHIFT)).map(function (s) {
    return {
      shift_id: stripQuote(s.shift_id),
      tanggal: stripQuote(s.tanggal),
      user_id: stripQuote(s.user_id),
      jam_buka: stripQuote(s.jam_buka),
      jam_tutup: stripQuote(s.jam_tutup),
      modal_awal: toInt(s.modal_awal),
      kas_masuk: toInt(s.kas_masuk),
      kas_keluar: toInt(s.kas_keluar),
      estimasi_kas: s.estimasi_kas === '' ? '' : toInt(s.estimasi_kas),
      kas_fisik_input: s.kas_fisik_input === '' ? '' : toInt(s.kas_fisik_input),
      selisih: s.selisih === '' ? '' : toInt(s.selisih),
      status: String(s.status),
      catatan: String(s.catatan || '')
    };
  });

  var allTx = sheetToObjects(getOrCreateSheet(ss, TABS.TRANSAKSI));
  var recentTx = allTx.slice(-250).map(function (t) {
    return {
      tx_id: stripQuote(t.tx_id),
      no_struk: stripQuote(t.no_struk),
      no_antrean: stripQuote(t.no_antrean),
      shift_id: stripQuote(t.shift_id),
      waktu_buat: stripQuote(t.waktu_buat),
      waktu_bayar: stripQuote(t.waktu_bayar),
      kanal: String(t.kanal),
      meja_nama: stripQuote(t.meja_nama),
      kasir_id: stripQuote(t.kasir_id),
      status: String(t.status),
      subtotal: toInt(t.subtotal),
      diskon_total: toInt(t.diskon_total),
      alasan_diskon: String(t.alasan_diskon || ''),
      pajak: toInt(t.pajak),
      pembulatan: toInt(t.pembulatan),
      grand_total: toInt(t.grand_total),
      total_hpp: toInt(t.total_hpp),
      rincian_bayar: stripQuote(t.rincian_bayar || ''),
      uang_diterima: toInt(t.uang_diterima),
      kembalian: toInt(t.kembalian),
      alasan_void: String(t.alasan_void || ''),
      approver_id: stripQuote(t.approver_id || ''),
      synced_at: stripQuote(t.synced_at || ''),
      service_charge: toInt(t.service_charge),
      qris_rrn: stripQuote(t.qris_rrn || ''),
      member_id: stripQuote(t.member_id || ''),
      promo_kode: stripQuote(t.promo_kode || ''),
      poin_dipakai: toInt(t.poin_dipakai),
      poin_didapat: toInt(t.poin_didapat),
      refund_tunai: toInt(t.refund_tunai)
    };
  });

  var txIdSet = {};
  recentTx.forEach(function (t) { txIdSet[t.tx_id] = true; });
  var allDetails = sheetToObjects(getOrCreateSheet(ss, TABS.DETAIL_ITEM));
  var recentDetails = allDetails.filter(function (d) {
    return txIdSet[stripQuote(d.tx_id)];
  }).map(function (d) {
    return {
      detail_id: stripQuote(d.detail_id),
      tx_id: stripQuote(d.tx_id),
      menu_id: stripQuote(d.menu_id),
      nama_menu_snapshot: String(d.nama_menu_snapshot),
      qty: toInt(d.qty),
      harga_satuan: toInt(d.harga_satuan),
      modifier_text: String(d.modifier_text || ''),
      harga_modifier: toInt(d.harga_modifier),
      diskon_item: toInt(d.diskon_item),
      subtotal_item: toInt(d.subtotal_item),
      hpp_item: toInt(d.hpp_item),
      catatan_barista: String(d.catatan_barista || ''),
      status_kds: String(d.status_kds || 'QUEUED')
    };
  });

  var kasLaci = sheetToObjects(getOrCreateSheet(ss, TABS.KAS_LACI)).slice(-200).map(function (k) {
    return {
      kas_id: stripQuote(k.kas_id),
      shift_id: stripQuote(k.shift_id),
      waktu: stripQuote(k.waktu),
      tipe: String(k.tipe),
      kategori: String(k.kategori),
      nominal: toInt(k.nominal),
      keterangan: String(k.keterangan || ''),
      user_id: stripQuote(k.user_id),
      link_foto_nota: String(k.link_foto_nota || '')
    };
  });

  var auditLog = sheetToObjects(getOrCreateSheet(ss, TABS.AUDIT_LOG)).slice(-250).map(function (a) {
    return {
      log_id: stripQuote(a.log_id),
      waktu: stripQuote(a.waktu),
      pelaku_id: stripQuote(a.pelaku_id),
      approver_id: stripQuote(a.approver_id),
      aksi: String(a.aksi),
      referensi: stripQuote(a.referensi),
      nilai_lama: String(a.nilai_lama || ''),
      nilai_baru: String(a.nilai_baru || ''),
      alasan: String(a.alasan || '')
    };
  });

  var logStok = sheetToObjects(getOrCreateSheet(ss, TABS.LOG_STOK)).slice(-300).map(function (l) {
    return {
      log_id: stripQuote(l.log_id),
      waktu: stripQuote(l.waktu),
      bahan_id: stripQuote(l.bahan_id),
      tipe: String(l.tipe),
      qty_ubah: toFloat(l.qty_ubah),
      ref_id: stripQuote(l.ref_id),
      harga_beli_satuan: toFloat(l.harga_beli_satuan),
      catatan: String(l.catatan || ''),
      user_id: stripQuote(l.user_id)
    };
  });

  return {
    ok: true,
    serverTime: nowWIB(),
    pengaturan: pengaturan,
    users: users,
    menu: menu,
    modifiers: modifiers,
    bahan: bahan,
    resep: resep,
    members: members,
    promos: promos,
    suppliers: suppliers,
    shifts: allShifts.slice(-60),
    kas_laci: kasLaci,
    transactions: recentTx,
    detail_items: recentDetails,
    log_stok: logStok,
    audit_log: auditLog
  };
}

/**
 * =========================================================================
 * 4. CHECKOUT + POTONG STOK RESEP (BOM) + SUBSTITUSI + IDEMPOTENT
 * =========================================================================
 */
function buildBahanMap(ss) {
  var rows = sheetToObjects(getOrCreateSheet(ss, TABS.BAHAN));
  var map = {};
  rows.forEach(function (b) {
    map[stripQuote(b.bahan_id)] = {
      bahan_id: stripQuote(b.bahan_id),
      nama_bahan: String(b.nama_bahan),
      harga_satuan_avg: toFloat(b.harga_satuan_avg),
      stok_sistem: toFloat(b.stok_sistem),
      _rowIndex: b._rowIndex
    };
  });
  return map;
}

function buildModifierMap(ss) {
  var rows = sheetToObjects(getOrCreateSheet(ss, TABS.MODIFIER));
  var map = {};
  rows.forEach(function (m) {
    map[stripQuote(m.modifier_id)] = {
      modifier_id: stripQuote(m.modifier_id),
      nama_opsi: String(m.nama_opsi),
      harga_tambah: toInt(m.harga_tambah),
      bahan_id: stripQuote(m.bahan_id || ''),
      takaran_pakai: toFloat(m.takaran_pakai),
      replaces_bahan_id: stripQuote(m.replaces_bahan_id || '')
    };
  });
  return map;
}

function buildResepByMenu(ss) {
  var rows = sheetToObjects(getOrCreateSheet(ss, TABS.RESEP));
  var map = {};
  rows.forEach(function (r) {
    var mid = stripQuote(r.menu_id);
    if (!map[mid]) map[mid] = [];
    map[mid].push({
      bahan_id: stripQuote(r.bahan_id),
      takaran_pakai: toFloat(r.takaran_pakai)
    });
  });
  return map;
}

function processCheckout(ss, tx) {
  if (!tx || !tx.tx_id) {
    return { ok: false, error: 'tx_id (UUID) wajib diisi.' };
  }

  var txSh = getOrCreateSheet(ss, TABS.TRANSAKSI);
  var detailSh = getOrCreateSheet(ss, TABS.DETAIL_ITEM);
  var logStokSh = getOrCreateSheet(ss, TABS.LOG_STOK);

  var existingRows = sheetToObjects(txSh);
  var existingTx = null;
  for (var i = 0; i < existingRows.length; i++) {
    if (stripQuote(existingRows[i].tx_id) === String(tx.tx_id)) {
      existingTx = existingRows[i];
      break;
    }
  }

  var incomingStatus = String(tx.status || 'PAID').toUpperCase();
  var syncedAt = nowWIB();

  // Idempotency: bila tx_id sudah PAID/VOIDED/REFUNDED, abaikan agar stok tidak terpotong 2x
  if (existingTx && String(existingTx.status).toUpperCase() !== 'OPEN') {
    return {
      ok: true,
      duplicate: true,
      tx_id: String(tx.tx_id),
      no_struk: stripQuote(existingTx.no_struk),
      status: String(existingTx.status),
      message: 'Transaksi sudah tersimpan sebelumnya (idempotent skip).'
    };
  }

  // Hitung pemakaian bahan baku & HPP snapshot dari Resep + Modifier + Substitusi
  var bahanMap = buildBahanMap(ss);
  var modMap = buildModifierMap(ss);
  var resepMap = buildResepByMenu(ss);
  var items = Array.isArray(tx.items) ? tx.items : [];
  var stockDeductions = []; // [{bahan_id, qty, menu_nama}]
  var computedTotalHpp = 0;
  var preparedDetails = [];

  for (var idx = 0; idx < items.length; idx++) {
    var it = items[idx];
    var qty = Math.max(1, toInt(it.qty));
    var menuId = String(it.menu_id || '');
    var selectedModIds = Array.isArray(it.modifier_ids) ? it.modifier_ids : [];
    var replacedSet = {};
    var replacedQtyMap = {};

    // Identifikasi bahan yang digantikan (misal Oat Milk menggantikan Fresh Milk)
    selectedModIds.forEach(function (modId) {
      var mod = modMap[String(modId)];
      if (mod && mod.replaces_bahan_id) {
        replacedSet[mod.replaces_bahan_id] = true;
      }
    });

    var unitHpp = 0;
    var baseRecipe = resepMap[menuId] || [];
    baseRecipe.forEach(function (rec) {
      if (replacedSet[rec.bahan_id]) {
        // Simpan takaran asli untuk dipakai bila takaran_pakai modifier kosong
        replacedQtyMap[rec.bahan_id] = rec.takaran_pakai;
        return; // Lewati pemotongan bahan lama (contoh: Fresh Milk)
      }
      var b = bahanMap[rec.bahan_id];
      var costPerUnit = b ? b.harga_satuan_avg : 0;
      unitHpp += costPerUnit * rec.takaran_pakai;
      if (incomingStatus === 'PAID') {
        stockDeductions.push({
          bahan_id: rec.bahan_id,
          qty: rec.takaran_pakai * qty,
          note: (it.nama_menu_snapshot || menuId) + ' x' + qty
        });
      }
    });

    // Tambahkan pemakaian bahan dari modifier (extra shot, oat milk, soy milk, dll)
    selectedModIds.forEach(function (modId) {
      var mod = modMap[String(modId)];
      if (!mod || !mod.bahan_id) return;
      var useQty = mod.takaran_pakai > 0
        ? mod.takaran_pakai
        : (mod.replaces_bahan_id && replacedQtyMap[mod.replaces_bahan_id] ? replacedQtyMap[mod.replaces_bahan_id] : 0);
      if (useQty <= 0) return;
      var bm = bahanMap[mod.bahan_id];
      var costMod = bm ? bm.harga_satuan_avg : 0;
      unitHpp += costMod * useQty;
      if (incomingStatus === 'PAID') {
        stockDeductions.push({
          bahan_id: mod.bahan_id,
          qty: useQty * qty,
          note: mod.nama_opsi + ' (' + (it.nama_menu_snapshot || menuId) + ' x' + qty + ')'
        });
      }
    });

    var lineHpp = it.hpp_item !== undefined && it.hpp_item !== null && toInt(it.hpp_item) > 0 && baseRecipe.length === 0
      ? toInt(it.hpp_item)
      : Math.round(unitHpp * qty);

    computedTotalHpp += lineHpp;
    preparedDetails.push([
      toPlainText(it.detail_id || generateId('DTL')),
      toPlainText(tx.tx_id),
      toPlainText(menuId),
      String(it.nama_menu_snapshot || ''),
      qty,
      toInt(it.harga_satuan),
      toPlainText(it.modifier_text || ''),
      toInt(it.harga_modifier),
      toInt(it.diskon_item),
      toInt(it.subtotal_item),
      lineHpp,
      toPlainText(it.catatan_barista || ''),
      toPlainText(it.status_kds || 'QUEUED')
    ]);
  }

  var txRow = [
    toPlainText(tx.tx_id),
    toPlainText(tx.no_struk || ''),
    toPlainText(tx.no_antrean || ''),
    toPlainText(tx.shift_id || ''),
    toPlainText(tx.waktu_buat || syncedAt),
    toPlainText(incomingStatus === 'PAID' ? (tx.waktu_bayar || syncedAt) : ''),
    String(tx.kanal || 'DINE_IN').toUpperCase(),
    toPlainText(tx.meja_nama || ''),
    toPlainText(tx.kasir_id || ''),
    incomingStatus,
    toInt(tx.subtotal),
    toInt(tx.diskon_total),
    toPlainText(tx.alasan_diskon || ''),
    toInt(tx.pajak),
    toInt(tx.pembulatan),
    toInt(tx.grand_total),
    computedTotalHpp,
    toPlainText(tx.rincian_bayar || ''),
    toInt(tx.uang_diterima),
    toInt(tx.kembalian),
    toPlainText(tx.alasan_void || ''),
    toPlainText(tx.approver_id || ''),
    toPlainText(syncedAt),
    toInt(tx.service_charge),
    toPlainText(tx.qris_rrn || ''),
    toPlainText(tx.member_id || ''),
    toPlainText(tx.promo_kode || ''),
    toInt(tx.poin_dipakai),
    toInt(tx.poin_didapat),
    toInt(tx.refund_tunai)
  ];

  if (existingTx) {
    // Update OPEN bill menjadi OPEN terbaru atau PAID
    txSh.getRange(existingTx._rowIndex, 1, 1, txRow.length).setValues([txRow]);
    // Hapus detail lama milik tx_id ini (dari baris bawah ke atas) lalu tulis ulang
    var oldDetails = sheetToObjects(detailSh);
    for (var d = oldDetails.length - 1; d >= 0; d--) {
      if (stripQuote(oldDetails[d].tx_id) === String(tx.tx_id)) {
        detailSh.deleteRow(oldDetails[d]._rowIndex);
      }
    }
  } else {
    txSh.appendRow(txRow);
  }

  if (preparedDetails.length > 0) {
    detailSh.getRange(detailSh.getLastRow() + 1, 1, preparedDetails.length, preparedDetails[0].length).setValues(preparedDetails);
  }

  // Potong stok otomatis hanya ketika status PAID (cegah double deduct karena OPEN sudah di-skip)
  if (incomingStatus === 'PAID' && stockDeductions.length > 0) {
    var aggregated = {};
    stockDeductions.forEach(function (sd) {
      if (!aggregated[sd.bahan_id]) {
        aggregated[sd.bahan_id] = { qty: 0, notes: [] };
      }
      aggregated[sd.bahan_id].qty += sd.qty;
      if (aggregated[sd.bahan_id].notes.length < 3) {
        aggregated[sd.bahan_id].notes.push(sd.note);
      }
    });
    var logRows = Object.keys(aggregated).map(function (bId) {
      return [
        toPlainText(generateId('LOG')),
        toPlainText(tx.waktu_bayar || syncedAt),
        toPlainText(bId),
        'SALE',
        -Math.round(aggregated[bId].qty * 100) / 100,
        toPlainText(tx.tx_id),
        0,
        'Pemakaian resep ' + stripQuote(tx.no_struk) + ': ' + aggregated[bId].notes.join(', '),
        toPlainText(tx.kasir_id || '')
      ];
    });
    logStokSh.getRange(logStokSh.getLastRow() + 1, 1, logRows.length, 9).setValues(logRows);
  }

  // Update poin & kunjungan member jika ada
  if (incomingStatus === 'PAID' && tx.member_id) {
    updateMemberAfterSale(ss, tx.member_id, toInt(tx.poin_didapat), toInt(tx.poin_dipakai));
  }

  // Catat Audit_Log jika ada diskon manual atau override atasan
  if (toInt(tx.diskon_total) > 0 && tx.alasan_diskon && !tx.promo_kode) {
    appendAuditRow(
      ss, tx.kasir_id, tx.approver_id || '', 'DISKON_MANUAL',
      tx.no_struk || tx.tx_id, '0', String(toInt(tx.diskon_total)), tx.alasan_diskon
    );
  }

  return {
    ok: true,
    tx_id: String(tx.tx_id),
    no_struk: String(tx.no_struk || ''),
    status: incomingStatus,
    total_hpp: computedTotalHpp,
    synced_at: syncedAt
  };
}

function updateMemberAfterSale(ss, memberId, earned, redeemed) {
  var sh = getOrCreateSheet(ss, TABS.MEMBER);
  var rows = sheetToObjects(sh);
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].member_id) === String(memberId)) {
      var curPoin = toInt(rows[i].total_poin);
      var curVisit = toInt(rows[i].total_kunjungan);
      var newPoin = Math.max(0, curPoin - redeemed + earned);
      sh.getRange(rows[i]._rowIndex, 5, 1, 2).setValues([[newPoin, curVisit + 1]]);
      break;
    }
  }
}

/**
 * =========================================================================
 * 5. BATCH SYNC (1 Request Gabungan untuk Antrean Offline)
 * =========================================================================
 */
function processBatchSync(ss, items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: true, results: [], syncedCount: 0 };
  }
  var results = [];
  var syncedCount = 0;

  for (var i = 0; i < items.length; i++) {
    var entry = items[i] || {};
    var qid = entry.queue_id || String(i);
    var type = String(entry.type || '');
    var res;
    try {
      if (type === 'checkout') {
        res = processCheckout(ss, entry.data || {});
      } else if (type === 'shift_open') {
        res = processOpenShift(ss, entry.data || {});
      } else if (type === 'shift_close') {
        res = processBlindCloseShift(ss, entry.data || {});
      } else if (type === 'kas_laci') {
        res = processRecordKasLaci(ss, entry.data || {});
      } else if (type === 'stock_op') {
        res = processRecordStockOp(ss, entry.data || {});
      } else if (type === 'kds_update') {
        res = processUpdateKdsStatus(ss, entry.data || {});
      } else if (type === 'void_refund') {
        res = processVoidRefund(ss, entry.data || {});
      } else if (type === 'member_upsert') {
        res = processUpsertMember(ss, entry.data || {});
      } else if (type === 'sold_out') {
        res = processToggleSoldOut(ss, entry.data || {});
      } else if (type === 'audit') {
        var ad = entry.data || {};
        res = { ok: true, log_id: appendAuditRow(ss, ad.pelaku_id, ad.approver_id, ad.aksi, ad.referensi, ad.nilai_lama, ad.nilai_baru, ad.alasan) };
      } else {
        res = { ok: false, error: 'Tipe batch tidak dikenal: ' + type };
      }
      if (res && res.ok) syncedCount++;
      results.push({ queue_id: qid, type: type, result: res });
    } catch (err) {
      results.push({ queue_id: qid, type: type, result: { ok: false, error: err.message } });
    }
  }
  return {
    ok: true,
    syncedCount: syncedCount,
    total: items.length,
    serverTime: nowWIB(),
    results: results
  };
}

/**
 * =========================================================================
 * 6. VOID & REFUND TERKONTROL (PIN OWNER/MANAGER + VOID_RETURN)
 * =========================================================================
 */
function processVoidRefund(ss, data) {
  var txId = String(data.tx_id || '');
  var mode = String(data.mode || 'VOIDED').toUpperCase(); // VOIDED | REFUNDED | PARTIAL_REFUND
  var reason = String(data.alasan || '').trim();
  var returnStock = toBool(data.return_stock);
  var refundTunai = toInt(data.refund_tunai);

  if (!txId || !reason) {
    return { ok: false, error: 'tx_id dan alasan void/refund wajib diisi.' };
  }

  // Verifikasi PIN OWNER atau MANAGER di server
  var approver = null;
  if (data.approver_pin) {
    approver = verifyApproverPin(ss, data.approver_pin, data.approver_id || '', ['OWNER', 'MANAGER']);
    if (!approver) {
      return { ok: false, error: 'PIN otorisasi OWNER/MANAGER salah atau tidak aktif.' };
    }
  } else if (data.approver_id) {
    var candidate = findUserById(ss, data.approver_id);
    if (candidate && ['OWNER', 'MANAGER'].indexOf(String(candidate.role).toUpperCase()) !== -1 && toBool(candidate.aktif)) {
      approver = candidate;
    } else {
      return { ok: false, error: 'Otorisasi PIN OWNER/MANAGER wajib.' };
    }
  } else {
    return { ok: false, error: 'Otorisasi PIN OWNER/MANAGER wajib.' };
  }

  var txSh = getOrCreateSheet(ss, TABS.TRANSAKSI);
  var rows = sheetToObjects(txSh);
  var target = null;
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].tx_id) === txId) {
      target = rows[i];
      break;
    }
  }
  if (!target) {
    return { ok: false, error: 'Transaksi tidak ditemukan: ' + txId };
  }
  var oldStatus = String(target.status).toUpperCase();
  if (oldStatus === 'VOIDED' || oldStatus === 'REFUNDED') {
    return { ok: true, duplicate: true, status: oldStatus, tx_id: txId };
  }

  txSh.getRange(target._rowIndex, 10).setValue(mode);
  txSh.getRange(target._rowIndex, 21, 1, 2).setValues([[toPlainText(reason), toPlainText(stripQuote(approver.user_id))]]);
  if (refundTunai > 0) {
    txSh.getRange(target._rowIndex, 30).setValue(refundTunai);
  }

  // Kembalikan pemakaian stok bahan baku dari Log_Stok jika dicentang
  if (returnStock && oldStatus === 'PAID') {
    var logSh = getOrCreateSheet(ss, TABS.LOG_STOK);
    var logs = sheetToObjects(logSh);
    var returns = [];
    var ts = nowWIB();
    logs.forEach(function (l) {
      if (stripQuote(l.ref_id) === txId && String(l.tipe).toUpperCase() === 'SALE') {
        returns.push([
          toPlainText(generateId('LOG')),
          toPlainText(ts),
          toPlainText(stripQuote(l.bahan_id)),
          'VOID_RETURN',
          Math.abs(toFloat(l.qty_ubah)),
          toPlainText(txId),
          0,
          'Pengembalian stok ' + mode + ' ' + stripQuote(target.no_struk) + ': ' + reason,
          toPlainText(data.pelaku_id || stripQuote(approver.user_id))
        ]);
      }
    });
    if (returns.length > 0) {
      logSh.getRange(logSh.getLastRow() + 1, 1, returns.length, 9).setValues(returns);
    }
  }

  appendAuditRow(
    ss, data.pelaku_id || stripQuote(approver.user_id), stripQuote(approver.user_id),
    mode, stripQuote(target.no_struk || txId),
    oldStatus + ' (Rp' + toInt(target.grand_total) + ')',
    mode + (refundTunai > 0 ? ' (Refund tunai Rp' + refundTunai + ')' : '') + (returnStock ? ' [Stok kembali]' : ''),
    reason
  );

  return {
    ok: true,
    tx_id: txId,
    status: mode,
    approver_id: stripQuote(approver.user_id),
    return_stock: returnStock
  };
}

/**
 * =========================================================================
 * 7. SHIFT, PETTY CASH (KAS LACI), & BLIND CLOSE
 * =========================================================================
 */
function parseCashFromRincian(rincian) {
  var s = stripQuote(rincian || '');
  if (!s) return 0;
  var total = 0;
  var parts = s.split('|');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split(':');
    if (kv.length >= 2 && String(kv[0]).trim().toUpperCase() === 'CASH') {
      total += toInt(kv[1]);
    }
  }
  return total;
}

function processOpenShift(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.SHIFT);
  var shiftId = String(data.shift_id || generateId('SHF'));
  var rows = sheetToObjects(sh);
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].shift_id) === shiftId) {
      return { ok: true, duplicate: true, shift_id: shiftId };
    }
  }
  var tanggal = String(data.tanggal || todayWIB());
  var jamBuka = String(data.jam_buka || nowWIB());
  var modalAwal = toInt(data.modal_awal);
  sh.appendRow([
    toPlainText(shiftId),
    toPlainText(tanggal),
    toPlainText(data.user_id || ''),
    toPlainText(jamBuka),
    '',
    modalAwal,
    0,
    0,
    '',
    '',
    '',
    'OPEN',
    String(data.catatan || '')
  ]);
  appendAuditRow(ss, data.user_id, '', 'OPEN_SHIFT', shiftId, '', 'Modal awal Rp' + modalAwal, data.catatan || 'Buka shift');
  return { ok: true, shift_id: shiftId, tanggal: tanggal, jam_buka: jamBuka, modal_awal: modalAwal, status: 'OPEN' };
}

function processBlindCloseShift(ss, data) {
  var shiftId = String(data.shift_id || '');
  var kasFisik = toInt(data.kas_fisik_input);
  var sh = getOrCreateSheet(ss, TABS.SHIFT);
  var rows = sheetToObjects(sh);
  var target = null;
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].shift_id) === shiftId) {
      target = rows[i];
      break;
    }
  }
  if (!target) {
    return { ok: false, error: 'Shift tidak ditemukan: ' + shiftId };
  }
  if (String(target.status).toUpperCase() === 'CLOSED') {
    return {
      ok: true,
      duplicate: true,
      shift_id: shiftId,
      estimasi_kas: toInt(target.estimasi_kas),
      kas_fisik_input: toInt(target.kas_fisik_input),
      selisih: toInt(target.selisih),
      status: 'CLOSED'
    };
  }

  var modalAwal = toInt(target.modal_awal);
  var kasRows = sheetToObjects(getOrCreateSheet(ss, TABS.KAS_LACI));
  var kasMasuk = 0;
  var kasKeluar = 0;
  kasRows.forEach(function (k) {
    if (stripQuote(k.shift_id) !== shiftId) return;
    if (String(k.tipe).toUpperCase() === 'IN') kasMasuk += toInt(k.nominal);
    else kasKeluar += toInt(k.nominal);
  });

  var txRows = sheetToObjects(getOrCreateSheet(ss, TABS.TRANSAKSI));
  var totalBayarTunai = 0;
  var refundTunai = 0;
  var totalOmzet = 0;
  var jumlahStruk = 0;
  var metodeSummary = {};

  txRows.forEach(function (t) {
    if (stripQuote(t.shift_id) !== shiftId) return;
    var st = String(t.status).toUpperCase();
    if (st === 'PAID') {
      totalBayarTunai += parseCashFromRincian(t.rincian_bayar);
      totalOmzet += toInt(t.grand_total);
      jumlahStruk++;
      var parts = stripQuote(t.rincian_bayar || '').split('|');
      parts.forEach(function (p) {
        var kv = p.split(':');
        if (kv.length >= 2) {
          var key = String(kv[0]).trim().toUpperCase();
          metodeSummary[key] = (metodeSummary[key] || 0) + toInt(kv[1]);
        }
      });
    } else if (st === 'REFUNDED' || st === 'PARTIAL_REFUND') {
      refundTunai += toInt(t.refund_tunai);
    }
  });

  // Rumus resmi Blind Close:
  // estimasi_kas = modal_awal + total_bayar_tunai + kas_masuk - kas_keluar - refund_tunai
  var estimasiKas = modalAwal + totalBayarTunai + kasMasuk - kasKeluar - refundTunai;
  var selisih = kasFisik - estimasiKas;
  var jamTutup = String(data.jam_tutup || nowWIB());
  var catatanGabung = [String(target.catatan || ''), String(data.catatan || '')].filter(Boolean).join(' | ');

  sh.getRange(target._rowIndex, 5, 1, 9).setValues([[
    toPlainText(jamTutup),
    modalAwal,
    kasMasuk,
    kasKeluar,
    estimasiKas,
    kasFisik,
    selisih,
    'CLOSED',
    catatanGabung
  ]]);

  appendAuditRow(
    ss, data.user_id || stripQuote(target.user_id), '',
    'BLIND_CLOSE_SHIFT', shiftId,
    'Estimasi Rp' + estimasiKas,
    'Fisik Rp' + kasFisik + ' | Selisih Rp' + selisih,
    data.catatan || 'Tutup shift (Blind Close)'
  );

  return {
    ok: true,
    shift_id: shiftId,
    jam_tutup: jamTutup,
    modal_awal: modalAwal,
    total_bayar_tunai: totalBayarTunai,
    kas_masuk: kasMasuk,
    kas_keluar: kasKeluar,
    refund_tunai: refundTunai,
    estimasi_kas: estimasiKas,
    kas_fisik_input: kasFisik,
    selisih: selisih,
    total_omzet: totalOmzet,
    jumlah_struk: jumlahStruk,
    metode_summary: metodeSummary,
    status: 'CLOSED'
  };
}

function processRecordKasLaci(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.KAS_LACI);
  var kasId = String(data.kas_id || generateId('KAS'));
  var rows = sheetToObjects(sh);
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].kas_id) === kasId) {
      return { ok: true, duplicate: true, kas_id: kasId };
    }
  }
  var nominal = Math.abs(toInt(data.nominal));
  if (nominal <= 0 || !data.keterangan) {
    return { ok: false, error: 'Nominal > 0 dan keterangan wajib diisi.' };
  }
  var tipe = String(data.tipe || 'OUT').toUpperCase() === 'IN' ? 'IN' : 'OUT';
  sh.appendRow([
    toPlainText(kasId),
    toPlainText(data.shift_id || ''),
    toPlainText(data.waktu || nowWIB()),
    tipe,
    String(data.kategori || 'Operasional'),
    nominal,
    String(data.keterangan),
    toPlainText(data.user_id || ''),
    String(data.link_foto_nota || '')
  ]);
  appendAuditRow(ss, data.user_id, '', 'KAS_LACI_' + tipe, kasId, '', 'Rp' + nominal + ' (' + data.kategori + ')', data.keterangan);
  return { ok: true, kas_id: kasId, tipe: tipe, nominal: nominal };
}

/**
 * =========================================================================
 * 8. INVENTORI: PURCHASE, WASTE, CALIBRATION, OPNAME
 * =========================================================================
 */
function processRecordStockOp(ss, data) {
  var logSh = getOrCreateSheet(ss, TABS.LOG_STOK);
  var bahanSh = getOrCreateSheet(ss, TABS.BAHAN);
  var logId = String(data.log_id || generateId('LOG'));
  var existingLogs = sheetToObjects(logSh);
  for (var e = 0; e < existingLogs.length; e++) {
    if (stripQuote(existingLogs[e].log_id) === logId) {
      return { ok: true, duplicate: true, log_id: logId };
    }
  }

  var bahanId = String(data.bahan_id || '');
  var tipe = String(data.tipe || 'PURCHASE').toUpperCase();
  var bahanRows = sheetToObjects(bahanSh);
  var target = null;
  for (var i = 0; i < bahanRows.length; i++) {
    if (stripQuote(bahanRows[i].bahan_id) === bahanId) {
      target = bahanRows[i];
      break;
    }
  }
  if (!target) {
    return { ok: false, error: 'Bahan baku tidak ditemukan: ' + bahanId };
  }

  var stokSekarang = toFloat(target.stok_sistem);
  var avgSekarang = toFloat(target.harga_satuan_avg);
  var qtyUbah = 0;
  var hargaBeliSatuan = 0;
  var newAvg = avgSekarang;
  var note = String(data.catatan || '');

  if (tipe === 'PURCHASE') {
    qtyUbah = Math.abs(toFloat(data.qty_ubah));
    hargaBeliSatuan = toFloat(data.harga_beli_satuan);
    // Moving weighted average cost
    if (qtyUbah > 0 && hargaBeliSatuan > 0) {
      var basisStok = Math.max(0, stokSekarang);
      newAvg = Math.round((((basisStok * avgSekarang) + (qtyUbah * hargaBeliSatuan)) / (basisStok + qtyUbah)) * 100) / 100;
      bahanSh.getRange(target._rowIndex, 8).setValue(newAvg);
    }
    if (data.link_foto_nota) {
      note = note + ' | Nota: ' + data.link_foto_nota;
    }
  } else if (tipe === 'WASTE') {
    qtyUbah = -Math.abs(toFloat(data.qty_ubah));
  } else if (tipe === 'CALIBRATION') {
    qtyUbah = toFloat(data.qty_ubah);
  } else if (tipe === 'OPNAME') {
    var fisik = toFloat(data.stok_fisik);
    qtyUbah = Math.round((fisik - stokSekarang) * 100) / 100;
    var nilaiSelisih = Math.round(qtyUbah * avgSekarang);
    note = note + ' (Sistem: ' + stokSekarang + ', Fisik: ' + fisik + ', Selisih Rp' + nilaiSelisih + ')';
    appendAuditRow(
      ss, data.user_id, data.approver_id || '', 'STOCK_OPNAME', bahanId,
      String(stokSekarang), String(fisik), note
    );
  } else {
    return { ok: false, error: 'Tipe log stok tidak valid: ' + tipe };
  }

  logSh.appendRow([
    toPlainText(logId),
    toPlainText(data.waktu || nowWIB()),
    toPlainText(bahanId),
    tipe,
    Math.round(qtyUbah * 100) / 100,
    toPlainText(data.ref_id || logId),
    hargaBeliSatuan,
    note,
    toPlainText(data.user_id || '')
  ]);

  return {
    ok: true,
    log_id: logId,
    bahan_id: bahanId,
    tipe: tipe,
    qty_ubah: qtyUbah,
    harga_satuan_avg: newAvg,
    stok_estimasi: Math.round((stokSekarang + qtyUbah) * 100) / 100
  };
}

/**
 * =========================================================================
 * 9. KDS, MENU, RESEP, MEMBER, PROMO, SUPPLIER, PENGATURAN
 * =========================================================================
 */
function processUpdateKdsStatus(ss, data) {
  var detailId = String(data.detail_id || '');
  var newStatus = String(data.status_kds || '').toUpperCase();
  var allowed = ['QUEUED', 'PREPARING', 'READY', 'SERVED'];
  if (allowed.indexOf(newStatus) === -1) {
    return { ok: false, error: 'Status KDS tidak valid: ' + newStatus };
  }
  var sh = getOrCreateSheet(ss, TABS.DETAIL_ITEM);
  var rows = sheetToObjects(sh);
  var updated = 0;
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].detail_id) === detailId || (data.tx_id && stripQuote(rows[i].tx_id) === String(data.tx_id))) {
      sh.getRange(rows[i]._rowIndex, 13).setValue(toPlainText(newStatus));
      updated++;
    }
  }
  return { ok: true, updated: updated, status_kds: newStatus };
}

function processToggleSoldOut(ss, data) {
  var menuId = String(data.menu_id || '');
  var tersedia = toBool(data.tersedia);
  var sh = getOrCreateSheet(ss, TABS.MENU);
  var rows = sheetToObjects(sh);
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].menu_id) === menuId) {
      var oldVal = toBool(rows[i].tersedia);
      sh.getRange(rows[i]._rowIndex, 8).setValue(tersedia);
      appendAuditRow(ss, data.user_id || '', '', 'TOGGLE_SOLD_OUT', menuId, String(oldVal), String(tersedia), rows[i].nama_tampil);
      return { ok: true, menu_id: menuId, tersedia: tersedia };
    }
  }
  return { ok: false, error: 'Menu tidak ditemukan: ' + menuId };
}

function processUpsertMenu(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.MENU);
  var rows = sheetToObjects(sh);
  var menuId = String(data.menu_id || generateId('MNU'));
  var rowVals = [
    toPlainText(menuId),
    toPlainText(data.sku || menuId),
    String(data.kategori || 'Kopi'),
    String(data.station || 'BAR').toUpperCase(),
    String(data.nama_tampil || ''),
    toInt(data.harga_normal),
    toInt(data.harga_ojol),
    toBool(data.tersedia !== undefined ? data.tersedia : true),
    toBool(data.aktif !== undefined ? data.aktif : true),
    String(data.foto_url || '')
  ];
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].menu_id) === menuId) {
      var oldHarga = toInt(rows[i].harga_normal) + '/' + toInt(rows[i].harga_ojol);
      var newHarga = toInt(data.harga_normal) + '/' + toInt(data.harga_ojol);
      sh.getRange(rows[i]._rowIndex, 1, 1, 10).setValues([rowVals]);
      if (oldHarga !== newHarga) {
        appendAuditRow(ss, data.user_id || '', '', 'UBAH_HARGA_MENU', menuId, oldHarga, newHarga, data.nama_tampil);
      }
      return { ok: true, menu_id: menuId, updated: true };
    }
  }
  sh.appendRow(rowVals);
  appendAuditRow(ss, data.user_id || '', '', 'TAMBAH_MENU', menuId, '', data.nama_tampil, 'SKU baru');
  return { ok: true, menu_id: menuId, created: true };
}

function processUpsertResep(ss, data) {
  var menuId = String(data.menu_id || '');
  var lines = Array.isArray(data.lines) ? data.lines : [];
  if (!menuId) return { ok: false, error: 'menu_id wajib diisi.' };
  var sh = getOrCreateSheet(ss, TABS.RESEP);
  var rows = sheetToObjects(sh);
  for (var i = rows.length - 1; i >= 0; i--) {
    if (stripQuote(rows[i].menu_id) === menuId) {
      sh.deleteRow(rows[i]._rowIndex);
    }
  }
  var newRows = lines.filter(function (l) { return l.bahan_id && toFloat(l.takaran_pakai) > 0; }).map(function (l) {
    return [toPlainText(menuId), toPlainText(l.bahan_id), toFloat(l.takaran_pakai)];
  });
  if (newRows.length > 0) {
    sh.getRange(sh.getLastRow() + 1, 1, newRows.length, 3).setValues(newRows);
  }
  appendAuditRow(ss, data.user_id || '', '', 'UPDATE_RESEP', menuId, '', newRows.length + ' bahan', 'Update BOM');
  return { ok: true, menu_id: menuId, count: newRows.length };
}

function processUpsertMember(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.MEMBER);
  var rows = sheetToObjects(sh);
  var memberId = String(data.member_id || generateId('MBR'));
  var rowVals = [
    toPlainText(memberId),
    String(data.nama || ''),
    toPlainText(data.no_wa || ''),
    toPlainText(data.tgl_lahir || ''),
    toInt(data.total_poin),
    toInt(data.total_kunjungan)
  ];
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].member_id) === memberId) {
      sh.getRange(rows[i]._rowIndex, 1, 1, 6).setValues([rowVals]);
      return { ok: true, member_id: memberId, updated: true };
    }
  }
  sh.appendRow(rowVals);
  return { ok: true, member_id: memberId, created: true };
}

function processUpsertPromo(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.PROMO);
  var rows = sheetToObjects(sh);
  var promoId = String(data.promo_id || generateId('PRM'));
  var rowVals = [
    toPlainText(promoId),
    toPlainText(String(data.kode || '').toUpperCase()),
    String(data.nama_promo || ''),
    String(data.tipe || 'PERCENT').toUpperCase(),
    toInt(data.nilai),
    toInt(data.min_belanja),
    toPlainText(data.jam_mulai || '00:00'),
    toPlainText(data.jam_selesai || '23:59'),
    toBool(data.aktif !== undefined ? data.aktif : true)
  ];
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].promo_id) === promoId) {
      sh.getRange(rows[i]._rowIndex, 1, 1, 9).setValues([rowVals]);
      return { ok: true, promo_id: promoId, updated: true };
    }
  }
  sh.appendRow(rowVals);
  return { ok: true, promo_id: promoId, created: true };
}

function processUpsertSupplier(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.SUPPLIER);
  var rows = sheetToObjects(sh);
  var supId = String(data.supplier_id || generateId('SUP'));
  var rowVals = [
    toPlainText(supId),
    String(data.nama_supplier || ''),
    String(data.kontak || ''),
    toPlainText(data.no_wa || ''),
    String(data.catatan || ''),
    toBool(data.aktif !== undefined ? data.aktif : true)
  ];
  for (var i = 0; i < rows.length; i++) {
    if (stripQuote(rows[i].supplier_id) === supId) {
      sh.getRange(rows[i]._rowIndex, 1, 1, 6).setValues([rowVals]);
      return { ok: true, supplier_id: supId, updated: true };
    }
  }
  sh.appendRow(rowVals);
  return { ok: true, supplier_id: supId, created: true };
}

function processUpdateSettings(ss, data) {
  var sh = getOrCreateSheet(ss, TABS.PENGATURAN);
  var rows = sheetToObjects(sh);
  var map = data.settings || {};
  Object.keys(map).forEach(function (k) {
    if (k === 'pin_salt') return; // Lindungi salt dari perubahan tak sengaja
    var found = false;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key) === k) {
        sh.getRange(rows[i]._rowIndex, 2).setValue(toPlainText(map[k]));
        found = true;
        break;
      }
    }
    if (!found) {
      sh.appendRow([toPlainText(k), toPlainText(map[k]), '']);
    }
  });
  appendAuditRow(ss, data.user_id || '', '', 'UPDATE_PENGATURAN', 'Pengaturan', '', Object.keys(map).join(','), 'Perubahan pengaturan kafe');
  return { ok: true };
}

/**
 * =========================================================================
 * 10. KOMPUTASI REKAP HARIAN SERVER (untuk halaman Laporan Owner)
 * =========================================================================
 */
function computeRekap(ss, startDate, endDate) {
  var low = String(startDate).substring(0, 10) + ' 00:00:00';
  var high = String(endDate).substring(0, 10) + ' 23:59:59';
  var txs = sheetToObjects(getOrCreateSheet(ss, TABS.TRANSAKSI));
  var details = sheetToObjects(getOrCreateSheet(ss, TABS.DETAIL_ITEM));
  var menus = sheetToObjects(getOrCreateSheet(ss, TABS.MENU));

  var omzetKotor = 0, totalDiskon = 0, totalPajak = 0, totalService = 0;
  var totalPembulatan = 0, omzetBersih = 0, totalHpp = 0, strukPaid = 0, strukVoid = 0;
  var byKanal = { DINE_IN: { count: 0, total: 0 }, TAKEAWAY: { count: 0, total: 0 }, DELIVERY: { count: 0, total: 0 } };
  var byMetode = { CASH: 0, QRIS: 0, DEBIT: 0, TRANSFER: 0, EWALLET: 0 };
  var byHour = {};
  var paidTxIds = {};

  txs.forEach(function (t) {
    var st = String(t.status).toUpperCase();
    var wb = stripQuote(t.waktu_bayar || '');
    var wBuat = stripQuote(t.waktu_buat || '');
    if ((st === 'VOIDED' || st === 'REFUNDED') && wBuat >= low && wBuat <= high) {
      strukVoid++;
      return;
    }
    if (st !== 'PAID' || wb < low || wb > high) return;

    paidTxIds[stripQuote(t.tx_id)] = true;
    strukPaid++;
    omzetKotor += toInt(t.subtotal);
    totalDiskon += toInt(t.diskon_total);
    totalPajak += toInt(t.pajak);
    totalService += toInt(t.service_charge);
    totalPembulatan += toInt(t.pembulatan);
    omzetBersih += toInt(t.grand_total);
    totalHpp += toInt(t.total_hpp);

    var kn = String(t.kanal || 'DINE_IN').toUpperCase();
    if (!byKanal[kn]) byKanal[kn] = { count: 0, total: 0 };
    byKanal[kn].count++;
    byKanal[kn].total += toInt(t.grand_total);

    stripQuote(t.rincian_bayar || '').split('|').forEach(function (p) {
      var kv = p.split(':');
      if (kv.length >= 2) {
        var mk = String(kv[0]).trim().toUpperCase();
        byMetode[mk] = (byMetode[mk] || 0) + toInt(kv[1]);
      }
    });

    var hh = wb.length >= 13 ? wb.substring(11, 13) : '00';
    if (!byHour[hh]) byHour[hh] = { count: 0, total: 0 };
    byHour[hh].count++;
    byHour[hh].total += toInt(t.grand_total);
  });

  var itemAgg = {};
  menus.forEach(function (m) {
    if (!toBool(m.aktif)) return;
    itemAgg[String(m.nama_tampil)] = { nama: String(m.nama_tampil), qty: 0, omzet: 0, hpp: 0 };
  });
  details.forEach(function (d) {
    if (!paidTxIds[stripQuote(d.tx_id)]) return;
    var nama = String(d.nama_menu_snapshot);
    if (!itemAgg[nama]) itemAgg[nama] = { nama: nama, qty: 0, omzet: 0, hpp: 0 };
    itemAgg[nama].qty += toInt(d.qty);
    itemAgg[nama].omzet += toInt(d.subtotal_item);
    itemAgg[nama].hpp += toInt(d.hpp_item);
  });

  var arrItems = Object.keys(itemAgg).map(function (k) { return itemAgg[k]; });
  var top10 = arrItems.slice().sort(function (a, b) { return b.qty - a.qty; }).slice(0, 10);
  var slowMoving = arrItems.slice().sort(function (a, b) { return a.qty - b.qty; }).slice(0, 10);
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
    top10: top10,
    slowMoving: slowMoving
  };
}

/**
 * =========================================================================
 * 11. BACKUP OTOMATIS MINGGUAN (Time-Driven Trigger Google Drive)
 * =========================================================================
 */
function backupDatabaseWeekly() {
  var ss = getSpreadsheet();
  var folderName = getSettingValue('auto_backup_folder') || 'Aruntala_Caffe_POS_Backup';
  var folders = DriveApp.getFoldersByName(folderName);
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  var stamp = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd_HHmm');
  var copyName = DB_NAME + '_BACKUP_' + stamp;
  var copied = DriveApp.getFileById(ss.getId()).makeCopy(copyName, folder);
  appendAuditRow(ss, 'SYSTEM', '', 'AUTO_BACKUP', copied.getId(), '', copyName, 'Backup mingguan otomatis ke Drive');
  Logger.log('Backup selesai: ' + copied.getUrl());
  return { ok: true, fileId: copied.getId(), name: copyName, url: copied.getUrl() };
}

/**
 * Jalankan sekali dari editor Apps Script untuk memasang trigger mingguan
 * (setiap hari Minggu pukul 02:00 WIB).
 */
function setupWeeklyBackupTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'backupDatabaseWeekly') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('backupDatabaseWeekly')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .inTimezone(TIMEZONE)
    .create();
  Logger.log('Trigger backup mingguan berhasil dipasang (Minggu 02:00 WIB).');
}
