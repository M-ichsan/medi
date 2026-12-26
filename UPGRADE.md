# MEDI — Upgrade Fase 1–4: Keamanan, Settings, Story baru & Chat grup

Dokumen ini menjelaskan apa yang berubah, apa yang harus kamu lakukan sebelum deploy, dan cara mengeceknya.

## ⚠️ Baca dulu sebelum deploy

1. **Backup database.** Di MongoDB Atlas: Backup → *Take Snapshot Now* (atau `mongodump`). Kode baru menambah field di data user; backup memastikan kamu selalu bisa balik.
2. **Jalankan lokal dulu** (`npm install`, lalu `npm test`, lalu `node server.js`) dan jalankan *Checklist tes manual* di bawah. Kode ini sudah lolos 29 uji otomatis untuk logika murni dan keamanan routing, tapi **belum pernah dijalankan end-to-end dengan database sungguhan** (lingkungan tempat kode ini ditulis tidak punya MongoDB/npm). Jangan langsung deploy ke user live tanpa tes lokal.
3. **Pastikan `.env` tidak ikut ke repo Hugging Face.** Space bisa publik. Pakai *Settings → Variables and secrets* di Hugging Face untuk `MONGO_URI` dan `CLOUDINARY_*`. Kalau `.env` pernah ter-commit, **ganti password database dan API secret Cloudinary** sekarang.
4. **Anggap password lama sudah terekspos.** Sebelum perbaikan ini, `/api/search` dan `/api/users/recommendations` mengirim dokumen user lengkap (termasuk hash password, dan untuk akun lama mungkin plaintext) ke siapa pun. Setelah deploy, sebaiknya umumkan ke user untuk ganti password.

## Yang diperbaiki

| Masalah lama | Sekarang |
|---|---|
| Identitas = `username` kiriman browser (bisa dipalsukan) | Login membuat **sesi** di server; cookie `medi_sid` (httpOnly, SameSite, Secure) berisi token acak, di database hanya hash-nya. Semua endpoint ambil identitas dari sesi, field `username` dari client diabaikan |
| Hapus akun / edit profil orang lain tanpa login | Hanya akun sendiri; hapus akun wajib konfirmasi password |
| `/api/fix-db`, `/api/admin/reset-lastonline` terbuka | **Dihapus** |
| Hash password & notifikasi bocor lewat search/rekomendasi | Semua respons memakai whitelist field (`lib/serialize.js`) |
| DM bisa dibaca siapa pun, socket bisa `join` sebagai orang lain | Hanya peserta percakapan; socket wajib sesi valid, username socket dari sesi |
| Terima pertemanan tanpa ada request | Hanya bisa kalau request dari orang itu benar-benar ada |
| Register menerima `req.body` mentah, tanpa validasi | Validasi username/password, username unik tanpa peduli huruf besar/kecil |
| Login rentan NoSQL injection, tanpa pembatasan | Tipe input dicek, operator `$` ditolak, 10x gagal → akun dikunci 10 menit, rate limit per IP |
| Password lama plaintext | Di-hash otomatis saat server start (lihat log `[MIGRASI]`) |
| Upload tanpa login, tanpa batas | Wajib login, maks 8 MB, hanya JPG/PNG/GIF/WEBP; `imageUrl` hanya boleh dari Cloudinary akunmu |
| Privasi story hanya disaring di daftar | Dicek di semua endpoint; daftar penonton/like/balasan hanya untuk pemilik |
| XSS lewat teks BBC/notifikasi/username di `innerHTML` | Semua interpolasi user-data dibungkus `mediEscape` / `mediJs` (`public/medi-core.js`) |
| Tanpa header keamanan, CORS `*` | CSP, nosniff, HSTS, Referrer-Policy; CORS dimatikan; cek Origin anti-CSRF (HTTP dan WebSocket) |
| Error mengirim `err.message` ke client | Pesan generik; detail hanya di log server |
| Dockerfile `node:18` + root | `node:22-slim`, jalan sebagai user `node`, ada healthcheck `/healthz` |
| Fitur mute tidak pernah tersimpan (field tidak ada di schema) | Field `muted` ditambahkan; sekarang jalan |

### Fitur baru di fase ini
- **Kode pemulihan** (reset password tanpa email): 8 kode sekali pakai, ditampilkan sekali saat daftar. User lama bisa membuatnya lewat *Edit Profil → RECOVERY CODES*. Lupa password: link **Lupa password?** di halaman login.
- **Logout** (Edit Profil → LOGOUT) dan endpoint `logout-all`.
- **Blokir user** (`/api/users/block`, `/unblock`, `/api/blocked`); blokir dihormati di feed, story, DM, pencarian.
- Alur pertemanan: tombol "Ikuti" → penerima menekan "terima/ikuti balik" → berteman. Kalau dua-duanya saling ikut, otomatis berteman.
- Field `isPrivate` sudah ada di model dan **ditegakkan di server** (feed, post, story, BBC, daftar teman). Tombol untuk menyalakannya ada di fase Settings.

## Perubahan perilaku yang akan terlihat user

- **Semua user harus login ulang sekali** setelah deploy (identitas lama di localStorage tidak dipercaya lagi). Halaman otomatis mengarahkan ke login dengan pesan "Sesi berakhir".
- Password baru minimal **8 karakter** (user lama tetap bisa login dengan password lama).
- **Ganti username dimatikan sementara.** Fitur lama tidak memperbarui post/teman/pesan yang menunjuk ke username lama sehingga datanya rusak. Versi yang benar dikerjakan di fase Settings.
- **"Hapus chat" hanya menyembunyikan percakapan untuk akunmu**; sebelumnya menghapus riwayat kedua belah pihak.
- Komentar sekarang juga bisa dihapus oleh pemilik post.
- Feed memuat maksimal 200 post terbaru (profil memakai endpoint `/api/users/:username/posts`). Infinite scroll menyusul di fase berikutnya.
- Jumlah penonton post tidak lagi mengirim daftar nama ke semua orang.

## Variabel environment

Wajib (sama seperti sebelumnya): `MONGO_URI`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.

Opsional:

| Variabel | Default | Kapan dipakai |
|---|---|---|
| `COOKIE_SAMESITE` | `lax` | Kalau user membuka Medi lewat halaman `huggingface.co/spaces/...` (iframe) dan **login berhasil tapi langsung terlempar ke login lagi**, set `none` |
| `ALLOWED_ORIGINS` | kosong | Domain custom, pisah koma, mis. `https://medi.example.com` |
| `FRAME_ANCESTORS` | self + huggingface.co | Siapa yang boleh meng-embed Medi dalam iframe |
| `STRICT_ORIGIN_CHECK` | `true` | Darurat saja: set `false` kalau cek Origin menolak request sah (log akan berisi `[SECURITY] Request ditolak (cek origin)`) |

## Checklist tes manual (jalankan lokal sebelum deploy)

1. Daftar akun baru → muncul 8 kode pemulihan → centang → login berhasil.
2. Salah password 10x → akun terkunci; login dengan akun lain tetap normal.
3. Lupa password → pakai satu kode → login dengan password baru; pakai kode yang sama lagi → ditolak.
4. Login di dua browser → ganti password di satu → browser lain terlempar ke login.
5. Hapus cookie `medi_sid` lewat DevTools → refresh → diarahkan ke login.
6. Di Console browser: `fetch('/api/search?q=a').then(r=>r.json()).then(console.log)` → hasil **tidak boleh** berisi `password`.
7. Buat akun A dan B. Dari A: `fetch('/api/messages/B/C')` (C = user lain) → 403.
8. Akun private (set `isPrivate: true` manual di database): akun lain yang belum berteman tidak melihat post/story-nya di feed, dan `/api/users/<nama>/posts` kosong.
9. Kirim BBC berisi `<img src=x onerror=alert(1)>` → teman menerima toast sebagai teks biasa, tidak ada alert.
10. Upload foto >8 MB atau file non-gambar → ditolak dengan pesan jelas.
11. Chat real-time antar dua akun masih jalan (kirim, tanda baca, ketik, reaksi, tarik pesan).
12. Story: upload, lihat dari akun lain, like, balas; pemilik melihat daftar penonton, akun lain tidak.

## Setelah deploy

- Cek log: `[SYSTEM] Database Terhubung!` lalu `[MIGRASI] ... password di-hash`.
- Cek `GET /healthz` → `{"ok":true}`.
- `cors` dan `express-session` di `package.json` sudah tidak dipakai. Boleh dihapus nanti dengan `npm uninstall cors express-session` (jangan lupa commit `package-lock.json`).

## Peta kode

```
server.js            perakit: header, router, socket, error handler
socket.js            Socket.io + autentikasi sesi
lib/sessions.js      buat/cek/hapus sesi        lib/auth.js        requireAuth
lib/security.js      header, CSRF, rate limit   lib/privacy.js     aturan siapa lihat apa
lib/validate.js      validasi input             lib/serialize.js   whitelist field keluar
lib/recovery.js      kode pemulihan             lib/migrate.js     migrasi saat start
routes/*.js          auth, users, posts, messages, stories, bbc, settings
lib/settings.js      default & validasi pengaturan  lib/rename.js      cascade ganti username
public/medi-core.js  handler sesi habis, logout, escape HTML, dialog
test/                51 uji (jalankan: npm test)
```

Aturan emas ke depan: **jangan pernah** ambil identitas dari `req.body`/`req.params`; pakai `req.user.username`. Setiap route baru wajib memasang `requireAuth` (ada uji `test/routes-policy.test.js` yang gagal kalau ada yang lupa).

## Fase 2 — Settings (baru)

Halaman baru: `/settings.html` (link ada di sidebar home, nav HP, dan tombol di profil sendiri).

| Pengaturan | Efek nyata di server |
|---|---|
| Akun private | Orang yang belum berteman hanya melihat foto, bio, jumlah. Postingan, story, daftar teman, feed, komentar & reaksi terkunci. Di profil muncul tombol **Ikuti** → pemilik akun dapat notifikasi → kalau **Ikuti balik**, otomatis berteman. |
| Status online | Kalau dimatikan, `lastOnline` tidak dikirim ke orang lain (profil menampilkan "status disembunyikan"). |
| Siapa bisa DM | `friends` → DM dari non-teman ditolak server (HTTP & socket). |
| Privasi story bawaan | Dipakai create-story kalau pilihan privasi tidak dikirim. |
| Notifikasi (like, komentar, reaksi, pertemanan, DM) | Dimatikan = notifikasi tidak dibuat. Pengecualian: permintaan pertemanan tetap tersimpan (hanya pop-up yang dimatikan) supaya tombol "Ikuti balik" tetap bisa dipakai. |
| Blokir / mute | Daftar + tombol buka blokir / unmute. |
| Ganti username | `POST /api/account/username`: butuh password, cooldown 14 hari, unik tanpa peduli huruf besar/kecil, lalu **semua** data yang menunjuk ke username lama ikut diganti (lihat bawah). |
| Password, kode pemulihan, keluar semua perangkat, hapus akun | Dipindah/ditambah di sini. |

### Ganti username = operasi besar (baca ini)

Medi menyimpan relasi lewat *username* (bukan ID), jadi `lib/rename.js` memperbarui: User (diri sendiri, teman, mute, blokir, notifikasi), Post (pemilik, like, view, reaksi, report, komentar, like komentar, balasan, like balasan), Story, Bbc, Message (from/to/deletedFor/replyTo/reaksi), dan Session. Dijalankan dalam **transaksi** kalau MongoDB mendukung (Atlas: ya). Kalau database standalone (MongoDB lokal tanpa replica set), otomatis jalan tanpa transaksi — kalau server mati di tengah jalan data bisa setengah-pindah. **Disarankan backup/snapshot database Atlas sebelum fitur ini dibuka ke user.**

### Perubahan perilaku fase 2

- `PUT /api/profile` tidak lagi menerima username baru (kolom di modal Edit Profile diganti link ke Settings).
- Story privasi **"ONLY ME"** (ada di UI create-story) sekarang benar-benar didukung server. Sebelumnya nilai ini tidak dikenali.
- Privasi story yang dikirim tidak valid → 400 (bukan diam-diam jadi publik).
- Dokumen User lama otomatis mendapat default settings (tidak perlu migrasi).

### Checklist tes manual fase 2

1. Buka Settings → semua toggle tersimpan setelah refresh (muncul "TERSIMPAN ✓").
2. Akun A set **private**. Dari akun B (belum teman): profil A tampil 🔒, tombol **+ IKUTI**; postingan A tidak muncul di feed B; story A tidak muncul.
3. B tekan Ikuti → tombol jadi **MENUNGGU**; A dapat notifikasi pertemanan. A buka profil B → tombol **IKUTI BALIK** → tekan → kalian berteman, profil A terbuka untuk B.
4. B tekan **✓ TEMAN** → konfirmasi → berhenti berteman → profil A terkunci lagi.
5. A matikan **status online** → di profil A (dilihat B) tertulis "status disembunyikan".
6. A set DM **teman saja** → B (bukan teman) kirim DM → ditolak dengan pesan jelas; teman tetap bisa.
7. A matikan notifikasi like → B like post A → A tidak dapat notifikasi.
8. Story "ONLY ME" → akun lain tidak bisa melihatnya (tray maupun langsung).
9. Ganti username (pakai akun uji): login tetap aktif, post/komentar/chat/teman ikut pindah, username lama bisa dipakai orang lain, ganti lagi langsung → ditolak (cooldown).
10. Blokir seseorang lalu buka Settings → muncul di daftar; "BUKA BLOKIR" bekerja.

## Fase 3 — Story ala Instagram (baru)

**Kenapa gambar story dulu sering kepotong/tidak sesuai:** viewer lama memakai kotak layar penuh (`object-fit: cover`) yang bentuknya beda di tiap HP/desktop, dan editor menyimpan posisi dalam piksel layar editor + rumus ekspor yang urutannya salah. Sekarang:

- Bingkai editor **selalu 9:16** dan hasilnya diekspor jadi **satu gambar JPEG 1080×1920** (foto + teks + filter sudah menyatu). Yang kamu lihat di editor = yang terposting.
- Viewer menampilkan gambar itu di bingkai 9:16 dengan `object-fit: contain` di atas latar blur → **tidak pernah terpotong**, di HP biasa, HP panjang, maupun desktop.

