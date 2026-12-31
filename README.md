# Aruntala Caffe POS — Panduan Implementasi, Deployment & UAT

Sistem kasir (POS) offline-first berbasis PWA yang dirancang untuk tablet landscape (≥ 10 inci, optimal di Android), terintegrasi dengan backend Google Apps Script dan database Google Sheets (`Aruntala_Caffe_POS_DB`).

## 1. Struktur Proyek
```text
aruntala-pos/
├── index.html                        # Entry point PWA + App Shell
├── styles.css                        # Tema netral kontras tinggi + branding Aruntala + CSS cetak 58mm/80mm
├── manifest.json                     # Web App Manifest (landscape, installable Android/iPad)
├── sw.js                             # Service Worker (cache offline App Shell & gambar menu)
├── backend/
│   ├── appsscript.json               # Konfigurasi runtime V8 & zona waktu Asia/Jakarta
│   ├── Code.gs                       # API backend lengkap (13 tab inti + 3 opsional, LockService, Batch Sync)
│   └── REKAP_HARIAN_FORMULAS.md      # Dokumentasi formula SUMIFS / SUMPRODUCT / QUERY tab Rekap_Harian
├── js/
│   ├── config.js                     # Pengaturan default & seed data (cermin Code.gs)
│   ├── crypto.js                     # UUID v4 & SHA-256 + salt (WebCrypto + pure-JS fallback)
│   ├── db.js                         # Layer IndexedDB offline, kalkulasi BOM/HPP/substitusi & backup lokal
│   ├── api.js                        # Klien POST text/plain CORS-safe & batchSync antrean offline
│   ├── printer.js                    # ESC/POS 58/80mm, RawBT, WebUSB, WebBluetooth, Bridge & WhatsApp E-Receipt
│   ├── components.js                 # Ikon SVG offline, Numpad sentuh internal, Otorisasi PIN atasan
│   └── app.js                        # Seluruh layar POS, Orders, KDS, Inventori, Shift Blind Close, Laporan Owner
├── assets/
│   ├── icons/                        # logo.svg, icon-192.png, icon-512.png, icon-maskable-512.png
│   └── img/                          # Foto menu teroptimasi untuk cache offline (< 450 KB total)
└── README.md
```

## 2. Akun Demo Default (Wajib Diganti Sebelum Operasional!)
| Role | User ID | Nama | PIN Default | Hak Akses |
|---|---|---|---|---|
| `OWNER` | `USR-OWNER` | Ardian (Owner) | `991122` | Akses penuh semua modul, Laporan, Audit Log, Menu/Resep, Pengaturan |
| `MANAGER` | `USR-MGR` | Siti Rahma (Manager) | `445566` | Kasir, Nota, KDS, Inventori, Shift, Void/Refund/Diskon (PIN), Rekap |
| `CASHIER` | `USR-CSH` | Budi Santoso (Kasir) | `112233` | Kasir, Hold Bill, Lihat KDS, Buka/Tutup Shift, Petty Cash |
| `BARISTA` | `USR-BAR` | Dina Putri (Barista) | `778899` | Layar penuh KDS (`QUEUED → PREPARING → READY → SERVED`) |

> Untuk mengganti PIN: jalankan di Apps Script Editor `Logger.log(hashPin('PINBARU'))`, lalu tempel hash-nya ke kolom `pin_hash` tab `Users` dengan awalan tanda petik `'`. Setelah go-live, ubah `show_demo_pin_hint` menjadi `FALSE` di tab `Pengaturan`.

---

