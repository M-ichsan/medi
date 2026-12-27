require('dotenv').config();
const dns = require('dns');
dns.setServers(['1.1.1.1', '8.8.8.8']);
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');

const { config, validateEnv } = require('./lib/config');
const { securityHeaders, sameOriginGuard, rejectOperators, limiters } = require('./lib/security');
const { runMigrations } = require('./lib/migrate');
const { startStorySweeper } = require('./lib/story-sweeper');
const { scheduleCleanup } = require('./lib/cleanup');
const { attachSocket, allowRequest, disconnectUserSockets } = require('./socket');
const { authenticateToken, tokenFromRequest } = require('./lib/auth');
const { adminPage } = require('./lib/admin');

// ---------- cek konfigurasi ----------
const missingEnv = validateEnv();
if (!process.env.MONGO_URI) {
    console.error('[SYSTEM] MONGO_URI belum diisi — server tidak bisa jalan.');
    process.exit(1);
}
if (missingEnv.length) console.warn('[SYSTEM] Variabel belum diisi (upload gambar tidak akan jalan):', missingEnv.join(', '));

const app = express();
// Hugging Face Spaces berjalan di belakang reverse proxy. Percayai satu proxy platform
// supaya IP client (rate limit) dan req.secure (cookie Secure) terbaca benar.
app.set('trust proxy', 1);
app.disable('x-powered-by');

const server = http.createServer(app);
// Tanpa CORS: Medi hanya dipakai dari origin-nya sendiri. Handshake dari situs lain ditolak di allowRequest.
const io = new Server(server, { allowRequest });
app.set('io', io);
app.set('disconnectUserSockets', disconnectUserSockets);

// ---------- middleware global ----------
app.use(securityHeaders());
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { if (!req.body || typeof req.body !== 'object') req.body = {}; next(); });
app.use(rejectOperators);

// Halaman admin: hanya admin login yang dapat file-nya (harus SEBELUM express.static). API admin tetap dijaga sendiri.
app.get('/admin.html', adminPage(path.join(__dirname, 'public', 'admin.html'), async (req) => {
    const auth = await authenticateToken(tokenFromRequest(req));
    return auth ? auth.user : null;
}));

app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        // sw.js & manifest harus selalu segar (kalau tidak, update PWA/push macet di versi lama)
        if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
        if (filePath.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        if (filePath.endsWith('sw.js')) res.setHeader('Service-Worker-Allowed', '/');
    }
}));

app.get('/healthz', (req, res) => res.json({ ok: true }));

// ---------- database ----------
mongoose.connect(process.env.MONGO_URI)
    .then(async () => {
        console.log('[SYSTEM] Database Terhubung!');
        // kunci enkripsi pesan harus siap SEBELUM ada pesan yang ditulis/dibaca (gagal tertutup: tanpa kunci server berhenti)
        const dm = require('./lib/dmcrypt');
        const dmInfo = await dm.init({ ServerKey: require('./ServerKey') });
        console.log(`[DM] Enkripsi pesan aktif (kunci dari ${dmInfo.source === 'env' ? 'MESSAGE_KEY' : 'database'}).`);
        dm.migrateExisting(require('./Message')).catch((e) => console.error('[DM] migrasi pesan lama gagal (akan dicoba lagi saat restart):', e && e.message));
        await runMigrations();                                   // TTL index Story harus lepas SEBELUM sapuan mulai
        startStorySweeper(require('./Story'), scheduleCleanup);
        if (String(process.env.BACKUP_CLOUDINARY || '').toLowerCase() === 'on') {
            require('./lib/backup').startNightlyBackup({ db: mongoose.connection.db, EJSON: mongoose.mongo.BSON.EJSON });
        }
    })
    .catch((err) => { console.error('[SYSTEM] ERROR database:', err); process.exit(1); });

// ---------- konfigurasi publik untuk halaman login (tanpa rahasia) ----------
// Sengaja di server.js, bukan di router: semua route di router wajib login (lihat test/routes-policy.test.js).
app.get('/api/public-config', (req, res) => {
    const ts = require('./lib/turnstile');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ turnstileSiteKey: ts.enabled() ? ts.siteKey() : '', contactEmail: String(process.env.CONTACT_EMAIL || '').trim().slice(0, 120) });
});

// ---------- API ----------
// Urutan penting: auth (login/register/reset publik) dulu. Semua route lain memasang requireAuth sendiri.
app.use('/api', sameOriginGuard, limiters.general,
    require('./routes/auth'),
    require('./routes/users'),
    require('./routes/posts'),
    require('./routes/messages'),
    require('./routes/stories'),
    require('./routes/bbc'),
    require('./routes/settings'),
    require('./routes/groups'),
    require('./routes/explore'),
    require('./routes/gifs'),
    require('./routes/links'),
    require('./routes/frames'),
    require('./routes/relations'),
    require('./routes/push'),
    require('./routes/admin')
);
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

// ---------- socket ----------
attachSocket(io);

// ---------- frontend ----------
app.use((req, res, next) => {
    if (req.method !== 'GET' || !req.accepts('html')) return next();
    res.sendFile(path.join(__dirname, 'public', 'index.html'), (err) => {
        if (err && !res.headersSent) {
            console.error('[ROUTING] Gagal kirim index.html:', err);
            res.status(500).send('Halaman tidak bisa dimuat.');
        }
    });
});

// ---------- error handler ----------
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Data terlalu besar.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Input tidak valid.' });
    if (err instanceof multer.MulterError) {
        const tooBig = err.code === 'LIMIT_FILE_SIZE';
        return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'Ukuran gambar maksimal 8 MB.' : 'Upload tidak valid.' });
    }
    // Error "yang kita sengaja lempar" (validasi upload, MessageError) membawa status 4xx dan pesan aman
    if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
        return res.status(err.status).json({ error: err.message });
    }
    console.error('[SERVER ERROR]', req.method, req.path, err);
    res.status(500).json({ error: 'Terjadi kesalahan di server.' });
});

process.on('unhandledRejection', (reason) => { console.error('[UNHANDLED REJECTION]', reason); });

server.listen(config.port, () => console.log(`[ MEDI ] Server jalan di port ${config.port}`));

function shutdown() {
    console.log('[ MEDI ] Menutup server...');
    io.close();
    server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
