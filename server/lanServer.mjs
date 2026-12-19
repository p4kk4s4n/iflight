import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT || 3000);
const MAX_PARTY_SIZE = 4;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function discoverLanCandidates() {
  const ifaces = os.networkInterfaces();
  const virtualRe = /(virtual|vmware|vbox|wsl|hyper-v|vethernet|docker|tailscale|zerotier|hamachi)/i;
  const candidates = [];

  for (const [name, list] of Object.entries(ifaces)) {
    if (!list || virtualRe.test(name)) continue;
    for (const addr of list) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push({ name, ip: addr.address, url: `http://${addr.address}:${PORT}` });
      }
    }
  }
  const primary = candidates[0] ?? { ip: '127.0.0.1', url: `http://127.0.0.1:${PORT}` };
  return {
    ip: primary.ip,
    port: PORT,
    url: primary.url,
    candidates: candidates.map((c) => c.url),
  };
}

function generateRoomCode(existing) {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    if (code !== 'MAIN' && !existing.has(code)) return code;
  }
  return 'WNG2';
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// Dynamic per-request LAN discovery
app.get('/api/lan-info', (_req, res) => {
  res.json(discoverLanCandidates());
});

// Serve built PWA static bundle
app.use(express.static(DIST_DIR));
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

const rooms = new Map(); // code -> { members: Map<socketId, { id, callsign }>, cleanupTimer }

function broadcastRoster(code) {
  const room = rooms.get(code);
  if (!room) return;
  io.to(`room:${code}`).emit('room:roster', {
    roomCode: code,
    members: Array.from(room.members.values()),
  });
}

function leaveCurrentRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  socket.leave(`room:${code}`);
  socket.data.roomCode = null;
  const room = rooms.get(code);
  if (!room) return;
  room.members.delete(socket.id);
  broadcastRoster(code);
  if (room.members.size === 0 && !room.cleanupTimer) {
    room.cleanupTimer = setTimeout(() => {
      const r = rooms.get(code);
      if (r && r.members.size === 0) rooms.delete(code);
    }, 60000);
  }
}

io.on('connection', (socket) => {
  socket.on('room:host', (payload, cb) => {
    leaveCurrentRoom(socket);
    const code = generateRoomCode(rooms);
    const callsign = String(payload?.callsign || 'HOST-1').toUpperCase().slice(0, 14);
    const members = new Map();
    members.set(socket.id, { id: socket.id, callsign });
    rooms.set(code, { members, cleanupTimer: null });
    socket.join(`room:${code}`);
    socket.data.roomCode = code;
    broadcastRoster(code);
    if (typeof cb === 'function') cb({ ok: true, roomCode: code });
  });

  socket.on('room:join', (payload, cb) => {
    const code = String(payload?.roomCode || '').trim().toUpperCase();
    const callsign = String(payload?.callsign || 'PILOT').toUpperCase().slice(0, 14);
    const room = rooms.get(code);
    if (!room) {
      const err = `Room "${code}" not found`;
      socket.emit('room:error', { message: err });
      if (typeof cb === 'function') cb({ ok: false, error: err });
      return;
    }
    if (room.members.size >= MAX_PARTY_SIZE) {
      const err = `Room is full (${MAX_PARTY_SIZE}/${MAX_PARTY_SIZE})`;
      socket.emit('room:error', { message: err });
      if (typeof cb === 'function') cb({ ok: false, error: err });
      return;
    }
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    leaveCurrentRoom(socket);
    room.members.set(socket.id, { id: socket.id, callsign });
    socket.join(`room:${code}`);
    socket.data.roomCode = code;
    broadcastRoster(code);
    if (typeof cb === 'function') cb({ ok: true, roomCode: code });
  });

  socket.on('peer:state', (msg) => {
    const code = socket.data.roomCode;
    if (code) socket.to(`room:${code}`).emit('peer:state', msg);
  });

  socket.on('combat:event', (msg) => {
    const code = socket.data.roomCode;
    if (code) socket.to(`room:${code}`).emit('combat:event', msg);
  });

  socket.on('room:meta', (msg) => {
    const code = socket.data.roomCode;
    if (code) socket.to(`room:${code}`).emit('room:meta', msg);
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const info = discoverLanCandidates();
  console.log(`\n  AetherWing Offline Wi-Fi LAN Host listening on:`);
  for (const u of info.candidates.length ? info.candidates : [info.url]) {
    console.log(`    -> ${u}`);
  }
  console.log(`\n  Windows Firewall: allow TCP port ${PORT} on Private Networks.\n`);
});
