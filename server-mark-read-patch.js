// =================================================
// TAMBAH INI DI server.js
// Taruh setelah endpoint GET /api/conversations/:username
// (sekitar baris 527)
// =================================================

// Mark semua pesan dari userA ke userB sebagai sudah dibaca
// Dipanggil waktu userB buka chat.html dengan userA
app.post('/api/messages/mark-read', async (req, res) => {
    const { from, to } = req.body;
    // 'from' = yang kirim pesan (lawan bicara), 'to' = yang baca (kita)
    try {
        await Message.updateMany(
            { from: from, to: to, read: false },
            { $set: { read: true } }
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// =================================================
// TAMBAH INI DI chat.html
// Di dalam function yang load chat history (setelah loadMessages dipanggil)
// Taruh di bagian awal script, setelah socket join
// =================================================

/*
    // Di chat.html, panggil ini setelah tahu siapa lawan chat (variable 'chatWith')
    // dan siapa user kita (variable 'myUser' atau 'myAccount')
    
    async function markMessagesRead() {
        if (!myUser || !chatWith) return;
        try {
            await fetch('http://localhost:3000/api/messages/mark-read', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ from: chatWith, to: myUser })
            });
        } catch (err) {
            console.error('Gagal mark read:', err);
        }
    }
    
    // Panggil waktu page load DAN tiap kali ada pesan baru masuk:
    markMessagesRead();
    
    // Di dalam socket.on('receive_message', ...) tambahkan:
    // markMessagesRead();
*/
