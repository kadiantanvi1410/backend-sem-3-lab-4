# Secure Connect & Communication Platform (Lab 4)

A modular Node.js, Express, MongoDB, and Socket.IO backend implementing custom JWT authentication (Bearer + HTTP Cookie), `bcrypt` password hashing, Role-Based Access Control (RBAC), a protected Notes CRUD API, Node.js `EventEmitter` audit telemetry, and authenticated real-time room chat.

## Tech Stack (Strict Dependency Allowlist)

- `express` — HTTP routing and static dashboard serving
- `mongoose` — MongoDB schemas and persistence (`User`, `Note`)
- `bcrypt` — Password hashing (`saltRounds = 10`) and verification
- `jsonwebtoken` — Stateless JWT signing and verification
- `dotenv` — Environment configuration
- `socket.io` — Real-time bidirectional room chat and live audit event stream

## Project Structure

```text
.
├── config/
│   └── db.js               # MongoDB connection setup
├── events/
│   └── appEvents.js        # Centralized EventEmitter + 50-event audit buffer
├── middleware/
│   └── auth.js             # Cookie/Bearer JWT extraction, verify & requireRole RBAC
├── models/
│   ├── Note.js             # Note schema (title, content, owner, timestamps)
│   └── User.js             # User schema (username, email, password, role)
├── public/
│   └── index.html          # Dark-mode 4-panel interactive testing dashboard
├── routes/
│   ├── admin.js            # GET /api/admin/users (admin RBAC only)
│   ├── auth.js             # POST /api/auth/signup, login, logout, GET /me
│   ├── events.js           # GET /api/events (latest 50 EventEmitter records)
│   └── notes.js            # Protected CRUD for /api/notes
├── .env.example
├── package.json
├── README.md
└── server.js               # Express + Socket.IO entrypoint
```

## Setup & Installation

1. **Install dependencies:**

   ```bash
   npm install
   ```

   *(Or install directly from scratch: `npm install express jsonwebtoken bcrypt dotenv socket.io mongoose`)*

2. **Configure environment variables:**

   Copy `.env.example` to `.env` and update values if needed:

   ```bash
   cp .env.example .env
   ```

   `.env`:

   ```env
   PORT=5000
   MONGO_URI=mongodb://127.0.0.1:27017/secure_connect_lab4
   JWT_SECRET=replace_with_a_strong_random_secret_key
   ```

3. **Ensure MongoDB is running locally**, then start the server:

   ```bash
   npm start
   ```

   Expected startup output:

   ```text
   [db] MongoDB connected: ...
   [server] listening on http://localhost:5000
   ```

4. **Open the built-in testing dashboard:**

   Visit [http://localhost:5000](http://localhost:5000) in your browser.

## API & Verification Steps (`curl` / Postman)

### 1. Signup (`POST /api/auth/signup`)

```bash
curl -i -X POST http://localhost:5000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"victor","email":"victor@example.com","password":"123456"}'
```

Expected: `201 Created`
```json
{"message":"User registered","id":"<user_id>","username":"victor","email":"victor@example.com"}
```

### 2. Verify Protected Route Rejection (`GET /api/notes` without token)

```bash
curl -i http://localhost:5000/api/notes
```

Expected: `403 Forbidden`
```json
{"message":"No token provided"}
```

### 3. Login (`POST /api/auth/login`)

Saves HTTP cookie to `cookies.txt` and prints the JWT in JSON:

```bash
curl -i -c cookies.txt -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"victor@example.com","password":"123456"}'
```

### 4. Create & Fetch Notes (Cookie or Bearer Header)

Using the saved cookie (`Cookie: token=<jwt>`):

```bash
curl -i -b cookies.txt -X POST http://localhost:5000/api/notes \
  -H "Content-Type: application/json" \
  -d '{"title":"My First Note","content":"This is my first note of web dev -III"}'

curl -i -b cookies.txt http://localhost:5000/api/notes
```

Or using `Authorization: Bearer <token>`:

```bash
curl -i http://localhost:5000/api/notes \
  -H "Authorization: Bearer <YOUR_JWT_TOKEN>"
```

### 5. Update & Delete Note

```bash
curl -i -b cookies.txt -X PUT http://localhost:5000/api/notes/<NOTE_ID> \
  -H "Content-Type: application/json" \
  -d '{"title":"Updated Title","content":"Updated content"}'

curl -i -b cookies.txt -X DELETE http://localhost:5000/api/notes/<NOTE_ID>
```

### 6. Admin RBAC (`GET /api/admin/users`) & Audit Stream (`GET /api/events`)

- Standard `user` tokens calling `GET /api/admin/users` receive `403 Forbidden`.
- Registering a user with `"role": "admin"` grants access to `GET /api/admin/users` (all users without password hashes + latest 50 audit logs) and all notes on `GET /api/notes`.
- Any authenticated user can query `GET /api/events` to inspect the latest 50 `EventEmitter` events (`user:registered`, `user:login`, `note:created`, `note:deleted`, `security:unauthorized`).

### 7. Socket.IO Real-Time Chat

- Clients connect with JWT in `socket.handshake.auth.token`, `Cookie: token=...`, `Authorization: Bearer ...`, or `?token=...`.
- Unauthenticated handshakes are rejected (`No token provided` / `Invalid or expired token`) and trigger a `security:unauthorized` alert.
- Supported events: `joinRoom`, `sendMessage`, `typing`, `stopTyping`.
- Server emits: `roomJoined`, `roomUsers`, `roomsOverview`, `message`, `typing`, `stopTyping`, and `audit:event`.
