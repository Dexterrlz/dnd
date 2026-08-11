"use strict";

const path    = require('path');
const fs      = require('fs');
const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);

app.use(express.json({ limit: '100mb' }));

/* ── Costanti ──────────────────────────────────────────────── */
const MAX_PLAYERS   = 8;
const PLAYER_COLORS = ['#4fd1c5', '#e0a458', '#d4557e', '#8fbf5a', '#7a9fd4', '#c99df0', '#e0e058', '#d48a58'];

// Tipi di tile
const FLOOR = 0, WALL = 1, DOOR_LOCKED = 2, DOOR_OPEN = 3,
      WATER = 4, RAMP = 5, STAIRS = 6;

const STEPS = [[0,-1],[0,1],[-1,0],[1,0]];

const DM_PASSWORD  = process.env.DM_PASSWORD || 'dungeon';

/* ── Persistenza ──────────────────────────────────────────────
   Se DATA_DIR e' impostata (es. disco persistente su Render),
   dungeon.json e gli asset vivono li' e sopravvivono ai deploy.
   Senza DATA_DIR tutto resta nel repo come prima (sviluppo locale). */
const DATA_DIR     = process.env.DATA_DIR || null;
const REPO_DUNGEON = path.join(__dirname, 'dungeon.json');
const REPO_ASSETS  = path.join(__dirname, 'public', 'assets');
const DUNGEON_FILE = DATA_DIR ? path.join(DATA_DIR, 'dungeon.json') : REPO_DUNGEON;
const ASSETS_DIR   = DATA_DIR ? path.join(DATA_DIR, 'assets')       : REPO_ASSETS;

if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });

/* Primo avvio con DATA_DIR vuota: migra i dati presenti nel repo */
if (DATA_DIR) {
  if (!fs.existsSync(DUNGEON_FILE) && fs.existsSync(REPO_DUNGEON)) {
    fs.copyFileSync(REPO_DUNGEON, DUNGEON_FILE);
    console.log('Migrato dungeon.json dal repo a', DUNGEON_FILE);
  }
  if (fs.existsSync(REPO_ASSETS)) {
    fs.readdirSync(REPO_ASSETS).forEach(f => {
      const dest = path.join(ASSETS_DIR, f);
      if (!fs.existsSync(dest)) fs.copyFileSync(path.join(REPO_ASSETS, f), dest);
    });
  }
}

/* /assets viene servito dalla directory persistente (registrato
   prima dello static generico cosi' ha la precedenza) */
app.use('/assets', express.static(ASSETS_DIR));
app.use(express.static(path.join(__dirname, 'public')));

/* ── Griglia ──────────────────────────────────────────────── */
function createGrid(cols, rows) {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) =>
      (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) ? WALL : FLOOR));
}

/* ── Dungeon di default ───────────────────────────────────── */
const DEFAULT_ROOMS = [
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
    chest: null, lights: [], objects: [], stairs: []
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
    chest: null, lights: [], objects: [], stairs: []
  },
  {
    name: "LA SALA DEL TESORO", cols: 12, rows: 8,
    spawn: { x: 1, y: 4 },
    npcs: [], doors: [],
    chest: { x: 9, y: 3 }, lights: [], objects: [], stairs: []
  }
];

function defaultConfig() {
  return {
    version: 2,
    activeDungeon: 'dg_default',
    dungeons: [{ id: 'dg_default', name: 'Dungeon degli Enigmi', rooms: DEFAULT_ROOMS }],
    characters: []
  };
}

/* ── Normalizzazione config (migra il vecchio formato array) ─ */
function normalizeConfig(raw) {
  if (!raw) return defaultConfig();
  if (Array.isArray(raw)) {
    return {
      version: 2,
      activeDungeon: 'dg_default',
      dungeons: [{ id: 'dg_default', name: 'Dungeon degli Enigmi', rooms: raw }],
      characters: []
    };
  }
  const cfg = {
    version: 2,
    activeDungeon: raw.activeDungeon,
    dungeons: Array.isArray(raw.dungeons) ? raw.dungeons : [],
    characters: Array.isArray(raw.characters) ? raw.characters : []
  };
  if (!cfg.dungeons.length)
    cfg.dungeons = [{ id: 'dg_default', name: 'Dungeon', rooms: DEFAULT_ROOMS }];
  cfg.dungeons.forEach((d, i) => {
    if (!d.id)   d.id = 'dg_' + i;
    if (!d.name) d.name = 'Dungeon ' + (i + 1);
    if (!Array.isArray(d.rooms) || !d.rooms.length)
      d.rooms = [{ name: 'STANZA 1', cols: 12, rows: 8, spawn: { x: 1, y: 1 },
                   npcs: [], doors: [], chest: null, lights: [], objects: [], stairs: [] }];
  });
  if (!cfg.dungeons.some(d => d.id === cfg.activeDungeon))
    cfg.activeDungeon = cfg.dungeons[0].id;
  return cfg;
}

