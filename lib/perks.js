'use strict';
// =================================================
// PERKS — satu pintu untuk fitur "hadiah".
// Banner profil sekarang boleh untuk semua akun. Nanti saat fitur sambung-email jadi,
// cukup ubah canUploadBanner() jadi: return Boolean(user.emailVerified) — tidak perlu menyentuh route/UI lain.
// =================================================

function canUploadBanner(/* user */) {
    return true;
}

module.exports = { canUploadBanner };
