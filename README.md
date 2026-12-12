# PhotoDrop — Panduan Pemakaian

PhotoDrop membuat customer bisa **mengirim foto dari HP mereka sendiri** ke booth. Di PC booth, operator memilih template lalu mencetak. Foto juga bisa dikirim ke QBooth untuk diproses AI.

Satu file `PhotoDrop.exe`, **portable**: tanpa install, tanpa internet. Semua data disimpan di folder yang sama dengan EXE.

---

## 1. Apakah QBooth harus dijalankan?

**Tidak.** PhotoDrop berdiri sendiri. Ada dua cara pakai:

| Cara | Perlu QBooth? | Cocok untuk |
|---|---|---|
| **A. PhotoDrop saja** | Tidak | Foto customer + frame/template + print. Paling simpel. |
| **B. PhotoDrop + QBooth Automation Studio** | Ya: **Automation Studio** (lisensi Advanced/Pro). **Tidak** perlu menyalakan event. | Foto customer diproses dengan template QBooth (AI Online, AI Offline/Face Swap, Photo Studio, Collage 1 foto), lalu dicetak oleh QBooth. |

> Jangan jalankan **event** QBooth dan PhotoDrop **di printer yang sama pada waktu yang sama**, karena keduanya akan berebut printer. Pakai salah satu, atau pisahkan printernya.

---

## 2. Yang dibutuhkan

- PC Windows 10/11 (PC booth).
- **HP customer dan PC booth di jaringan Wi-Fi yang sama.** Pilih salah satu:
  - Wi-Fi venue, atau
  - **Mobile hotspot** Windows di PC booth (Settings → Network → Mobile hotspot). Cara ini paling aman dan tidak bergantung pada Wi-Fi venue.
- Printer foto yang sudah terpasang dan menjadi **printer default** Windows (untuk cara A).
- Microsoft Edge (sudah ada di Windows).

---

## 3. Pertama kali dipakai