/* ── Costruisce stanze runtime dalla definizione ──────────── */
function buildRooms(defs) {
  return defs.map(def => {
    const room = {
      name:  def.name,
      cols:  def.cols,
      rows:  def.rows,
      spawn: { ...(def.spawn || { x: 1, y: 1 }) },
      npcs:  (def.npcs || []).map(n => ({
        ...n, solved: false,
        riddle: { ...n.riddle, options: [...(n.riddle?.options || [])] }
      })),
      doors:   (def.doors   || []).map(d => ({ ...d })),
      lights:  (def.lights  || []).map(l => ({ ...l })),
      objects: (def.objects || []).map(o => ({ ...o })),
      stairs:  (def.stairs  || []).map(s => ({ ...s })),
      chest: def.chest ? { ...def.chest } : null,
      grid:  def.grid ? def.grid.map(r => [...r]) : createGrid(def.cols, def.rows)
    };
    const inBounds = (x, y) => x >= 0 && y >= 0 && x < room.cols && y < room.rows;
    room.doors.forEach(d => { if (inBounds(d.x, d.y)) room.grid[d.y][d.x] = d.locked ? DOOR_LOCKED : DOOR_OPEN; });
    room.stairs.forEach(s => { if (inBounds(s.x, s.y)) room.grid[s.y][s.x] = STAIRS; });
    return room;
  });
}

/* ── Caricamento config ───────────────────────────────────── */
function loadConfigFromDisk() {
  try {
    if (fs.existsSync(DUNGEON_FILE))
      return normalizeConfig(JSON.parse(fs.readFileSync(DUNGEON_FILE, 'utf8')));
  } catch (e) { console.error('Errore lettura dungeon.json:', e.message); }
  return defaultConfig();
}

let config = loadConfigFromDisk();

function activeDungeon() {
  return config.dungeons.find(d => d.id === config.activeDungeon) || config.dungeons[0];
}

let rooms = buildRooms(activeDungeon().rooms);

/* ── Stato giocatori ──────────────────────────────────────── */
const players = {};

function publicRoomsState() {
  return rooms.map(r => ({
    name: r.name, cols: r.cols, rows: r.rows, grid: r.grid,
    npcs: r.npcs.map(n => ({
      id: n.id, name: n.name, x: n.x, y: n.y, solved: n.solved, asset: n.asset || null,
      question: n.riddle.question, options: n.riddle.options
    })),
    doors:   r.doors.map(d => ({ id: d.id, x: d.x, y: d.y, locked: d.locked })),
    lights:  r.lights.map(l => ({ x: l.x, y: l.y, radius: l.radius })),
    objects: r.objects.map(o => ({
      id: o.id, name: o.name, x: o.x, y: o.y,
      asset: o.asset || null, image: o.image || null,
      blocking: o.blocking !== false
    })),
    stairs: r.stairs.map(s => ({ id: s.id, x: s.x, y: s.y, label: s.label || '' })),
    chest: r.chest
  }));
}

function publicPlayers() { return Object.values(players); }

function respawnAllPlayers() {
  Object.values(players).forEach(p => {
    p.roomIndex = 0;
    p.x = rooms[0].spawn.x;
    p.y = rooms[0].spawn.y;
  });
}

function broadcastWorld() {
  io.emit('roomsUpdate', publicRoomsState());
  if (Object.keys(players).length) io.emit('state', { players: publicPlayers() });
}