| Bagian | File | Isi |
|---|---|---|
| Editor | `public/create-story.html`, `public/story-core.js` | Pilih galeri / kamera / teks saja. Seret & cubit/scroll untuk geser-zoom foto, mode **ISI LAYAR** atau **UTUH** (latar blur), 12 filter, teks multi-item (5 gaya, 8 warna, seret/cubit/ketuk-edit), 8 latar untuk story teks, privasi Publik/Teman/Hanya aku, progress upload. |
| Tray & viewer | `public/story.js` (dipakai home & profil) | Cincin gradasi = belum dilihat, abu = sudah, hijau = story khusus teman. Viewer fullscreen: progress bar, ketuk kiri/kanan, tahan = jeda, geser bawah = tutup, geser samping = ganti orang, tombol keyboard (←/→/Esc/Spasi), preload gambar berikutnya. Status "sudah dilihat" disimpan di server (sinkron antar perangkat). |
| Balas & suka | `routes/stories.js` | Balasan story & emoji cepat masuk sebagai **DM** ke pemilik (ikut aturan blokir dan "siapa bisa DM"). Suka story mengirim notifikasi. Like/view atomik (tidak ganda walau tap cepat). |
| Pemilik | viewer | Hitungan penonton, daftar penonton + siapa yang suka, hapus story. |
| Tema | CSS variabel `--ms-*` di `story.js` | Siap diganti oleh mode "Modern" di fase UI. |

Perubahan perilaku fase 3:
- `POST /api/stories` sekarang **wajib mengirim gambar** (story teks juga diekspor jadi gambar). Parameter lama (posisi/skala/filter/font) tidak dipakai lagi.
- Story lama yang masih ada (maks 24 jam) tetap tampil; yang bertipe teks lama tampil sebagai teks di latar gelap.
- Dua bug lama di `home.html` ikut diperbaiki: `loadFriendsActivity()` dipanggil sebelum didefinisikan (bar aktivitas teman tidak pernah termuat) dan satu handler yang error karena elemen tidak ada.

### Checklist tes manual fase 3 (di HP dan komputer)
1. Home → "Story-mu" → **+** → pilih foto **landscape**: bingkai 9:16, coba ISI LAYAR vs UTUH, geser & cubit. Bagikan.
2. Buka story itu dari tray (di HP biasa DAN HP layar panjang): seluruh isi bingkai terlihat, tidak ada bagian terpotong.
3. Foto **potret** dan screenshot juga; foto dari kamera (orientasi harus benar, tidak miring).
4. Tambah 2 teks dengan gaya berbeda, seret, cubit ubah ukuran, ketuk untuk edit, hapus satu.
5. Story **teks saja** dengan latar gradasi.
6. Akun B melihat story A: cincin berwarna → setelah dilihat jadi abu. Ketuk kanan/kiri, tahan untuk jeda, geser bawah untuk tutup, geser samping untuk pindah orang.
7. B membalas story A dan kirim emoji: muncul di DM A. Kalau A set "DM teman saja" dan B bukan teman → muncul pesan penolakan.
8. A buka story sendiri: angka penonton, daftar penonton, hapus story.
9. Privasi "Teman" dan "Hanya aku": akun lain / non-teman tidak melihatnya (tray maupun langsung).
10. Profil: cincin muncul di foto profil kalau ada story; klik foto membuka viewer.

## Fase 4 — Chat: grup, menu 3 titik, kartu story/post (baru)

| Fitur | Di mana | Catatan |
|---|---|---|
| **Grup chat** | `Group.js`, `lib/groups.js`, `routes/groups.js`, `lib/messaging.js`, `socket.js` | Maks 30 anggota, 30 grup per pemilik. Pembuat = pemilik. Hanya **teman** yang bisa ditambahkan (dan tidak yang memblokirmu). Semua anggota boleh ganti nama; **pemilik** menambah/mengeluarkan anggota. Siapa pun boleh keluar; kalau pemilik keluar, anggota paling lama jadi pemilik; grup kosong terhapus bersih. Anggota baru **tidak melihat riwayat sebelum ia bergabung**. Pesan sistem ("@a menambahkan @b") tampil di tengah. |
| **Menu 3 titik** di tiap kontak | `public/chat.html` | DM: *Buat grup dengan @user*, *Blokir*, *Hapus semua pesan*. Grup: *Info grup*, *Hapus semua pesan*, *Keluar grup*. Semua aksi merusak minta konfirmasi "yakin?". "Hapus semua pesan" hanya menghapus di akunmu (lawan bicara/anggota lain tetap punya). |
| **Popup buat grup** | tombol **+ GRUP** atau menu 3 titik | Nama + centang teman (ada pencarian). Info grup (klik header chat): ganti nama, daftar anggota, tambah/keluarkan (pemilik), keluar. |
| **Kartu story & post** di chat | `lib/messaging.js` (`ref`), `routes/stories.js`, `routes/posts.js` | Balasan story kini menampilkan thumbnail story + "Kamu membalas story @x"; klik membuka story di viewer (`MediStories.openById`). Tombol **SHARE ➤** di tiap post (home) mengirim post ke teman/grup dengan thumbnail; klik kartu membuka post (`GET /api/posts/:id`). Kartu **dibuat server dari data asli**, bukan dari kiriman client, jadi tidak bisa dipalsukan. |
| **Layout** | `chat.html` | Area chat maks 740px (tidak melebar), daftar kontak 350px. Di HP, bar atas disembunyikan saat chat terbuka supaya ruang pesan luas. |
| **Strip BBC** | `chat.html`, `Bbc.js`, `routes/bbc.js` | Dibuat kartu besar (foto + nama + teks sampai 3 baris, tap untuk baca lengkap), judul & tombol **+ TULIS STATUS** jelas, teks status sampai **250 karakter** (sebelumnya lebih pendek) dengan penghitung. |

Keamanan fase 4:
- Semua route grup wajib login + rate limit (ikut dicek `test/routes-policy.test.js`). Hanya anggota yang bisa membaca/mengirim/bereaksi/mengetik di grup (cek di server, termasuk socket).
- Post dari **akun private** tidak boleh dibagikan oleh orang lain (cuplikannya akan bocor ke yang bukan teman). Pemilik tetap boleh membagikan post-nya sendiri.
- Kartu story membawa thumbnail yang disalin saat dikirim, jadi tetap tampil setelah story habis 24 jam; klik setelah itu menampilkan "Story sudah berakhir".
- Ganti username ikut memperbarui `Group` (pemilik, anggota), `Message.readBy`, dan `Message.ref.owner`.
- Perubahan skema **kompatibel mundur**: semua kolom baru opsional, pesan lama tetap terbaca. Tidak perlu migrasi.

### Checklist tes manual fase 4 (butuh minimal 3 akun: A, B, C yang saling berteman)
1. A: ⋮ di kontak B → **Buat grup dengan @B** → centang C → isi nama → OKE. Grup muncul di daftar A, B, dan C (real-time) dengan pesan "@A membuat grup".
2. Kirim pesan dari tiga akun: nama pengirim tampil di atas bubble, hitungan belum dibaca benar, indikator mengetik muncul, centang jadi ✓✓ setelah ada yang baca.
3. Klik header grup → ganti nama (semua anggota melihat pesan sistem), A (pemilik) tambah anggota D / keluarkan C. C tidak lagi melihat grup; D **tidak** melihat pesan lama.
4. B bukan pemilik: tombol "tambah anggota" dan "keluarkan" tidak muncul. B keluar grup → pemilik tidak berubah; A keluar → B jadi pemilik.
5. ⋮ → **Hapus semua pesan** (DM & grup): muncul "yakin?", Batal tidak melakukan apa-apa; setelah ya, hanya akunmu yang kosong.
6. ⋮ → **Blokir**: "yakin?" lalu tidak bisa saling kirim pesan; bisa dibuka lagi di Pengaturan.
7. B membalas story A → di chat A muncul kartu dengan gambar story; klik membuka story. Tunggu story habis (atau hapus) → klik menampilkan "Story sudah berakhir".
8. Di home klik **SHARE ➤** pada post → pilih teman dan grup → kartu post (gambar + cuplikan) muncul; klik membuka post. Post akun private milik orang lain → ditolak.
9. Strip atas di chat: tulis status 250 karakter, teman melihat kartu dengan teks terpotong 3 baris, tap untuk teks lengkap + balas lewat DM.
10. Tampilan: di layar lebar chat tidak melebar, daftar kontak lebih lebar; cek di HP (daftar → buka chat → kembali).

### Fase 4b — poles grup, share, story (baru)

| Perubahan | Detail |
|---|---|
| **Peran grup** | **Admin** (pembuat) bisa semuanya: tambah/keluarkan siapa saja, jadikan/cabut moderator, ganti nama & foto. **Moderator**: tambah anggota (teman miliknya), keluarkan **anggota biasa saja** (tidak bisa admin/moderator lain), ganti nama & foto. **Anggota biasa**: hanya kirim pesan & keluar. Aturan dicek di server (`lib/groups.js`: `canKick`, `canSetMod`, `canManage`, ada tesnya); tombol di UI hanya mengikuti. Kalau admin keluar, moderator paling lama jadi admin baru (kalau tidak ada: anggota paling lama). *Perilaku berubah:* sebelumnya semua anggota boleh ganti nama; sekarang hanya admin/moderator. |
| **Foto grup** | Dipilih saat membuat grup (opsional) atau lewat Info grup (ganti/hapus). Diperkecil di browser lalu diunggah ke Cloudinary; tampil kotak di daftar chat, header, dan picker share. Endpoint: `POST/DELETE /api/groups/:id/avatar`. |
| **Popup Y2K** | Semua modal grup/konfirmasi/post dipoles: header hitam, badan silver bergaris, tombol chrome dengan bayangan keras, badge ADMIN (hitam) / MOD (silver). |
| **Tombol SHARE** | Di kartu post: reaksi di kiri, COMMENT di tengah, **SHARE di pojok kanan**. Picker share baru: pratinjau post, kolom pesan, daftar tujuan dengan **foto profil + username** (grup pakai foto grup), tombol KIRIM berubah jadi TERKIRIM. |
| **Story** | Cincin & foto jadi **kotak** (bukan bulat), tanpa warna-warni: belum dilihat = silver liquid beranimasi, story khusus teman = grafit gelap, sudah dilihat = abu datar. Viewer: bingkai silver, progress bar kotak, tombol & input tajam, panel aktivitas bergaya Y2K. Semua lewat variabel CSS `--ms-*` di `story.js`. |

| **Crop foto grup** | Memilih foto grup (saat buat grup atau ganti di Info grup) membuka editor: geser, zoom (slider, scroll mouse, cubit di HP), grid sepertiga, lalu TERAPKAN → hasil kotak 512×512. Tidak memakai library luar. |
| **Perbaikan layout chat** | Bar atas dan isi (daftar kontak + chat) sekarang sejajar tepi kiri-kanan dan memenuhi lebar yang sama (maks 1120px); area pesan tidak bisa digeser kiri-kanan lagi. |

Checklist tambahan fase 4b:
1. Buat grup dengan foto (coba geser & zoom di editor crop, juga BATAL): foto muncul di daftar, header, dan picker share. Buat tanpa foto: ikon 👥.
2. Admin: Info grup → JADIKAN MOD pada anggota; badge MOD muncul; CABUT MOD mengembalikan.
3. Login sebagai moderator: tombol KELUARKAN hanya pada anggota biasa (tidak pada admin/moderator lain); bisa tambah anggota & ganti nama/foto; tidak ada tombol mod.
4. Login sebagai anggota biasa: tidak ada tombol tambah/keluarkan/ganti foto, kolom nama terkunci.
5. Coba tembak langsung (mis. lewat konsol) `DELETE /api/groups/:id/members/<admin>` sebagai moderator → 403.
6. Admin keluar grup yang punya moderator → moderator paling lama jadi admin.
7. Home: SHARE di kanan, COMMENT di tengah; picker menampilkan foto profil teman.
8. Tray story: kotak silver, berubah datar abu setelah dilihat; story khusus teman = grafit. Cek viewer di HP & komputer.

## Fase 4d — poles chat & story

| Yang diubah | Detail |
|---|---|
| Avatar di chat | Foto profil sekarang di **atas**, sejajar bubble (bukan di bawah dekat jam). Di grup, avatar sejajar bubble (di bawah nama pengirim). |
| Font status (BBC) | Teks status, subjudul, kotak tulis, dan jendela baca memakai font & ukuran yang sama dengan bubble chat (VT323). |
| Klik profil | Klik foto/username di pesan, nama pengirim grup, header chat DM, daftar anggota grup, dan nama di jendela status → `/profile.html?user=…`. Header chat grup tetap membuka info grup. |
| Emoji reply story | 7 reaksi bawaan Medi (`/assets/emojies/like, love, laugh, sad, angry, fire, skull.png`) menggantikan emoji unicode. Muncul saat hover area balasan / saat mengetik. Dikirim sebagai **stiker** (pesan tanpa teks). |
| Stiker (server) | Field baru `Message.sticker` (opsional, enum 7 jenis — data lama tetap aman). `POST /api/stories/:id/reply` menerima `{text}` ATAU `{sticker}`; jenis lain ditolak 400. |

Checklist manual:
- [ ] Buka chat grup & DM: avatar di atas bubble, bukan di bawah.
- [ ] Klik avatar / `@username` di chat → pindah ke profil orang itu.
- [ ] Buka story teman → ketik / hover di bawah → 7 gambar reaksi muncul, klik satu → di chat teman tampil gambar reaksi + kartu story, preview daftar chat "🙂 Stiker".
- [ ] Status BBC: font sama dengan chat.

## Fase 4e — Home besar + chat kecil

