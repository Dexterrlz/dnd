"use strict";

const path   = require('path');
const fs     = require('fs');
const express = require('express');
const http   = require('http');
const { Server } = require('socket.io');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '10mb' }));

/* ── Costanti ──────────────────────────────────────────────── */
const MAX_PLAYERS   = 4;
const PLAYER_COLORS = ['#4fd1c5', '#e0a458', '#d4557e', '#8fbf5a'];
const FLOOR = 0, WALL = 1, DOOR_LOCKED = 2, DOOR_OPEN = 3;
const STEPS = [[0,-1],[0,1],[-1,0],[1,0]];

const DM_PASSWORD  = process.env.DM_PASSWORD || 'dungeon';
const DUNGEON_FILE = path.join(__dirname, 'dungeon.json');
const ASSETS_DIR   = path.join(__dirname, 'public', 'assets');

if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });

/* ── Griglia ──────────────────────────────────────────────── */
function createGrid(cols, rows) {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) =>
      (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) ? WALL : FLOOR));
}

/* ── Definizione dungeon di default ───────────────────────── */
const DEFAULT_DEF = [
  {
    name: "L'INGRESSO", cols: 12, rows: 8,
    spawn: { x: 1, y: 1 },
    npcs: [{
      id: 'guardiano', name: 'Il Guardiano delle Ombre', x: 6, y: 4,
      unlocks: 'd0',
      riddle: {
        question: "Non ho voce, eppure ti seguo. Non ho corpo, eppure mi vedi. Quando la luce cresce io mi allungo, quando la luce sparisce io scompaio. Cosa sono?",
        options: ["Il vento", "L'ombra", "L'eco", "Il fumo"],
        correct: 1
      }
    }],
    doors: [{ id: 'd0', x: 11, y: 4, locked: true, toRoom: 1, toX: 1, toY: 4 }],
    chest: null
  },
  {
    name: "LA BIBLIOTECA PERDUTA", cols: 12, rows: 8,
    spawn: { x: 1, y: 4 },
    npcs: [{
      id: 'bibliotecario', name: 'Lo Spirito del Bibliotecario', x: 6, y: 3,
      unlocks: 'd1',
      riddle: {
        question: "Ho città ma nessuna casa, ho montagne ma nessuna roccia, ho fiumi ma non una goccia d'acqua. Cosa sono?",
        options: ["Un sogno", "Un libro", "Una mappa", "Un'illusione"],
        correct: 2
      }
    }],
    doors: [{ id: 'd1', x: 11, y: 4, locked: true, toRoom: 2, toX: 1, toY: 4 }],
    chest: null
  },
  {
    name: "LA SALA DEL TESORO", cols: 12, rows: 8,
    spawn: { x: 1, y: 4 },
    npcs: [], doors: [],
    chest: { x: 9, y: 3 }
  }
];

/* ── Costruisce rooms da definizione ──────────────────────── */
function buildRooms(defs) {
  return defs.map(def => {
    const room = {
      name:  def.name,
      cols:  def.cols,
      rows:  def.rows,
      spawn: { ...def.spawn },
      npcs:  (def.npcs  || []).map(n => ({
        ...n, solved: false,
        riddle: { ...n.riddle, options: [...n.riddle.options] }
      })),
      doors: (def.doors || []).map(d => ({ ...d })),
      chest: def.chest ? { ...def.chest } : null,
      grid:  def.grid ? def.grid.map(r => [...r]) : createGrid(def.cols, def.rows)
    };
    room.doors.forEach(d => {
      if (d.y >= 0 && d.y < room.rows && d.x >= 0 && d.x < room.cols)
        room.grid[d.y][d.x] = d.locked ? DOOR_LOCKED : DOOR_OPEN;
    });
    return room;
  });
}

/* ── Carica dungeon da disco ──────────────────────────────── */
function loadDef() {
  try {
    if (fs.existsSync(DUNGEON_FILE))
      return JSON.parse(fs.readFileSync(DUNGEON_FILE, 'utf8'));
  } catch (e) { console.error('Errore lettura dungeon.json:', e.message); }
  return null;
}

