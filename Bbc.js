const mongoose = require('mongoose');

const BbcSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true }, // 1 BBC per user (upsert)
    text:     { type: String, required: true, maxlength: 250 },
    createdAt:{ type: Date,   default: Date.now }
});

module.exports = mongoose.model('Bbc', BbcSchema);
