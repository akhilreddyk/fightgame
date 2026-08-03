const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const TICK_MS = 1000 / 30;
const ARENA_WIDTH = 960;
const FLOOR_Y = 500;
const PLAYER_RADIUS = 24;
const MOVE_SPEED = 280;
const JUMP_SPEED = 650;
const GRAVITY = 1800;
const ATTACK_COOLDOWN = 560;
const CAKE_SPEED = 540;
const GOAL = { x: 862, y: 165 };
const PLATFORMS = [
  { x: 25, y: 444, width: 118 }, { x: 180, y: 410, width: 116 },
  { x: 325, y: 374, width: 124 }, { x: 480, y: 338, width: 123 },
  { x: 628, y: 302, width: 120 }, { x: 765, y: 266, width: 150 },
  { x: 655, y: 225, width: 114 }, { x: 500, y: 190, width: 118 },
  { x: 635, y: 156, width: 116 }, { x: 775, y: 165, width: 155 },
  { x: 318, y: 286, width: 102 }, { x: 128, y: 320, width: 108 }
];

const game = {
  clients: new Map(), players: [null, null], projectiles: [], hazards: [],
  events: [], lastTick: Date.now(), nextHazardAt: Date.now() + 1200, winner: null
};

function createPlayer(slot) {
  return {
    slot, character: null, x: slot === 0 ? 72 : 270, y: FLOOR_Y, vx: 0, vy: 0,
    facing: slot === 0 ? 1 : -1, hits: 0, input: { left: false, right: false },
    nextAttackAt: 0, invulnerableUntil: 0
  };
}
function event(type) { game.events.push({ id: `${Date.now()}-${Math.random()}`, type }); }
function isReady() { return game.players.every(player => player && player.character); }
function playerFor(character) { return game.players.find(player => player?.character === character); }
function availableCharacters() { return ['MahaSaver', 'Baker'].filter(character => !playerFor(character)); }
function publicPlayer(player) {
  if (!player) return null;
  return { slot: player.slot, character: player.character, x: Math.round(player.x), y: Math.round(player.y), facing: player.facing, hits: player.hits, invulnerable: Date.now() < player.invulnerableUntil };
}
function stateFor() {
  return {
    type: 'state', players: game.players.map(publicPlayer), winner: game.winner, waiting: !isReady(),
    platforms: PLATFORMS, goal: GOAL, events: game.events,
    projectiles: game.projectiles.map(cake => ({ x: Math.round(cake.x), y: Math.round(cake.y) })),
    hazards: game.hazards.map(hazard => ({ type: hazard.type, x: Math.round(hazard.x), y: Math.round(hazard.y), width: hazard.width }))
  };
}
function send(ws, data) { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data)); }
function broadcast(data) { for (const ws of game.clients.keys()) send(ws, data); }
function broadcastState() { broadcast(stateFor()); game.events = []; }

