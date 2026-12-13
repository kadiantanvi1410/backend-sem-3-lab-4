require('dotenv').config();

const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');

const connectDB = require('./config/db');
const appEvents = require('./events/appEvents');
const { extractTokenFromHeaders, verifyToken } = require('./middleware/auth');

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const notesRoutes = require('./routes/notes');
const eventsRoutes = require('./routes/events');

if (!process.env.JWT_SECRET) {
  console.error('[server] Missing JWT_SECRET environment variable.');
  process.exit(1);
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Core middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/events', eventsRoutes);

// 404 handler for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ message: 'API route not found' });
});

// Centralized Express error handler
app.use((err, _req, res, _next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ message: 'Invalid JSON payload' });
  }
  console.error('[server] Unhandled error:', err);
  return res.status(500).json({ message: 'Internal server error' });
});

/**
 * Normalizes a chat room name, defaulting to 'general' when empty.
 * @param {unknown} roomInput
 * @returns {string}
 */
function normalizeRoomName(roomInput) {
  if (typeof roomInput !== 'string') return 'general';
  const trimmed = roomInput.trim();
  return trimmed || 'general';
}

/**
 * Builds active user presence metadata for a given Socket.IO room.
 * @param {string} roomName
 */
function getRoomPresence(roomName) {
  const socketIds = io.sockets.adapter.rooms.get(roomName);
  if (!socketIds) {
    return { room: roomName, count: 0, users: [] };
  }

  const users = [];
  for (const sid of socketIds) {
    const clientSocket = io.sockets.sockets.get(sid);
    if (clientSocket?.user) {
      users.push({
        socketId: sid,
        id: clientSocket.user.id,
        username: clientSocket.user.username,
        role: clientSocket.user.role,
      });
    }
  }

  return { room: roomName, count: users.length, users };
}

/**
 * Computes active socket counts across all non-private Socket.IO rooms.
 * Socket.IO creates a private room matching each socket.id; those are excluded.
 */
function getRoomCountsOverview() {
  const counts = {};
  for (const [roomName, memberIds] of io.sockets.adapter.rooms.entries()) {
    if (!io.sockets.sockets.has(roomName)) {
      counts[roomName] = memberIds.size;
    }
  }
  return counts;
}

function broadcastPresence(roomName) {
  if (roomName) {
    io.to(roomName).emit('roomUsers', getRoomPresence(roomName));
  }
  io.emit('roomsOverview', getRoomCountsOverview());
}

function joinSocketRoom(socket, targetRoom) {
  const previousRoom = socket.currentRoom;
  if (previousRoom && previousRoom !== targetRoom) {
    socket.to(previousRoom).emit('stopTyping', {
      username: socket.user.username,
      room: previousRoom,
    });
    socket.leave(previousRoom);
    broadcastPresence(previousRoom);
  }

  if (previousRoom !== targetRoom) {
    socket.join(targetRoom);
    socket.currentRoom = targetRoom;
    console.log(`${socket.id} joined room ${targetRoom}`);
  }

  socket.emit('roomJoined', {
    room: targetRoom,
    socketId: socket.id,
  });
  broadcastPresence(targetRoom);
}

// Verify JWT during Socket.IO handshake
io.use((socket, next) => {
  let token = null;

  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    token = authToken.trim().replace(/^Bearer\s+/i, '');
  } else {
    token = extractTokenFromHeaders(socket.handshake.headers);
    if (!token && typeof socket.handshake.query?.token === 'string') {
      token = socket.handshake.query.token.trim() || null;
    }
  }

  if (!token) {
    appEvents.emit('security:unauthorized', {
      path: '/socket.io',
      reason: 'No token provided in socket handshake',
    });
    return next(new Error('No token provided'));
  }

  try {
    socket.user = verifyToken(token);
    return next();
  } catch {
    appEvents.emit('security:unauthorized', {
      path: '/socket.io',
      reason: 'Invalid or expired socket token',
    });
    return next(new Error('Invalid or expired token'));
  }
});