| Yang diubah | Detail |
|---|---|
| Toolbar feed | Kotak posting besar diganti satu baris: prompt "Apa yang kamu pikirin…", tombol **+**, lalu filter **SEMUA / TEMAN** (pilihan diingat di browser). Filter TEMAN = post teman + post sendiri. |
| Composer (tombol +) | Modal Y2K baru: **banyak foto (maks 10)**, seret/tempel/pilih file, editor per foto: **FILTER** (12), **UKURAN** (rasio Asli/1:1/4:5/16:9 + zoom + geser untuk crop), **TEKS** (gaya Polos/Kotak/Outline/Y2K/Neon, warna, ukuran, seret di kanvas), **FOTO** (urutkan/hapus/tambah). Post teks saja & foto tanpa caption boleh. GIF diunggah apa adanya (tidak diedit). Foto diekspor 1080px JPEG sebelum diunggah. |
| Carousel di feed | Post multi-foto: tombol ‹ ›, titik, penghitung 1/N, swipe di HP, panah keyboard. Post lama (1 foto) tampil seperti biasa. |
| Panel teman (kanan) | Menggantikan atas SUGGESTIONS: daftar teman bisa discroll (tinggi dibatasi), **online di atas**, tombol **DM** & **PROFIL**, kolom cari. Suggestions pindah ke bawahnya. Menghormati setelan "tampilkan status online". Endpoint baru: `GET /api/friends/overview` (1 query, bukan 1 request per teman). |
| Menu kiri | MY_PROFILE / SETTINGS / NOTIFICATIONS / MESSAGES jadi modul dengan ikon, nomor, panah & hover; badge pesan sejajar. |
| Chat | Tombol **[ ← HOME ]** menggantikan "+ TULIS STATUS" di strip BBC (desktop). Tulis status: kartu sendiri / tombol BBC; di HP tombol "+ TULIS STATUS" tetap ada. Input balasan di story pakai font VT323 seperti bagian lain. |
| Server | `Post.images` (opsional; `imageUrl` tetap = foto pertama, data lama aman), `content` boleh kosong kalau ada foto, `POST /api/posts` menerima `images` (sampai 10) dan field lama `image`. |

Belum dikerjakan (tahap "efisiensi", sesuai permintaan): hapus file Cloudinary saat post/pesan/story/foto grup dihapus, story expired 24 jam, dan foto profil lama saat ganti foto.
Halaman profile.html masih menampilkan foto pertama saja untuk post multi-foto.

Checklist manual:
- [ ] Home: klik **+** → pilih 3 foto → coba filter, ukuran 1:1, tambah teks Y2K, geser urutan → POSTING.
- [ ] Post muncul sebagai carousel; ‹ › dan titik jalan; di HP bisa swipe.
- [ ] Filter TEMAN hanya menampilkan post teman + kamu; SEMUA balik normal.
- [ ] Panel teman: online paling atas, bisa discroll, DM membuka chat, PROFIL membuka profil.
- [ ] Teman yang menyembunyikan status online (Settings) tidak muncul sebagai online.
- [ ] Chat: tombol [ ← HOME ] di strip BBC; input balasan story berfont sama.

## Fase 4f — Profil baru, menu 3 titik, tema (token CSS)

| Yang diubah | Detail |
|---|---|
| Layout profil | Kartu identitas kiri; kanan: **[004] NETWORK_STATS** dengan **banner yang memudar ke kiri** di belakang angka (banner bawaan = bintang kompas perak), tombol **CHANGE** (pemilik) → pilih gambar → crop 3:1 → langsung terunggah. Panel **[007] ABOUT_USER** (Bio, Joined, Location). |
| Tab | **POSTS / FRIENDS / STORIES / SAVED** (SAVED hanya terlihat oleh pemilik), bergaya modul seperti menu kiri home (ikon, nomor, panah, hover). Angka FRIENDS & POSTS bisa diklik. Tombol **HOME** bergaya seperti CHANGE; **LOG OUT** dipindah ke Edit Profile (kiri bawah) dan dihapus dari bar atas HP. Belum punya banner = panel polos. |
| Post di profil | Kartu **sama fiturnya dengan home** (`public/post-card.js`): 7 reaksi (hover / tekan lama di HP), komentar + balasan + hapus, **SHARE** ke chat, carousel multi-foto, menu •••. Urutkan **LATEST / OLDEST / POPULAR** (pin selalu di atas), tampilan **list / grid** (pilihan diingat). Grid: ikon multi-foto, hover menampilkan ♥ & komentar, klik membuka kartu lengkap. Dimuat 10 per halaman (LOAD MORE). |
| Tab FRIENDS | Daftar teman akun itu. **Teman bersama di paling atas** dengan bentuk kartu berbeda (potongan sudut lain, avatar lebih besar, label ✦ MUTUAL); akun sendiri berlabel KAMU. Ada kolom cari kalau temannya banyak. Akun private yang belum berteman tetap terkunci. |
| Tab STORIES | Story aktif akun itu (24 jam), klik membuka penampil story. |
| Edit profil | Desain Y2K baru: banner + avatar (crop 3:1 dan 1:1), bio (penghitung), **location**, ganti password dilipat. **Tombol HAPUS AKUN dihapus** dari sini (tetap ada di Settings). Username hanya-baca (ganti di Settings). RECOVERY CODES & LOGOUT jadi tautan kecil di bawah. |
| Menu ••• | Desain baru (ikon + keterangan; di HP jadi **bottom-sheet**). Menu dibuka di luar kartu sehingga tidak terpotong. Satu sumber untuk home & profil (`post-menu.js/css`). **Baru: Simpan Post** (Hapus Simpanan) di home & profil → tab SAVED. |
| Server | `User.banner`, `User.location`, `User.savedPosts`; `POST/DELETE /api/profile/banner`; `GET /api/users/:u/friends` (mutual dulu, `bio`, `isMe`); `GET /api/profile/:u` + `joinedAt`; `POST/DELETE /api/posts/:id/save`, `GET /api/saved`, `GET /api/saved/ids`. Syarat unggah banner ada di **satu tempat**: `lib/perks.js` → `canUploadBanner()` (sekarang semua boleh; nanti ganti menjadi `Boolean(user.emailVerified)`). |
| Tema | **`public/theme.css`**: semua warna & font dasar sekarang variabel `--ms-*` (`var(--ms-line,#111111)` dll, ±1.750 nilai di home/chat/profil/settings/index/story/CSS modul). Nilainya SAMA dengan sekarang → tampilan tidak berubah (diverifikasi: gaya terhitung semua elemen identik sebelum/sesudah di 9 halaman × desktop/HP; selisih piksel ≈ 0). Tema "Modern" nanti cukup menimpa variabel itu. Alat: `tools/tokenize-css.py` (aman dijalankan ulang untuk CSS baru). |

Belum: atribut `style="..."` inline & warna di dalam string JS (kartu di home yang dibuat lewat JS) masih nilai langsung — dikerjakan saat tahap Modern. Home masih memakai kode kartu post sendiri (bukan `post-card.js`) — tampilannya sama, hanya menu yang sudah dibagi. Tahap "efisiensi" (hapus file Cloudinary saat delete, story 24 jam, foto profil lama) masih menunggu.

Checklist manual:
- [ ] Profil sendiri: banner bawaan tampil, **CHANGE** → pilih foto → crop → banner terpasang dan memudar ke kiri.
- [ ] Edit profil: tidak ada tombol hapus akun; ganti banner/foto/bio/location → COMMIT; HAPUS banner mengembalikan banner bawaan.
- [ ] POSTS: like (hover reaksi), komentar, balas, share ke chat, menu •••; urutan LATEST/OLDEST/POPULAR; toggle list ↔ grid; klik tile membuka kartu.
- [ ] Menu ••• di HP: muncul dari bawah, tap area gelap menutup. Di home & profil ada **Simpan Post**; post tersimpan muncul di tab SAVED.
- [ ] Profil teman: tab FRIENDS menampilkan teman bersama paling atas; klik kartu membuka profilnya.
- [ ] Profil akun private (belum berteman): tab terkunci seperti sebelumnya.
- [ ] Tampilan home/chat/settings sama persis seperti sebelumnya (tema hanya refactor).

## Fase 4g — Repost + foto lebar di-crop

| Yang diubah | Detail |
|---|---|
| Repost | Tombol panjang **⟲ REPOST / UNDO REPOST** di paling atas popup SHARE (di bawahnya tetap kirim-ke-chat seperti biasa). Tidak muncul untuk post sendiri & post akun private. Model terpisah `Repost.js` (`username`, `postId`, unik per pasangan). |
| Di feed | Post yang di-repost teman diberi **baris tipis di bawah foto/teks**: foto kecil + "@ani REPOSTED" (atau "KAMU, @ani +2 REPOSTED") + waktu. Satu post = satu entri walau banyak yang me-repost; naik ke waktu repost terbaru. Filter **TEMAN** ikut menampilkan post yang di-repost temanmu. Chip ⟲ N di baris tombol = jumlah repost. |
| Profil | Tab baru **REPOSTS** (di samping SAVED), terlihat semua orang; akun private tetap terkunci. List/grid sama seperti POSTS. |
| Server | `POST/DELETE /api/posts/:id/repost` (idempoten; notifikasi `REPOST` ke penulis, ikut pengaturan notif "likes"), `GET /api/users/:u/reposts`, `GET /api/posts` menggabungkan repost (`repost:{by:[...],at}`), semua respons post membawa `repostCount` & `repostedByMe`. Hapus post → repost-nya ikut terhapus; ganti username & hapus akun sudah menangani koleksi `Repost`. Logika gabung: `lib/reposts.js` (+ `test/reposts.test.js`). |
| Foto lebar/tinggi | Bingkai foto mengikuti rasio asli tapi **dibatasi 4:5 sampai 16:9**; sisanya terpotong (tanpa ruang putih). Kalau ada yang terpotong muncul tombol **⤢ FULL**; klik foto / tombol itu membuka **lightbox** foto penuh (carousel: ‹ › / panah keyboard, ESC menutup). Berlaku di home & profil (`post-media.js/css`). |

Checklist manual:
- [ ] Repost post teman dari popup SHARE → muncul di tab REPOSTS profilmu; teman melihat strip "@kamu REPOSTED" di feed mereka.
- [ ] UNDO REPOST menghapusnya; penulis post menerima notifikasi (sekali saja walau repost-unrepost berulang).
- [ ] Post sendiri / akun private: tombol REPOST tidak ada.
- [ ] Hapus post asli → hilang juga dari REPOSTS orang lain.
- [ ] Foto sangat lebar & sangat tinggi: tidak ada celah putih, ⤢ FULL membuka foto utuh.

### Revisi 4g (tampilan)
- Info repost pindah ke **bawah gambar** (baris tipis, bukan strip hitam di atas); chip ⟲ N menempel di samping tombol SHARE.
- Home: tombol **+** terpisah dihapus. Bar "Apa yang kamu pikirin" bersudut potong dengan **blok + miring di pojok kanan** sebagai satu-satunya tombol buat post.
- Profil di HP (<=900px): **satu kartu** — foto + nama, ikon ✎ (edit) & ⚙ (settings) kecil di pojok kanan atas, bio di bawah foto, tombol **SHOW / HIDE DETAILS** (membuka Joined & Location), lalu Network Stats di dasar kartu. Banner memudar ke kiri di belakang seluruh kartu. Desktop tidak berubah (elemen dipindah oleh `profile-v2.js` hanya saat lebar <=900px dan dikembalikan saat melebar).

- Hitam-putih tuntas: tombol **+ IKUTI / IKUTI BALIK** (dulu hijau) jadi putih berisi teks gelap; halaman create-story dan composer tidak lagi cyan/pink di UI-nya (aksen putih/abu). Palet warna *pilihan pengguna* untuk teks/latar story & post (COLORS/BGS) dan filter foto "dream" sengaja dibiarkan berwarna, begitu pula titik hijau status online.

- Profil HP: banner tetap **horizontal 3:1** di bagian atas kartu (memudar ke kiri & ke bawah, tidak menutupi seluruh kartu); tombol ✎ / ⚙ / CHANGE jadi kotak bersih berbingkai putih; hiasan "+ + +" tidak lagi menabrak tombol.

## Fase 5 — Efisiensi: bersih-bersih file Cloudinary

Sebelumnya menghapus post / story / pesan / akun hanya menghapus dokumen di MongoDB; fotonya tetap menumpuk di Cloudinary (kuota habis pelan-pelan). Sekarang:

| Kejadian | Yang dihapus di Cloudinary |
|---|---|
| Hapus post | semua foto post (carousel) |
| Hapus story, atau story lewat 24 jam | foto story |
| Ganti foto profil / ganti-hapus banner | file lama |
| Tarik pesan (unsend) bergambar | gambar pesan |
| Grup kosong dihapus | gambar semua pesan grup |
| Hapus akun | foto profil, banner, foto semua post, story, dan gambar pesan yang dikirimnya |

Aturan keselamatan (`lib/media.js`, ada tesnya):
- hanya file di akun Cloudinary kita, folder `medi-uploads/`, yang pernah dihapus;
- file **tidak** dihapus kalau URL yang sama masih dipakai dokumen lain (post lain, foto profil/banner orang, balasan chat yang mengutip gambar) — mencegah trik "arahkan foto profilku ke foto post orang lalu ganti";
- penghapusan berjalan di belakang layar setelah data dihapus; kalau Cloudinary error, hanya masuk log `[MEDIA]` dan request pengguna tetap sukses;
- matikan semuanya dengan env `MEDIA_CLEANUP=off`.

Story 24 jam: TTL index MongoDB tidak bisa menghapus foto, jadi **migrasi otomatis saat start melepas TTL index `createdAt` pada koleksi `stories`**, dan `lib/story-sweeper.js` menyapu tiap 2 menit (hapus dokumen + foto). Story lewat 24 jam langsung disembunyikan dari semua endpoint walau belum tersapu. Kalau suatu saat perlu balik ke cara lama: buat ulang `db.stories.createIndex({createdAt:1},{expireAfterSeconds:86400})` dan kembalikan `expires: 86400` di `Story.js`.

Belum dikerjakan: file yatim yang sudah menumpuk SEBELUM fase ini (butuh skrip sekali jalan yang membandingkan isi Cloudinary dengan database — bilang kalau mau), dan upload yang tidak pernah dipakai (pilih foto lalu batal).

