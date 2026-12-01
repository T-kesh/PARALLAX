# PARALLAX

PARALLAX is a browser-based, turn-based strategy prototype presented as a
military campaign dossier. It combines a deterministic procedural hex world
with weighted army movement, settlement control, round-based supplies,
recruitment, exploration, and fog of war.

The Broken Road Charter campaign includes a rival army, one decisive tactical
battle, and a settlement objective after victory.

## Current game loop

1. Select Army I and issue a movement order to a traversable hex.
2. Explore the map. The army reveals terrain within two hexes; terrain that
   leaves sight remains charted under a subdued fog treatment.
3. Move onto a neutral settlement and claim it.
4. End the round to replenish movement and collect Supplies from controlled
   settlements.
5. Recruit Spear Infantry, Archers, or Cavalry while stationed at a
   player-controlled settlement.

The army begins with four movement points, two Spear Infantry, one Archer, and
zero Supplies. Grassland costs 1 MP, forest costs 1.35 MP, water is impassable,
and mountains are impassable except where the generated geography creates a
strategic pass.

## Controls

| Input | Action |
| --- | --- |
| Click army banner | Select Army I |
| Click map hex | Inspect visible territory or issue an army order |
| Hover visible hex | Inspect terrain and preview a currently observable route |
| Drag map | Pan camera |
| Mouse wheel | Zoom around the pointer |
| `T` | End turn |
| `Esc` | Cancel an order or clear selection |

The command deck also provides Center Army, Cancel Order, End Turn, zoom, and
view-reset controls.

## Implemented systems

- Seeded 30×24 procedural world generation
- Climate-derived grassland, forest, mountain, and water terrain
- Rivers, watersheds, mountain ranges, and strategically useful passes
- Deterministic hamlet, village, and town placement
- Odd-column hex adjacency and weighted pathfinding
- Step-committed army movement with queued and replacement orders
- Safe round resolution during in-flight movement
- Neutral settlement claiming and ownership rendering
- Settlement Supplies production and player balance
- Army composition and atomic recruitment transactions
- Player discovery, current observation, and settlement memory
- Fog-of-war rendering and hidden-information interaction boundaries
- Dossier-style HUD, map inspector, tooltips, notices, and camera controls

Most game rules live in Phaser-independent modules under `src/world`. Phaser
scene orchestration is in `src/game/scenes/Game.ts`; map presentation and HUD
components live under `src/game/presentation` and `src/game/ui`.

## Development

Requirements:

- Node.js with npm

Install dependencies and start the development server:

```bash
npm install
npm run dev
```

The development server uses `http://localhost:8080` by default.

### Verified Sepolia battle replay

Choose **Sepolia replay** in the opening dossier, or open
`http://localhost:8080/?replay=sepolia` in a **separate tab**. The game
reconstructs the historical encounter on the direct route to Charter Post.
The replay verifies the existing encounter and its finalization receipt against
two public Sepolia RPCs at a common finalized block. Use **Retry verification**
if an RPC is unavailable or still waiting for chain finality.

After verification, Army I loses one Spear Infantry and the High Ward army
is eliminated. March to Charter Post and use **Claim Settlement** to complete
the chapter. Refreshing reconstructs the same verified battle aftermath from
its own replay checkpoint. Actions taken after the battle are session-local.
The ordinary campaign is available at the URL without the replay query.

The browser fixture at `src/game/replay/charter-battle.json` is a public
projection of the existing deployment manifest and smoke run records under
`contracts/`. It contains the relevant ABI entries, deployment identity,
encounter binding, and finalization transaction hash.

Run validation:

```bash
npm test
npx tsc --noEmit
npm run build
```

The production build is written to `dist`.

The development and production scripts run locally and make no telemetry
request. The `-nolog` aliases remain available for compatibility with existing
milestone checklists.

## Current limitations

- One player army only
- No settlement development controls despite development-ready economy data
- No campaign setup or seed selection
- Ordinary campaign progress lasts for the session. The historical replay has its own checkpoint.
- Visibility is session-local and has one observation source
- Fixed 1024×768 game layout, scaled to fit the browser

## Technology

- Phaser 4
- TypeScript
- Vite
- Node's built-in test runner

This project is licensed under the MIT License.
