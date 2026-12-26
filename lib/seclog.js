'use strict';
// =================================================
// LOG KEAMANAN — satu fungsi, api-nya sengaja kecil.
// record() TIDAK PERNAH melempar error dan tidak ditunggu: mencatat log tidak boleh membuat request utama gagal/lambat.
// =================================================
const TYPES = Object.freeze({
    LOGIN_OK: 'login_ok',
    LOGIN_FAILED: 'login_failed',
    LOGIN_LOCKED: 'login_locked',
    LOGIN_RESTRICTED: 'login_restricted',
    PASSWORD_CHANGED: 'password_changed',
    PASSWORD_RESET: 'password_reset',
    RECOVERY_REGENERATED: 'recovery_regenerated',
    LOGOUT_ALL: 'logout_all',
    SESSION_REVOKED: 'session_revoked',
    ACCOUNT_DELETED: 'account_deleted',
    ORIGIN_REJECTED: 'origin_rejected',
    ADMIN_ACTION: 'admin_action'
});

const clip = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);

function entryFrom(type, opts = {}) {
    const req = opts.req;
    return {
        type: clip(type, 40),
        username: clip(opts.username, 64),
        ip: clip(opts.ip || (req && req.ip), 64),
        userAgent: clip(opts.userAgent || (req && req.get && req.get('user-agent')), 200),
        detail: clip(opts.detail, 300)
    };
}

function record(type, opts) {
    try {
        const SecurityLog = require('../SecurityLog');
        const entry = entryFrom(type, opts);
        Promise.resolve(SecurityLog.create(entry)).catch((err) => console.error('[SECLOG] gagal menulis:', err.message));
        if (type === TYPES.LOGIN_LOCKED || type === TYPES.ADMIN_ACTION) console.warn(`[SECURITY] ${entry.type} user=${entry.username || '-'} ip=${entry.ip || '-'} ${entry.detail}`);
    } catch (err) {
        console.error('[SECLOG] error:', err.message);
    }
}

module.exports = { TYPES, record, entryFrom };
