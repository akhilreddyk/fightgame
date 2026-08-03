const lobby = document.querySelector('#lobby');
const gameWrap = document.querySelector('#game-wrap');
const characterCards = [...document.querySelectorAll('.character-card')];
const selectionStatus = document.querySelector('#selection-status');
const connection = document.querySelector('#connection');
const roleControls = document.querySelector('#role-controls');
const attackControl = document.querySelector('#attack-control');
const soundToggle = document.querySelector('#sound-toggle');
const restart = document.querySelector('#restart');
const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const keys = { left: false, right: false };
let socket, mySlot = null, chosenCharacter = null, soundEnabled = true, audioContext;
let state = { players: [], projectiles: [], hazards: [], platforms: [], events: [], waiting: true, winner: null };
const heardEvents = new Set();

connect();
restart.addEventListener('click', () => socket?.send(JSON.stringify({ type: 'restart' })));
soundToggle.addEventListener('click', () => { soundEnabled = !soundEnabled; soundToggle.textContent = `Sound: ${soundEnabled ? 'on' : 'off'}`; if (soundEnabled) ensureAudio(); });
characterCards.forEach(card => card.addEventListener('click', () => {
  if (!card.disabled) { ensureAudio(); socket?.send(JSON.stringify({ type: 'selectCharacter', character: card.dataset.character })); }
}));

function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  socket.onopen = () => selectionStatus.textContent = 'Choose your role.';
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.type === 'joined') { mySlot = message.slot; updateCharacters(message.availableCharacters); }
    if (message.type === 'characters') updateCharacters(message.availableCharacters);
    if (message.type === 'state') {
      state = message; playEvents(message.events || []);
      const me = state.players[mySlot];
      if (me?.character) {
        chosenCharacter = me.character; lobby.hidden = true; gameWrap.hidden = false;
        roleControls.textContent = chosenCharacter === 'MahaSaver' ? 'Goal: rescue Maha.' : 'Role: defend the bakery.';
        attackControl.hidden = chosenCharacter !== 'Baker';
      }
      connection.textContent = state.waiting ? 'Waiting for the other player…' : state.winner ? '' : 'Rescue Maha before three hits.';
      restart.hidden = state.winner === null;
    }
    if (message.type === 'full') { selectionStatus.textContent = message.message; characterCards.forEach(card => card.disabled = true); }
  };
  socket.onclose = () => { selectionStatus.textContent = 'Disconnected. Refresh to rejoin.'; connection.textContent = 'Disconnected'; };
}
function updateCharacters(available) {
  characterCards.forEach(card => {
    const taken = !available.includes(card.dataset.character) && card.dataset.character !== chosenCharacter;
    card.disabled = taken; card.classList.toggle('taken', taken);
  });
}
function sendInput() { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'input', ...keys })); }
addEventListener('keydown', event => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', ' ', 'a', 'd', 'w'].includes(event.key)) event.preventDefault();
  if (event.repeat || !chosenCharacter) return;
  ensureAudio();
  if (event.key === 'a' || event.key === 'ArrowLeft') { keys.left = true; sendInput(); }
  if (event.key === 'd' || event.key === 'ArrowRight') { keys.right = true; sendInput(); }
  if (event.key === 'w' || event.key === 'ArrowUp') socket.send(JSON.stringify({ type: 'jump' }));
  if (event.key === ' ' && chosenCharacter === 'Baker') socket.send(JSON.stringify({ type: 'attack' }));
});
addEventListener('keyup', event => {
  if (event.key === 'a' || event.key === 'ArrowLeft') { keys.left = false; sendInput(); }
  if (event.key === 'd' || event.key === 'ArrowRight') { keys.right = false; sendInput(); }
});

