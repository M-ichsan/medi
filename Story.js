const mongoose = require('mongoose');

const storySchema = new mongoose.Schema({
    username: { type: String, required: true },
    imageUrl: { type: String, default: '' },       // opsional untuk text-only story
    storyType: { type: String, enum: ['photo', 'text'], default: 'photo' },
    caption: { type: String, default: '', maxlength: 300 },
    captionX: { type: Number, default: 50 },       // posisi X dalam %
    captionY: { type: Number, default: 80 },       // posisi Y dalam %
    bgType: { type: String, default: 'black' },    // background text story
    bgColor: { type: String, default: '' },        // custom bg color
    textColor: { type: String, default: '#ffffff' },
    textStyle: { type: String, default: 'plain' },
    fontSize: { type: Number, default: 26 },
    imageX: { type: Number, default: 0 },
    imageY: { type: Number, default: 0 },
    imageScale: { type: Number, default: 1 },
    imageFit: { type: String, default: 'cover' },
    filter: { type: String, default: 'none' },
    privacy: { type: String, enum: ['public', 'friends', 'only_me'], default: 'public' },
    views: [{ username: String, viewedAt: Date }],
    likes: [{ username: String, likedAt: Date }],
    replies: [{
        username: String,
        text: { type: String, maxlength: 300 },
        isPrivate: Boolean,
        createdAt: { type: Date, default: Date.now }
    }],
    // 24 jam: dihapus oleh lib/story-sweeper.js (bersama fotonya di Cloudinary), bukan TTL index MongoDB lagi
    createdAt: { type: Date, default: Date.now }
});

storySchema.index({ username: 1, createdAt: -1 });

module.exports = mongoose.model('Story', storySchema);
