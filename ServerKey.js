const mongoose = require('mongoose');

// Kunci rahasia milik server yang dibuat otomatis sekali (mis. VAPID untuk push), supaya tidak perlu env baru.
const schema = new mongoose.Schema({
    name: { type: String, required: true, unique: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ServerKey', schema);
