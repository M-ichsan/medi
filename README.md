# MEDI

**A modern social networking platform.**

Medi is a full-stack social networking platform built around meaningful connections, real-time interactions, and flexible visual experiences.

Designed with a clean and modern interface, Medi also offers customizable aesthetics, including an optional Y2K-inspired visual mode.

---

## Features

### Social Experience
- Create and share posts.
- Like and comment on posts.
- Repost content.
- Share temporary stories with a 24-hour expiration.
- Connect with other users through a friend system.

### Real-time Communication
- Direct messaging powered by Socket.IO.
- Real-time communication infrastructure.

### Account & Security
- Session-based authentication using HTTP-only cookies.
- Rate limiting and temporary account lockouts.
- Password recovery using recovery codes.
- Password hashing with bcrypt.

### Media & Customization
- Image uploads powered by Cloudinary.
- Customizable visual experiences.
- Optional Y2K-inspired theme.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| JavaScript | Application development |
| Node.js | Runtime environment |
| Express 5 | Backend framework |
| MongoDB | Database |
| Mongoose | Database modeling |
| Socket.IO | Real-time communication |
| Cloudinary | Media storage |
| Multer | File uploads |
| bcrypt | Password hashing |

---

## Project Structure

```text
medi/
├── lib/             # Modular application logic
├── tools/           # Development utilities
├── *.js             # Server, models and application modules
├── package.json
├── package-lock.json
├── README.md
└── ...
```

---

## Getting Started

### Requirements
- Node.js 20 or newer
- MongoDB database
- Cloudinary account

### Installation

Clone the repository:

```bash
git clone https://github.com/M-ichsan/medi.git
cd medi
```

Install dependencies:

```bash
npm install
```

Configure your environment variables using the instructions in `UPGRADE.md`.

Start the application:

```bash
npm start
```

---

## Security

Medi includes several security-oriented mechanisms, including session protection, rate limiting, password hashing, and account lockout functionality.

**Important:** Never expose environment variables, database credentials, private keys, or user data in a public repository.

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
