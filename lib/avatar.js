'use strict';
// =================================================
// AVATAR BAWAAN MEDI
// Akun tanpa foto profil memakai neutral.png. Lima karakter bawaan boleh dipilih siapa saja
// (disimpan di profilePic sebagai path lokal, bukan file Cloudinary, jadi tidak ikut dibersihkan).
// Akun lama yang profilePic-nya kosong TIDAK perlu dimigrasi: kosong dibaca sebagai neutral saat keluar ke client.
// =================================================

const PRESETS = ['neutral', 'sad', 'happy', 'silent', 'joy'];
const BASE = '/assets/avatars/';
const DEFAULT_AVATAR = BASE + 'neutral.png';
const PRESET_PATHS = PRESETS.map((n) => `${BASE}${n}.png`);

const isPresetAvatar = (url) => typeof url === 'string' && PRESET_PATHS.includes(url);

// nilai mentah dari database -> URL yang dikirim ke client (tidak pernah kosong)
const avatarOf = (pic) => (typeof pic === 'string' && pic ? pic : DEFAULT_AVATAR);

module.exports = { PRESETS, PRESET_PATHS, DEFAULT_AVATAR, isPresetAvatar, avatarOf };