1. Ekstrak `PhotoDrop.zip` ke folder mana saja, misalnya `D:\PhotoDrop\`. Bisa juga di flashdisk.
2. Klik dua kali **`PhotoDrop.exe`**.
3. Kalau muncul **Windows protected your PC** (SmartScreen), klik **More info → Run anyway**. Ini muncul karena EXE belum ditandatangani.
4. Kalau muncul **Windows Defender Firewall**, centang **Private networks**, lalu klik **Allow access**.
   - **Penting:** tanpa izin ini, HP customer tidak bisa terhubung.
5. Layar booth akan terbuka penuh (Edge kiosk). Di sebelah kiri ada **QR code**.
   - Tidak ada jendela hitam (CMD). PhotoDrop jalan di belakang, dengan ikon 💧 di **tray taskbar** (pojok kanan bawah, dekat jam). Kalau tidak terlihat, klik panah **^** di tray.
6. Uji dengan HP Anda: sambungkan ke Wi-Fi yang sama → scan QR → kirim 1 foto → foto harus muncul di layar booth.

Saat pertama kali jalan, PhotoDrop membuat beberapa folder dan file di sebelah EXE:

```
PhotoDrop.exe
config.json      ← pengaturan (lihat bagian 7)
templates\       ← template cetak (bisa ditambah/diubah)
data\inbox\      ← foto dari HP customer (otomatis terhapus setelah 24 jam)
data\output\     ← arsip setiap hasil print
data\photodrop.log ← catatan kerja PhotoDrop (buka dari menu tray → Buka log)
```

### Ikon PhotoDrop di tray

Server PhotoDrop dikontrol dari ikon 💧 di tray taskbar. **Klik kanan** ikonnya untuk membuka menu:

| Menu | Fungsi |
|---|---|
| **● Server jalan · port 3960** (baris paling atas) | Status server. Bisa juga: **○ Server mati**, atau **⚠ Port 3960 dipakai program lain**. Ikon berwarna = jalan, abu-abu = mati. Arahkan mouse ke ikon untuk melihat status tanpa membuka menu. |
| **Buka layar booth** | Membuka layar booth lagi (sama dengan klik dua kali ikonnya). Kalau server mati, server dinyalakan dulu. |
| **Nyalakan server** / **Matikan server** | Saat mati, HP tidak bisa mengirim foto. Layar booth tetap terbuka. |
| **Restart server** | Matikan lalu nyalakan lagi, sambil membaca ulang `config.json`. Pakai ini setelah mengubah `config.json` (port, PIN, folder) atau menambah template. |
| **Buka folder PhotoDrop** / **Buka log** | Membuka folder EXE, atau `data\photodrop.log` di Notepad. |
| **Keluar PhotoDrop** | Mematikan server dan menutup PhotoDrop sepenuhnya (ada konfirmasi). |

- **Alt+F4** hanya menutup layar booth. Server tetap jalan di tray. Untuk membuka layar lagi, klik dua kali ikon tray atau klik dua kali `PhotoDrop.exe`.
- Menjalankan `PhotoDrop.exe` dua kali tidak membuat PhotoDrop kedua. Yang sudah jalan hanya membuka layar booth.
- **Restart server** dan **Keluar PhotoDrop** juga ada di layar booth: ⚙️ → PIN → tombol di kanan atas area admin.
- Bahasa menu tray mengikuti bahasa Windows (Inggris, Indonesia, atau Mandarin).

---

## 4. Cara pakai: customer (di HP)

1. Sambungkan HP ke Wi-Fi booth. Kalau `wifiSsid` sudah diisi di `config.json`, cukup scan QR Wi-Fi di layar.
2. Scan **QR code** di layar booth. Halaman PhotoDrop terbuka di browser HP, tanpa perlu install aplikasi.
3. **Pilih frame.** HP menampilkan frame yang diizinkan admin (lihat bagian 5a), lengkap dengan preview. Pilihannya:
   - Frame PhotoDrop, misalnya Polaroid, Photo Strip (3 foto), atau Grid 4 foto.
   - **✨ Foto AI** (template AI QBooth). Pilihan ini muncul setelah template AI disimpan sekali di ⚙️ → **✨ Template AI**.
4. Tekan **Pakai frame ini**.
5. Tambahkan foto lewat **📷 Ambil Foto** atau **🖼️ Pilih dari Galeri**, sebanyak yang dibutuhkan frame (Polaroid 1, Strip 3, Grid 4).
   - Preview di HP langsung menampilkan fotonya di dalam frame, sama dengan hasil cetaknya.
   - Ketuk foto untuk menghapusnya, lalu tambahkan foto lain.
6. Isi nama (opsional), lalu tekan **Kirim ke Booth**. Setelah muncul "Foto terkirim!", customer menuju booth.
7. Untuk **✨ Foto AI**, HP menampilkan status fotonya: menunggu operator, antre, sedang diolah AI, lalu sudah jadi. Kalau Automation memakai **Auto Upload Web QR**, muncul tombol **⬇️ Download foto AI-ku** (lihat bagian 6). Halaman boleh ditutup: saat dibuka lagi dalam 1 jam, statusnya muncul lagi.

QR code berganti otomatis (default 30 menit). Kalau customer membuka QR lama, akan muncul pesan untuk scan ulang.

Halaman HP otomatis memakai bahasa HP customer (English, Indonesia, atau 中文). Customer bisa menggantinya lewat tombol **English · Indonesia · 中文** di pojok kanan atas.

---

## 5. Cara pakai: operator (layar booth)

Layar booth hanya berisi QR code, **Pesanan masuk**, dan tombol Print. Pengaturan ada di area admin yang tersembunyi (bagian 5a).

1. Setiap kiriman dari HP muncul sebagai satu **pesanan**: frame pilihan customer yang sudah berisi fotonya, beserta nama dan jam.
   - Pesanan baru langsung tampil di kanan, siap dicetak, kecuali operator sedang menangani pesanan lain yang belum dicetak.
   - Tanda **2/3 …** artinya foto masih dalam proses dikirim.
2. Klik pesanan untuk menampilkannya di kanan. Frame pilihan customer sudah terpilih. Operator tetap boleh mengganti frame.
3. **Pesanan frame:** atur jumlah **copy** dengan − / +, lalu tekan **🖨️ Print**.
   - Dengan mode kiosk (default), print langsung keluar di **printer default** tanpa dialog.
   - Ukuran kertas: 4×6 inci, otomatis portrait atau landscape sesuai template.
4. **Pesanan AI** (✨): tekan **✨ Kirim ke QBooth AI**. QBooth yang memproses dan mencetaknya (bagian 6).
5. Pesanan yang sudah dicetak atau dikirim diberi tanda **✓ Dicetak** atau **✓ Dikirim ke AI** dan tampil redup. Pesanan masih bisa dicetak ulang.
6. Arahkan kursor ke pesanan, lalu klik 🗑 untuk menghapusnya.

Bahasa layar booth dipilih di **🌐 Bahasa**, di bawah kiri: English, Indonesia, atau 中文. Pilihan ini diingat, dan tidak mengubah bahasa di HP customer.

## 5a. Area admin (⚙️)

Tombol **⚙️** di pojok kiri bawah layar booth membuka area admin. Area ini dikunci dengan **PIN operator**.

- PIN default **1234**. Ganti di `config.json` (`"pin"`), lalu pilih **Restart server** di menu tray.
- Masukkan PIN di keypad yang muncul. Keyboard angka juga bisa dipakai.
- Setelah 5 kali salah, keypad harus menunggu 60 detik.
- Area admin tertutup dan terkunci lagi saat menekan **✕ Tutup admin**, atau setelah 3 menit tidak disentuh. Perubahan yang belum disimpan akan hilang.

Di kanan atas area admin ada tombol **🔄 Restart server** (membaca ulang `config.json`), **⏻ Keluar PhotoDrop**, dan **✕ Tutup admin**.

Isi area admin:

| Tab | Fungsi |
|---|---|
| **📱 Template HP** | Pilih frame mana saja yang tampil di HP customer, termasuk **✨ Foto AI**. Ketuk untuk tampil atau sembunyi, lalu **💾 Simpan**. Booth tetap bisa memakai semua frame. Template baru di folder `templates\` otomatis tampil. |
| **✨ Template AI** | Editor template AI QBooth (bagian 6a). |

---

## 6. Cara pakai: dengan QBooth AI (cara B)

PhotoDrop mengirim foto pilihan operator ke **Automation Studio** QBooth. QBooth kemudian memproses foto dengan template AI dan mencetaknya.

**Setup sekali di QBooth:**

1. Buka QBooth → **Automation** (menu kiri). Fitur ini butuh lisensi **Advanced** atau **Pro**.
2. **Template → Open → Browse File**: pilih file **`PhotoDrop-AI.qso`** di folder PhotoDrop. File ini dibuat oleh PhotoDrop saat Anda pertama kali menekan **Simpan template** di area admin ⚙️ → **✨ Template AI** (lihat bagian 6a). Boleh juga template QBooth lain yang memakai **1 foto**, tapi template itu tidak bisa diedit dari PhotoDrop.
   - **Overlay** di Automation set ke **Auto**, supaya frame dari template yang dipakai.
3. **Folders → Source Folder**: pilih folder **`to-qbooth`** di dalam folder PhotoDrop. Lokasi lengkapnya ada di ⚙️ → **✨ Template AI** → kartu **Folder Automation QBooth**, dengan tombol **Salin path**.
   - **Jangan** pilih folder `data` PhotoDrop (atau `data\inbox`). Automation akan mengambil setiap foto sebelum operator mengirimnya, dan memakai kredit AI. Layar booth menampilkan peringatan merah kalau ini terjadi.
4. **Folders → Result Folder**: pilih folder **`results`** di dalam folder PhotoDrop (dibuat otomatis), atau folder lain.
5. **Options → Auto Print Result**: nyalakan. Pastikan printer sudah diatur di Settings QBooth.
6. **Timing → Delay Between Process**: isi 1–5 detik.
   - **Options → Auto Upload Web QR**: nyalakan kalau customer boleh mendownload hasil AI. Web QR harus sudah diatur di Settings QBooth.
   - **Result File Format**: pilih **Input Name** (prefix bebas, misalnya `AI`). Dengan cara ini PhotoDrop bisa mengenali hasil foto customer dan menampilkan link download-nya di HP. Dengan format **Auto**, link tidak bisa dicocokkan, jadi HP hanya menampilkan "sudah dicetak".
7. Tekan **Start Automation**. Badge harus berubah hijau: **Automation is ON**.

**Setup sekali di PhotoDrop:**

1. Simpan template AI sekali di ⚙️ → **✨ Template AI** (bagian 6a). Setelah itu **✨ Foto AI** muncul sebagai pilihan di HP dan di daftar template booth.
2. Folder default-nya `to-qbooth` (Source) dan `results` (Result) di dalam folder PhotoDrop, dibuat otomatis. Untuk memakai folder lain: ⚙️ → **✨ Template AI** → kartu **Folder Automation QBooth** → **📁 Pilih…** atau ketik path-nya → **💾 Simpan folder**. Tombol **Default** mengembalikan ke folder di dalam PhotoDrop. Lalu pilih folder yang sama di Automation.
3. Kalau QBooth dan PhotoDrop ada di satu layar, ubah juga `"openBooth": false`. Lalu buka `http://localhost:3960/` di browser biasa (bukan layar penuh). Ini perlu karena jendela proses Automation muncul di atas layar.

