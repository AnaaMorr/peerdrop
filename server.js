const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path    = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*' } });

// Serve static files from the "public" folder
app.use(express.static(path.join(__dirname, 'public')));

// Track rooms: roomCode -> [socketIds]
const rooms = {};

io.on('connection', (socket) => {
  console.log(`[+] Connected: ${socket.id}`);

  // ── JOIN ROOM ──────────────────────────────────────────────
  socket.on('join-room', (roomCode) => {
    if (typeof roomCode !== 'string' || !/^[A-Z0-9]{6}$/.test(roomCode)) {
      socket.emit('error-msg', 'Invalid room code format.');
      return;
    }

    const room = rooms[roomCode] || [];

    if (room.length >= 2) {
      socket.emit('room-full');
      return;
    }

    rooms[roomCode] = [...room, socket.id];
    socket.join(roomCode);
    socket.data.room = roomCode;

    if (room.length === 1) {
      // Second peer joined — tell the first peer to initiate
      const firstPeer = room[0];
      io.to(firstPeer).emit('peer-joined', { initiator: true });
      socket.emit('peer-joined', { initiator: false });
      console.log(`[R] Room ${roomCode} is now full`);
    } else {
      socket.emit('waiting');
      console.log(`[R] ${socket.id} waiting in room ${roomCode}`);
    }
  });

  // ── WEBRTC SIGNALING ───────────────────────────────────────
  socket.on('signal', ({ roomCode, data }) => {
    if (socket.data.room !== roomCode) return;
    socket.to(roomCode).emit('signal', data);
  });

  // ── RELAY CHAT ─────────────────────────────────────────────
  // Used as fallback before the WebRTC DataChannel is established.
  // Once WebRTC is up the frontend switches to DataChannel for P2P chat.
  socket.on('chat', ({ roomCode, message }) => {
    if (socket.data.room !== roomCode) return;
    if (typeof message !== 'string' || message.length > 2000) return;
    socket.to(roomCode).emit('chat', { from: 'peer', message });
  });

  // ── DISCONNECT ────────────────────────────────────────────
  socket.on('disconnect', () => {
    const roomCode = socket.data.room;
    if (roomCode && rooms[roomCode]) {
      rooms[roomCode] = rooms[roomCode].filter(id => id !== socket.id);
      if (rooms[roomCode].length === 0) delete rooms[roomCode];
      io.to(roomCode).emit('peer-disconnected');
      console.log(`[-] ${socket.id} left room ${roomCode}`);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🚀  PeerDrop signaling server running at http://localhost:${PORT}\n`);
});
