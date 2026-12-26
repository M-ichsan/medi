const mongoose = require('mongoose');

const postSchema = new mongoose.Schema({
    username: { type: String, required: true },
    content: { type: String, default: '', maxlength: 2000 },      // boleh kosong kalau ada foto
    imageUrl: { type: String, default: "" },                     // foto pertama (kompatibel dengan data & halaman lama)
    images: { type: [String], default: [] },                      // semua foto (carousel). Kosong di post lama -> pakai imageUrl
    timestamp: { type: Date, default: Date.now },
    // Medi Vids: satu video per post (tidak digabung dengan foto). URL dibangun server dari public_id Cloudinary (lib/videos.js)
    hasVideo: { type: Boolean, default: false },
    video: {
        publicId: String, url: String, play: String, poster: String,
        duration: Number, width: Number, height: Number, bytes: Number
    },
    likes: { type: [String], default: [] },
    views: { type: [String], default: [] },
    tags: { type: [String], default: [] },                        // hashtag (huruf kecil) hasil ekstraksi dari content, untuk explore/trending
    pinned: { type: Boolean, default: false },
    reports: [{ username: String, reason: String, date: { type: Date, default: Date.now } }],
    reactions: [{
        username: { type: String, required: true },
        type: { type: String, enum: ['like','love','laugh','sad','angry','fire','skull'], required: true }
    }],
    comments: [{ 
        profilePic: String,
        username: String, 
        text: { type: String, maxlength: 500 },
        media: { type: String, default: '', maxlength: 500 },       // link gambar/GIF (host terdaftar, lihat lib/media-url.js)
        date: { type: Date, default: Date.now },
        likes: { type: [String], default: [] },                       // lama (sebelum reaksi); dibaca sebagai reaksi 'like'
        reactions: [{ _id: false, username: String, type: { type: String, enum: ['like','love','laugh','sad','angry','fire','skull'] } }],
        reports: { type: [String], default: [] },                      // username pelapor (satu per orang); lihat lib/comments.js applyReport
        hidden: { type: Boolean, default: false },                     // otomatis true saat laporan >= ambang; isi disamarkan sampai admin memutuskan
        replies: [{
            profilePic: String,
            username: String,
            text: { type: String, maxlength: 500 },
            media: { type: String, default: '', maxlength: 500 },
            date: { type: Date, default: Date.now },
            likes: { type: [String], default: [] },
            reactions: [{ _id: false, username: String, type: { type: String, enum: ['like','love','laugh','sad','angry','fire','skull'] } }],
            reports: { type: [String], default: [] },
            hidden: { type: Boolean, default: false }
        }]
    }]
});

postSchema.index({ timestamp: -1 });
postSchema.index({ hasVideo: 1, timestamp: -1 });
postSchema.index({ username: 1, timestamp: -1 });
postSchema.index({ tags: 1, timestamp: -1 });

module.exports = mongoose.model('Post', postSchema);