**Saat acara:**

1. Customer memilih **✨ Foto AI** di HP, lalu mengirim 1 foto.
2. Operator klik pesanan itu di layar booth, lalu tekan **✨ Kirim ke QBooth AI**.
3. QBooth memproses foto itu (AI, frame), lalu mencetaknya otomatis.
4. Dengan Auto Upload Web QR, PhotoDrop membaca link hasil upload dari `C:\QBooth\qr_manifest\web` dan menampilkannya sebagai tombol download di HP customer. Di layar booth, pesanan AI yang dipilih juga menampilkan **QR download** besar, jadi customer bisa scan langsung dari layar.

Catatan:
- **Setiap foto yang dikirim ke AI Online memakai kredit AI.** Karena itu foto dikirim manual oleh operator, tidak otomatis.
- Foto asli yang sudah diproses dipindah QBooth ke subfolder `done` (berhasil) atau `error` (gagal) di dalam Source Folder.
- Tombol **Print** PhotoDrop (template PhotoDrop sendiri) tetap bisa dipakai untuk foto tanpa AI.

## 6a. Mengatur template AI dari PhotoDrop

Area admin ⚙️ → **✨ Template AI** adalah versi ringkas Online Studio QBooth. Semua pengaturan template AI bisa dilakukan dari sini, tanpa membuka Online Studio. Cover template ini juga dipakai sebagai gambar pilihan **✨ Foto AI** di HP customer.