Checklist manual:
- [ ] Buat post 2 foto lalu hapus -> kedua file hilang dari Media Library Cloudinary (folder medi-uploads) dalam beberapa detik.
- [ ] Ganti foto profil -> file lama hilang, foto baru tetap tampil di semua tempat.
- [ ] Log Space saat start memuat `[MIGRASI] TTL index Story dilepas` (sekali saja); story baru tetap hilang dari tray setelah 24 jam.
- [ ] Hapus pesan bergambar yang pernah dikutip balasan -> gambar TIDAK dihapus (masih dipakai).

## Fase 6 — Toast, notifikasi baru, emoji → ikon, ring story

- **Toast** (`public/toast.js`): `alert()` otomatis jadi toast B/W (`MediToast.success/error/info/warn/notify`). `confirm()` masih dialog bawaan browser.
- **Notifikasi baru** (`public/notif-client.js`, `lib/notify.js`, `routes/users.js`): panel dengan foto profil, ikon tipe, `@username` liquid mercury, kutipan komentar, thumbnail post, TERIMA/TOLAK pertemanan, kelompok HARI INI/KEMARIN/SEBELUMNYA, badge + judul tab `(n)`. Keandalan: socket realtime + cek ulang saat tab aktif lagi + polling 60 dtk. Klik notifikasi post membuka post (`profile.html?user=..&post=<id>`).
  Endpoint baru: `GET /api/notifications`, `GET /api/notifications/unread-count`, `POST /api/notifications/read|delete|clear`, `POST /api/friend/cancel`.
- **Tombol IKUTI**: outline hitam; saat MENUNGGU klik lagi = batalkan permintaan.
- **Liquid `#hashtag` / `@mention`** dipindah ke `public/liquid.css` (home, profile, modal post).
- **Emoji → ikon garis B/W** (`public/icons.js`: `MediIcon.svg(nama)`, `<i data-mi="nama">`, `MediIcon.dot(true|false)` untuk status online).
- **Story**: ring tray kotak liquid mercury beranimasi (`.ms-fx`), font waktu viewer disamakan, foto profil di header viewer selalu terisi, titik create-story putih, warna merah/hijau/biru UI dibuang.
- **Anti klik ganda**: `lib/dedupe.js` — post/komentar/balasan/story identik dari user yang sama dalam 8–12 detik hanya dibuat sekali (foto duplikat langsung dibuang dari Cloudinary). Limiter `5 post/menit` tetap ada sebagai batas laju.
- **Akun ramai: "terlalu cepat" & DM kosong lama** (penyebab ditemukan):
  1. Batas `write` 90/menit dulu ikut menghitung SEMUA GET. Sekarang GET punya hitungan sendiri (900/menit per akun), tulis tetap 90/menit; batas per-IP naik 300 → 1500.
  2. Daftar DM memanggil `/api/profile/<nama>` untuk TIAP percakapan setiap 15 dtk, dan bar teman di chat 2 request per teman tiap 30 dtk (50 teman = 100 request). Sekarang `/api/conversations` sudah membawa foto + status online, dan bar teman memakai satu `/api/friends/overview` (sudah termasuk BBC).
  3. Query percakapan mengurutkan seluruh riwayat pesan; sekarang pakai `$top` per lawan bicara (cadangan `allowDiskUse` untuk MongoDB lama), maksimal 200 percakapan terbaru.
  4. Polling berhenti saat tab tidak terlihat. Bar `FRIENDS_ONLINE` di tengah home dihapus (sudah ada panel Teman di kanan).
- **Ring story** lebih terang/mercury ala ring profil + garis tipis gelap di tepi luar dan dalam (home & profil).

Checklist manual:
- [ ] Akun dengan banyak teman/DM: buka Chat dan Home bersamaan beberapa menit -> tidak ada 'Terlalu cepat', daftar DM langsung muncul.
- [ ] Klik POSTING berkali-kali cepat -> hanya 1 post.
- [ ] Kirim permintaan pertemanan → toast; klik MENUNGGU → batal.
- [ ] Komen/like/DM dari akun lain → toast + badge naik tanpa refresh; buka panel → semua terbaca.
- [ ] Klik notifikasi komentar → post terbuka di profil.

## Fase 7 — Keamanan

- **Penguncian login bertahap** (`lib/lockout.js`, `routes/auth.js`): 5–6 salah → kunci 1 menit, 7–8 → 5 menit, 9–11 → 15 menit, 12+ → 60 menit. Hitungan di-reset kalau login berhasil, reset password lewat kode pemulihan, atau tidak ada salah selama 1 jam. Username yang tidak ada diperlakukan sama persis (disimpan di memori), jadi penyerang tidak bisa membedakan akun nyata dan palsu. Pesan 429 menyebut sisa waktu. Catatan: konsekuensinya orang lain bisa "mengunci" akunmu sementara dengan menebak password; batas per-IP (10 gagal/15 menit) membatasinya.
- **Log keamanan** (`SecurityLog.js`, `lib/seclog.js`): mencatat login gagal/terkunci/berhasil, ganti password, reset lewat kode pemulihan, kode pemulihan dibuat ulang, keluar di semua perangkat, perangkat dicabut, akun dihapus, request ditolak cek-origin (CSRF), dan tindakan admin. Otomatis dibuang setelah 90 hari. Mencatat tidak pernah menggagalkan request.
- **Perangkat aktif** (Settings → `[006] PERANGKAT AKTIF_`): `GET /api/sessions`, `DELETE /api/sessions/:id`. Menampilkan browser/OS, IP yang disamarkan, terakhir aktif; tombol KELUARKAN langsung memutus socket perangkat itu. Perangkat yang sedang dipakai tidak bisa dicabut dari daftar (pakai KELUAR).
- **Admin & antrean laporan** (`routes/admin.js`, `public/admin.html`): siapa admin ditentukan env **`ADMIN_USERNAMES`** (pisahkan koma, mis. `budi,ani`). Tidak ada field admin di database, jadi tidak bisa "menjadikan diri admin" lewat API. Menu `▣ ADMIN` muncul di Settings hanya untuk admin. Fitur: daftar post yang dilaporkan (urut jumlah laporan), ABAIKAN LAPORAN, HAPUS POST (ikut membersihkan repost & foto Cloudinary), dan penampil log keamanan dengan filter jenis/username.
- **Cadangan database**:
  - Lokal: `npm run backup` (butuh `MONGO_URI` di `.env`, jalankan dari komputer yang bisa mengakses MongoDB) → `backups/medi-YYYYMMDD-HHMMSS.ndjson.gz`, menyisakan 14 terbaru (`BACKUP_KEEP`, `BACKUP_DIR` untuk mengubah). Pulihkan dengan `npm run restore -- backups/<file> [--drop]`; tanpa `--drop`, koleksi yang sudah ada isinya DITOLAK.
  - Otomatis (opsional, default mati): set env `BACKUP_CLOUDINARY=on` → tiap ±24 jam cadangan terkompresi diunggah ke Cloudinary yang sudah ada (folder `medi-backups`, tipe raw **private**), yang >14 hari dihapus. Batas file raw Cloudinary gratis ±10 MB; kalau cadangan >9 MB, dilewati dan dicatat di log Space.
  - Koleksi `sessions` tidak ikut dicadangkan. **File cadangan berisi hash password & isi DM semua user — simpan privat.**

Tidak dikerjakan (sengaja): verifikasi email (butuh layanan email), cek magic-bytes upload (file langsung ke Cloudinary lewat multer), `npm audit` (jalankan sendiri: `npm audit`), CSP ketat tanpa `unsafe-inline`, 2FA.

Checklist manual:
- [ ] Set `ADMIN_USERNAMES=usernamekamu` di Secrets Space → Settings muncul menu ADMIN; akun non-admin membuka `/api/admin/reports` → 403.
- [ ] Salah password 5x → pesan "Coba lagi dalam 60 detik"; password benar saat terkunci tetap ditolak; sesudah habis bisa masuk.
- [ ] Login dari 2 browser → Settings menampilkan 2 perangkat; KELUARKAN yang lain → browser itu langsung logout.
- [ ] Laporkan sebuah post dari akun lain → muncul di halaman Admin; ABAIKAN/HAPUS bekerja.
- [ ] `npm run backup` menghasilkan file; (opsional) `BACKUP_CLOUDINARY=on` → log `[BACKUP] cadangan harian terunggah` ±3 menit setelah start, dan folder `medi-backups` muncul di Media Library.
- [ ] Uji `npm run restore` ke database KOSONG/uji dulu, jangan langsung ke database hidup.

## Fase 8 — Explore & Hashtag

- **Halaman baru `/explore.html`**: tab TRENDING (hashtag naik daun), POPULER (post paling ramai 7 hari terakhir), TERBARU, DIIKUTI; kolom cari (post atau `#hashtag`). Halaman satu hashtag: `/explore.html?tag=medi` (jumlah post, tombol **+ IKUTI**, MUAT LAGI). Navigasi di dalam halaman tanpa reload, tombol Back browser jalan.
- **`#hashtag` sekarang bisa diklik** di post-card (profil, explore) dan di home → membuka halaman hashtag (dulu cuma menyaring feed yang sudah termuat). Link **EXPLORE** ada di sidebar home dan bar bawah mobile.
- **Trending**: skor = jumlah post + 2× jumlah penulis berbeda (satu orang yang spam satu tag tidak menguasai trending). Jendela 24 jam; kalau kurang dari 5 tag, otomatis melebar ke 7 hari lalu 30 hari. Di-cache 60 detik per user.
- **Cepat**: `Post.tags` (huruf kecil, unik, maks 10 per post, di-index `{tags, timestamp}`) diisi saat buat/edit post. **Migrasi otomatis saat start** mengisi tag untuk post lama yang berisi `#...` (log `[MIGRASI] N post lama diberi tag hashtag`).
- **Ikuti hashtag**: `User.followedTags`, maksimal 50.
- **Privasi tetap**: semua endpoint memakai filter yang sama dengan feed (akun private bukan teman & yang saling blokir tidak muncul di hasil, trending, maupun hitungan).
- Endpoint baru (semua wajib login): `GET /api/explore/trending|popular|latest|following|search?q=`, `GET /api/explore/tag/:tag`, `POST|DELETE /api/explore/tag/:tag/follow`. `routes/explore.js`; `repostMeta/withMeta` dipindah ke `lib/repost-meta.js`.
- Catatan: pencarian teks biasa memakai regex pada isi post (dengan batas waktu 5 dtk, hasil terbaru dulu). Aman untuk ukuran sekarang; kalau data sudah sangat besar, ganti ke text index MongoDB.

Checklist manual:
- [ ] Setelah deploy, log Space memuat `[MIGRASI] ... post lama diberi tag hashtag` (sekali).
- [ ] Buat 2–3 post dengan `#medi` dari akun berbeda → muncul di TRENDING; klik → daftar post; IKUTI → muncul di tab DIIKUTI.
- [ ] Edit post: ganti `#a` jadi `#b` → pindah dari halaman `#a` ke `#b`.
- [ ] Akun private (bukan teman) pakai `#medi` → posnya TIDAK muncul di halaman hashtag akun lain.
- [ ] Klik `#hashtag` di home dan di profil → halaman hashtag terbuka.

## Fase 9 — Search gabungan

- Overlay search di home (tombol SEARCH desktop & mobile, juga dari `[ SEARCH ]`) sekarang mencari **ORANG + HASHTAG + POST** sekaligus (`public/search-all.js`, memakai `/api/search` + `/api/explore/search` yang sudah ada). Tiap bagian menampilkan beberapa hasil teratas; **LIHAT SEMUA POST** atau menekan **Enter** membuka `explore.html?q=...` (atau halaman hashtag kalau diketik `#tag`). `Esc` menutup overlay.
- Tampilan awal (kolom kosong): **TERAKHIR DICARI** (6 terakhir, disimpan hanya di browser ini, ada tombol HAPUS) dan **TRENDING**.
- Perbaikan sekalian: pencarian di-debounce 250 ms dan jawaban lama tidak menimpa yang baru (dulu setiap ketukan = 1 request tanpa urutan; query juga belum di-encode). Semua teks hasil lewat `textContent`.
- Autocomplete `@mention`/`#hashtag` di kotak tulis post tidak berubah.

Checklist manual:
- [ ] Ketik nama teman → bagian ORANG; ketik kata dari isi post → bagian POST; klik hasil post membuka post.
- [ ] Ketik `#medi` → baris hashtag langsung; Enter → halaman hashtag.
- [ ] Buka search dengan kolom kosong → riwayat + trending; HAPUS mengosongkan riwayat.

## Fase 10 — Komentar baru + perbaikan foto vertikal

**Foto vertikal** (`post-media.css`): bingkai foto sekarang selalu selebar post (`width:100%`), tinggi maks `min(600px, 80vh)`, dan foto **tidak lagi dipotong** (`object-fit: contain`, latar gelap; tombol ⤢ FULL membuka foto penuh). Penyebab bug lama: `aspect-ratio` + `max-height` menyempitkan lebar bingkai jadi ±544px sehingga muncul celah kosong di kanan. Berlaku di home, profil, dan explore.

**Komentar** (`public/comments.js` + `comments.css`, dipakai home & profil, menggantikan dua implementasi lama):
- **Reaksi di komentar & balasan** — 7 jenis seperti post (hover / tekan lama di HP / klik = like; klik lagi = cabut). Like komentar lama tetap terbaca sebagai reaksi 👍. Pemilik komentar dapat notifikasi reaksi (ikon emoji Medi).
- **Balasan** — dilipat kalau lebih dari 2 ("LIHAT n BALASAN LAINNYA"); reaksi, hapus, dan GIF juga di balasan.
- **GIF / gambar lewat link** — tombol `GIF` di kotak komentar membuka pemilih **Medi GIFs** (tab POPULER / TERBARU, tempel link). Link gambar/GIF yang ditempel langsung di teks komentar juga otomatis jadi gambar. GIF yang dipakai/ditempel masuk perpustakaan bersama (hanya URL yang disimpan, hampir tanpa beban database/Cloudinary); gambar biasa (.png/.jpg/.webp) ditampilkan tapi tidak masuk perpustakaan.
- **Lihat komentar lainnya** — inline hanya 5 komentar terbaru; tombol "LIHAT n KOMENTAR LAINNYA" membuka **pop-up** (layar penuh di HP) dengan daftar komentar yang bisa di-scroll sendiri dan kotak komentar tetap di bawah, tanpa memanjangkan feed. `Esc` menutup.
- Angka `COMMENT (n)` ikut berubah tanpa memuat ulang feed (dulu setiap komentar me-reload seluruh feed home).

