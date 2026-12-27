---
title: MEDI
emoji: 📡
colorFrom: gray
colorTo: gray
sdk: docker
pinned: false
---

# MEDI

**A modern social networking platform.**

Medi is a full-stack social network built around meaningful connections, real-time interactions, and flexible visual styles. The default **Modern** interface is clean and soft; an optional **Y2K** mode brings back the sharp, silver "tech" look. Both support light and dark themes.

---

## Features

### Social
- Posts with images, likes, reactions, comments, replies, GIFs and link previews.
- Reposts, saved posts, pinned posts and post statistics.
- 24-hour stories with privacy options.
- Friend system, plus custom **relationships** with labels and animated avatar borders.
- Mute, block, report and share-profile tools on every profile.
- **Medi Vids**: a vertical short-video feed with Public / Friends tabs and comments.

### Messaging
- Real-time direct messages and group chats (Socket.IO).
- Friend broadcast status, message reports and unsend.
- **Message contents are encrypted at rest** on the server (AES-256-GCM).

### App experience
- Installable **PWA** (home-screen install, offline fallback page).
- **Web Push** notifications, implemented without extra dependencies (RFC 8291 + VAPID).
- Modern / Y2K visual styles and light / dark themes, chosen per device.

### Account & Security
- Session-based authentication with HTTP-only cookies.
- Rate limiting and temporary account lockouts.
- Password recovery with recovery codes; password hashing with bcrypt.
- Cloudflare Turnstile support on sign-in (optional).
- Admin tools restricted by an environment allow-list.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js (20+) | Runtime |
| Express 5 | Backend framework |
| MongoDB + Mongoose | Database and modeling |
| Socket.IO | Real-time communication |
| Cloudinary | Media storage |
| Multer | File uploads |
| bcrypt | Password hashing |
| Vanilla HTML / CSS / JS | Front end (no build step) |

---

## Project Structure

```text
medi/
├── lib/             # Shared logic (messaging, encryption, web push, notifications, ...)
├── routes/          # Express route modules
├── public/          # Front end: pages, scripts, styles, PWA files
├── scripts/         # Backup and restore utilities
├── test/            # Automated tests (node --test)
├── tools/           # Development utilities
├── *.js             # Server, socket handler and Mongoose models
├── UPGRADE.md       # Change log, environment variables, deploy checklist
└── ...
```

---

## Getting Started

### Requirements
- Node.js 20 or newer
- A MongoDB database
- A Cloudinary account

### Installation

```bash
git clone https://github.com/M-ichsan/medi.git
cd medi
npm install
```

Configure the environment variables (see below and `UPGRADE.md`), then:

```bash
npm start
```

Run the tests with `node --test "test/*.test.js"`.

### Main environment variables

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB connection string (required) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Media storage |
| `MESSAGE_KEY` | **Recommended.** 32-byte key (base64 or 64 hex) for message encryption. Keep it safe and backed up; losing it makes stored messages unreadable |
| `MESSAGE_KEY_OLD` | Previous key(s), comma separated, used only when rotating `MESSAGE_KEY` |
| `ADMIN_USERNAMES` | Comma-separated usernames with admin access |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Optional bot protection |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional; push keys are generated automatically if omitted |

Generate a message key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

The full list and deployment notes are in `UPGRADE.md`.

---

## Security

Medi includes session protection, rate limiting, password hashing, account lockouts and encrypted message storage.

Messages are encrypted **at rest on the server**. This is not end-to-end encryption: the server decrypts messages to deliver them, so whoever controls the server and its key can technically read them.

**Important:** never expose environment variables, database credentials, encryption keys or user data in a public repository.

---

## License

Copyright © 2026 Ichsan. All rights reserved.

Medi is proprietary software. The source code is publicly
available for viewing purposes only.

No permission is granted to copy, modify, redistribute,
or use this software without prior written permission
from the copyright holder.

---

*Built with code, designed for connection.*