- **Model**: daftar model Built-in (token QBooth), diambil dari QBooth di PC ini. Default **GPT Image 2.5 Flare**, kualitas **Low** (9 token per foto).
- **Prompt** dan negative prompt.
- **Rasio**: Original (ikut foto), atau rasio yang didukung model.
- **Frame**: Default QBooth (overlay global), tanpa frame, atau PNG transparan sendiri.
- **Cover**: gambar contoh yang tampil di galeri dan pilihan template QBooth. Gambar besar otomatis diperkecil.

Tekan **💾 Simpan template**. Automation membaca template ulang untuk setiap foto, jadi foto berikutnya langsung memakai pengaturan baru. QBooth tidak perlu direstart.

Catatan:
- File template ada di `PhotoDrop-AI.qso`, di samping `PhotoDrop.exe`. Tombol **Salin path** menyalin lokasinya untuk dipilih di Automation.
- Setiap simpan membuat cadangan `PhotoDrop-AI.qso.bak`.
- Dynamic prompt tidak tersedia, karena Automation tidak bisa memakainya.
- Model memakai daftar dari `C:\QBooth\settings\cloud_ai_models.json`. Kalau QBooth terpasang di folder lain, isi `qboothDir` di `config.json`.

---

## 7. Pengaturan — `config.json`

Buka dengan Notepad. **Tutup PhotoDrop dulu**, simpan, lalu jalankan lagi.

