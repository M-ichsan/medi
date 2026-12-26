'use strict';
const { config } = require('./config');

// Admin ditentukan lewat environment variable ADMIN_USERNAMES (bukan field di database),
// jadi tidak ada cara "menjadikan diri sendiri admin" lewat API.
const isAdmin = (username, list = config.adminUsernames) =>
    typeof username === 'string' && username !== '' && (list || []).includes(username.toLowerCase());

function requireAdmin(req, res, next) {
    if (!req.user || !isAdmin(req.user.username)) return res.status(403).json({ error: 'Khusus admin.' });
    next();
}

// Halaman /admin.html hanya dikirim ke admin yang sedang login; selain itu pura-pura tidak ada (404 sama seperti file yang memang tidak ada).
// `authenticate(req)` -> user atau null (diberikan server.js supaya modul ini mudah diuji).
function adminPage(filePath, authenticate) {
    return async (req, res) => {
        let user = null;
        try { user = await authenticate(req); } catch (err) { console.error('[ADMIN] cek halaman gagal:', err.message); }
        if (user && isAdmin(user.username)) {
            res.setHeader('Cache-Control', 'no-store');
            return res.sendFile(filePath);
        }
        res.status(404).type('text/plain').send('Not Found');
    };
}

module.exports = { isAdmin, requireAdmin, adminPage };