function ensureAudio() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === 'suspended') audioContext.resume();
}
function beep({ frequency, endFrequency = frequency, duration = .11, type = 'square', volume = .035 }) {
  if (!soundEnabled || !audioContext) return;
  const oscillator = audioContext.createOscillator(); const gain = audioContext.createGain(); const now = audioContext.currentTime;
  oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, now); oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), now + duration);
  gain.gain.setValueAtTime(volume, now); gain.gain.exponentialRampToValueAtTime(.001, now + duration);
  oscillator.connect(gain).connect(audioContext.destination); oscillator.start(now); oscillator.stop(now + duration);
}
function playEvents(events) {
  events.forEach(item => {
    if (heardEvents.has(item.id)) return; heardEvents.add(item.id);
    if (heardEvents.size > 100) heardEvents.clear();
    if (item.type === 'jump') beep({ frequency: 250, endFrequency: 490, duration: .12, type: 'triangle' });
    if (item.type === 'cake-throw') beep({ frequency: 690, endFrequency: 420, duration: .1, type: 'sine' });
    if (item.type === 'cake-hit' || item.type === 'hazard-hit') beep({ frequency: 190, endFrequency: 65, duration: .22, type: 'sawtooth', volume: .055 });
    if (item.type === 'rescue-win') { beep({ frequency: 520, endFrequency: 930, duration: .35, type: 'triangle', volume: .06 }); setTimeout(() => beep({ frequency: 780, endFrequency: 1180, duration: .32, type: 'triangle', volume: .05 }), 180); }
    if (item.type === 'baker-wins') beep({ frequency: 180, endFrequency: 55, duration: .46, type: 'sawtooth', volume: .06 });
  });
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBakerySky();
  drawBakeryBuildings();
  ctx.fillStyle = '#9b513e'; ctx.fillRect(0, 500, 960, 40); ctx.fillStyle = '#593647'; ctx.fillRect(0, 500, 960, 10);
  (state.platforms || []).forEach(drawPlatform);
  drawMaha();
  (state.hazards || []).forEach(drawHazard);
  (state.projectiles || []).forEach(drawCake);
  state.players.forEach(player => { if (player) drawPlayer(player); });
  drawHud(); requestAnimationFrame(draw);
}
function drawBakerySky() {
  const sky = ctx.createLinearGradient(0, 0, 0, 540); sky.addColorStop(0, '#724d9c'); sky.addColorStop(.54, '#f69f7d'); sky.addColorStop(1, '#f9d379'); ctx.fillStyle = sky; ctx.fillRect(0, 0, 960, 540);
  drawCloud(96, 94, 1.15); drawCloud(700, 76, .78); drawCloud(400, 147, .52);
  ctx.fillStyle = '#ffe09b'; ctx.beginPath(); ctx.arc(870, 67, 37, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 18; i++) { const x = (i * 137) % 960; const y = 45 + (i * 83) % 310; ctx.fillStyle = '#fff1bd66'; ctx.fillRect(x, y, 3, 3); }
}
function drawCloud(x, y, scale) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.fillStyle = '#fff0d5a8'; [[0, 15, 20], [25, 4, 28], [56, 15, 22], [30, 25, 36]].forEach(([cx, cy, r]) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); }); ctx.restore();
}
function drawBakeryBuildings() {
  ctx.fillStyle = '#68405d'; ctx.fillRect(0, 355, 115, 145); ctx.fillRect(806, 255, 154, 245); ctx.fillStyle = '#4e314d'; ctx.fillRect(22, 390, 30, 110); ctx.fillRect(850, 300, 36, 200);
  ctx.fillStyle = '#ffc565'; for (let y = 375; y < 475; y += 32) { ctx.fillRect(67, y, 24, 14); ctx.fillRect(900, y - 75, 25, 15); }
  ctx.fillStyle = '#ffdf9e'; ctx.fillRect(812, 247, 145, 18); ctx.fillStyle = '#603a4e'; ctx.font = 'bold 12px system-ui'; ctx.fillText('BAKER', 850, 260);
  ctx.fillStyle = '#db6d75'; ctx.beginPath(); ctx.moveTo(800, 247); ctx.lineTo(885, 184); ctx.lineTo(958, 247); ctx.fill();
}
function drawPlatform(platform) {
  ctx.fillStyle = '#67404b'; ctx.fillRect(platform.x, platform.y, platform.width, 16); ctx.fillStyle = '#f5c86b'; ctx.fillRect(platform.x + 3, platform.y, platform.width - 6, 7); ctx.fillStyle = '#f19a66'; for (let x = platform.x + 12; x < platform.x + platform.width; x += 28) { ctx.beginPath(); ctx.arc(x, platform.y + 7, 3, 0, Math.PI * 2); ctx.fill(); } ctx.fillStyle = '#8b4c4f'; for (let x = platform.x + 11; x < platform.x + platform.width; x += 30) ctx.fillRect(x, platform.y + 16, 5, 12);
}
function drawMaha() {
  const { x, y } = state.goal || { x: 862, y: 165 };
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#593447'; ctx.fillRect(-25, -83, 50, 83); ctx.fillStyle = '#c97d72'; ctx.fillRect(-17, -77, 34, 45); ctx.fillStyle = '#f4b98f'; ctx.fillRect(-13, -103, 26, 27); ctx.fillStyle = '#4b2b43'; ctx.fillRect(-17, -111, 35, 12); ctx.fillStyle = '#fff3b8'; ctx.fillRect(-9, -96, 4, 4); ctx.fillRect(5, -96, 4, 4); ctx.restore(); ctx.fillStyle = '#fff3ce'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.fillText('Maha', x, y - 123); ctx.textAlign = 'left';
}
function drawPlayer(player) {
  const x = player.x; const y = player.y; const baker = player.character === 'Baker';
  ctx.save(); ctx.translate(x, y); ctx.scale(player.facing, 1); if (player.invulnerable && Math.floor(Date.now() / 100) % 2) ctx.globalAlpha = .42;
  ctx.fillStyle = '#2d2037'; ctx.fillRect(-18, -34, 12, 34); ctx.fillRect(6, -34, 12, 34);
  ctx.fillStyle = baker ? '#ee5d91' : '#3d7fe4'; ctx.fillRect(-21, -80, 42, 50);
  ctx.fillStyle = baker ? '#ffd0df' : '#8fe0ff'; ctx.fillRect(-22, -76, 8, 36); ctx.fillRect(14, -76, 8, 36);
  ctx.fillStyle = '#f4b98f'; ctx.fillRect(-14, -106, 28, 28);
  ctx.fillStyle = baker ? '#5b2e4a' : '#3d2b2c'; ctx.fillRect(-18, -113, 36, 13); ctx.fillRect(-24, -107, 19, 8);
  if (baker) { ctx.fillStyle = '#512e53'; ctx.fillRect(-18, -101, 8, 25); ctx.fillRect(10, -101, 8, 25); ctx.fillStyle = '#fff0e1'; ctx.fillRect(-12, -61, 24, 26); }
  ctx.fillStyle = '#352039'; ctx.fillRect(4, -98, 4, 4); ctx.fillStyle = '#f4b98f'; ctx.fillRect(15, -69, baker ? 34 : 25, 11); ctx.restore();
}
function drawCake(cake) { ctx.save(); ctx.translate(cake.x, cake.y); ctx.fillStyle = '#e8a669'; ctx.fillRect(-14, -7, 28, 14); ctx.fillStyle = '#fff6e7'; ctx.fillRect(-10, -14, 20, 8); ctx.fillStyle = '#e74f6f'; ctx.beginPath(); ctx.arc(0, -18, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
function drawHazard(hazard) {
  ctx.save(); ctx.translate(hazard.x, hazard.y - (hazard.type === 'donut' ? 23 : 21));
  if (hazard.type === 'donut') { ctx.fillStyle = '#e5a554'; ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#874c47'; ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#f4c467'; ctx.beginPath(); ctx.arc(-5, -7, 4, 0, Math.PI * 2); ctx.fill(); }
  else { ctx.fillStyle = '#5a3030'; ctx.fillRect(-40, -18, 80, 37); ctx.strokeStyle = '#ba7958'; ctx.lineWidth = 3; for (let x = -32; x < 40; x += 18) ctx.strokeRect(x, -11, 13, 21); }
  ctx.restore();
}
function drawHud() {
  const saver = state.players.find(player => player?.character === 'MahaSaver'); const baker = state.players.find(player => player?.character === 'Baker');
  ctx.fillStyle = '#31203dbb'; ctx.fillRect(18, 16, 258, 49); ctx.fillStyle = '#fff4cf'; ctx.font = 'bold 15px system-ui'; ctx.fillText('MAHASAVER', 30, 35);
  for (let i = 0; i < 3; i++) { ctx.fillStyle = i < (3 - (saver?.hits || 0)) ? '#ff6c75' : '#6d4655'; drawHeart(38 + i * 29, 52); }
  ctx.fillStyle = '#31203dbb'; ctx.fillRect(741, 16, 201, 49); ctx.fillStyle = '#fff4cf'; ctx.fillText('BAKER', 757, 35); ctx.fillStyle = '#ffd36b'; ctx.fillText('cakes ready', 757, 55);
  if (state.waiting) overlay('Choose both roles to begin');
  if (state.winner === 'MahaSaver') overlay('Maha is rescued!');
  if (state.winner === 'Baker') overlay('Baker wins the bakery!');
}
function drawHeart(x, y) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x - 5, y - 4, 6, 0, Math.PI, true); ctx.arc(x + 5, y - 4, 6, 0, Math.PI, true); ctx.lineTo(x, y + 10); ctx.closePath(); ctx.fill(); }
function overlay(text) { ctx.fillStyle = '#2c183bc8'; ctx.fillRect(215, 185, 530, 94); ctx.fillStyle = '#fff4cf'; ctx.font = 'bold 30px system-ui'; ctx.textAlign = 'center'; ctx.fillText(text, 480, 242); ctx.textAlign = 'left'; }
draw();
