const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true }, // selalu hash bcrypt
    bio: { type: String, default: "New member of Medi!", maxlength: 200 },
    profilePic: { type: String, default: "" },
    friendsCount: { type: Number, default: 0 },
    postsCount: { type: Number, default: 0 },
    lastOnline: { type: Date, default: Date.now },
    friends: { type: [String], default: [] }, // Daftar username teman (mutual)
    mood: { type: String, default: '', maxlength: 30 },
    banner: { type: String, default: '' },                       // gambar banner profil (Cloudinary); kosong = banner bawaan
    location: { type: String, default: '', maxlength: 40 },
    relationsVisibility: { type: String, enum: ['everyone', 'friends', 'me'], default: 'everyone' },   // siapa boleh lihat label hubungan di profilku (lib/relations.js)
    avatarFrame: { type: String, default: 'none', maxlength: 12 },   // id border avatar (lib/frames.js); digambar CSS di client
    savedPosts: { type: [String], default: [] },                 // id post yang disimpan (tab SAVED, hanya pemilik yang lihat)

    // --- Privasi & relasi ---
    // (sebelumnya endpoint mute memakai field 'muted' yang tidak ada di schema, jadi tidak pernah tersimpan)
    muted:   { type: [String], default: [] },
    blocked: { type: [String], default: [] },
    isPrivate: { type: Boolean, default: false },
    usernameChangedAt: { type: Date, default: null },
    // Pengaturan (nilai default dipakai kalau field belum ada di dokumen lama — lihat lib/settings.js)
    settings: {
        showOnline: { type: Boolean, default: true },
        whoCanDm: { type: String, enum: ['everyone', 'friends'], default: 'everyone' },
        defaultStoryPrivacy: { type: String, enum: ['public', 'friends'], default: 'public' },
        notifications: {
            likes: { type: Boolean, default: true },
            comments: { type: Boolean, default: true },
            reactions: { type: Boolean, default: true },
            friends: { type: Boolean, default: true },
            dm: { type: Boolean, default: true }
        }
    },

    // --- Moderasi (hanya diubah admin lewat /admin/users/...; lihat lib/moderation.js) ---
    moderation: {
        status: { type: String, enum: ['active', 'suspended', 'banned'], default: 'active' },
        until:  { type: Date, default: null },                 // tangguhan berakhir di sini (kosong untuk banned)
        reason: { type: String, default: '', maxlength: 200 },
        by:     { type: String, default: '' },
        at:     { type: Date, default: null }
    },

    followedTags: { type: [String], default: [] },   // hashtag yang diikuti (huruf kecil)

    // --- Keamanan akun ---
    failedLogins: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    lastFailedLogin: { type: Date, default: null },
    failedResets: { type: Number, default: 0 },
    resetLockUntil: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    recoveryCodes: {
        type: [{ hash: { type: String, required: true }, usedAt: { type: Date, default: null }, _id: false }],
        default: []
    },
    recoveryCodesGeneratedAt: { type: Date, default: null },

    notifications: [{
        fromUser: String,
        // Format objek agar Mongoose tidak bingung dengan kata "type"
        type: { type: String }, // 'LIKE', 'COMMENT', 'REPLY', 'REACTION', 'FRIEND_REQUEST'
        postId: String,
        message: String,
        excerpt: { type: String, default: '' },   // cuplikan komentar / balasan / pesan
        reaction: { type: String, default: '' },  // jenis reaksi (like, love, ...) untuk tipe REACTION
        isRead: { type: Boolean, default: false },
        date: { type: Date, default: Date.now }
    }]
});

userSchema.index({ blocked: 1 });
userSchema.index({ isPrivate: 1 });
userSchema.index({ 'moderation.status': 1 });

module.exports = mongoose.model('User', userSchema);