// Socket.IO chat handlers
io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);

  const initialRoom = normalizeRoomName(
    socket.handshake.auth?.room || socket.handshake.query?.room
  );
  joinSocketRoom(socket, initialRoom);

  socket.on('joinRoom', (payload) => {
    const roomInput = typeof payload === 'string' ? payload : payload?.room;
    const targetRoom = normalizeRoomName(roomInput);
    joinSocketRoom(socket, targetRoom);
  });

  socket.on('sendMessage', (payload) => {
    const isObject = typeof payload === 'object' && payload !== null;
    const rawMessage = isObject ? payload.message ?? payload.text : payload;
    if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
      return;
    }

    const messageText = rawMessage.trim();
    const targetRoom = isObject && payload.room
      ? normalizeRoomName(payload.room)
      : socket.currentRoom || 'general';

    if (socket.currentRoom !== targetRoom) {
      joinSocketRoom(socket, targetRoom);
    }

    socket.to(targetRoom).emit('stopTyping', {
      username: socket.user.username,
      room: targetRoom,
    });

    const chatMessage = {
      username: socket.user.username,
      message: messageText,
      room: targetRoom,
      timestamp: new Date().toISOString(),
    };

    io.to(targetRoom).emit('message', chatMessage);
    console.log(`[${targetRoom}] ${socket.user.username}: ${messageText}`);
  });

  socket.on('typing', (payload) => {
    const targetRoom =
      typeof payload === 'object' && payload !== null && payload.room
        ? normalizeRoomName(payload.room)
        : socket.currentRoom || 'general';

    socket.to(targetRoom).emit('typing', {
      username: socket.user.username,
      room: targetRoom,
    });
  });

  socket.on('stopTyping', (payload) => {
    const targetRoom =
      typeof payload === 'object' && payload !== null && payload.room
        ? normalizeRoomName(payload.room)
        : socket.currentRoom || 'general';

    socket.to(targetRoom).emit('stopTyping', {
      username: socket.user.username,
      room: targetRoom,
    });
  });

  socket.on('disconnecting', () => {
    if (socket.currentRoom) {
      socket.to(socket.currentRoom).emit('stopTyping', {
        username: socket.user.username,
        room: socket.currentRoom,
      });
    }
  });

  socket.on('disconnect', () => {
    const lastRoom = socket.currentRoom;
    console.log(`User disconnected: ${socket.id}`);
    if (lastRoom) {
      broadcastPresence(lastRoom);
    } else {
      io.emit('roomsOverview', getRoomCountsOverview());
    }
  });
});

// Stream EventEmitter logs to authenticated Socket.IO dashboard clients
appEvents.on('event:recorded', (entry) => {
  io.emit('audit:event', entry);
});

async function startServer() {
  await connectDB();
  const PORT = Number(process.env.PORT) || 5000;

  let announced = false;
  function logReady() {
    if (announced) return;
    announced = true;
    console.log(`[server] listening on http://localhost:${PORT}`);
  }

  function onPrimaryListening() {
    server.removeListener('error', handleStartupError);
    logReady();
  }

  function handleStartupError(err) {
    server.removeListener('listening', onPrimaryListening);
    if (err.code !== 'EADDRINUSE') {
      console.error('[server] Failed to start:', err);
      process.exit(1);
    }

    // Fallback for macOS when AirPlay Receiver binds wildcard *:5000:
    // binding explicit loopback addresses (127.0.0.1 and ::1) takes precedence for localhost.
    const ipv6Server = http.createServer(app);
    io.attach(ipv6Server);

    server.once('error', (loopbackErr) => {
      console.error(`[server] Port ${PORT} is already in use: ${loopbackErr.message}`);
      process.exit(1);
    });

    server.listen(PORT, '127.0.0.1', () => {
      ipv6Server.once('error', (v6Err) => {
        console.warn(`[server] IPv6 loopback bind skipped: ${v6Err.message}`);
        logReady();
      });
      ipv6Server.listen(PORT, '::1', logReady);
    });
  }

  server.once('listening', onPrimaryListening);
  server.once('error', handleStartupError);
  server.listen(PORT);
}

startServer();