| Kunci | Default | Keterangan |
|---|---|---|
| `eventTitle` | `PhotoDrop` | Judul di layar HP, layar booth, dan template (`{title}`). |
| `port` | `3960` | Port server. Ganti hanya kalau bentrok dengan aplikasi lain. |
| `publicHost` | `""` | Alamat di QR. Kosong = otomatis (Mobile hotspot diutamakan, lalu Wi-Fi). Isi manual, misalnya `"192.168.1.20"`, kalau QR menunjuk ke alamat yang salah. |
| `tokenMinutes` | `30` | Berapa lama sebuah QR berlaku. |
| `maxUploadMB` | `15` | Batas ukuran per foto. |
| `keepHours` | `24` | Foto di `data\inbox` dihapus otomatis setelah sekian jam. |
| `printMode` | `browser` | `browser` = print langsung ke printer default. `hotfolder` = simpan file ke `hotFolder` (untuk software printer DNP, Citizen, dll.). |
| `hotFolder` | `""` | Folder tujuan untuk `printMode: "hotfolder"`. Satu file per copy. |
| `qboothFolder` | `""` | Source Folder Automation Studio QBooth (cara B). Kosong = folder `to-qbooth` di samping EXE. Bisa diatur di ⚙️ → Template AI. |
| `qboothResultFolder` | `""` | Result Folder yang disarankan untuk Automation (PhotoDrop hanya membuat foldernya). Kosong = folder `results` di samping EXE. |
| `qboothTemplate` | `""` | File template AI (.qso) yang diedit di ⚙️ → **Template AI**. Kosong = `PhotoDrop-AI.qso` di samping EXE. |
| `qboothDir` | `C:\\QBooth` | Folder instalasi QBooth, untuk membaca daftar model AI dan link download Web QR. |
| `wifiSsid` / `wifiPassword` | `""` | Kalau diisi, layar booth menampilkan QR untuk join Wi-Fi. |
| `openBooth` | `true` | Buka layar booth (Edge layar penuh) saat EXE dijalankan. |
| `kioskPrinting` | `true` | Print tanpa dialog. Isi `false` kalau mau memilih printer atau ukuran kertas setiap kali print. |
| `pin` | `"1234"` | PIN operator untuk area admin ⚙️. Angka saja. |
| `phoneHidden` | `[]` | Frame yang tidak ditampilkan di HP (nama file template tanpa `.json`; `"ai"` = Foto AI). Diatur dari ⚙️ → **Template HP**. |

Path di JSON memakai `\\`, misalnya `"D:\\Folder\\Sub"`.

`config.json` bisa berisi password Wi-Fi. Jangan dibagikan.

---

## 8. Membuat template sendiri