function resetRound() {
  game.winner = null; game.projectiles = []; game.hazards = []; game.nextHazardAt = Date.now() + 1300;
  game.players.forEach((player, slot) => {
    if (!player) return;
    const character = player.character;
    game.players[slot] = createPlayer(slot);
    game.players[slot].character = character;
  });
}
function landOnPlatform(player, previousY) {
  if (player.vy < 0) return false;
  return PLATFORMS.some(platform => {
    const crossedTop = previousY <= platform.y && player.y >= platform.y;
    const onPlatform = player.x + PLAYER_RADIUS > platform.x && player.x - PLAYER_RADIUS < platform.x + platform.width;
    if (!crossedTop || !onPlatform) return false;
    player.y = platform.y; player.vy = 0; return true;
  });
}
function damageMahaSaver(source) {
  const saver = playerFor('MahaSaver');
  const now = Date.now();
  if (!saver || now < saver.invulnerableUntil || game.winner !== null) return;
  saver.hits += 1; saver.invulnerableUntil = now + 900;
  saver.x = 72; saver.y = FLOOR_Y; saver.vx = 0; saver.vy = 0; saver.input = { left: false, right: false };
  event(source === 'cake' ? 'cake-hit' : 'hazard-hit');
  if (saver.hits >= 3) { game.winner = 'Baker'; event('baker-wins'); }
}
function throwCake(player) {
  const now = Date.now();
  if (!isReady() || player.character !== 'Baker' || game.winner !== null || now < player.nextAttackAt) return;
  player.nextAttackAt = now + ATTACK_COOLDOWN;
  game.projectiles.push({ x: player.x + player.facing * 32, y: player.y - 62, vx: player.facing * CAKE_SPEED, vy: -120, alive: true });
  event('cake-throw');
}
function spawnHazard(now) {
  const saver = playerFor('MahaSaver');
  if (!saver) return;
  const type = Math.random() < 0.63 ? 'donut' : 'chocolate';
  const fromRight = saver.x < 650;
  game.hazards.push({
    type, x: fromRight ? 975 : -15, y: type === 'donut' ? -28 : -60,
    vx: fromRight ? -170 : 170, vy: type === 'donut' ? 40 : 0,
    width: type === 'donut' ? 34 : 80, alive: true
  });
  game.nextHazardAt = now + 1250 + Math.random() * 1350;
}
function updateHazards(dt) {
  for (const hazard of game.hazards) {
    if (hazard.y < FLOOR_Y) {
      hazard.vy += GRAVITY * (hazard.type === 'donut' ? 0.62 : 0.82) * dt;
      hazard.y += hazard.vy * dt;
      if (hazard.y >= FLOOR_Y) { hazard.y = FLOOR_Y; hazard.vy = 0; }
    } else hazard.x += hazard.vx * dt;
    const saver = playerFor('MahaSaver');
    if (saver && Math.abs(hazard.x - saver.x) < (hazard.width / 2 + 22) && Math.abs(hazard.y - saver.y) < 65) {
      damageMahaSaver('hazard'); hazard.alive = false;
    }
    if (hazard.x < -110 || hazard.x > ARENA_WIDTH + 110 || hazard.y > 560) hazard.alive = false;
  }
  game.hazards = game.hazards.filter(hazard => hazard.alive);
}
function updateCakes(dt) {
  const saver = playerFor('MahaSaver');
  for (const cake of game.projectiles) {
    cake.x += cake.vx * dt; cake.vy += GRAVITY * 0.44 * dt; cake.y += cake.vy * dt;
    if (saver && Math.abs(cake.x - saver.x) < 38 && Math.abs(cake.y - (saver.y - 55)) < 55) { damageMahaSaver('cake'); cake.alive = false; }
    if (cake.x < -40 || cake.x > ARENA_WIDTH + 40 || cake.y > 550) cake.alive = false;
  }
  game.projectiles = game.projectiles.filter(cake => cake.alive);
}
function tick(now) {
  const dt = Math.min((now - game.lastTick) / 1000, 0.05); game.lastTick = now;
  if (!isReady() || game.winner !== null) return;
  for (const player of game.players) {
    const direction = (player.input.right ? 1 : 0) - (player.input.left ? 1 : 0);
    player.vx = direction * MOVE_SPEED;
    if (direction) player.facing = direction;
    player.x = Math.max(PLAYER_RADIUS, Math.min(ARENA_WIDTH - PLAYER_RADIUS, player.x + player.vx * dt));
    const previousY = player.y;
    player.vy += GRAVITY * dt; player.y += player.vy * dt;
    if (!landOnPlatform(player, previousY) && player.y >= FLOOR_Y) { player.y = FLOOR_Y; player.vy = 0; }
  }
  if (now >= game.nextHazardAt) spawnHazard(now);
  updateCakes(dt); updateHazards(dt);
  const saver = playerFor('MahaSaver');
  if (saver && saver.x > 800 && saver.y <= 195) { game.winner = 'MahaSaver'; event('rescue-win'); }
  broadcastState();
}

function serveFile(res, file, contentType) {
  fs.readFile(path.join(__dirname, 'public', file), (error, content) => {
    if (error) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' }); res.end(content);
  });
}
const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/?')) return serveFile(res, 'index.html', 'text/html; charset=utf-8');
  if (req.url === '/app.js') return serveFile(res, 'app.js', 'text/javascript; charset=utf-8');
  if (req.url === '/style.css') return serveFile(res, 'style.css', 'text/css; charset=utf-8');
  res.writeHead(404); res.end('Not found');
});
const wss = new WebSocketServer({ server });
wss.on('connection', ws => {
  const slot = game.players.findIndex(player => player === null);
  if (slot === -1) { send(ws, { type: 'full', message: 'Two players are already in the game.' }); ws.close(); return; }
  game.players[slot] = createPlayer(slot); game.clients.set(ws, slot);
  send(ws, { type: 'joined', slot, availableCharacters: availableCharacters() }); broadcastState();
  ws.on('message', raw => {
    let message; try { message = JSON.parse(raw); } catch (_) { return; }
    const player = game.players[game.clients.get(ws)]; if (!player) return;
    if (message.type === 'selectCharacter' && availableCharacters().includes(message.character)) {
      player.character = message.character; broadcast({ type: 'characters', availableCharacters: availableCharacters() }); broadcastState(); return;
    }
    if (!player.character) return;
    if (message.type === 'input') { player.input.left = Boolean(message.left); player.input.right = Boolean(message.right); }
    if (message.type === 'jump' && player.vy === 0 && game.winner === null) { player.vy = -JUMP_SPEED; event('jump'); }
    if (message.type === 'attack') throwCake(player);
    if (message.type === 'restart' && game.winner !== null) { resetRound(); broadcastState(); }
  });
  ws.on('close', () => {
    const ownSlot = game.clients.get(ws); game.clients.delete(ws);
    if (ownSlot !== undefined) game.players[ownSlot] = null;
    game.projectiles = []; game.hazards = []; game.winner = null;
    broadcast({ type: 'characters', availableCharacters: availableCharacters() }); broadcastState();
  });
});
setInterval(() => tick(Date.now()), TICK_MS);
server.listen(PORT, () => console.log(`Fightgame running at http://localhost:${PORT}`));