/* ── Socket.IO ────────────────────────────────────────────── */
io.on('connection', socket => {

  socket.on('join', rawName => {
    if (players[socket.id]) return;
    if (Object.keys(players).length >= MAX_PLAYERS) {
      socket.emit('joinRejected', 'La sessione è piena. Riprova più tardi.');
      return;
    }
    const name = (rawName || '').toString().trim().slice(0, 24) || 'Avventuriero';

    // Se il DM ha configurato dei personaggi, l'accesso è consentito
    // solo con un nome corrispondente (case-insensitive)
    let character = null;
    const chars = config.characters || [];
    if (chars.length) {
      character = chars.find(c => (c.name || '').toLowerCase() === name.toLowerCase());
      if (!character) {
        socket.emit('joinRejected', 'Nessun personaggio con questo nome. Chiedi al Dungeon Master di aggiungerti.');
        return;
      }
      const alreadyIn = Object.values(players).some(p => p.name.toLowerCase() === character.name.toLowerCase());
      if (alreadyIn) {
        socket.emit('joinRejected', 'Questo personaggio è già in gioco.');
        return;
      }
    }

    const usedColors = new Set(Object.values(players).map(p => p.color));
    const color = (character && character.color) ||
                  PLAYER_COLORS.find(c => !usedColors.has(c)) || PLAYER_COLORS[0];

    players[socket.id] = {
      id: socket.id,
      name: character ? character.name : name,
      color,
      asset: (character && character.asset) || null,
      roomIndex: 0, x: rooms[0].spawn.x, y: rooms[0].spawn.y, dir: 'down'
    };

    socket.emit('init', {
      you: socket.id,
      character: character ? {
        name: character.name,
        asset: character.asset || null,
        image: character.image || null,
        notes: character.notes || '',
        darkvision: !!character.darkvision
      } : null,
      rooms: publicRoomsState(),
      players: publicPlayers()
    });
    socket.broadcast.emit('playerJoined', players[socket.id]);
  });

  socket.on('move', ({ dx, dy, dir }) => {
    const p = players[socket.id];
    if (!p || !STEPS.some(([a, b]) => a === dx && b === dy)) return;
    const room = rooms[p.roomIndex];
    if (!room) return;
    const nx = p.x + dx, ny = p.y + dy;
    if (dir) p.dir = dir;
    if (nx < 0 || ny < 0 || nx >= room.cols || ny >= room.rows) return;
    if (room.npcs.some(n => n.x === nx && n.y === ny)) return;
    if (room.chest && room.chest.x === nx && room.chest.y === ny) return;
    if (room.objects.some(o => o.x === nx && o.y === ny && o.blocking !== false)) return;

    const tile = room.grid[ny][nx];
    if (tile === WALL) return;
    if (tile === WATER) { socket.emit('blocked', "L'acqua è troppo profonda per attraversarla."); return; }
    if (tile === DOOR_LOCKED) { socket.emit('blocked', 'La porta è chiusa a chiave.'); return; }

    if (tile === DOOR_OPEN) {
      const door = room.doors.find(d => d.x === nx && d.y === ny);
      if (door && door.toRoom !== undefined && rooms[door.toRoom]) {
        p.roomIndex = door.toRoom; p.x = door.toX; p.y = door.toY;
        io.emit('state', { players: publicPlayers() });
        return;
      }
    }

    if (tile === STAIRS) {
      const st = room.stairs.find(s => s.x === nx && s.y === ny);
      if (st && st.toRoom !== undefined && rooms[st.toRoom]) {
        p.roomIndex = st.toRoom; p.x = st.toX; p.y = st.toY;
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
      // la porta sbloccata può stare in qualsiasi stanza
      rooms.forEach(r => {
        const door = r.doors.find(d => d.id === npc.unlocks);
        if (door) { door.locked = false; r.grid[door.y][door.x] = DOOR_OPEN; }
      });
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
  rooms = buildRooms(activeDungeon().rooms);
  respawnAllPlayers();
  broadcastWorld();
  res.json({ ok: true });
});

/* Config completa (include risposte corrette: solo per il DM) */
app.get('/api/dungeon/full', dmAuth, (req, res) => {
  res.json(config);
});

app.post('/api/dungeon', dmAuth, (req, res) => {
  try {
    const body = req.body;
    if (!body || !Array.isArray(body.dungeons) || !body.dungeons.length)
      return res.status(400).json({ error: 'Payload non valido' });

    config = normalizeConfig(body);
    fs.writeFileSync(DUNGEON_FILE, JSON.stringify(config, null, 2));

    rooms = buildRooms(activeDungeon().rooms);
    respawnAllPlayers();
    broadcastWorld();
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

/* ── Export / Import (backup completo: config + asset) ────── */
const ASSET_RE = /\.(png|jpg|jpeg|gif|svg|webp)$/i;

app.get('/api/export', dmAuth, (req, res) => {
  const assets = [];
  try {
    fs.readdirSync(ASSETS_DIR).filter(f => ASSET_RE.test(f)).forEach(f => {
      assets.push({ name: f, data: fs.readFileSync(path.join(ASSETS_DIR, f)).toString('base64') });
    });
  } catch (e) { console.error('Export asset:', e.message); }
  res.setHeader('Content-Disposition', 'attachment; filename="dungeon-export.json"');
  res.json({
    format: 'dungeon-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    config,
    assets
  });
});

app.post('/api/import', dmAuth, (req, res) => {
  try {
    const body = req.body;
    if (!body || body.format !== 'dungeon-export' || !body.config)
      return res.status(400).json({ error: 'File di export non valido' });

    config = normalizeConfig(body.config);
    fs.writeFileSync(DUNGEON_FILE, JSON.stringify(config, null, 2));

    let imported = 0;
    (body.assets || []).forEach(a => {
      if (!a || typeof a.name !== 'string' || typeof a.data !== 'string') return;
      const name = path.basename(a.name).replace(/[^a-zA-Z0-9.\-_]/g, '_');
      if (!ASSET_RE.test(name)) return;
      fs.writeFileSync(path.join(ASSETS_DIR, name), Buffer.from(a.data, 'base64'));
      imported++;
    });

    rooms = buildRooms(activeDungeon().rooms);
    respawnAllPlayers();
    broadcastWorld();
    res.json({ ok: true, assets: imported });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

/* Asset upload */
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
    limits: { fileSize: 15 * 1024 * 1024 }
  }).single('file');
} catch (e) {
  console.warn('multer non installato – upload asset disabilitato. Esegui: npm install');
}

app.get('/api/assets', dmAuth, (req, res) => {
  try {
    res.json(fs.readdirSync(ASSETS_DIR).filter(f => /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(f)));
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

app.get('/dm', (req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'dm.html')));

/* ── Avvio ────────────────────────────────────────────────── */
const PORT = process.env.PORT || 3000;
server.listen(PORT, () =>
  console.log(`Dungeon in ascolto sulla porta ${PORT}  |  DM: http://localhost:${PORT}/dm`));