**Keamanan link gambar/GIF** (`lib/media-url.js`): hanya `https`, hanya host terdaftar (`*.giphy.com`, `media.tenor.com`, `c.tenor.com`, `i.imgur.com`, `cdn.discordapp.com`, `media.discordapp.net`, `i.ibb.co`, `i.postimg.cc`, `upload.wikimedia.org`, `res.cloudinary.com`), path harus berakhiran `.gif/.png/.jpg/.jpeg/.webp/.avif`, tanpa user/port, maks 500 karakter. **CSP `img-src` memakai daftar yang sama** (otomatis). Tambah host lewat env `MEDIA_URL_HOSTS=contoh.com,*.cdn.contoh.com`. Gambar dimuat dengan `referrerpolicy="no-referrer"`. Catatan: link halaman Tenor (`tenor.com/view/...`) tidak didukung — harus link langsung berakhiran `.gif`. Konsekuensi privasi: peramban pembaca mengambil gambar dari host itu (host melihat IP pembaca), sama seperti memuat GIF di situs mana pun.

**Moderasi**: tab baru **MEDI GIFS** di `/admin.html` — BLOKIR menghapus GIF dari perpustakaan, mencegahnya ditambahkan lagi, dan mencabutnya dari komentar/balasan yang sudah memakainya. Batas tambah GIF baru: 30 per user per 24 jam.

Endpoint baru: `POST /api/posts/:id/comment/:cid/react`, `POST .../reply/:rid/react`, `GET|POST /api/gifs`, `GET /api/admin/gifs`, `DELETE /api/admin/gifs/:gifId`. Komentar/balasan menerima `media` (opsional). Hapus akun & ganti username juga membersihkan/memperbarui reaksi komentar.

Checklist manual:
- [ ] Foto vertikal (poster) di home & profil: selebar post, tidak ada celah kosong, tidak terlalu tinggi; ⤢ FULL membuka foto penuh.
- [ ] Post dengan >5 komentar: inline 5 komentar + tombol LIHAT ... LAINNYA → pop-up bisa di-scroll, feed tidak memanjang.
- [ ] Tempel link GIF Giphy/Tenor langsung (`.gif`) di komentar → tampil sebagai GIF; buka tombol GIF → muncul di POPULER/TERBARU untuk akun lain.
- [ ] Link dari situs lain (mis. `https://contoh.com/a.gif`) tetap berupa teks biasa / ditolak di pemilih GIF.
- [ ] React komentar akun lain → notifikasi muncul dengan emoji Medi; reaksi bisa diganti/dicabut.
- [ ] Admin → MEDI GIFS → BLOKIR; GIF itu hilang dari komentar lama.
- [ ] Setelah deploy cek DevTools Console: tidak ada error CSP untuk gambar Giphy/Tenor.

## Fase 11 — GIF di chat + laporan GIF

**GIF di chat (DM & grup)** — tombol `GIF` di kotak chat membuka pemilih **Medi GIFs** yang sama dengan komentar; memilih GIF langsung terkirim sebagai pesan sendiri (teks yang sedang diketik tidak hilang, dan kalau sedang membalas pesan, GIF jadi balasan). Link GIF/gambar yang ditempel di teks pesan juga otomatis jadi GIF. Pesan menyimpan `Message.media` (hanya URL; bukan file, jadi tidak menyentuh Cloudinary). Validasi server sama dengan komentar (`lib/media-url.js`: https, host terdaftar, ekstensi gambar, CSP ikut). GIF yang dikirim ikut masuk perpustakaan Medi GIFs. Notifikasi: "mengirim GIF"; daftar chat menampilkan "▣ GIF". Klik GIF di bubble membuka lightbox.

**Laporkan GIF** — tombol ⚑ muncul saat hover/fokus (selalu tampak di layar sentuh) pada GIF/gambar orang lain di komentar, pemilih GIF, dan bubble chat. Klik pertama berubah jadi `LAPOR?`, klik kedua mengirim (`POST /api/gifs/report`). Satu laporan per orang. **Otomatis: 3 pelapor berbeda → GIF disembunyikan dari pemilih/perpustakaan** sampai admin memutuskan (jumlah laporan tidak dibocorkan ke pelapor).

**Siapa yang review**: admin di `ADMIN_USERNAMES`, di `/admin.html` → tab **MEDI GIFS** → sub-tab **DILAPORKAN** (yang sudah disembunyikan otomatis di urutan atas). `PULIHKAN` = laporan dikosongkan & tampil lagi; `BLOKIR` = permanen (hilang dari perpustakaan, dicabut dari komentar/balasan/chat yang memakainya). Sub-tab **SEMUA GIF** = daftar biasa. Aksi admin tercatat di log keamanan.

**Perbaikan celah**: GIF/gambar yang sudah diblokir sekarang juga **tidak bisa diposting ulang** di komentar maupun chat (sebelumnya cuma tidak masuk perpustakaan).

Endpoint baru: `POST /api/gifs/report`, `POST /api/admin/gifs/:gifId/restore`, `GET /api/admin/gifs?view=reported`. `GifLibrary` bertambah field `kind`, `reports`, `hidden` (dokumen lama otomatis dianggap `gif`, tanpa laporan; tidak perlu migrasi).

Checklist manual:
- [ ] Buka chat → tombol `GIF` → pilih GIF → terkirim & tampil di kedua sisi (DM dan grup).
- [ ] Tempel link `.gif` Giphy/Tenor di kotak chat lalu kirim → tampil sebagai GIF.
- [ ] Akun lain: ⚑ di GIF → klik dua kali → toast "Laporan terkirim". Dengan 3 akun berbeda, GIF hilang dari pemilih GIF.
- [ ] Admin → MEDI GIFS → DILAPORKAN: GIF itu muncul berlabel DISEMBUNYIKAN; PULIHKAN mengembalikannya; BLOKIR menghapus permanen.
- [ ] Mencoba mengirim GIF yang sudah diblokir (komentar & chat) → ditolak "GIF/gambar ini diblokir".
- [ ] Setelah deploy cek DevTools Console: tidak ada error CSP untuk gambar GIF di chat.

## Fase 12 — Laporkan komentar, UI Explore & Settings, bintik putih

**Laporkan komentar & balasan** — tombol `⚑ LAPOR` di komentar/balasan orang lain (klik pertama jadi `YAKIN LAPOR?`, klik kedua mengirim; satu laporan per orang; tidak bisa melapor komentar sendiri). `POST /api/posts/:postId/comment/:commentId/report` dan `.../reply/:replyId/report`. **3 pelapor berbeda → komentar otomatis disamarkan** untuk semua orang (`[ DISEMBUNYIKAN — SEDANG DIREVIEW ADMIN ]`; penulisnya melihat tambahan "INI KOMENTARMU" dan masih bisa menghapusnya). Isi komentar yang disamarkan dikosongkan di server (`lib/serialize.js`), daftar pelapor tidak pernah dikirim ke klien biasa.

**Review admin**: `/admin.html` → tab **KOMENTAR** (antrean; yang DISAMARKAN di atas, lengkap dengan teks/gambar dan daftar pelapor). `PULIHKAN` mengosongkan laporan, `HAPUS` menghapus permanen. Tab lama LAPORAN diganti nama jadi **POST**. Aksi tercatat di log keamanan. Endpoint: `GET /api/admin/comment-reports`, `POST .../:postId/:commentId[/:replyId]/restore`, `DELETE .../:postId/:commentId[/:replyId]`. `Post.js`: komentar & balasan bertambah `reports`, `hidden` (dokumen lama otomatis tanpa laporan; tidak perlu migrasi).

**UI**: halaman **Explore** (termasuk hasil pencarian & halaman hashtag) dan **Settings** dirombak mengikuti gaya home: panel silver bersudut potong, menu samping bernomor (di HP jadi baris yang bisa digeser), header `[ ... ]` + `NETWORK_STATUS`, tombol/pencarian bergaya `[ SEARCH ]`. Settings: menu bagian dengan sorotan otomatis saat scroll, toggle ON/OFF, zona "SESI & BAHAYA" berbingkai merah. Komponen dipusatkan di `public/medi-ui.css` (kelas `mu-*`) supaya halaman lain gampang menyusul dan nanti mudah dibuat tema Modern.

**Background**: semua halaman yang tadinya bintik biru (Explore, Settings, login, Profil) sekarang bintik putih seperti home; Admin ikut diberi bintik putih.

