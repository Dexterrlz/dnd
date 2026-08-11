"use strict";
/* =========================================================
   IL DUNGEON DEGLI ENIGMI - server multiplayer
   Node.js + Express + Socket.IO
   Fino a 4 giocatori condividono la stessa istanza di dungeon.
   Questo file e' l'unica fonte di verita' (autoritativa):
   posizioni, porte sbloccate, enigmi risolti vivono qui.
   Il client (public/index.html) e' "dumb": disegna quello
   che il server gli dice e invia solo intenzioni di movimento
   o risposte agli enigmi.
   ========================================================= */

const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const MAX_PLAYERS = 4;
const PLAYER_COLORS = ['#4fd1c5', '#e0a458', '#d4557e', '#8fbf5a'];

const COLS = 12, ROWS = 8;
const FLOOR = 0, WALL = 1, DOOR_LOCKED = 2, DOOR_OPEN = 3;

function createGrid(cols, rows) {
  const g = [];
  for (let y = 0; y < rows; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) {
      const border = (x === 0 || y === 0 || x === cols - 1 || y === rows - 1);
      row.push(border ? WALL : FLOOR);
    }
    g.push(row);
  }
  return g;
}

/* =========================================================
   DEFINIZIONE DEL DUNGEON (stessa struttura della versione
   single player: aggiungere una stanza = copiare un blocco)
   ========================================================= */
const rooms = [
  {
    name: "L'INGRESSO",
    cols: COLS, rows: ROWS,
    grid: createGrid(COLS, ROWS),
    spawn: { x: 1, y: 1 },
    npcs: [
      {
        id: 'guardiano',
        name: 'Il Guardiano delle Ombre',
        x: 6, y: 4,
        solved: false,
        unlocks: 'd0',
        riddle: {
          question: "Non ho voce, eppure ti seguo. Non ho corpo, eppure mi vedi. Quando la luce cresce io mi allungo, quando la luce sparisce io scompaio. Cosa sono?",
          options: ["Il vento", "L'ombra", "L'eco", "Il fumo"],
          correct: 1
        }
      }
    ],
    doors: [{ id: 'd0', x: 11, y: 4, locked: true, toRoom: 1, toX: 1, toY: 4 }],
    chest: null
  },
  {
    name: "LA BIBLIOTECA PERDUTA",
    cols: COLS, rows: ROWS,
    grid: createGrid(COLS, ROWS),
    spawn: { x: 1, y: 4 },
    npcs: [
      {
        id: 'bibliotecario',
        name: 'Lo Spirito del Bibliotecario',
        x: 6, y: 3,
        solved: false,
        unlocks: 'd1',
        riddle: {
          question: "Ho citta' ma nessuna casa, ho montagne ma nessuna roccia, ho fiumi ma non una goccia d'acqua. Cosa sono?",
          options: ["Un sogno", "Un libro", "Una mappa", "Un'illusione"],
          correct: 2
        }
      }
    ],
    doors: [{ id: 'd1', x: 11, y: 4, locked: true, toRoom: 2, toX: 1, toY: 4 }],
    chest: null
  },
  {
    name: "LA SALA DEL TESORO",
    cols: COLS, rows: ROWS,
    grid: createGrid(COLS, ROWS),
    spawn: { x: 1, y: 4 },
    npcs: [],
    doors: [],
    chest: { x: 9, y: 3 }
  }
];

rooms.forEach(room => {
  room.doors.forEach(d => { room.grid[d.y][d.x] = d.locked ? DOOR_LOCKED : DOOR_OPEN; });
});

const STEPS = [[0, -1], [0, 1], [-1, 0], [1, 0]];

/* =========================================================
   STATO DEI GIOCATORI (in memoria: si azzera a ogni riavvio
   del server, va benissimo per una sessione di gioco)
   ========================================================= */
const players = {}; // socket.id -> player

function publicRoomsState() {
  // il campo riddle.correct NON viene mai mandato al client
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

function publicPlayers() {
  return Object.values(players);
}

io.on('connection', (socket) => {

  socket.on('join', (rawName) => {
    if (players[socket.id]) return; // gia' entrato
    if (Object.keys(players).length >= MAX_PLAYERS) {
      socket.emit('joinRejected', 'La sessione e\' piena (4/4 giocatori). Riprova piu\' tardi.');
      return;
    }
    const usedColors = new Set(Object.values(players).map(p => p.color));
    const color = PLAYER_COLORS.find(c => !usedColors.has(c)) || PLAYER_COLORS[0];
    const name = (rawName || '').toString().trim().slice(0, 16) || 'Avventuriero';
    const spawn = rooms[0].spawn;

    players[socket.id] = {
      id: socket.id, name, color,
      roomIndex: 0, x: spawn.x, y: spawn.y, dir: 'down'
    };

    socket.emit('init', {
      you: socket.id,
      rooms: publicRoomsState(),
      players: publicPlayers()
    });
    socket.broadcast.emit('playerJoined', players[socket.id]);
  });

  socket.on('move', ({ dx, dy, dir }) => {
    const p = players[socket.id];
    if (!p) return;
    if (!STEPS.some(([a, b]) => a === dx && b === dy)) return; // input non valido, ignorato

    const room = rooms[p.roomIndex];
    const nx = p.x + dx, ny = p.y + dy;
    if (dir) p.dir = dir;
    if (nx < 0 || ny < 0 || nx >= room.cols || ny >= room.rows) return;

    // il server ricontrolla SEMPRE la collisione, anche se il client
    // gia' filtra localmente muri/porte chiuse per reattivita'
    const npcHere = room.npcs.some(n => n.x === nx && n.y === ny);
    if (npcHere) return; // non ci si muove sopra un npc
    if (room.chest && room.chest.x === nx && room.chest.y === ny) return;

    const tile = room.grid[ny][nx];
    if (tile === WALL) return;
    if (tile === DOOR_LOCKED) { socket.emit('blocked', 'La porta e\' chiusa a chiave.'); return; }

    if (tile === DOOR_OPEN) {
      const door = room.doors.find(d => d.x === nx && d.y === ny);
      if (door && door.toRoom !== undefined) {
        p.roomIndex = door.toRoom;
        p.x = door.toX;
        p.y = door.toY;
        io.emit('state', { players: publicPlayers() });
        return;
      }
    }

    p.x = nx;
    p.y = ny;
    io.emit('state', { players: publicPlayers() });
  });

  socket.on('answerRiddle', ({ npcId, index }) => {
    const p = players[socket.id];
    if (!p) return;
    const room = rooms[p.roomIndex];
    const npc = room.npcs.find(n => n.id === npcId);
    if (!npc || npc.solved) return;

    if (npc.riddle.correct === index) {
      npc.solved = true;
      const door = room.doors.find(d => d.id === npc.unlocks);
      if (door) {
        door.locked = false;
        room.grid[door.y][door.x] = DOOR_OPEN;
      }
      io.emit('riddleResult', { npcId, correct: true, solvedBy: p.name });
      io.emit('roomsUpdate', publicRoomsState());
    } else {
      socket.emit('riddleResult', { npcId, correct: false });
    }
  });

  socket.on('chestFound', () => {
    const p = players[socket.id];
    if (!p) return;
    io.emit('chestFound', { name: p.name });
  });

  socket.on('disconnect', () => {
    if (players[socket.id]) {
      delete players[socket.id];
      socket.broadcast.emit('playerLeft', socket.id);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Dungeon multiplayer in ascolto sulla porta ' + PORT);
});