## 3. Langkah Setup Google Sheets & Apps Script Backend
1. **Buat akun Google khusus** Aruntala Caffe dan aktifkan **Verifikasi 2 Langkah (2FA)**. Hanya akun ini yang diberi akses Edit ke database.
2. Buat file Google Sheets baru bernama **`Aruntala_Caffe_POS_DB`**.
3. Buka **File → Setelan → Lokal: Indonesia → Zona waktu: `(GMT+07:00) Waktu Indonesia Barat / Asia/Jakarta`**.
4. Klik **Ekstensi → Apps Script**.
5. Di pengaturan proyek Apps Script (ikon roda gigi), centang **Tampilkan file manifes "appsscript.json" di editor**.
6. Salin isi [backend/appsscript.json](file:///Users/user/Documents/Aruntala%20Coffe/aruntala-pos/backend/appsscript.json) dan [backend/Code.gs](file:///Users/user/Documents/Aruntala%20Coffe/aruntala-pos/backend/Code.gs) ke editor Apps Script lalu klik **Simpan**.
7. Pilih fungsi **`setupDB`** di toolbar lalu klik **Jalankan**. Setujui izin Spreadsheet & Drive.
8. Buka **Log Eksekusi** dan salin nilai **`API_SECRET_TOKEN`** (`ARTL-...`).
9. Klik **Terapkan → Deployment baru → Jenis: Aplikasi Web**:
   - **Jalankan sebagai**: `Saya (Me)`
   - **Yang memiliki akses**: `Siapa saja (Anyone)`
   - Salin **URL Aplikasi Web** (`https://script.google.com/macros/s/.../exec`).
10. **Pasang backup otomatis mingguan**: jalankan fungsi **`setupWeeklyBackupTrigger`** satu kali (backup salinan file otomatis setiap Minggu pukul 02:00 WIB ke folder Drive `Aruntala_Caffe_POS_Backup`).

> **Catatan keamanan API**: Semua permintaan POST dikirim dengan `Content-Type: text/plain;charset=utf-8` berisi JSON agar terhindar dari preflight CORS, dilindungi `API_SECRET_TOKEN` di `PropertiesService`, dan setiap operasi tulis memakai `LockService.getScriptLock()`.

---

## 4. Deploy Frontend PWA (Hosting HTTPS Statis)
Folder `aruntala-pos/` siap di-deploy tanpa build step ke:
- **Cloudflare Pages / Netlify**: hubungkan repo GitHub atau drag-and-drop isi folder `aruntala-pos/` (Build command: kosong, Output dir: `/`).
- **Vercel**: Framework Preset `Other`, Root Directory `/`.
- **GitHub Pages**: Push repo ke GitHub, buka **Settings → Pages → Source: Deploy from branch `main` / `(root)`**.

Setelah URL HTTPS aktif:
1. Buka aplikasi di Chrome tablet → Login sebagai **OWNER** (`991122`).
2. Masuk ke menu **Atur (Settings)** → masukkan **URL Web App Apps Script** & **Secret Token** → klik **Simpan Koneksi** → **Tes Ping** → **Sinkronkan Menu**.

---

## 5. Mode Kiosk Tablet (Android & iPad)
- **Android Tablet (Rekomendasi Utama)**:
  1. Buka URL HTTPS di Chrome → menu `⋮` → **Tambahkan ke layar utama / Install App** (berjalan fullscreen landscape).
  2. Aktifkan **App Pinning** (*Pengaturan → Keamanan → Penyematan Aplikasi*) atau gunakan **Fully Kiosk Browser** (set Start URL ke PWA, Keep Screen On, Disable Zoom, Landscape Lock).
- **iPad**:
  1. Buka di Safari → **Share → Add to Home Screen**.
  2. Aktifkan **Guided Access** (*Settings → Accessibility → Guided Access*) dan kunci rotasi ke Landscape.

---

## 6. Koneksi Printer Thermal (58mm / 80mm) & Laci Uang RJ11 Tanpa Popup
Karena PWA berjalan di HTTPS, browser memblokir fetch HTTP langsung ke IP LAN printer (*mixed content*). Gunakan salah satu solusi teruji berikut di menu **Atur → Printer Thermal**:

1. **RawBT Android (Paling stabil & direkomendasikan untuk Bluetooth / USB / LAN)**:
   - Install aplikasi **RawBT Print Service** dari Play Store, pasangkan printer thermal Bluetooth/USB/LAN (Static IP `192.168.1.100:9100`).
   - Di Pengaturan POS, pilih Mode Cetak: **`RawBT Android`**. Struk keluar otomatis melalui `rawbt:base64,...` tanpa popup print browser & bebas mixed content!
2. **WebUSB OTG (Tanpa popup setelah izin pertama)**:
   - Sambungkan kabel USB OTG printer thermal ke tablet Android → pilih mode **`WebUSB OTG Langsung`** di Chrome.
3. **WebBluetooth BLE**:
   - Untuk printer thermal Bluetooth Low Energy yang mendukung GATT write characteristic.
4. **Print Bridge Lokal HTTPS / Epson ePOS SDK**:
   - Jalankan service print bridge lokal (contoh Node/Python lokal dengan sertifikat TLS lokal di PC kasir / Raspberry Pi) yang menerima JSON `{ ip, port, data_base64 }` lalu mengirim bytes ESC/POS mentah ke port TCP `9100`.
5. **Laci Uang RJ11**:
   - Hubungkan kabel RJ11 laci ke port belakang printer thermal. Perintah pulse ESC/POS (`1B 70 00 19 FA`) dikirim **khusus saat pembayaran mengandung `CASH`** (atau lewat tombol *Buka Laci Manual* yang otomatis masuk `Audit_Log`).

---

## 7. Panduan Arsip Tutup Buku Bulanan / Kuartalan
1. Di akhir bulan/kuartal, buka `Aruntala_Caffe_POS_DB` → **File → Buat salinan** sebagai `Aruntala_Caffe_POS_DB_ARSIP_2026-12` di folder `Aruntala_Arsip`.
2. Simpan juga ekspor CSV/JSON cadangan dari tablet kasir (**Atur → Ekspor Cadangan JSON Lengkap**).
3. Verifikasi `Rekap_Harian` untuk rentang tanggal bulan tersebut dan cocokkan saldo akhir kas fisik dengan tab `Shift`.
4. Jika jumlah baris `Transaksi` / `Detail_Item` / `Log_Stok` mulai melewati **25.000 baris**, salin baris kuartal lama ke spreadsheet arsip, lalu sisakan hanya baris saldo stok berjalan (tulis satu baris `OPNAME` / `CALIBRATION` stok awal periode baru di `Log_Stok` agar `SUMIF` di `Bahan_Baku` tetap akurat!).

---

## 8. Checklist Uji Operasional (UAT 22 Skenario Campur)
- [ ] **1.** Login `OWNER` (`991122`), `MANAGER` (`445566`), `CASHIER` (`112233`), `BARISTA` (`778899`) via numpad layar; pastikan `BARISTA` hanya melihat KDS.
- [ ] **2.** Login `CASHIER`, pastikan menu `Laporan` dan `Atur` tidak muncul.
- [ ] **3.** Buka shift baru dengan rincian pecahan uang (misal Rp50.000×4 + Rp10.000×10 = Rp300.000).
- [ ] **4.** Transaksi **Dine-in Tunai**: Kopsu Regular + Uang Pas → cek laci RJ11 terbuka & `Log_Stok` memotong biji kopi, fresh milk, aren, cup 12oz, lid, es batu.
- [ ] **5.** Transaksi **Dine-in Tunai** dengan **pembulatan otomatis Rp100/Rp500** dan tombol cepat `Rp50.000` / `Rp100.000` → cek kembalian akurat.
- [ ] **6.** Transaksi **Substitusi Oat Milk** (`Kopsu Iced Regular` + `Oat Milk` + `Less Sugar`) → pastikan `Fresh Milk` **tidak terpotong** dan `Oat Milk` terpotong!
- [ ] **7.** Transaksi **Substitusi Soy Milk + Extra Shot Espresso** → cek `harga_tambah` (+Rp6.000 + Rp7.000) & HPP snapshot akurat.
- [ ] **8.** Transaksi **Takeaway** dengan **catatan barista** (`Pisah es, tanpa gula`) → cek tampil merah di KDS & Tiket Bar.
- [ ] **9.** Transaksi **Delivery / Ojol** → pastikan harga otomatis berubah ke `harga_ojol` tanpa duplikasi menu.
- [ ] **10.** **Open Bill / Hold Order** (Meja 03) → keluar ke menu lain → buka kembali dari tab `Nota → Open Bills` → tambah Butter Croissant → cetak **Check Bill** ("TAGIHAN SEMENTARA — BELUM LUNAS") → bayar lunas.
- [ ] **11.** **Validasi QRIS Statis**: pilih QRIS → pastikan tombol *Selesaikan Transaksi* **terkunci** sebelum centang konfirmasi mutasi/Soundbox dicentang → isi RRN 6 digit → bayar.
- [ ] **12.** **Split Payment**: total Rp55.000 dibayar `CASH:20000|QRIS:35000` → pastikan format `rincian_bayar` benar & muncul di `Rekap_Harian` terpisah.
- [ ] **13.** **Promo / Happy Hour**: terapkan `ARUNTALA10K` (min Rp60.000) & cek penolakan otomatis bila di bawah minimal belanja.
- [ ] **14.** **Diskon Manual oleh Kasir**: pastikan aplikasi memaksa popup PIN `OWNER`/`MANAGER` + alasan wajib dan tercatat di `Audit_Log`.
- [ ] **15.** **Member & Poin**: tambah member baru `0812xxxx` (pastikan angka 0 di depan utuh di Google Sheets!) → checkout → cek poin bertambah.
- [ ] **16.** **Cetak Ulang (`COPY`)**: reprint transaksi lunas → pastikan ada watermark `COPY` dan tercatat `REPRINT_STRUK` di `Audit_Log`.
- [ ] **17.** **Tiket Bar & Kitchen terpisah**: 1 pesanan berisi Kopsu (`BAR`) + Croissant (`KITCHEN`) → cek 2 tiket terpisah & status KDS `QUEUED → PREPARING → READY → SERVED`.
- [ ] **18.** **Void dengan PIN Atasan**: void nota lunas dengan alasan + PIN `MANAGER`, centang *Kembalikan stok* → cek `Log_Stok` bertambah `VOID_RETURN` & `Audit_Log` terisi.
- [ ] **19.** **Inventori**: lakukan `PURCHASE` (konversi karton ke ml + harga avg baru), `WASTE`, `OPNAME`, dan toggle cepat **Sold Out** pada `Tiramisu Cake`.
- [ ] **20.** **Petty Cash (`Kas_Laci`)**: catat `OUT` beli es batu Rp25.000 & `IN` modal tambahan Rp50.000.
- [ ] **21.** **Tes Putus Wi-Fi (Offline Mode)**: matikan Wi-Fi tablet → indikator berubah kuning → buat 3 transaksi (tunai, QRIS, split) → pastikan struk tetap tampil & stok lokal berkurang → hidupkan Wi-Fi → pastikan **batch sync** otomatis mengirim 3 nota tanpa duplikasi `tx_id`.
- [ ] **22.** **Blind Close Shift**: input `kas_fisik_input` (ekspektasi sistem tersembunyi!) → kirim → verifikasi `estimasi_kas = modal_awal + tunai + kas_masuk - kas_keluar - refund_tunai` & salin laporan WhatsApp Owner.
