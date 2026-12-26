'use strict';
// =================================================
// PENGATURAN USER — default, validasi, dan pemetaan notifikasi (semua murni, tanpa DB)
// =================================================

const DEFAULTS = Object.freeze({
    showOnline: true,                 // tampilkan status online / terakhir dilihat ke orang lain
    whoCanDm: 'everyone',             // 'everyone' | 'friends'
    defaultStoryPrivacy: 'public',    // 'public' | 'friends'
    notifications: Object.freeze({ likes: true, comments: true, reactions: true, friends: true, dm: true })
});

const NOTIF_KEYS = Object.keys(DEFAULTS.notifications);

// tipe notifikasi -> kunci pengaturan
const TYPE_TO_KEY = Object.freeze({
    LIKE: 'likes', REPOST: 'likes', COMMENT: 'comments', REPLY: 'comments', REACTION: 'reactions',
    FRIEND_REQUEST: 'friends', FRIEND_ACCEPT: 'friends', RELATION_REQUEST: 'friends', RELATION_ACCEPT: 'friends', DM: 'dm'
});

// Gabungkan nilai tersimpan dengan default (dokumen lama belum punya field settings)
function resolveSettings(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const n = s.notifications && typeof s.notifications === 'object' ? s.notifications : {};
    const notifications = {};
    for (const k of NOTIF_KEYS) notifications[k] = typeof n[k] === 'boolean' ? n[k] : DEFAULTS.notifications[k];
    return {
        showOnline: typeof s.showOnline === 'boolean' ? s.showOnline : DEFAULTS.showOnline,
        whoCanDm: ['everyone', 'friends'].includes(s.whoCanDm) ? s.whoCanDm : DEFAULTS.whoCanDm,
        defaultStoryPrivacy: ['public', 'friends'].includes(s.defaultStoryPrivacy) ? s.defaultStoryPrivacy : DEFAULTS.defaultStoryPrivacy,
        notifications
    };
}

// Apakah notifikasi bertipe `type` diizinkan oleh pengaturan penerima?
function allowsNotification(rawSettings, type) {
    const key = TYPE_TO_KEY[type];
    if (!key) return true;
    return resolveSettings(rawSettings).notifications[key];
}

// Ubah body PUT /api/settings menjadi { $set } yang sudah divalidasi.
// Hanya field yang dikenal yang diterima; tipe harus tepat. Mengembalikan { set } atau { error }.
function buildSettingsUpdate(body) {
    const set = {};
    const b = body && typeof body === 'object' ? body : {};

    if (b.isPrivate !== undefined) {
        if (typeof b.isPrivate !== 'boolean') return { error: 'isPrivate harus true/false.' };
        set.isPrivate = b.isPrivate;
    }
    const s = b.settings;
    if (s !== undefined) {
        if (!s || typeof s !== 'object' || Array.isArray(s)) return { error: 'Format pengaturan tidak valid.' };
        if (s.showOnline !== undefined) {
            if (typeof s.showOnline !== 'boolean') return { error: 'showOnline harus true/false.' };
            set['settings.showOnline'] = s.showOnline;
        }
        if (s.whoCanDm !== undefined) {
            if (!['everyone', 'friends'].includes(s.whoCanDm)) return { error: 'whoCanDm tidak valid.' };
            set['settings.whoCanDm'] = s.whoCanDm;
        }
        if (s.defaultStoryPrivacy !== undefined) {
            if (!['public', 'friends'].includes(s.defaultStoryPrivacy)) return { error: 'defaultStoryPrivacy tidak valid.' };
            set['settings.defaultStoryPrivacy'] = s.defaultStoryPrivacy;
        }
        if (s.notifications !== undefined) {
            const n = s.notifications;
            if (!n || typeof n !== 'object' || Array.isArray(n)) return { error: 'Format notifikasi tidak valid.' };
            for (const k of NOTIF_KEYS) {
                if (n[k] === undefined) continue;
                if (typeof n[k] !== 'boolean') return { error: `notifications.${k} harus true/false.` };
                set[`settings.notifications.${k}`] = n[k];
            }
        }
    }
    if (!Object.keys(set).length) return { error: 'Tidak ada pengaturan yang diubah.' };
    return { set };
}

module.exports = { DEFAULTS, NOTIF_KEYS, TYPE_TO_KEY, resolveSettings, allowsNotification, buildSettingsUpdate };
