# PARALLAX

PARALLAX begins at Alder Clearing. Lead four settlers, establish a working
household and supply the neighbouring council at Tallywood. Its road commission
opens the existing strategic expedition, the Broken Road Charter.

![Oren carries timber to the first dwelling at Alder Clearing](docs/founding-worksite.jpg)

## Founding Alder Clearing

A fresh visit opens the settlement. An existing Marshal save offers both
journeys at startup. Use `?mode=founding` for the clearing or `?mode=charter`
for the expedition. Each uses its own storage. Opening a regional survey never
advances an army.

Walk with WASD, the arrows, or a click on reachable ground. Face a nearby
resident or entrance and press **E**, or select the interaction prompt.
Choose **Build** to compare footprint and price. Point to preview, click to
set the site, rotate if needed, then confirm **Place**. The light marker
indicates the entrance. Oren takes the first available construction job.
Helping at the scaffold prepares one extra unit of work for the next shift.

Use **People** to assign work and **Review shift** to see food, consumption,
timber and reservations before settlement. Fallen wood and wild food are
always available. The garden feeds five per gardener and the yard produces
three timber per worker. Unused reserved timber returns on cancellation.
A dwelling adds two beds and can take one loft upgrade. At the cookfire,
invite the Fen household with two spare beds and 14 meals. They arrive at the
next shift boundary that still meets both requirements.

In **Region**, survey the escort road and deliver four meals while retaining
one per household member. A council agreement, seven housed people, a shift
of food in reserve and sustainable production complete the chapter. Continue
building or open the Charter from the council report. Closing the browser
pauses settlement time.

The Broken Road Charter campaign includes a rival army, one decisive tactical
battle, and a settlement objective after victory.

## Broken Road Charter game loop

1. Select Army I and issue a movement order to a traversable hex.
2. Explore the map. The army reveals terrain within two hexes; terrain that
   leaves sight remains charted under a subdued fog treatment.
3. Move onto a neutral settlement and claim it.
4. End the round to replenish movement and collect Supplies from controlled
   settlements.
5. Recruit Spear Infantry, Archers, or Cavalry while stationed at a
   player-controlled settlement.
6. Engage the High Ward detachment, choose a tactical stance, and claim
   Charter Post after victory.

The army begins with four movement points, two Spear Infantry, one Archer, and
zero Supplies. Grassland costs 1 MP, forest costs 1.35 MP, water is impassable,
and mountains are impassable except where the generated geography creates a
strategic pass.

## Frontier geography

New Broken Road Charter campaigns and new expeditions use the frontier
generator. The main ridge divides the lowlands into connected regions.
Passes join those regions and give armies a shorter route or their only
land crossing. Settlement sites favor accessible ground, water and pass
approaches. The dossier shows local resources as you survey settlements.
Controlled sites continue to provide Supplies through their settlement tier
and development level.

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
- Founding settlement mode at Alder Clearing with shift-based resource economy

Most game rules live in Phaser-independent modules under `src/world` and
`src/founding`. Phaser scene orchestration is in `src/game/scenes/Game.ts` and
`src/game/scenes/SettlementScene.ts`; map presentation and HUD components live
under `src/game/presentation`, `src/game/ui`, and `src/game/founding`.

## Development

Requirements:

- Node.js 24 or newer with npm. The game uses browser storage and Web Locks, so
  open it on localhost or serve the production build over HTTPS.

Install dependencies and start the development server:

```bash
npm ci
npm run dev
```

The development server uses `http://localhost:8080` by default. Use
`npm run build` to create `dist/`, then serve that directory as a static site.

Run validation:

```bash
npm test
npx tsc --noEmit
npm run build
```

## Technology

- Phaser 4
- TypeScript
- Vite
- Node's built-in test runner

This project is licensed under the MIT License.