const rooms = buildRooms(loadDef() || DEFAULT_DEF);

/* ── Stato giocatori ──────────────────────────────────────── */
const players = {};

function publicRoomsState() {
  return rooms.map(r => ({
    name: r.name, cols: r.cols, rows: r.rows, grid: r.grid,
    npcs: r.npcs.map(n => ({
      id: n.id, name: n.name, x: n.x, y: n.y, solved: n.solved,
      question: n.riddle.question, options: n.riddle.options
    })),
    doors: r.doors.map(d => ({ id: d.id, x: d.x, y: d.y, locked: d.locked })),
    chest: r.chest
  }));
}

function publicPlayers() { return Object.values(players); }

/* ── Socket.IO ────────────────────────────────────────────── */
io.on('connection', socket => {

  socket.on('join', rawName => {
    if (players[socket.id]) return;
    if (Object.keys(players).length >= MAX_PLAYERS) {
      socket.emit('joinRejected', 'La sessione è piena (4/4). Riprova più tardi.');
      return;
    }
    const usedColors = new Set(Object.values(players).map(p => p.color));
    const color = PLAYER_COLORS.find(c => !usedColors.has(c)) || PLAYER_COLORS[0];
    const name  = (rawName || '').toString().trim().slice(0, 16) || 'Avventuriero';
    players[socket.id] = {
      id: socket.id, name, color,
      roomIndex: 0, x: rooms[0].spawn.x, y: rooms[0].spawn.y, dir: 'down'
    };
    socket.emit('init', { you: socket.id, rooms: publicRoomsState(), players: publicPlayers() });
    socket.broadcast.emit('playerJoined', players[socket.id]);
  });

  socket.on('move', ({ dx, dy, dir }) => {
    const p = players[socket.id];
    if (!p || !STEPS.some(([a, b]) => a === dx && b === dy)) return;
    const room = rooms[p.roomIndex];
    const nx = p.x + dx, ny = p.y + dy;
    if (dir) p.dir = dir;
    if (nx < 0 || ny < 0 || nx >= room.cols || ny >= room.rows) return;
    if (room.npcs.some(n => n.x === nx && n.y === ny)) return;
    if (room.chest && room.chest.x === nx && room.chest.y === ny) return;
    const tile = room.grid[ny][nx];
    if (tile === WALL) return;
    if (tile === DOOR_LOCKED) { socket.emit('blocked', 'La porta è chiusa a chiave.'); return; }
    if (tile === DOOR_OPEN) {
      const door = room.doors.find(d => d.x === nx && d.y === ny);
      if (door && door.toRoom !== undefined && rooms[door.toRoom]) {
        p.roomIndex = door.toRoom; p.x = door.toX; p.y = door.toY;
        io.emit('state', { players: publicPlayers() });
        return;
      }
    }
    p.x = nx; p.y = ny;
    io.emit('state', { players: publicPlayers() });
  });

  socket.on('answerRiddle', ({ npcId, index }) => {
    const p = players[socket.id];
    if (!p) return;
    const room = rooms[p.roomIndex];
    const npc  = room.npcs.find(n => n.id === npcId);
    if (!npc || npc.solved) return;
    if (npc.riddle.correct === index) {
      npc.solved = true;
      const door = room.doors.find(d => d.id === npc.unlocks);
      if (door) { door.locked = false; room.grid[door.y][door.x] = DOOR_OPEN; }
      io.emit('riddleResult', { npcId, correct: true, solvedBy: p.name });
      io.emit('roomsUpdate', publicRoomsState());
    } else {
      socket.emit('riddleResult', { npcId, correct: false });
    }
  });

  socket.on('chestFound', () => {
    const p = players[socket.id];
    if (p) io.emit('chestFound', { name: p.name });
  });

  socket.on('disconnect', () => {
    if (players[socket.id]) {
      delete players[socket.id];
      socket.broadcast.emit('playerLeft', socket.id);
    }
  });
});

