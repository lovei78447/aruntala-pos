/**
 * Aruntala Caffe POS — Konfigurasi Default & Seed Data
 * Cermin persis dari seed data backend/Code.gs sehingga aplikasi
 * langsung fungsional secara offline maupun mode demo sebelum terhubung ke Google Sheets.
 */
window.Aruntala = window.Aruntala || {};

window.Aruntala.DEFAULT_SETTINGS = {
  nama_kafe: 'Aruntala Caffe',
  alamat: 'Jl. Senja Aruntala No. 18, Bandung',
  no_wa: '081234567890',
  pesan_wifi_promo: 'Wi-Fi: AruntalaGuest | Pass: kopisenja2026',
  tax_percent: '0',
  tax_inclusive: 'FALSE',
  service_charge_percent: '0',
  pembulatan_tunai: '100',
  prefix_antrean: 'A',
  kode_perangkat: 'T1',
  header_struk: 'Aruntala Caffe — Specialty Coffee & Pastry',
  footer_struk: 'Terima kasih telah berkunjung!\nFollow IG @aruntalacaffe',
  pin_salt: 'aruntala-caffe-v1',
  qris_merchant_name: 'ARUNTALA CAFFE',
  stamp_target: '10',
  poin_per_nominal: '10000',
  nilai_tukar_poin: '1000',
  auto_backup_folder: 'Aruntala_Caffe_POS_Backup',
  show_demo_pin_hint: 'TRUE'
};

window.Aruntala.DEFAULT_DEVICE_CONFIG = {
  apiUrl: '',
  apiToken: '',
  printerMode: 'browser', // browser | rawbt | webusb | webbluetooth | bridge
  paperWidth: 58,         // 58 | 80
  bridgeUrl: 'http://127.0.0.1:9100/print',
  printerIp: '192.168.1.100',
  printerPort: 9100,
  autoPrintCustomer: false,
  autoPrintTickets: false,
  autoKickDrawerCash: true,
  kdsChime: true,
  soundEnabled: true
};