Satu file `.json` di folder `templates\` = satu template. Urutan tampilan mengikuti nama file. Setelah menambah template, pilih **Restart server** di menu tray.

Ukuran dalam pixel: **1200×1800 = 4×6 inci portrait**, **1800×1200 = landscape** (300 dpi).

```json
{
  "name": "Frame Wedding",
  "width": 1200, "height": 1800,
  "background": "#ffffff",
  "overlay": "wedding.png",
  "slots": [ { "x": 80, "y": 80, "w": 1040, "h": 1300, "radius": 0 } ],
  "texts": [
    { "text": "{title}", "x": 600, "y": 1560, "size": 96, "font": "Georgia, serif",
      "weight": "bold", "color": "#222", "align": "center" }
  ]
}
```

- **`slots`**: kotak tempat foto. Foto di-crop supaya penuh. `photo: 0` = foto pilihan pertama, `1` = kedua, dan seterusnya.
- **`overlay`**: PNG transparan (taruh di folder `templates\`), dipasang **di atas** foto. Cara paling mudah membuat frame: desain di Canva/Photoshop ukuran 1200×1800, kosongkan (transparan) bagian foto, lalu samakan posisi slot dengan lubangnya.
- **`texts`**: `{title}`, `{date}`, `{name}` (nama customer). `align`: `left` / `center` / `right`. `shadow: true` untuk teks di atas foto.
- **`paper`** (opsional): ukuran kertas dalam inci, misalnya `{ "w": 2, "h": 6 }`.
- **`name`** boleh satu teks, atau tiga bahasa sekaligus: `{ "en": "Wedding Frame", "id": "Frame Wedding", "zh": "婚礼相框" }`.

Lima contoh bawaan: Polaroid, Full Foto (landscape), Photo Strip, Grid 4 Foto, Classic Frame.

---

## 9. Masalah yang sering terjadi

| Masalah | Solusi |
|---|---|
| HP tidak bisa membuka halaman setelah scan QR | HP belum di Wi-Fi yang sama, atau Firewall memblokir. Buka *Windows Defender Firewall → Allow an app* lalu centang PhotoDrop (Private). Wi-Fi venue kadang memblokir komunikasi antar perangkat ("client isolation"); pakai Mobile hotspot PC. |
| QR menunjuk ke alamat yang salah | Isi `publicHost` di `config.json` dengan IP PC booth (cek dengan `ipconfig`). |
| "QR code ini sudah tidak berlaku" | Customer memakai QR lama atau screenshot QR. Minta scan ulang dari layar. |
| Muncul dialog print | `kioskPrinting` = `false`, atau Edge lain sudah terbuka sebelumnya. Tutup semua Edge lalu jalankan PhotoDrop lagi. |
| Print keluar di printer yang salah | Mode browser selalu memakai **printer default** Windows. Ubah di Settings → Printers. |
| Ukuran / margin cetak salah | Atur ukuran kertas default di driver printer (4×6 / 6×4, borderless), atau pakai `printMode: "hotfolder"` dengan software printer. |
| **✨ Foto AI** tidak muncul di HP / booth | Template AI belum disimpan di ⚙️ → **✨ Template AI**, atau Foto AI disembunyikan di ⚙️ → **Template HP**. |
| HP menampilkan "Belum ada frame yang tersedia" | Semua frame disembunyikan di ⚙️ → **Template HP**. |
| Foto terkirim ke QBooth tapi tidak diproses | Automation belum di-**Start**, atau Source Folder Automation bukan folder yang tertulis di ⚙️ → **✨ Template AI** → **Folder untuk QBooth**. Lihat tab **Log** di Automation. |
| Tombol download foto AI tidak muncul di HP | Di Automation: **Auto Upload Web QR** belum menyala, **Result File Format** bukan **Input Name**, atau Web QR belum diatur di Settings QBooth. Kalau QBooth tidak di `C:\QBooth`, isi `qboothDir` di `config.json`. |
| Layar booth tertutup / hilang | Klik dua kali ikon PhotoDrop di tray, atau klik dua kali `PhotoDrop.exe` lagi. |
| Ikon tray tidak terlihat | Klik panah **^** di tray. Agar selalu terlihat: Settings → Personalization → Taskbar → Other system tray icons → nyalakan PhotoDrop. |
| Status tray: **⚠ Port 3960 dipakai program lain** | Program lain memakai port itu. Ganti `port` di `config.json` (misalnya `3970`), lalu **Restart server**. |
| PhotoDrop bermasalah, tidak jelas kenapa | Menu tray → **Buka log**. Pesan error ada di baris `ERROR`. |
| "Windows protected your PC" | **More info → Run anyway** (EXE belum ditandatangani). |

---

## 10. Untuk developer

- Source: `server.js` (server Node, tanpa framework), `public\mobile.html`, `public\booth.html`, `public\i18n.js` (teks 3 bahasa), `public\compose.js` (gambar template, dipakai HP dan booth), `public\icon.svg` (ikon), `templates\*.json`.
- Jalankan dari source: `npm install`, lalu `node server.js`, lalu buka `http://localhost:3960/`. Dari source: log ke console, tanpa tray, Edge tidak dibuka otomatis.
- Build EXE: `npm run build` → `dist\PhotoDrop\PhotoDrop.exe` + `dist\PhotoDrop.zip`. Dibuat dengan Node Single Executable (Node 22 + esbuild + postject). Halaman HTML dan template contoh tertanam di dalam EXE. Template baru ditulis ke folder `templates\` saat pertama kali jalan kalau folder itu belum ada. Ikon EXE dibuat dari `public\icon.svg` (sharp + rcedit). Zip dibuat dari salinan bersih di `build\`; `dist\PhotoDrop` hanya diperbarui (EXE, README, templates), jadi `config.json`, `data\`, dan `PhotoDrop-AI.qso` di situ tidak ikut terhapus.
- EXE tanpa console: build mengubah Subsystem di header PE menjadi GUI (2). Log ke `data\photodrop.log` (diganti `.old` setelah 2 MB). Tray = `tray.ps1` (PowerShell + WinForms, tertanam di EXE, ditulis ke `data\` saat jalan); bicara dengan EXE lewat stdin/stdout. Satu instance per folder lewat named pipe `\\.\pipe\PhotoDrop-<hash folder>`; `PhotoDrop.exe --stop|--start|--restart|--exit` mengirim perintah ke yang sedang jalan. `PHOTODROP_TRAY_HIDDEN=1` menjalankan tray tanpa ikon (untuk tes).
- Keamanan: layar booth dan API `/api/booth/*` hanya bisa diakses dari PC itu sendiri (localhost). API `/api/booth/ai*` juga butuh kunci dari PIN operator. HP hanya bisa upload, dengan token QR, cek tipe file, dan batas 30 upload per 10 menit per HP.