/* ── DM API ───────────────────────────────────────────────── */
function dmAuth(req, res, next) {
  if (req.headers['x-dm-token'] === DM_PASSWORD) return next();
  res.status(401).json({ error: 'Non autorizzato' });
}

app.post('/api/dm/login', (req, res) => {
  if ((req.body || {}).password === DM_PASSWORD)
    res.json({ ok: true, token: DM_PASSWORD });
  else
    res.status(401).json({ error: 'Password errata' });
});

app.post('/api/dm/reset', dmAuth, (req, res) => {
  const newRooms = buildRooms(loadDef() || DEFAULT_DEF);
  rooms.length = 0;
  newRooms.forEach(r => rooms.push(r));
  Object.values(players).forEach(p => {
    p.roomIndex = 0;
    p.x = rooms[0].spawn.x;
    p.y = rooms[0].spawn.y;
  });
  io.emit('roomsUpdate', publicRoomsState());
  if (Object.keys(players).length) io.emit('state', { players: publicPlayers() });
  res.json({ ok: true });
});

/* Asset upload (multer opzionale – npm install multer) */
let uploadFn = null;
try {
  const multer  = require('multer');
  const storage = multer.diskStorage({
    destination: ASSETS_DIR,
    filename: (req, file, cb) =>
      cb(null, file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_'))
  });
  uploadFn = multer({
    storage,
    fileFilter: (req, file, cb) =>
      cb(null, /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(file.originalname)),
    limits: { fileSize: 10 * 1024 * 1024 }
  }).single('file');
} catch (e) {
  console.warn('multer non installato – upload asset disabilitato. Esegui: npm install');
}

app.get('/api/assets', dmAuth, (req, res) => {
  try {
    const files = fs.readdirSync(ASSETS_DIR)
      .filter(f => /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(f));
    res.json(files);
  } catch (e) { res.json([]); }
});

app.post('/api/assets', dmAuth, (req, res) => {
  if (!uploadFn) return res.status(503).json({ error: 'Esegui: npm install per abilitare gli upload' });
  uploadFn(req, res, err => {
    if (err || !req.file)
      return res.status(400).json({ error: err ? err.message : 'Nessun file ricevuto' });
    res.json({ name: req.file.filename });
  });
});

app.delete('/api/assets/:name', dmAuth, (req, res) => {
  try { fs.unlinkSync(path.join(ASSETS_DIR, path.basename(req.params.name))); } catch (e) {}
  res.json({ ok: true });
});

/* Dungeon config */
app.get('/api/dungeon/full', dmAuth, (req, res) => {
  res.json(rooms.map(r => ({
    name:  r.name,
    cols:  r.cols,
    rows:  r.rows,
    grid:  r.grid.map(row => [...row]),
    spawn: { ...r.spawn },
    npcs:  r.npcs.map(n => ({ ...n, riddle: { ...n.riddle, options: [...n.riddle.options] } })),
    doors: r.doors.map(d => ({ ...d })),
    chest: r.chest ? { ...r.chest } : null
  })));
});

app.post('/api/dungeon', dmAuth, (req, res) => {
  try {
    if (!Array.isArray(req.body) || !req.body.length)
      return res.status(400).json({ error: 'Payload non valido' });

    const newRooms = buildRooms(req.body);
    rooms.length = 0;
    newRooms.forEach(r => rooms.push(r));

    fs.writeFileSync(DUNGEON_FILE, JSON.stringify(req.body, null, 2));

    Object.values(players).forEach(p => {
      p.roomIndex = 0;
      p.x = rooms[0].spawn.x;
      p.y = rooms[0].spawn.y;
    });
    io.emit('roomsUpdate', publicRoomsState());
    if (Object.keys(players).length) io.emit('state', { players: publicPlayers() });

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/dm', (req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'dm.html')));

/* ── Avvio ────────────────────────────────────────────────── */
const PORT = process.env.PORT || 3000;
server.listen(PORT, () =>
  console.log(`Dungeon in ascolto sulla porta ${PORT}  |  DM: http://localhost:${PORT}/dm`));
