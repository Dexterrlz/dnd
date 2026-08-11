# Il Dungeon degli Enigmi - Multiplayer

Versione multiplayer (fino a 4 giocatori) del dungeon crawler per sessioni D&D.
Node.js + Express + Socket.IO sul server, canvas HTML puro sul client.

## Come funziona

- Il **server** (`server.js`) e' l'unica fonte di verita': tiene posizioni dei
  giocatori, quali porte sono sbloccate e quali enigmi sono risolti. La
  risposta corretta di ogni enigma non lascia mai il server.
- Il **client** (`public/index.html`) disegna quello che il server gli manda
  e invia solo intenzioni ("mi muovo", "rispondo X"). Nessuna installazione,
  e' una singola pagina HTML servita direttamente dal server.
- Fino a 4 giocatori condividono lo stesso dungeon in tempo reale: se uno
  risolve un enigma, la porta si apre per tutti.

## Estendere il dungeon

Le stanze sono definite come array in `server.js` (variabile `rooms`).
Per aggiungere una stanza: copia un blocco esistente, aggiungi un NPC con
il suo enigma e una porta con `unlocks` che punta all'id dell'NPC giusto.
Ricordati di aggiornare la stessa struttura (nomi, riddle) se in futuro
vuoi tenerla sincronizzata con eventuali versioni single-player.

## Assets del pacchetto Pixel_Poem

Come nella versione single-player, il gioco disegna sprite segnaposto a
canvas: funziona subito senza file esterni. Per usare i PNG veri del
pacchetto, la strada piu' pulita e' aggiungere una cartella
`public/assets/` con i file e sostituire le funzioni `drawFloor`,
`drawWall`, `drawDoor`, `drawPlayer`, `drawNpc`, `drawChest` in
`public/index.html` con `ctx.drawImage(...)` sulle immagini caricate.

## Eseguire in locale

```bash
npm install
npm start
```

Poi apri `http://localhost:3000` in **4 schede/browser diversi** (o
condividi l'IP della tua rete locale con gli altri giocatori se siete
sulla stessa rete).

## Deploy su Render (push-to-deploy)

1. Crea un repository su GitHub e caricaci questa cartella:
   ```bash
   git init
   git add .
   git commit -m "Dungeon multiplayer"
   git branch -M main
   git remote add origin <URL-del-tuo-repo>
   git push -u origin main
   ```
2. Su [render.com](https://render.com): **New → Web Service**, collega il
   repository.
3. Configurazione (Render la rileva quasi da sola grazie a `package.json`):
   - **Environment**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
4. Deploy. Riceverai un URL tipo `tuoapp.onrender.com` da condividere con
   gli altri 3 giocatori.

Ogni `git push` successivo fa un deploy automatico.

### Nota sul piano gratuito

Il servizio gratuito va in stand-by dopo 15 minuti senza traffico
(~1 minuto per risvegliarsi alla richiesta successiva). I messaggi
WebSocket contano come traffico attivo, quindi durante una sessione in
corso il server resta sveglio; il caso limite e' la primissima
connessione della serata dopo una lunga pausa. Se non vuoi nemmeno
quell'attesa, il piano Starter (7 $/mese) elimina lo stand-by.

## File del progetto

```
dungeon-multiplayer/
├── package.json
├── server.js          # server autoritativo (Node + Express + Socket.IO)
├── public/
│   └── index.html      # client (canvas + Socket.IO)
└── README.md
```