Checklist manual:
- [ ] Akun A mengomentari post; akun B, C, D masing-masing ⚑ LAPOR (dua klik) → komentar jadi `DISEMBUNYIKAN` di semua tampilan (home, profil, explore, popup komentar).
- [ ] Admin → KOMENTAR: item muncul berlabel DISAMARKAN dengan 3 pelapor; PULIHKAN mengembalikan teksnya; HAPUS menghilangkannya.
- [ ] Hal yang sama untuk balasan (reply).
- [ ] Buka /explore.html (cari kata, klik #hashtag, tab TRENDING/POPULER/TERBARU/DIIKUTI) dan /settings.html di desktop & HP; semua toggle tetap menyimpan ("TERSIMPAN ✓").
- [ ] Cek background login/profil/explore/settings: bintik putih, tidak ada yang biru.

## Fase 12.1 — Perapian mobile & Log out

- **Navbar bawah (home, HP)**: dibuat ulang, hanya ikon (nama lewat `aria-label`/`title`). Ikon sebelumnya miring ke kiri karena sisa `margin-right:10px` pada tiap ikon; sekarang tiap ikon tepat di tengah slotnya (diukur di browser: selisih 0 px). Gaya tombol krom bersudut potong, ikon garis seragam, lencana notif/DM di pojok kanan atas, aman untuk area bawah layar iPhone (`safe-area-inset-bottom`).
- **Profil (HP)**: lima tab (POSTS/FRIENDS/STORIES/REPOSTS/SAVED) jadi **satu baris tombol sejajar, hanya ikon** (sebelumnya kotak 2 kolom dengan satu tombol yatim). Tombol CHANGE banner dan `+ POST` juga jadi ikon saja di HP. Di desktop tidak berubah.
- **Log out**: tombol di Settings diganti nama jadi **LOG OUT** dan **LOG OUT DI SEMUA PERANGKAT** (supaya tidak disangka keluar dari halaman Settings). Keduanya, plus tombol LOG OUT di Profil, sekarang meminta konfirmasi lewat dialog bertema baru `mediConfirm` (`public/medi-core.js`; fokus awal di BATAL, Esc/klik luar = batal). Hapus akun juga memakai dialog ini sebelum meminta password.

Checklist manual:
- [ ] Home di HP: lima ikon bawah terlihat simetris di tengah slotnya, lencana DM/notif tampil di pojok kanan atas ikon.
- [ ] Profil sendiri di HP: lima ikon sejajar satu baris; tab aktif berwarna gelap; tombol banner dan `+` berupa ikon.
- [ ] Settings → LOG OUT / LOG OUT DI SEMUA PERANGKAT: muncul dialog; BATAL tidak melakukan apa-apa; konfirmasi benar-benar keluar.

## Fase 13 — Foto profil bawaan (5 karakter Medi)

- **Default**: akun tanpa foto profil (termasuk **akun lama**, tanpa migrasi data) sekarang memakai `neutral.png`, bukan kotak abu-abu. Server yang menggantinya saat data keluar (`lib/avatar.js` → `avatarOf()`, dipakai di serializer, profil, teman, notifikasi, chat, story, komentar, grup, Explore). Nilai di database tetap `""`.
- **Lima karakter**: `public/assets/avatars/{neutral,sad,happy,silent,joy}.png`. Dipilih = disimpan di `profilePic` sebagai path lokal (`/assets/avatars/x.png`); `PUT /api/profile` hanya menerima kelima path persis ini (selain URL upload sendiri). Karakter bukan file Cloudinary, jadi tidak pernah ikut dibersihkan; foto upload lama tetap dibersihkan saat diganti karakter.
- **Setelah daftar**: setelah kode pemulihan disimpan (tombol LANJUT), akun langsung login otomatis dan masuk ke `/profile.html?user=NAMA&welcome=1`. Di profil muncul panel **SELAMAT DATANG** berisi 5 karakter (klik = langsung tersimpan) + tombol **UPLOAD FOTO SENDIRI** (membuka Edit Profile → crop). Panel hilang setelah ditutup / saat reload (parameter `welcome` dibuang dari URL), dan tidak pernah muncul di profil orang lain.
- **Edit Profile**: ada bagian **KARAKTER MEDI** (5 pilihan) di atas BIO; pilihan baru tersimpan lewat COMMIT, sama seperti foto upload.
- Halaman yang tadinya hanya menerima URL `http(s)` untuk avatar kini juga menerima path `/assets/avatars/` (profil, home, post, komentar, story, repost, search, share, notifikasi, toast, chat, settings).

Checklist manual:
- [ ] Daftar akun baru → simpan kode pemulihan → LANJUT → langsung masuk profil dengan panel sambutan; klik satu karakter → avatar berubah dan tertulis `TERSIMPAN ✓`.
- [ ] UPLOAD FOTO SENDIRI membuka pemilih file lalu crop; COMMIT menyimpan fotonya.
- [ ] Akun lama tanpa foto: avatar di home, feed, komentar, chat, notifikasi, story, daftar teman, search, dan profil memakai `neutral.png`.
- [ ] Edit Profile → KARAKTER MEDI: pilih karakter lalu COMMIT; buka lagi, karakter itu bertanda ✓. Pilih lalu CANCEL → tidak berubah.
- [ ] Buka DevTools → Network: `/assets/avatars/*.png` terbaca 200 (bukan 404) di server asli.

## Fase 14 — Dark mode + perbaikan UI

- **Tema gelap**: Settings → **TAMPILAN** → *TEMA GELAP*. Disimpan di perangkat (`localStorage.mediTheme`), dipasang oleh `public/theme-init.js` di `<head>` semua halaman sebelum halaman digambar (tidak berkedip), dan ikut berubah di tab lain. Yang sudah hitam tetap hitam (halaman, tombol gelap, header gelap, viewer story); panel silver, kartu, input jadi abu sangat gelap; teks jadi terang; garis hitam jadi abu terang.
- **Cara kerjanya**: warna dipecah per **peran** — `--ms-gbg-X` (permukaan), `--ms-gt-X` (teks/ikon), `--ms-gb-X` (garis), plus `--ms-shadow`, `--ms-tblack`. Nilai tema terang sama persis dengan sebelumnya (sudah dicek piksel-per-piksel). Semua override gelap ada di blok `@@ROLES` di akhir `theme.css`, dibangkitkan oleh `tools/theme-gen.py` dari `tools/theme-dark-extra.css`. Membuat tambalan tema gelap baru: edit `tools/theme-dark-extra.css` lalu `python3 tools/theme-gen.py public`.
- **Menulis CSS baru**: jangan pakai `--ms-g-X` di `background/color/border`; jalankan `python3 tools/split-roles.py public` (mengubahnya ke token peran) — tes `test/theme.test.js` akan gagal kalau terlewat.
- **Avatar komentar**: kotak, bukan bulat.
- **Foto grup di header chat**: sebelumnya hanya terlihat sepotong (ukuran gambar tidak `cover`), sekarang penuh.
- **Reaksi chat**: chip reaksi pada pesan gambar/share post tidak lagi melayang jauh dari bubble (kartu share kini berlebar tetap 270px sehingga pembungkus tidak melebar).
- **Medi Stories di HP**: lebih tipis (±83px) dan ringkas; label dipendekkan.

Checklist manual:
- [ ] Settings → TAMPILAN → nyalakan TEMA GELAP: seluruh halaman (home, profil, chat, Explore, komentar, notifikasi, login) gelap; matikan → kembali seperti semula. Buka halaman lain: tetap dark tanpa kedip putih.
- [ ] Tombol/header yang tadinya hitam tetap hitam; tidak ada teks hitam di atas gelap.
- [ ] Chat grup: foto grup penuh di header kanan.
- [ ] React pesan bergambar & share post (pesanmu dan pesan lawan): chip reaksi menempel di sudut bubble.
- [ ] Komentar: foto profil kotak.
- [ ] Home HP: baris Medi Stories lebih tipis dan rapi.

## Fase 15 — Moderasi akun + anti-bot (persiapan rilis publik)

- **Sanksi akun** (hanya admin, yaitu username di env `ADMIN_USERNAMES`): *Tangguhkan* (1–365 hari, pulih sendiri saat waktunya habis, tanpa cron), *Blokir permanen*, *Pulihkan*. Data di `User.moderation {status, until, reason, by, at}`. Admin lain dan dirimu sendiri tidak bisa disanksi dari panel.
- **Efek sanksi**: semua sesi akun itu dicabut & socket diputus saat itu juga; login (setelah password terbukti benar) dibalas **403 `ACCOUNT_RESTRICTED`** berisi alasan + tanggal berakhir (password salah tetap 401 umum, jadi sanksi tidak bocor ke orang asing); request lama ditolak 403 (`requireAuth`); socket ditolak; profilnya dianggap *tidak ada* (`checkAccess`), kontennya hilang dari feed/story/explore (`getHiddenAuthors`), dan tidak muncul di pencarian / rekomendasi. Cache daftar akun terbatas 30 detik (di-reset saat admin bertindak).
- **Lapor akun**: tombol `[ LAPOR_AKUN ]` di profil orang lain. **Lapor pesan**: ikon bendera di bubble pesan orang lain (DM yang ditujukan kepadamu atau pesan grup yang kamu ikuti; isi pesan disalin sebagai bukti kalau nanti ditarik). Alasan: spam, pelecehan, konten dewasa, penipuan, menyamar, lainnya + catatan ≤200 huruf. Satu pelapor = satu laporan per akun/pesan (melapor ulang memperbarui), maksimal 20 laporan baru per 24 jam. Respons selalu `{success:true}` (tidak membocorkan jumlah laporan).
- **Admin → tab AKUN**: antrean akun yang dilaporkan (alasan, catatan, cuplikan pesan), akun yang sedang dibatasi, pencarian username; tombol TANGGUHKAN 1/7/30 HARI, BLOKIR PERMANEN, PULIHKAN, ABAIKAN LAPORAN + kolom alasan (ditampilkan ke pemilik akun saat login). Semua tindakan tercatat di LOG KEAMANAN (`admin_action`, login ditolak = `login_restricted`).
- **Cloudflare Turnstile** (anti-bot sungguhan) untuk **daftar akun** dan **reset password**. Env baru: `TURNSTILE_SITE_KEY` dan `TURNSTILE_SECRET` (buat widget di dash.cloudflare.com → Turnstile, tambahkan domain Space HF ke *Hostnames*). Kalau KEDUANYA belum diisi, fitur mati dan "I am not a robot" lama tetap dipakai (itu hanya hiasan, bukan perlindungan). Kalau aktif dan Cloudflare tidak terjangkau, daftar/reset **ditolak** (fail-closed, 503). CSP otomatis mengizinkan `challenges.cloudflare.com` hanya saat fitur aktif. Site key dibaca halaman login lewat `GET /api/public-config`.
- Env opsional lain tidak ada. Tidak ada migrasi: akun lama otomatis berstatus aktif.
- **Belum termasuk** (masih perlu sebelum publik): halaman Syarat/Privasi + kontak penyalahgunaan, monitoring (Sentry/uptime), pemulihan akun tanpa email, batas gratis (HF tidur, disk sementara, kuota Cloudinary/Mongo). Komentar lama dari akun yang kemudian diblokir tetap terlihat di post orang lain (profil & feed-nya yang hilang).

Checklist manual:
- [ ] Set `ADMIN_USERNAMES`, buka `/admin.html` → tab AKUN muncul. Buat 2 akun uji.
- [ ] Akun A lapor akun B (profil → LAPOR_AKUN) dan lapor satu pesan B di chat → di tab AKUN muncul antrean untuk B dengan alasan & cuplikan pesan.
- [ ] TANGGUHKAN B 1 HARI dengan alasan → B (sedang login di perangkat lain) langsung keluar; login B menampilkan alasan + tanggal; profil B tidak bisa dibuka A dan hilang dari pencarian/feed.
- [ ] PULIHKAN B → B bisa login lagi, profilnya muncul lagi. BLOKIR PERMANEN → login ditolak dengan pesan "diblokir permanen".
- [ ] Isi `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET`, restart: halaman login menampilkan widget Turnstile (bukan "I am not a robot"); daftar tanpa menyelesaikannya ditolak; daftar & Lupa password berhasil setelah widget selesai. Cek juga di HP.
- [ ] Hapus kedua env → halaman login kembali memakai "I am not a robot" lama.

## Fase 16 — Pencarian akun, halaman legal, onboarding & masukan

- **Tab AKUN di pencarian**: di Explore, hasil pencarian punya pilihan `POST | AKUN` (URL `?q=...&in=akun`). Daftar akun (maks 30) berisi foto, username, bio, penanda TEMAN / KAMU. Urutan: nama persis → diawali kata kunci → mengandung. `GET /api/search` kini menerima `?limit=1..30` (default 8, dipakai overlay search di home) dan menambah `isFriend`/`isMe`. Overlay search di home menampilkan tombol LIHAT SEMUA AKUN kalau hasilnya penuh. Akun yang memblokirmu, kamu blokir, atau sedang disanksi tetap tidak muncul.
- **Halaman publik** (tanpa login): `/terms.html` (Syarat), `/privacy.html` (Privasi), `/contact.html` (Kontak, laporan penyalahgunaan, banding sanksi, laporan keamanan). Isinya ditulis sesuai kenyataan di kode: data yang disimpan (IP & browser di sesi/log keamanan, log dihapus 90 hari, sesi 30 hari), pesan **tidak** dienkripsi end-to-end, pihak ketiga (Cloudinary, Hugging Face, MongoDB Atlas, Cloudflare Turnstile, Google Fonts, Giphy/Tenor), hapus akun. Ditautkan dari halaman login dan Settings → BANTUAN. Ini draf umum, **bukan nasihat hukum** — baca dan sesuaikan dengan kondisimu.
- **Env baru (opsional)**: `CONTACT_EMAIL` = email yang tampil di halaman Kontak (dibaca lewat `GET /api/public-config`). Kalau kosong, halaman Kontak menyuruh kirim masukan dari dalam Medi, padahal akun yang diblokir tidak bisa login — **isi ini sebelum rilis publik**. Pesan sanksi saat login juga kini menyebut halaman Kontak untuk banding.
- **Akun baru / feed kosong**: panel "SELAMAT DATANG DI MEDI" berisi 4 langkah (cari teman → ikuti hashtag → post pertama → lengkapi profil) dan tautan kirim masukan. Tab TEMAN yang kosong menampilkan tombol CARI TEMAN.
- **Kirim masukan**: Settings → BANTUAN → KIRIM MASUKAN (juga dari panel akun baru). Jenis SARAN / BUG / LAINNYA, 5–1000 huruf, maks 10 per 24 jam. Disimpan di koleksi `Feedback` (halaman asal + browser ikut tercatat), dibaca admin di **tab MASUKAN** (BELUM DIBACA / SUDAH DITANGANI, tombol TANDAI SELESAI). Teks ditampilkan sebagai teks biasa.

Checklist manual:
- [ ] Explore → cari sebuah username → tab AKUN menampilkan akun; klik membuka profil; reload tetap di tab AKUN. Home → buka search → ketik nama → hasil ORANG muncul.
- [ ] Buka `/terms.html`, `/privacy.html`, `/contact.html` tanpa login (di jendela incognito), termasuk dari HP. Dark mode ikut.
- [ ] Isi `CONTACT_EMAIL` lalu cek email muncul di halaman Kontak.
- [ ] Daftar akun baru: feed kosong menampilkan panel 4 langkah; tiap tombolnya jalan.
- [ ] Kirim masukan dari Settings → muncul di admin tab MASUKAN → TANDAI SELESAI memindahkannya.

## Fase 17 — Medi Vids (video 60 detik + feed vertikal)

- **Unggah video**: tombol PILIH VIDEO di composer (MP4/MOV/WEBM/M4V/3GP). Batas: **60 detik, 40 MB**, satu video per post (tidak digabung dengan foto), akun minimal **3 hari**, maks **5 video per 24 jam**. Browser mengecek durasi/ukuran lebih dulu, lalu video dikirim **langsung ke Cloudinary** (tidak lewat server Medi, jadi tidak membebani Hugging Face) dengan progres %.
- **Keamanan**: `POST /api/videos/sign` memberi tanda tangan sekali pakai (`VideoTicket`: public_id acak di folder `medi-uploads`, format dibatasi). Saat posting, server memeriksa ulang file ke Cloudinary (durasi ≤ 60 dtk, ≤ 40 MB, format, jenis video, ID sesuai tiket) dan **membangun sendiri semua URL** — URL kiriman klien tidak dipercaya. Video yang melanggar langsung dihapus dari Cloudinary. Tiket yang tak pernah dipakai (>2 jam) dibersihkan otomatis → tidak ada file yatim. Satu tiket = satu post, tidak bisa dipakai akun lain.
- **Menonton**: di feed biasa video tampil seperti foto (autoplay senyap saat ≥60% terlihat, hanya satu yang jalan, ketuk = jeda, tombol speaker = suara, badge durasi; tidak autoplay kalau Data Saver / reduced-motion). Tab **VIDS** (`/vids.html`, tautan di menu desktop & bar bawah HP) bergaya Reels: feed vertikal layar penuh, geser ▲▼ / panah keyboard. Ikon di kanan berurutan **suka, komentar, suara, repost, share, titik tiga**. Komentar terbuka sebagai **lembar di bawah video yang sama** (video mengecil ke atas dan tetap main, tanpa pop-up / pindah post; pakai UI komentar Medi lengkap: reaksi, balasan, GIF; ketuk video atau ✕ untuk menutup). Tombol **IKUTI** di samping username akun lain (pakai alur Ikuti → Ikuti balik yang sudah ada; jadi MENUNGGU setelah dikirim, hilang kalau sudah berteman). Menu titik tiga: simpan/batal simpan, salin link, laporkan (pilih alasan) atau hapus (milik sendiri). Share memakai popup Bagikan yang sudah ada, muat otomatis lebih banyak lewat `GET /api/videos?before=`. Mengikuti aturan privasi/blokir/sanksi yang sama dengan feed biasa. Tampilan profil grid memakai poster video.
- **Cloudinary**: dipakai versi MP4 H.264 720p hasil transkode (`eager_async`); sebelum transkode selesai pemutar otomatis memakai file asli. Tidak ada env baru (memakai `CLOUDINARY_*` yang sudah ada; `CLOUDINARY_API_KEY` & `CLOUDINARY_API_SECRET` wajib terisi di server). Perkiraan: ±0,1–0,25 kredit per video 60 detik (transkode + penyimpanan + tonton). **Pantau Cloudinary → Settings → Usage**; paket gratis 25 kredit/bulan dan tidak ada tagihan otomatis kalau habis (fitur berhenti sementara). Hapus post/akun/admin-hapus ikut menghapus file video.
- Catatan: CSP `connect-src` kini mengizinkan `https://api.cloudinary.com` (untuk unggah langsung). Syarat & Privasi diperbarui (aturan hak cipta video, video disimpan di Cloudinary). Durasi: server mencari durasi di beberapa field Cloudinary (`duration`, `video.duration`, `media_metadata`); kalau Cloudinary tidak mengembalikannya, durasi dari respons upload di browser dipakai sebagai cadangan (tetap dibatasi 60 dtk; pemutaran juga dipotong `du_60`). Kalau tetap tidak ada, file TIDAK dihapus dan Logs mencatat `[VIDS] durasi tidak ada di respons Cloudinary; field yang ada: ...`. Turnstile: kalau `fetch` ke Cloudflare gagal (jaringan/5xx) server mencoba lagi lewat jalur cadangan `https` IPv4 (batas waktu 8 dtk), dan Logs mencatat penyebab detailnya (`[TURNSTILE] fetch gagal ... ENOTFOUND/ETIMEDOUT`). Perbaikan kecil: daftar akun yang di-mute yang bukan array tidak lagi merusak feed.

Checklist manual (butuh Cloudinary asli — belum bisa kuuji dari sini):
- [ ] Akun umur ≥3 hari: composer → PILIH VIDEO → pilih klip 10–20 dtk → progres jalan → POSTING → muncul di feed & di tab VIDS.
- [ ] Coba video dari **iPhone (.mov / HEVC)** dan Android; kalau di sebagian browser tidak bisa diputar sebelum transkode selesai, tunggu ±1 menit lalu refresh.
- [ ] Video >60 dtk atau >40 MB ditolak dengan pesan jelas; akun baru (<3 hari) ditolak.
- [ ] Hapus post video → cek di Cloudinary Media Library folder `medi-uploads` file-nya ikut hilang.
- [ ] Cek Cloudinary Usage setelah beberapa unggahan untuk memastikan pemakaian kredit sesuai perkiraan.
- [ ] `/vids.html`: geser, suka, komentar, lapor, suara; dark mode; HP.

## Fase 18 — Link bisa ditekan + pratinjau + peringatan keluar

- **Link aktif** di postingan, komentar, caption Vids, dan DM. Teks link dipendekkan di tampilan (maks. ±56 karakter), tanda baca di ujung (`.`, `,`, `)`) tidak ikut masuk link. @mention dan #hashtag tetap jalan. Link dibuka dengan `rel="noopener noreferrer nofollow ugc"` dan `target=_blank`; hanya `http/https` yang jadi link (tidak ada `javascript:` dll).
- **Kartu pratinjau** (gambar besar, atau logo kecil, atau huruf pertama situs kalau tidak ada gambar/logo) untuk link **pertama** di postingan dan DM. Kalau situs tidak bisa diambil/menolak bot, tampil kartu minimal (nama situs). Gambar rusak otomatis turun jadi logo/huruf.
- **Peringatan keluar**: menekan link (juga Ctrl/Shift/klik tengah) membuka dialog **KELUAR DARI MEDI?** — domain utama ditebalkan, URL lengkap, peringatan tambahan untuk `http://` (tidak terenkripsi), domain punycode/non-ASCII (mirip huruf lain), dan alamat IP. Tombol **TUTUP** (fokus awal), **BUKA LINK**, checkbox **Jangan tampilkan lagi** (disimpan di browser, `medi_ext_skip`). Bisa diaktifkan lagi di **Settings → BANTUAN → PERINGATAN LINK KELUAR**.
- **Keamanan server** (`lib/link-preview.js`, `routes/links.js`): `GET /api/link-preview?url=` (wajib login, 40/menit/user). Anti-SSRF: hanya http/https port 80/443, tanpa user:pass, tolak localhost/.local/.internal/IP privat/loopback/link-local/CGNAT/metadata cloud (v4 & v6, termasuk bentuk desimal/hex/IPv4-mapped); DNS divalidasi saat koneksi (anti DNS-rebinding); redirect manual maks. 3 dan tiap lompatan divalidasi ulang; batas 512 KB HTML, 5 dtk, gambar 1,5 MB, ikon 256 KB; SVG tidak diterima; content-encoding aneh ditolak; maks. 6 fetch bersamaan (lebihnya 503). Gambar pratinjau **diproksikan** lewat `/api/link-preview/img/:key/:kind` (URL asli tidak diekspos, IP pengguna tidak bocor ke situs target, header `nosniff` + CSP sandbox). Cache MongoDB (`LinkPreview`): sukses 7 hari, gagal 6 jam (TTL otomatis).
- Tidak ada env baru, tidak ada paket baru. Syarat tidak berubah; Privasi diperbarui (bagian pratinjau link).
- Tes: 210 unit test lulus (termasuk 14 tes link: matriks URL internal, DNS rebinding, redirect, parsing meta, cache, in-flight dedupe, header gambar); tes browser (terang+gelap, desktop+HP) lulus.

Checklist manual (butuh internet asli dari Hugging Face — belum bisa kuuji dari sini):
- [ ] Posting link berita (mis. kompas/detik) → kartu gambar besar muncul beberapa detik kemudian.
- [ ] Link YouTube, GitHub, situs tanpa gambar → kartu sesuai (besar/logo/huruf).
- [ ] Kirim link di DM → bisa ditekan + kartu muncul di kedua sisi.
- [ ] Tekan link → dialog; TUTUP tidak membuka; BUKA LINK membuka tab baru; centang "Jangan tampilkan lagi" → link berikutnya langsung terbuka; Settings → aktifkan lagi.
- [ ] Coba `http://example.com` dan link IP → ada peringatan kuning.
- [ ] Kalau kartu tidak pernah muncul sama sekali, cek **Logs** (`[LINKS] ...`): Hugging Face mungkin membatasi koneksi keluar/DNS. Link tetap bisa ditekan dengan dialog, hanya tanpa kartu.
- [ ] Situs yang memblokir bot (mis. Instagram/X) memang hanya tampil kartu minimal.

## Fase 19 — Modern UI toggle

- **Settings → TAMPILAN → GAYA MODERN** (saklar). Default tetap Y2K. Pilihan disimpan per perangkat (`localStorage.mediUI`), terpisah dari tema gelap — keduanya bisa digabung. `window.MediUI.get()/set()` ada di `theme-init.js` (dijalankan sebelum render, jadi tidak berkedip).
- Semua gaya ada di **`public/modern.css`** dan semua selector diawali `html[data-ui="modern"]`, jadi Y2K tidak berubah sama sekali kalau saklar mati (dijaga `test/modern-ui.test.js`).
- Gaya Modern: kartu membulat (18px) dengan bayangan halus, tanpa sudut potong/garis putus-putus/nomor hiasan, avatar & cincin story bulat, tombol/input membulat, nav dengan ikon kotak lembut, bubble chat membulat (pesan sendiri hitam/putih terbalik di mode gelap), huruf sistem (Inter/Segoe/Roboto/Helvetica, tanpa unduhan font baru), @mention/#hashtag tanpa efek cairan. **Tetap hitam-putih murni.**
- `vids.html` sengaja tidak memuat modern.css (selalu gelap, layar penuh). Link preview, komentar, dan dialog keluar ikut gaya Modern.
- Tidak ada env/paket/endpoint baru, tidak ada perubahan server.
- Tes: 215 unit test lulus; tes browser (desktop+HP) lulus: default Y2K tak berubah, saklar menyala/mati & tersimpan, kombinasi gelap, nilai rusak -> Y2K, vids tetap hitam, tanpa error halaman.

Checklist manual:
- [ ] Settings → nyalakan GAYA MODERN → pindah Home, Profile, Chat, Explore, Settings, halaman login: semuanya membulat, tidak ada kotak/sudut potong yang tersisa.
- [ ] Kombinasikan dengan TEMA GELAP (dan di HP).
- [ ] Cek dialog (komentar, share, laporan, KELUAR DARI MEDI?, crop foto, story viewer) — kalau ada yang masih kotak/aneh, kirim screenshot-nya, nanti dirapikan.
- [ ] Matikan saklar → kembali persis seperti Y2K.

## Fase 20 — Border avatar (digambar kode, unlock lewat pencapaian)

- **16 border** (termasuk "tanpa border"), **digambar murni CSS** — tanpa gambar/aset (`public/avatar-frame.css`). Bentuk otomatis mengikuti gaya tampilan: **bulat di Modern, kotak di Y2K** (titik ORBIT di Y2K menyusuri tepi kotak). Ukuran relatif terhadap lebar avatar, jadi rapi dari 24px sampai foto profil besar. Hitam-putih saja, terang/gelap ikut tema. Animasi mati otomatis kalau perangkat memakai "reduce motion".
- Katalog dan syarat (`lib/frames.js`): GARIS, PUTUS-PUTUS (gratis) · GANDA (akun 3 hari) · SIGNAL (7 hari) · SCAN (3 postingan) · ORBIT (5 teman) · CHROME (30 hari) · PULSE (20 like diterima) · GLITCH (10 postingan) · HALO (15 teman) · REC (1 video) · SPARKLE (100 like) · ECLIPSE (90 hari) · LEGEND (180 hari + 25 teman + 25 postingan) · STAFF (admin, dari `ADMIN_USERNAMES`). Ubah angka syarat cukup di `lib/frames.js`.
- **Server:** `GET /api/frames/me` (katalog + progres + yang dipakai), `PUT /api/frames/me {frame}` (syarat dicek ulang di server; `none` selalu boleh), `GET /api/frames/of?users=a,b,c` (id border orang lain, maks 60 nama, hanya id). Field baru `User.avatarFrame` (default `none`, nilai rusak dianggap none). Semua endpoint wajib login. Tidak ada env/paket baru.
- **Client** (`public/avatar-frame.js`, `window.MediFrames`): elemen avatar yang punya `data-fr="username"` otomatis diberi border; id diambil per-batch dan di-cache (memori + sessionStorage 5 menit), dipasang ulang otomatis saat daftar dirender ulang. Terpasang di: post Home & Explore & Profile (kartu post), komentar, foto profil besar, avatar sidebar sendiri, Chat (header, daftar DM, bubble, bar teman). **Halaman Vids belum** (selalu gelap & layar penuh, perlu warna khusus).
- **Memilih border:** Settings → TAMPILAN → **PILIH BORDER**, atau Profil sendiri → EDIT_PROFILE → **◎ BORDER**. Dialog menampilkan semua border pada fotomu sendiri, kunci + progres untuk yang belum terbuka, tombol PAKAI BORDER.
- Catatan perilaku: border yang sudah dipakai tidak dicabut otomatis kalau statistikmu turun (mis. like berkurang); syarat hanya diperiksa saat memilih.
- Tes: 224 unit test lulus (9 baru: katalog, syarat unlock, validasi id, route me/set/of); tes browser 83 cek (Y2K+Modern, desktop+HP): border terpasang di post/profil/sidebar, bentuk ikut mode, re-render, atribut berbahaya diabaikan, picker (terkunci, simpan, Esc).

Checklist manual (di server asli):
- [ ] Settings → PILIH BORDER: border gratis bisa dipakai; yang terkunci menampilkan progres dan tidak bisa dipakai.
- [ ] Pakai satu border → muncul di sidebar, postingan, profil, dan di akun lain (login akun kedua) setelah ±1 menit (cache).
- [ ] Ganti ke Modern ↔ Y2K: bentuk bulat/kotak berganti.
- [ ] Cek performa scroll feed panjang dengan banyak border beranimasi di HP biasa; kalau berat, kabari — animasi bisa dikurangi di avatar kecil.
- [ ] Admin (`ADMIN_USERNAMES`) bisa memakai STAFF; non-admin ditolak.
- Berikutnya (belum dikerjakan): border di Vids.

## Fase 21 — Label hubungan (orang dekat / bro / pasangan)

- **3 label**, semuanya **butuh konfirmasi dua arah**: ORANG DEKAT, BRO, PASANGAN. Hanya bisa diajukan ke **teman (saling follow/friend)**; kalau pertemanan putus (unfriend, blokir, akun dihapus) relasi ikut terhapus.
- Aturan (`lib/relations.js`): maks 20 relasi per jenis, maks 30 permintaan keluar yang masih menunggu, **hanya 1 PASANGAN aktif per orang** (dicek untuk kedua pihak), tidak boleh duplikat (arah mana pun), permintaan yang tidak dijawab **hilang otomatis setelah 30 hari** (TTL index `expiresAt`).
- **Visibilitas:** Settings → **HUBUNGAN** → pilih siapa yang melihat label di profilmu: semua orang / hanya teman / hanya aku (`User.relationsVisibility`, default semua orang). Akun private tetap mengikuti aturan privasi profil.
- **Pengumuman lewat postingan:** pengaju bisa mencentang "Umumkan lewat postingan", dan penerima harus ikut mencentang saat menerima. Postingan ("@a dan @b sekarang resmi jadi …") dibuat **hanya jika kedua pihak setuju**.
- **Server** (`routes/relations.js`, model baru `Relationship.js`): `GET /api/relations/mine`, `GET /api/relations/of/:username`, `POST /api/relations/request`, `POST /api/relations/:id/accept`, `POST /api/relations/:id/decline`, `DELETE /api/relations/:id` (kedua pihak boleh memutus), `PUT /api/relations/visibility`. Semua wajib login. Notifikasi baru `RELATION_REQUEST` / `RELATION_ACCEPT` (ikut pengaturan notifikasi "teman"; klik notifikasi permintaan → Settings → HUBUNGAN). Rename akun ikut memindahkan relasi. Tidak ada env/paket baru.
- **Client** (`public/relations.js`, `relations.css`): profil teman punya tombol **[ HUBUNGAN ]** (dialog ajak + daftar saat ini, konfirmasi 2 langkah "YAKIN?" untuk memutus); baris `// HUBUNGAN` di ABOUT berisi chip label; Settings → HUBUNGAN untuk permintaan masuk (TERIMA/TOLAK + centang setuju umumkan), aktif, keluar, dan visibilitas. Hitam-putih, ikut Y2K/Modern.
- Tes: 238 unit test lulus (14 baru: validasi, blokir, duplikat dua arah, batas, eksklusif pasangan, izin terima/tolak/putus, pengumuman butuh dua setuju, visibilitas); tes browser (Y2K+Modern, desktop+HP): dialog, body request, terima/tolak, visibilitas, chip di profil, XSS di nama/id, tanpa scroll horizontal.

Checklist manual (di server asli):
- [ ] Setelah deploy, pastikan index MongoDB terbentuk (unique `{a,b,type}` dan TTL `expiresAt`); kalau koleksi `relationships` kosong, aman.
- [ ] Dua akun berteman: A kirim PASANGAN → notifikasi di B → klik → Settings → HUBUNGAN → TERIMA. Chip muncul di profil keduanya.
- [ ] Centang umumkan di kedua sisi → postingan muncul; centang hanya satu sisi → tidak ada postingan.
- [ ] Coba ajukan PASANGAN lagi ke orang lain saat sudah punya pasangan → ditolak.
- [ ] Visibilitas "hanya aku" / "hanya teman": akun lain tidak melihat baris HUBUNGAN sesuai pilihan.
- [ ] Unfriend/blokir → relasi hilang.
- [ ] Cek tampilan Y2K & Modern (dialog + Settings) di HP.

### Fase 21b — Label buatan sendiri ("partner in crime" + ikon)

- Di dialog **[ HUBUNGAN ]** ada pilihan ke-4 **BUAT SENDIRI**: tulis nama (2–24 karakter) dan pilih **1 dari 24 ikon** (digambar kode, garis hitam-putih, ikut warna tema: hati, bintang, petir, tengkorak, mahkota, api, bulan, matahari, mata, kunci, gembok, rantai, musik, gamepad, hantu, berlian, jangkar, roket, kopi, buku, cakar, target, cincin, senyum). Ada pratinjau chip langsung. Label bawaan juga sekarang punya ikon (ORANG DEKAT = bintang, BRO = rantai, PASANGAN = hati).
- Tetap **dua arah**: penerima melihat nama + ikon di permintaan dan harus menerima; pengumuman lewat postingan tetap butuh persetujuan kedua pihak ("@a dan @b sekarang resmi jadi partner in crime di Medi.").
- Aturan nama (`cleanLabel` di `lib/relations.js`): huruf/angka/spasi/`'`/`&`/`-`; **tanpa `@`, `#`, titik, emoji, tautan**; tidak boleh sama dengan label bawaan (supaya tidak menyamar jadi PASANGAN resmi); spasi dirapikan; ikon harus dari daftar (`ICON_IDS`, divalidasi server).
- Batas: **satu label buatan sendiri per pasangan** (putuskan dulu untuk membuat yang baru), tetap berlaku batas 20 per jenis & 30 permintaan menunggu. Label custom tidak eksklusif (boleh banyak teman).
- Data: `Relationship` dapat field `label` dan `icon` + nilai `type: 'custom'`. Tidak ada env/paket baru dan tidak perlu migrasi (dokumen lama tetap valid).
- **Moderasi:** belum ada filter kata kasar (hanya aturan karakter di atas). Label hanya terlihat oleh pihak yang menyetujui dan oleh orang yang boleh melihat profil sesuai pengaturan visibilitas; kalau ada penyalahgunaan, pakai LAPOR_AKUN seperti biasa.
- Tes: 243 unit (5 baru: aturan nama, ikon, validasi route, pengumuman, setiap id ikon punya gambar di klien); tes browser Y2K+Modern desktop+HP: form custom, nama kosong ditolak, pratinjau, body request, ikon di chip/daftar, nama+ikon berbahaya di-escape.
- Checklist: [ ] buat label custom → penerima melihat nama+ikon di notifikasi/Settings → terima → chip muncul di profil keduanya. [ ] coba nama "pasangan"/"@x"/"a" → ditolak. [ ] centang umumkan di kedua sisi → postingan memakai nama custom. [ ] cek tampilan 24 ikon di HP.

## Fase 22 — Perbaikan profil (HP) & navbar bawah

- **Bug status:** profil sendiri selalu menampilkan "STATUS_DISEMBUNYIKAN" walau pengaturan tidak disembunyikan. Penyebab: data user yang login (`VIEWER_FIELDS`) tidak membawa `lastOnline`. Sekarang `GET /api/profile/:username` mengambil `lastOnline` sendiri untuk profil sendiri (pemilik selalu melihat statusnya). Orang lain tetap `null` bila `showOnline=false`. (`routes/users.js`, tes `test/profile-online.test.js`)
- **Satu tombol pensil (HP):** di topbar profil, menggantikan tombol ⌂ HOME. Menu: EDIT PROFIL (foto/bio/lokasi/karakter), GANTI BANNER (langsung pemilih file), BORDER AVATAR, GANTI USERNAME (→ Settings → Akun), PENGATURAN. Tombol pensil/gear/banner lama di kartu disembunyikan di HP; desktop tidak berubah. Keyboard: panah atas/bawah, Esc, klik di luar menutup. Hanya tampil di profil sendiri.
- **Navbar bawah sticky di Profil dan Explore (HP):** file baru `public/mobile-nav.js` + `mobile-nav.css`, tampilan sama dengan navbar Home (kelas `.mobile-bottom-nav`, ikut Modern UI): Home, Notifikasi (badge), Explore, Vids, Pesan (badge belum dibaca), Profil. Halaman aktif ditandai. Muncul di layar ≤900px dan hanya jika sudah login. Cara pasang di halaman lain: tambah `<link href="/mobile-nav.css">` dan `<script src="/mobile-nav.js">` di akhir body.
- **Header profil HP lebih bersih:** FRIENDS / POSTS keluar dari kartu (baris polos di bawahnya; sebelumnya terpotong karena `overflow:hidden` inline di panel), foto 100→84px, username lebih kecil.
- Tes: 245 unit; tes browser (Y2K+Modern × terang+gelap): menu, aksi tiap item, navbar, badge, scroll sticky, explore, desktop tidak berubah, belum login tanpa navbar.
- Checklist: [ ] profil sendiri: status "ONLINE" (bukan DISEMBUNYIKAN). [ ] pensil → tiap item bekerja di HP asli. [ ] navbar tidak menutupi tombol/isi paling bawah, juga di iPhone (safe area). [ ] badge pesan/notif benar.

## Fase 23 — Poles profil HP, post Modern seragam, default Modern

- **Default pengguna baru = Modern + terang.** `theme-init.js`: kalau belum pernah memilih, gaya = Modern (sebelumnya Y2K); tema tetap terang. Yang sudah memilih Y2K (tersimpan di perangkatnya) tetap Y2K; yang tidak pernah memilih akan melihat Modern. Saklar di Settings mengikuti. (Vids tetap Y2K karena memang tidak memakai modern.css.)
- **Profil HP:** FRIENDS / POSTS kembali **di dalam kartu** (tepat di bawah nama, tidak terpotong lagi — penyebabnya `overflow:hidden` inline). Tab profil jadi **satu pil** yang menempel dekat kartu (jarak ±8px) dengan tombol bulat (Modern).
- **Banner gaya TikTok (HP, hanya jika ada banner):** menempel di tepi atas kartu selebar kartu (rasio 5:2), memudar ke bawah; foto + username tepat di bawahnya sedikit menimpa area fade. Tanpa banner: tidak ada area banner sama sekali (kelas `has-banner` pada `#pv-idcard`). Berlaku di Y2K dan Modern.
- **Modern: tombol lebih bulat.** Semua tombol utama jadi pil/lingkaran (menu "...", aksi post, pensil, navbar bawah, tab Semua/Teman, SEARCH, LOAD MORE, tombol + komposer, saklar daftar/grid, tab Explore); chip ikon sidebar jadi lingkaran.
- **Modern: post Home & Profil satu gaya (lebih clean):** kartu 20px, tanpa garis putus-putus, label USER_INTERFACE dihapus, nama + waktu rapi, tombol menu lingkaran 36px, tombol reaksi/komentar/bagikan = pil lembut yang sama di Home dan Profil.
- **Garis putih di media (mode gelap) hilang:** bingkai `.pm` (border + padding + latar) dihapus di Modern; media membulat 16px, latar gelap hanya untuk letterbox; badge/nav/tombol putar pakai latar transparan blur tanpa garis putih; titik carousel jadi lingkaran.
- Y2K tidak berubah (selain stats dalam kartu & banner HP).
- Tes: 246 unit (1 baru: default tema/UI via vm); tes browser baru: default baru, banner, tab, tombol bulat, post Home = Profil (warna/radius/tinggi), media tanpa bingkai, Y2K tidak berubah (Modern terang+gelap).
- Checklist: [ ] akun/perangkat baru langsung Modern terang. [ ] banner di HP (profil punya & tidak punya banner). [ ] video/foto di mode gelap tidak ada garis putih. [ ] tombol tidak ada yang kotak di Home/Profil/Explore/Chat/Settings.

## Fase berikutnya

5. UI Modern toggle (tinggal menimpa token `--ms-*` + tombol di Settings) + poles.
6. Pagination/infinite scroll, notifikasi, pencarian; email opsional dengan hadiah (badge + background profil).

## Fase 24 — Aksi di profil orang lain: [ UNFOLLOW ] + menu ⋯

Tombol-tombol yang tadinya bertumpuk (HUBUNGAN, LAPOR_AKUN) dirapikan. Di profil orang lain sekarang ada satu baris:
`[ UNFOLLOW ] [ ⋯ ]` lalu `DIRECT_MESSAGE` di bawahnya.

Menu ⋯ (atas ke bawah):
1. **Kirim permintaan hubungan** — membuka dialog hubungan yang sudah ada. Nonaktif (dengan keterangan) kalau belum saling berteman.
2. **Bagikan profil** — Web Share bila tersedia (HP), kalau tidak link profil disalin.
3. **Mute / Unmute** — memakai `/api/users/mute|unmute` (status dibaca dari `/api/users/:me/muted`).
4. **Blokir** — dialog konfirmasi, lalu `/api/users/block`, lalu kembali ke Home. Daftar blokir tetap bisa dibuka di Pengaturan.
5. **Laporkan akun** — dipindah dari tombol terpisah (tetap dialog LAPOR yang sama).

Catatan:
- Label tombol teman: `TEMAN` -> `UNFOLLOW` (aksinya tetap "berhenti berteman", kini lewat dialog konfirmasi bertema).
- Menu membuka ke atas bila tidak muat di bawah; keyboard: Esc, panah atas/bawah.
- Tidak ada backend baru, tidak ada env baru. File baru: `public/profile-actions.js`.
- Modern UI: ⋯ berbentuk lingkaran; Y2K: kotak tegas hitam-putih.

## Fase 25 — Komentar & Medi Vids ikut Modern UI + komentar di kanan video (desktop)

- **Komentar (`comments.js`, dipakai Home, Profil, Vids, pop-up)** di Modern: gelembung lembut tanpa border, avatar bulat, tombol aksi berbentuk pil, input/GIF/KIRIM pil, picker reaksi pil, pemilih GIF & pop-up membulat. Y2K tidak berubah.
- **Medi Vids** sekarang memuat `modern.css` (dulu tidak, makanya tombolnya masih Y2K). Latar tetap hitam (`body.vids-page`). Di Modern: HOME / + VIDEO / IKUTI berbentuk pil, tombol rail (suka, komentar, suara, repost, share, ⋯) jadi lingkaran kaca dengan angka di bawahnya, lembar komentar & menu titik tiga berbentuk kartu (ikut terang/gelap).
- **Desktop (≥900px):** komentar tidak lagi menutupi video. Panel 400px muncul di KANAN video (seperti YouTube/Instagram); video tetap penuh tinggi dan tombol rail tetap di sisi video. Tutup panel = lebar kembali normal. Di HP tetap lembar dari bawah seperti sebelumnya.
- Tes: `test/modern-ui.test.js` kini juga mengecek aturan di dalam `@media`, dan memastikan vids memuat `modern.css`.

## Fase 26 — Vids: tab PUBLIK/TEMAN + border avatar, PWA & push notification

### Medi Vids
- Bilah atas: `◂ HOME` paling kiri, tab **PUBLIK | TEMAN** di kanan, lalu tombol `+` (unggah). Judul "VIDS" dihapus supaya muat di HP.
- **TEMAN** = hanya video dari temanmu (tanpa video sendiri, minus yang diblokir/mute): `GET /api/videos?scope=friends`. Pilihan tab diingat per perangkat. Kalau kosong, muncul pesan + link kembali ke PUBLIK. Jawaban tab lama yang telat datang diabaikan (tidak nyasar ke tab baru).
- Algoritma rekomendasi sengaja belum dibuat (PUBLIK masih urut waktu).
- **Border avatar** kini tampil di avatar pembuat video (warna dipaksa terang karena latar Vids selalu hitam).
- Desktop: panel komentar di kanan video dimulai di bawah bilah atas supaya tombol tab tidak menutupi tombol tutup.

### PWA
- `manifest.webmanifest`, ikon (192, 512, maskable, apple-touch, badge) digambar dengan kode (hitam-putih), `sw.js`, `offline.html`, `pwa.js` (dimuat di semua halaman).
- Bisa dipasang ke layar utama (Android/desktop: tombol "PASANG MEDI DI LAYAR UTAMA" di Pengaturan; iPhone: Bagikan > Tambah ke Layar Utama).
- Service worker SENGAJA tidak menyimpan JS/CSS/API, hanya halaman cadangan saat offline, jadi deploy baru langsung terlihat.
- Warna bilah status browser mengikuti tema terang/gelap.

### Push notification
- Tanpa library baru: enkripsi RFC 8291 + VAPID ditulis dengan modul `crypto` bawaan Node (`lib/webpush.js`), dicek dengan vektor uji resmi RFC. Tidak perlu `npm install` ulang.
- Kunci VAPID dibuat otomatis sekali dan disimpan di koleksi `serverkeys` (tidak perlu env). Opsional: `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` untuk memakai kunci sendiri, `VAPID_SUBJECT` untuk kontak. **Jangan hapus koleksi `serverkeys`**: kalau kunci berganti, semua perangkat harus menyalakan push lagi.
- Endpoint baru (semua wajib login): `GET /api/push/key`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`, `POST /api/push/test`. Model baru: `PushSub`, `ServerKey`.
- Hanya endpoint layanan push resmi (FCM, Mozilla, Apple, Windows) yang boleh dihubungi (anti-SSRF). Maks 8 perangkat per akun; langganan mati (404/410) dibuang otomatis.
- Push dikirim untuk semua notifikasi yang sudah diizinkan di Pengaturan (like, komentar, balasan, reaksi, pertemanan, hubungan, dll) dan DM. DM di layar kunci hanya "@x mengirim pesan baru" (isi tidak ikut).
- Kalau Medi sedang terbuka dan terlihat, notifikasi sistem disembunyikan (toast di dalam aplikasi sudah cukup).
- Pengaturan > Notifikasi: saklar **NOTIFIKASI PUSH** per perangkat, tombol KIRIM TES. Logout / logout-semua melepas langganan perangkat ini dari akun.
- iPhone/iPad: push hanya jalan setelah Medi dipasang ke layar utama (aturan Apple); halaman Pengaturan menjelaskan ini.
- Tes: `test/webpush.test.js`, `test/sw.test.js`, `test/videos-scope.test.js`.
