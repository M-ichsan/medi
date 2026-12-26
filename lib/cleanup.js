'use strict';
// Perekat: cleanupMedia + model & Cloudinary sungguhan. Dipanggil dari route SETELAH data dihapus; tidak ditunggu (fire-and-forget).
// Matikan semua penghapusan file dengan env MEDIA_CLEANUP=off.
const { cleanupMedia } = require('./media');

function realDestroy(publicId, resourceType) {
    require('./upload');                                   // memastikan cloudinary.config sudah dipasang
    const { v2: cloudinary } = require('cloudinary');
    return cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
}

function scheduleCleanup(urls) {
    if (process.env.MEDIA_CLEANUP === 'off') return;
    const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
    if (!list.length) return;
    setImmediate(() => {
        let config;
        try { config = require('./config'); } catch (_) { return; }
        cleanupMedia(list, {
            cloudName: config.cloudName,
            models: { Post: require('../Post'), Story: require('../Story'), Message: require('../Message'), User: require('../User') },
            destroy: realDestroy
        }).then((r) => { if (r.deleted || r.failed) console.log(`[MEDIA] dibersihkan: ${r.deleted} dihapus, ${r.kept} masih dipakai, ${r.failed} gagal`); })
          .catch((err) => console.error('[MEDIA] cleanup error:', err && err.message));
    });
}

module.exports = { scheduleCleanup };
