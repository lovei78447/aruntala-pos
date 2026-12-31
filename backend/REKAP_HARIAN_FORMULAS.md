# Dokumentasi Formula Otomatis Tab `Rekap_Harian` (Google Sheets)

Tab `Rekap_Harian` diinisialisasi otomatis oleh fungsi `setupDB()` pada [Code.gs](file:///Users/user/Documents/Aruntala%20Coffe/aruntala-pos/backend/Code.gs). Dokumen ini mencantumkan struktur sel dan formula asli Google Sheets (`SUMIFS`, `COUNTIFS`, `IFERROR`, `QUERY`) untuk audit dan pemeliharaan manual.

> **Penting**: Seluruh waktu di tab `Transaksi` (`waktu_buat`, `waktu_bayar`, `synced_at`) ditulis sebagai string ISO lokal WIB `YYYY-MM-DD HH:mm:ss` (Plain Text) oleh `Code.gs`, sehingga perbandingan tanggal menggunakan string `>= TEXT($B$2,"yyyy-mm-dd")&" 00:00:00"` dan `<= TEXT($D$2,"yyyy-mm-dd")&" 23:59:59"` berjalan konsisten di zona waktu `Asia/Jakarta` tanpa masalah serial date.

## 1. Filter Rentang Tanggal (Baris 2)
| Sel | Label / Fungsi | Nilai Default |
|---|---|---|
| `A2` | Label | `Tanggal Mulai` |
| `B2` | Input Tanggal Mulai | `=TODAY()` |
| `C2` | Label | `Tanggal Akhir` |
| `D2` | Input Tanggal Akhir | `=TODAY()` |
| `F2` | Batas Bawah String (helper) | `=TEXT(B2,"yyyy-mm-dd")&" 00:00:00"` |
| `G2` | Batas Atas String (helper) | `=TEXT(D2,"yyyy-mm-dd")&" 23:59:59"` |

## 2. Ringkasan Keuangan Utama (Baris 4–15, Kolom A–B)
| Baris | Metrik (Kolom A) | Formula Google Sheets (Kolom B) |
|---|---|---|
| 5 | Omzet Kotor (Subtotal PAID) | `=SUMIFS(Transaksi!$K$2:$K,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 6 | Total Diskon | `=SUMIFS(Transaksi!$L$2:$L,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 7 | Total Pajak (PB1) | `=SUMIFS(Transaksi!$N$2:$N,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 8 | Service Charge | `=SUMIFS(Transaksi!$X$2:$X,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 9 | Pembulatan Tunai | `=SUMIFS(Transaksi!$O$2:$O,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 10 | Omzet Bersih (Grand Total) | `=SUMIFS(Transaksi!$P$2:$P,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 11 | Total HPP (COGS) | `=SUMIFS(Transaksi!$Q$2:$Q,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 12 | Estimasi Laba Kotor | `=B10-B7-B8-B11` |
| 13 | Margin Laba Kotor (%) | `=IFERROR(B12/(B5-B6),0)` |
| 14 | Jumlah Struk PAID | `=COUNTIFS(Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)` |
| 15 | Average Order Value (AOV) | `=IFERROR(B10/B14,0)` |
| 16 | Total Struk VOID / REFUND | `=COUNTIFS(Transaksi!$J$2:$J,"VOIDED",Transaksi!$E$2:$E,">="&$F$2,Transaksi!$E$2:$E,"<="&$G$2)+COUNTIFS(Transaksi!$J$2:$J,"REFUNDED",Transaksi!$E$2:$E,">="&$F$2,Transaksi!$E$2:$E,"<="&$G$2)` |

> Catatan kolom `Transaksi`: `E`=waktu_buat, `F`=waktu_bayar, `G`=kanal, `J`=status, `K`=subtotal, `L`=diskon_total, `N`=pajak, `O`=pembulatan, `P`=grand_total, `Q`=total_hpp, `R`=rincian_bayar, `X`=service_charge.

## 3. Rincian per Kanal Penjualan (Baris 18–22, Kolom A–C)
- `DINE_IN`, `TAKEAWAY`, `DELIVERY`
- Jumlah Struk (Kolom B):
  `=COUNTIFS(Transaksi!$J$2:$J,"PAID",Transaksi!$G$2:$G,A20,Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)`
- Omzet Bersih (Kolom C):
  `=SUMIFS(Transaksi!$P$2:$P,Transaksi!$J$2:$J,"PAID",Transaksi!$G$2:$G,A20,Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)`

## 4. Rincian per Metode Bayar (Mendukung Split Payment `CASH:20000|QRIS:35000`)
Karena kolom `Transaksi!R` berisi string gabungan split payment seperti `CASH:20000|QRIS:35000`, formula mengekstrak nominal tiap metode dengan `REGEXEXTRACT`:
- `CASH` (baris 26, sel `B26`):
  `=IFERROR(SUMPRODUCT((Transaksi!$J$2:$J="PAID")*(Transaksi!$F$2:$F>=$F$2)*(Transaksi!$F$2:$F<=$G$2)*IFERROR(VALUE(REGEXEXTRACT(Transaksi!$R$2:$R,A26&":(\d+)")),0)),0)`
- Berlaku sama untuk `QRIS`, `DEBIT`, `TRANSFER`, `EWALLET`.

## 5. Jam Ramai / Peak Hour (Kolom E–G, Baris 4–20)
Menghitung jumlah struk dan omzet per jam (07:00 hingga 22:00) menggunakan `MID(waktu_bayar,12,2)`:
- Label jam pada `E5`..`E20`: `"07"`..`"22"`
- Jumlah Struk (`F5`):
  `=IFERROR(SUMPRODUCT((Transaksi!$J$2:$J="PAID")*(Transaksi!$F$2:$F>=$F$2)*(Transaksi!$F$2:$F<=$G$2)*(MID(Transaksi!$F$2:$F,12,2)=TEXT(E5,"00"))),0)`
- Omzet (`G5`):
  `=IFERROR(SUMPRODUCT((Transaksi!$J$2:$J="PAID")*(Transaksi!$F$2:$F>=$F$2)*(Transaksi!$F$2:$F<=$G$2)*(MID(Transaksi!$F$2:$F,12,2)=TEXT(E5,"00"))*Transaksi!$P$2:$P),0)`

## 6. Top 10 Menu Terlaris (Kolom I–K, Baris 4–15)
Menggunakan `QUERY` dengan `FILTER` lintas tab `Detail_Item` dan `Transaksi` (hanya `PAID` dalam rentang tanggal):
```excel
=IFERROR(QUERY(FILTER({Detail_Item!$D$2:$D,Detail_Item!$E$2:$E,Detail_Item!$J$2:$J},COUNTIFS(Transaksi!$A$2:$A,Detail_Item!$B$2:$B,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)>0),"SELECT Col1, SUM(Col2), SUM(Col3) WHERE Col1 <> '' GROUP BY Col1 ORDER BY SUM(Col2) DESC LIMIT 10 LABEL Col1 'Menu', SUM(Col2) 'Qty', SUM(Col3) 'Omzet'",0),"Belum ada data transaksi PAID")
```

## 7. 10 Menu Slow Moving (Kolom I–K, Baris 18–29)
```excel
=IFERROR(QUERY(FILTER({Detail_Item!$D$2:$D,Detail_Item!$E$2:$E,Detail_Item!$J$2:$J},COUNTIFS(Transaksi!$A$2:$A,Detail_Item!$B$2:$B,Transaksi!$J$2:$J,"PAID",Transaksi!$F$2:$F,">="&$F$2,Transaksi!$F$2:$F,"<="&$G$2)>0),"SELECT Col1, SUM(Col2), SUM(Col3) WHERE Col1 <> '' GROUP BY Col1 ORDER BY SUM(Col2) ASC LIMIT 10 LABEL Col1 'Menu', SUM(Col2) 'Qty', SUM(Col3) 'Omzet'",0),"Belum ada data transaksi PAID")
```
> Untuk menampilkan juga menu dengan 0 penjualan pada periode tersebut, halaman Laporan Owner di frontend PWA menghitung cross-join seluruh SKU aktif dengan transaksi periode terpilih dan menampilkan menu dengan `Qty = 0` di urutan teratas bagian Slow Moving.
