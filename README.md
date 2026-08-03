# Fightgame

A tiny, local two-player asymmetric platform game. MahaSaver must climb through Baker's World to rescue Maha, while Baker throws cakes and the world sends rolling bakery hazards.

## Run locally

Requires Node.js 14 or newer.

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) in two browser windows. Each player selects a different character.

Controls: `A`/`D` or arrow keys to move, `W`/Up to jump, and Space to attack. MahaSaver climbs to rescue Maha and loses after three hits; Baker uses Space to throw cakes.

## Notes

The Node WebSocket server is authoritative: it calculates positions, attacks, damage, and wins. The browser only sends player input. This makes it suitable for moving to a hosted WebSocket-compatible server later.
