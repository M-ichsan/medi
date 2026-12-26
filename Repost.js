const mongoose = require('mongoose');

// Repost = "aku membagikan post orang lain ke profil/feed-ku". Sengaja koleksi terpisah dari Post:
// tidak mengotori hitungan/feed/profil yang sudah ada, dan interaksi (like/komentar) tetap di post asli.
const repostSchema = new mongoose.Schema({
    username: { type: String, required: true },     // yang me-repost
    postId: { type: String, required: true },       // id post ASLI (repost dari repost tidak ada)
    timestamp: { type: Date, default: Date.now }
});

repostSchema.index({ username: 1, postId: 1 }, { unique: true });   // satu orang, satu repost per post
repostSchema.index({ postId: 1 });
repostSchema.index({ username: 1, timestamp: -1 });
repostSchema.index({ timestamp: -1 });

module.exports = mongoose.model('Repost', repostSchema);
