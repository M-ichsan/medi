'use strict';
// Logika murni komentar: membaca body (teks + media) dan menerapkan reaksi. Dipisah dari route supaya bisa dites.
const v = require('./validate');
const { parseMediaUrl, extractMedia } = require('./media-url');

// Ambil teks + media dari body komentar/balasan.
//  - body.media (opsional): link gambar/GIF eksplisit dari pemilih GIF
//  - kalau tidak ada, link gambar/GIF pertama di dalam teks diambil sebagai media (teksnya dibersihkan dari link itu)
// Mengembalikan { text, media: {url, kind}|null } atau { error }.
function readCommentBody(body, label) {
    let text = v.cleanText(body && body.text !== undefined ? body.text : '', { min: 0, max: 500 });
    if (text === null) return { error: `${label} maksimal 500 karakter!` };
    let media = null;
    if (body && body.media) {
        media = parseMediaUrl(body.media);
        if (!media) return { error: 'Link gambar/GIF tidak didukung. Pakai link langsung (berakhiran .gif/.png/.jpg/.webp) dari Giphy, Tenor, Imgur, dsb.' };
    } else {
        const ex = extractMedia(text);
        if (ex) { media = ex.media; text = ex.text; }
    }
    if (!text && !media) return { error: `${label} tidak boleh kosong!` };
    return { text, media };
}

// Reaksi komentar/balasan — sama seperti reaksi post: reaksi sama = hapus, beda = ganti. Like lama (array likes) dihitung sebagai reaksi 'like'.
function applyReaction(node, me, type) {
    if (!Array.isArray(node.reactions)) node.reactions = [];
    const legacy = Array.isArray(node.likes) && node.likes.includes(me);
    const idx = node.reactions.findIndex((r) => r.username === me);
    const current = idx !== -1 ? node.reactions[idx].type : (legacy ? 'like' : null);
    if (legacy) node.likes.pull(me);
    if (current === type) {                           // sama -> hapus
        if (idx !== -1) node.reactions.splice(idx, 1);
        return { added: false };
    }
    if (idx !== -1) node.reactions[idx].type = type;  // beda -> ganti
    else node.reactions.push({ username: me, type });
    return { added: current === null };               // notifikasi hanya untuk reaksi baru
}

// Laporan komentar/balasan: satu laporan per orang; >= `threshold` pelapor berbeda -> hidden (isi disamarkan untuk semua sampai admin memutuskan).
const COMMENT_REPORT_THRESHOLD = 3;
function applyReport(node, me, threshold = COMMENT_REPORT_THRESHOLD) {
    if (node.username === me) return { ok: false, reason: 'own' };
    if (!Array.isArray(node.reports)) node.reports = [];
    if (!node.reports.includes(me)) node.reports.push(me);
    if (node.reports.length >= threshold) node.hidden = true;
    return { ok: true, count: node.reports.length, hidden: Boolean(node.hidden) };
}

module.exports = { readCommentBody, applyReaction, applyReport, COMMENT_REPORT_THRESHOLD };
