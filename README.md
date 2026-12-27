# Lofi Station

Radio lofi, timer Pomodoro, suara ambience, Cozy Room, dinding catatan, dan toko kecil dengan rak interaktif. Situs statis (HTML + CSS + JS biasa), tanpa build step, bisa di-install sebagai aplikasi (PWA).

## Isi

| File | Fungsi |
|---|---|
| `index.html` | Live Radio, playlist (lagu file, upload, link), Pomodoro, ambience, Sleep Timer |
| `timer.html` | Timer fokus (menit bisa diatur), notifikasi, daftar tugas |
| `room.html` | Cozy Room: mixer ambience + Sleep Timer + lampu |
| `community.html` | Dinding catatan (tersimpan di perangkat sendiri) |
| `store.html` | Toko tanpa harga: pesan barang, muncul di rak, ketuk untuk berinteraksi |
| `credits.html` | Kredit audio, dibuat otomatis dari `audio/credits.csv` |
| `app.js` | Navigasi tanpa reload, PWA, Pomodoro, catatan, tugas |
| `audio.js` | Mesin audio: ambience, musik, upload, link, Sleep Timer |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA (install dan offline) |

## Deploy ke GitHub Pages

1. Upload **isi** folder ini ke repo (bukan folder pembungkusnya), sehingga `index.html` ada di root.
2. **Settings, Pages**, pilih **Deploy from a branch**, branch `main`, folder `/ (root)`, lalu Save.
3. Setelah update, tekan **Ctrl+Shift+R**. Kalau kamu mengganti file audio dengan **nama yang sama**, naikkan nomor `CACHE` di `sw.js` (misalnya `lofi-station-v17`) supaya pengunjung mendapat file baru.

## Audio

- **Chill Beats**: enam lagu YouTube bawaan (diputar di player resmi YouTube), ditambah file MP3 bila kamu menaruhnya di `audio/music/`. File lokal tampil paling atas dan tetap berbunyi di latar belakang HP. Lagu YouTube berhenti saat halaman tidak terlihat di HP (pembatasan YouTube).
- **Hujan dan Night crickets**: dua slider ini memutar video YouTube (`D8aEHMItxqY` dan `5-UWXylsgag`) di player resmi. Kalau video gagal dimuat, situs memakai file di `audio/ambience/` atau suara bawaan, dan pesannya menyebut kode error YouTube.
- **Ambience lain** (`vinyl`, `fireplace`, `cafe`, `train`, `bird`): file di `audio/ambience/` dengan pemutar native yang lanjut di latar belakang. Selama `cafe.mp3` / `train.mp3` belum ada, situs memakai suara sintetis. Slider Birdsong tersembunyi sampai `bird.mp3` ada.

Menambah file:
1. Taruh di `audio/music/` (lagu) atau `audio/ambience/`.
2. Pastikan ada barisnya di `audio/credits.csv` (kolom: `file,title,author,url,license,attribution`). Halaman Credits hanya menampilkan file yang benar-benar ada, dan baris CC BY dicetak lengkap.

Normalkan file baru supaya volumenya seimbang (butuh ffmpeg):

```bash
ffmpeg -i input.wav -af "loudnorm=I=-20:TP=-1.5:LRA=11" -codec:a libmp3lame -q:a 4 rain.mp3
```

## Lagu dari pengunjung dan link

- **+ Add audio/video**: file audio atau video (suaranya yang diputar), maksimal 150 MB per file dan 30 lagu, disimpan di browser pengunjung (IndexedDB) dan tidak dikirim ke server.
- **+ Add link**: YouTube, YouTube Music, atau Spotify. Diputar dengan player resmi masing-masing.
- **Suggestions**: beberapa link YouTube yang hanya ditambahkan jika pengunjung menekannya.
- **Reset to default** menghapus unggahan dan link, mengembalikan lagu yang dihapus, dan mengatur ulang volume serta ambience.

### Aturan player link (penting)
Player YouTube dan Spotify mengikuti aturan platform: hanya **satu** player aktif, **selalu terlihat** saat memutar (YouTube minimal 200x200 px), dan tombol **Collapse** menjeda player sebelum menyembunyikannya. Karena hanya satu player yang boleh aktif, **Rain, Night crickets, dan lagu YouTube/Spotify tidak bisa menyala bersamaan**: menyalakan salah satunya saat yang lain aktif ditolak dengan pesan yang jelas, dan tidak ada yang diambil alih diam-diam. Lagu file dan upload bisa berjalan bersama hujan atau crickets. Jangan mengubahnya menjadi player tersembunyi yang tetap memutar, karena itu melanggar aturan YouTube. Untuk mematikan seluruh fitur YouTube sekaligus, ubah `YT_ENABLED` menjadi `false` di `audio.js`.

Lagu dari link berhenti saat halaman tidak terlihat di HP (pembatasan YouTube/Spotify di browser mobile). Tombol **↗** membuka link di aplikasinya untuk mendengarkan di latar belakang.

## Sleep Timer dan notifikasi
Sleep Timer (15/30/45/60 menit atau kustom 1 sampai 240) memudarkan semua suara selama 15 detik lalu menghentikannya. Menit Pomodoro bisa diatur di halaman Timer (Focus 1 sampai 120, break 1 sampai 60), dan notifikasi selesai bersifat opt-in.

## Jalankan lokal

**Jangan membuka `index.html` dengan klik dua kali** (alamatnya berawalan `file://` atau `C:/...`). Di mode itu YouTube menolak memutar video dengan **Error 153**, pengecekan file audio gagal, dan fitur PWA mati. Situs sudah menampilkan peringatan kuning kalau terbuka sebagai file.

Cara yang benar:
- Buka alamat GitHub Pages (`https://<username>.github.io/<nama-repo>/`), atau
- Di Windows, klik dua kali **`start-local.bat`** (butuh Python). Ia membuka `http://localhost:8000`. File ini hanya untuk lokal dan sudah diabaikan oleh `.gitignore`, jadi tidak ikut ter-push.

Lewat server lokal sederhana seperti ini, seek di file MP3 panjang bisa terbatas. Di GitHub Pages seek normal.