// PIN default (hanya SHA-256 + salt 'aruntala-caffe-v1' yang disimpan)
// OWNER: 991122 | MANAGER: 445566 | CASHIER: 112233 | BARISTA: 778899
window.Aruntala.SEED = {
  users: [
    { user_id: 'USR-OWNER', nama: 'Ardian (Owner)', role: 'OWNER', pin_hash: '16d77946ba9e2f9b2a555944adc58c4a368d9e5d14de8f3053ed9e5e426adbf6', aktif: true },
    { user_id: 'USR-MGR', nama: 'Siti Rahma (Manager)', role: 'MANAGER', pin_hash: 'd2645de4c295f54471805bffcaea1e3fa09319fc125cab5f6c73c74f736cd4b5', aktif: true },
    { user_id: 'USR-CSH', nama: 'Budi Santoso (Kasir)', role: 'CASHIER', pin_hash: 'd7e75479a6aed1a72395a756bca7fec37a023339f7fb8b1cb6b7f9ab8ed37ab6', aktif: true },
    { user_id: 'USR-BAR', nama: 'Dina Putri (Barista)', role: 'BARISTA', pin_hash: '5d1c84bee2d70a0243c5e3ac4f8c3b1ac9276013b269f4647d5bab53ab48fb29', aktif: true }
  ],
  menu: [
    { menu_id: 'MNU-01', sku: 'SKU-KPS-IR', kategori: 'Kopi', station: 'BAR', nama_tampil: 'Kopsu Aruntala - Iced Regular', harga_normal: 22000, harga_ojol: 27000, tersedia: true, aktif: true, foto_url: 'assets/img/kopsu.jpg' },
    { menu_id: 'MNU-02', sku: 'SKU-KPS-IL', kategori: 'Kopi', station: 'BAR', nama_tampil: 'Kopsu Aruntala - Iced Large', harga_normal: 27000, harga_ojol: 33000, tersedia: true, aktif: true, foto_url: 'assets/img/kopsu.jpg' },
    { menu_id: 'MNU-03', sku: 'SKU-LAT-HR', kategori: 'Kopi', station: 'BAR', nama_tampil: 'Caffe Latte - Hot Regular', harga_normal: 28000, harga_ojol: 34000, tersedia: true, aktif: true, foto_url: 'assets/img/latte.svg' },
    { menu_id: 'MNU-04', sku: 'SKU-AMR-IR', kategori: 'Kopi', station: 'BAR', nama_tampil: 'Americano - Iced Regular', harga_normal: 20000, harga_ojol: 25000, tersedia: true, aktif: true, foto_url: 'assets/img/americano.jpg' },
    { menu_id: 'MNU-05', sku: 'SKU-V60-H', kategori: 'Kopi', station: 'BAR', nama_tampil: 'V60 Manual Brew - Hot', harga_normal: 30000, harga_ojol: 36000, tersedia: true, aktif: true, foto_url: 'assets/img/v60.jpg' },
    { menu_id: 'MNU-06', sku: 'SKU-MTC-IR', kategori: 'Non-Kopi', station: 'BAR', nama_tampil: 'Matcha Latte - Iced Regular', harga_normal: 30000, harga_ojol: 36000, tersedia: true, aktif: true, foto_url: 'assets/img/matcha.jpg' },
    { menu_id: 'MNU-07', sku: 'SKU-CHC-IR', kategori: 'Non-Kopi', station: 'BAR', nama_tampil: 'Chocolate Signature - Iced', harga_normal: 28000, harga_ojol: 34000, tersedia: true, aktif: true, foto_url: 'assets/img/chocolate.jpg' },
    { menu_id: 'MNU-08', sku: 'SKU-LCT-IL', kategori: 'Non-Kopi', station: 'BAR', nama_tampil: 'Lychee Tea - Iced Large', harga_normal: 22000, harga_ojol: 27000, tersedia: true, aktif: true, foto_url: 'assets/img/lychee-tea.jpg' },
    { menu_id: 'MNU-09', sku: 'SKU-CRS-01', kategori: 'Makanan Ringan', station: 'KITCHEN', nama_tampil: 'Butter Croissant', harga_normal: 24000, harga_ojol: 30000, tersedia: true, aktif: true, foto_url: 'assets/img/croissant.jpg' },
    { menu_id: 'MNU-10', sku: 'SKU-PSG-01', kategori: 'Makanan Ringan', station: 'KITCHEN', nama_tampil: 'Pisang Goreng Keju', harga_normal: 20000, harga_ojol: 25000, tersedia: true, aktif: true, foto_url: 'assets/img/pisang-keju.svg' },
    { menu_id: 'MNU-11', sku: 'SKU-KTG-01', kategori: 'Makanan Ringan', station: 'KITCHEN', nama_tampil: 'Kentang Goreng Truffle', harga_normal: 25000, harga_ojol: 31000, tersedia: true, aktif: true, foto_url: 'assets/img/fries.svg' },
    { menu_id: 'MNU-12', sku: 'SKU-TRM-01', kategori: 'Dessert', station: 'KITCHEN', nama_tampil: 'Tiramisu Cake', harga_normal: 32000, harga_ojol: 39000, tersedia: true, aktif: true, foto_url: 'assets/img/tiramisu.svg' }
  ],
  modifiers: [
    { modifier_id: 'MOD-GULA-N', grup: 'Level Gula', nama_opsi: 'Normal Sugar', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-GULA-L', grup: 'Level Gula', nama_opsi: 'Less Sugar', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-GULA-0', grup: 'Level Gula', nama_opsi: 'No Sugar', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-ES-N', grup: 'Level Es', nama_opsi: 'Normal Ice', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-ES-L', grup: 'Level Es', nama_opsi: 'Less Ice', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-ES-0', grup: 'Level Es', nama_opsi: 'No Ice', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-SUSU-F', grup: 'Jenis Susu', nama_opsi: 'Fresh Milk', harga_tambah: 0, bahan_id: '', takaran_pakai: 0, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-SUSU-O', grup: 'Jenis Susu', nama_opsi: 'Oat Milk', harga_tambah: 8000, bahan_id: 'BHN-OAT', takaran_pakai: 150, replaces_bahan_id: 'BHN-SUSU', tersedia: true },
    { modifier_id: 'MOD-SUSU-S', grup: 'Jenis Susu', nama_opsi: 'Soy Milk', harga_tambah: 6000, bahan_id: 'BHN-SOY', takaran_pakai: 150, replaces_bahan_id: 'BHN-SUSU', tersedia: true },
    { modifier_id: 'MOD-ADD-SHOT', grup: 'Add-On', nama_opsi: 'Extra Shot Espresso', harga_tambah: 7000, bahan_id: 'BHN-KOPI', takaran_pakai: 18, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-ADD-AREN', grup: 'Add-On', nama_opsi: 'Extra Sirup Aren', harga_tambah: 4000, bahan_id: 'BHN-AREN', takaran_pakai: 20, replaces_bahan_id: '', tersedia: true },
    { modifier_id: 'MOD-ADD-WHIP', grup: 'Add-On', nama_opsi: 'Whipped Cream', harga_tambah: 5000, bahan_id: 'BHN-WHIP', takaran_pakai: 30, replaces_bahan_id: '', tersedia: true }
  ],
  bahan: [
    { bahan_id: 'BHN-KOPI', nama_bahan: 'Biji Kopi House Blend', satuan_pakai: 'g', satuan_beli: 'kg', konversi: 1000, stok_sistem: 3000, stok_min: 500, harga_satuan_avg: 220, aktif: true },
    { bahan_id: 'BHN-BEANS-SO', nama_bahan: 'Biji Kopi Single Origin', satuan_pakai: 'g', satuan_beli: 'bag 200g', konversi: 200, stok_sistem: 600, stok_min: 200, harga_satuan_avg: 600, aktif: true },
    { bahan_id: 'BHN-SUSU', nama_bahan: 'Fresh Milk UHT', satuan_pakai: 'ml', satuan_beli: 'karton 12L', konversi: 12000, stok_sistem: 12000, stok_min: 3000, harga_satuan_avg: 22.5, aktif: true },
    { bahan_id: 'BHN-OAT', nama_bahan: 'Oat Milk Barista', satuan_pakai: 'ml', satuan_beli: 'karton 6L', konversi: 6000, stok_sistem: 1800, stok_min: 2000, harga_satuan_avg: 48, aktif: true },
    { bahan_id: 'BHN-SOY', nama_bahan: 'Soy Milk Barista', satuan_pakai: 'ml', satuan_beli: 'karton 6L', konversi: 6000, stok_sistem: 3000, stok_min: 1500, harga_satuan_avg: 32, aktif: true },
    { bahan_id: 'BHN-AREN', nama_bahan: 'Sirup Gula Aren', satuan_pakai: 'ml', satuan_beli: 'jerigen 5L', konversi: 5000, stok_sistem: 5000, stok_min: 1000, harga_satuan_avg: 38, aktif: true },
    { bahan_id: 'BHN-MTC', nama_bahan: 'Bubuk Matcha Ceremonial', satuan_pakai: 'g', satuan_beli: 'pack 500g', konversi: 500, stok_sistem: 500, stok_min: 120, harga_satuan_avg: 450, aktif: true },
    { bahan_id: 'BHN-CHC', nama_bahan: 'Bubuk Cokelat Signature', satuan_pakai: 'g', satuan_beli: 'pack 1kg', konversi: 1000, stok_sistem: 1000, stok_min: 200, harga_satuan_avg: 160, aktif: true },
    { bahan_id: 'BHN-TEA', nama_bahan: 'Teh Hitam Premium', satuan_pakai: 'g', satuan_beli: 'pack 500g', konversi: 500, stok_sistem: 500, stok_min: 100, harga_satuan_avg: 140, aktif: true },
    { bahan_id: 'BHN-LYC', nama_bahan: 'Sirup Leci & Buah', satuan_pakai: 'ml', satuan_beli: 'botol 750ml', konversi: 750, stok_sistem: 750, stok_min: 250, harga_satuan_avg: 95, aktif: true },
    { bahan_id: 'BHN-WHIP', nama_bahan: 'Whipped Cream', satuan_pakai: 'g', satuan_beli: 'botol 500g', konversi: 500, stok_sistem: 500, stok_min: 100, harga_satuan_avg: 110, aktif: true },
    { bahan_id: 'BHN-CUP-R', nama_bahan: 'Cup Iced Regular 12oz', satuan_pakai: 'pcs', satuan_beli: 'pack 50', konversi: 50, stok_sistem: 150, stok_min: 40, harga_satuan_avg: 850, aktif: true },
    { bahan_id: 'BHN-CUP-L', nama_bahan: 'Cup Iced Large 16oz', satuan_pakai: 'pcs', satuan_beli: 'pack 50', konversi: 50, stok_sistem: 150, stok_min: 40, harga_satuan_avg: 1050, aktif: true },
    { bahan_id: 'BHN-CUP-H', nama_bahan: 'Paper Cup Hot 8oz', satuan_pakai: 'pcs', satuan_beli: 'pack 50', konversi: 50, stok_sistem: 100, stok_min: 30, harga_satuan_avg: 1100, aktif: true },
    { bahan_id: 'BHN-LID', nama_bahan: 'Lid & Sedotan Set', satuan_pakai: 'pcs', satuan_beli: 'pack 100', konversi: 100, stok_sistem: 300, stok_min: 60, harga_satuan_avg: 450, aktif: true },
    { bahan_id: 'BHN-ES', nama_bahan: 'Es Batu Kristal', satuan_pakai: 'g', satuan_beli: 'sak 5kg', konversi: 5000, stok_sistem: 10000, stok_min: 2000, harga_satuan_avg: 3, aktif: true },
    { bahan_id: 'BHN-CRS', nama_bahan: 'Butter Croissant Bake-off', satuan_pakai: 'pcs', satuan_beli: 'box 20', konversi: 20, stok_sistem: 24, stok_min: 8, harga_satuan_avg: 9500, aktif: true },
    { bahan_id: 'BHN-PSG', nama_bahan: 'Pisang & Topping Keju', satuan_pakai: 'pcs', satuan_beli: 'pack 10', konversi: 10, stok_sistem: 16, stok_min: 6, harga_satuan_avg: 6500, aktif: true },
    { bahan_id: 'BHN-KTG', nama_bahan: 'Kentang & Truffle Oil', satuan_pakai: 'g', satuan_beli: 'pack 2kg', konversi: 2000, stok_sistem: 2000, stok_min: 600, harga_satuan_avg: 55, aktif: true },
    { bahan_id: 'BHN-TRM', nama_bahan: 'Tiramisu Cake Slice', satuan_pakai: 'pcs', satuan_beli: 'loyang 12', konversi: 12, stok_sistem: 4, stok_min: 4, harga_satuan_avg: 14000, aktif: true }
  ],
  resep: [
    { menu_id: 'MNU-01', bahan_id: 'BHN-KOPI', takaran_pakai: 18 },
    { menu_id: 'MNU-01', bahan_id: 'BHN-SUSU', takaran_pakai: 150 },
    { menu_id: 'MNU-01', bahan_id: 'BHN-AREN', takaran_pakai: 25 },
    { menu_id: 'MNU-01', bahan_id: 'BHN-CUP-R', takaran_pakai: 1 },
    { menu_id: 'MNU-01', bahan_id: 'BHN-LID', takaran_pakai: 1 },
    { menu_id: 'MNU-01', bahan_id: 'BHN-ES', takaran_pakai: 150 },
    { menu_id: 'MNU-02', bahan_id: 'BHN-KOPI', takaran_pakai: 22 },
    { menu_id: 'MNU-02', bahan_id: 'BHN-SUSU', takaran_pakai: 200 },
    { menu_id: 'MNU-02', bahan_id: 'BHN-AREN', takaran_pakai: 35 },
    { menu_id: 'MNU-02', bahan_id: 'BHN-CUP-L', takaran_pakai: 1 },
    { menu_id: 'MNU-02', bahan_id: 'BHN-LID', takaran_pakai: 1 },
    { menu_id: 'MNU-02', bahan_id: 'BHN-ES', takaran_pakai: 180 },
    { menu_id: 'MNU-03', bahan_id: 'BHN-KOPI', takaran_pakai: 18 },
    { menu_id: 'MNU-03', bahan_id: 'BHN-SUSU', takaran_pakai: 180 },
    { menu_id: 'MNU-03', bahan_id: 'BHN-CUP-H', takaran_pakai: 1 },
    { menu_id: 'MNU-04', bahan_id: 'BHN-KOPI', takaran_pakai: 18 },
    { menu_id: 'MNU-04', bahan_id: 'BHN-CUP-R', takaran_pakai: 1 },
    { menu_id: 'MNU-04', bahan_id: 'BHN-LID', takaran_pakai: 1 },
    { menu_id: 'MNU-04', bahan_id: 'BHN-ES', takaran_pakai: 160 },
    { menu_id: 'MNU-05', bahan_id: 'BHN-BEANS-SO', takaran_pakai: 15 },
    { menu_id: 'MNU-05', bahan_id: 'BHN-CUP-H', takaran_pakai: 1 },
    { menu_id: 'MNU-06', bahan_id: 'BHN-MTC', takaran_pakai: 8 },
    { menu_id: 'MNU-06', bahan_id: 'BHN-SUSU', takaran_pakai: 150 },
    { menu_id: 'MNU-06', bahan_id: 'BHN-AREN', takaran_pakai: 15 },
    { menu_id: 'MNU-06', bahan_id: 'BHN-CUP-R', takaran_pakai: 1 },
    { menu_id: 'MNU-06', bahan_id: 'BHN-LID', takaran_pakai: 1 },
    { menu_id: 'MNU-06', bahan_id: 'BHN-ES', takaran_pakai: 150 },
    { menu_id: 'MNU-07', bahan_id: 'BHN-CHC', takaran_pakai: 25 },
    { menu_id: 'MNU-07', bahan_id: 'BHN-SUSU', takaran_pakai: 150 },
    { menu_id: 'MNU-07', bahan_id: 'BHN-AREN', takaran_pakai: 10 },
    { menu_id: 'MNU-07', bahan_id: 'BHN-CUP-R', takaran_pakai: 1 },
    { menu_id: 'MNU-07', bahan_id: 'BHN-LID', takaran_pakai: 1 },
    { menu_id: 'MNU-07', bahan_id: 'BHN-ES', takaran_pakai: 150 },
    { menu_id: 'MNU-08', bahan_id: 'BHN-TEA', takaran_pakai: 6 },
    { menu_id: 'MNU-08', bahan_id: 'BHN-LYC', takaran_pakai: 35 },
    { menu_id: 'MNU-08', bahan_id: 'BHN-CUP-L', takaran_pakai: 1 },
    { menu_id: 'MNU-08', bahan_id: 'BHN-LID', takaran_pakai: 1 },
    { menu_id: 'MNU-08', bahan_id: 'BHN-ES', takaran_pakai: 180 },
    { menu_id: 'MNU-09', bahan_id: 'BHN-CRS', takaran_pakai: 1 },
    { menu_id: 'MNU-10', bahan_id: 'BHN-PSG', takaran_pakai: 1 },
    { menu_id: 'MNU-11', bahan_id: 'BHN-KTG', takaran_pakai: 180 },
    { menu_id: 'MNU-12', bahan_id: 'BHN-TRM', takaran_pakai: 1 }
  ],
  members: [
    { member_id: 'MBR-001', nama: 'Nadia Kusuma', no_wa: '081298765432', tgl_lahir: '1996-05-14', total_poin: 12, total_kunjungan: 8 },
    { member_id: 'MBR-002', nama: 'Raka Pratama', no_wa: '085611223344', tgl_lahir: '1994-11-02', total_poin: 5, total_kunjungan: 4 },
    { member_id: 'MBR-003', nama: 'Alya Maharani', no_wa: '082133445566', tgl_lahir: '1999-08-21', total_poin: 20, total_kunjungan: 10 }
  ],
  promos: [
    { promo_id: 'PRM-01', kode: 'HAPPY15', nama_promo: 'Happy Hour Sore 15%', tipe: 'PERCENT', nilai: 15, min_belanja: 40000, jam_mulai: '14:00', jam_selesai: '17:00', aktif: true },
    { promo_id: 'PRM-02', kode: 'ARUNTALA10K', nama_promo: 'Potongan Rp10.000 Min 60rb', tipe: 'NOMINAL', nilai: 10000, min_belanja: 60000, jam_mulai: '00:00', jam_selesai: '23:59', aktif: true },
    { promo_id: 'PRM-03', kode: 'NGOPIPAGI', nama_promo: 'Diskon Kopi Pagi 10%', tipe: 'PERCENT', nilai: 10, min_belanja: 25000, jam_mulai: '07:00', jam_selesai: '10:30', aktif: true }
  ],
  suppliers: [
    { supplier_id: 'SUP-01', nama_supplier: 'Roastery Nusantara', kontak: 'Pak Hendra', no_wa: '081223344556', catatan: 'Biji kopi house blend & single origin', aktif: true },
    { supplier_id: 'SUP-02', nama_supplier: 'Dairy & Oat Distribusi', kontak: 'Ibu Lina', no_wa: '081355667788', catatan: 'Fresh Milk, Oat Milk, Soy Milk', aktif: true },
    { supplier_id: 'SUP-03', nama_supplier: 'KemasKopi Indonesia', kontak: 'Andi', no_wa: '085788990011', catatan: 'Cup, lid, sedotan, paper bag', aktif: true }
  ]
};
