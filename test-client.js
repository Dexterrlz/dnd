const { io } = require('socket.io-client');

const URL = 'http://localhost:4001';
let pass = 0, fail = 0;
function check(label, cond){
  if(cond){ pass++; console.log('OK   -', label); }
  else { fail++; console.log('FAIL -', label); }
}

const a = io(URL, { transports: ['websocket'] });
const b = io(URL, { transports: ['websocket'] });

let aInit = null, bInit = null;
let aSawPlayerJoined = false;
let aSawStateAfterMove = false;
let bSawRiddleUnlock = false;

a.on('connect', () => { a.emit('join', 'Aedir'); });
b.on('connect', () => { setTimeout(() => b.emit('join', 'Mara'), 150); });

a.on('init', (data) => {
  aInit = data;
  check('A riceve init con 3 stanze', data.rooms.length === 3);
  check('A riceve init con se stesso come player', data.players.some(p => p.id === data.you));
  check('la risposta corretta NON e\' esposta al client', JSON.stringify(data.rooms).indexOf('"correct"') === -1);
});

a.on('playerJoined', (p) => {
  aSawPlayerJoined = true;
  check('A viene notificato quando B entra', p.name === 'Mara');
});

b.on('init', (data) => {
  bInit = data;
  check('B riceve init e vede gia\' A tra i players', data.players.some(p => p.name === 'Aedir'));
  check('entrambi spawnano nella stanza 0 (Ingresso)', data.players.every(p => p.roomIndex === 0));

  // B prova a muoversi verso il muro nord (spawn a 1,1 -> su e' fuori dai bordi validi)
  b.emit('move', { dx: 0, dy: -1, dir: 'up' });

  setTimeout(() => {
    // B risponde all'enigma del guardiano (stanza 0): prima sbagliato, poi corretto (index 1 = "L'ombra")
    b.emit('answerRiddle', { npcId: 'guardiano', index: 0 }); // risposta sbagliata apposta
    setTimeout(() => {
      b.emit('answerRiddle', { npcId: 'guardiano', index: 1 }); // risposta corretta
    }, 150);
  }, 150);
});

a.on('state', (data) => {
  aSawStateAfterMove = true;
});

let sawWrongAnswer = false;
b.on('riddleResult', (r) => {
  if(r.npcId === 'guardiano' && r.correct === false) sawWrongAnswer = true;
  if(r.npcId === 'guardiano' && r.correct === true) bSawRiddleUnlock = true;
});

a.on('roomsUpdate', (rooms) => {
  const room0 = rooms[0];
  const door = room0.doors[0];
  check('la porta d0 risulta sbloccata dopo la risposta corretta', door.locked === false);
  check('il tile della porta e\' aggiornato a DOOR_OPEN (3)', room0.grid[door.y][door.x] === 3);

  finish();
});

let finished = false;
function finish(){
  if(finished) return;
  finished = true;
  setTimeout(() => {
    check('A ha ricevuto almeno un evento playerJoined', aSawPlayerJoined);
    check('B ha ricevuto un riddleResult con correct:false per la risposta sbagliata', sawWrongAnswer);
    check('B ha ricevuto un riddleResult con correct:true per la risposta giusta', bSawRiddleUnlock);
    console.log('\n' + pass + ' passati, ' + fail + ' falliti');
    a.close(); b.close();
    process.exit(fail > 0 ? 1 : 0);
  }, 300);
}

setTimeout(() => {
  console.log('TIMEOUT: qualcosa non ha risposto in tempo');
  console.log(pass + ' passati, ' + fail + ' falliti prima del timeout');
  process.exit(1);
}, 6000);
