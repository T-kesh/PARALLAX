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

### Live confidential campaign

Use Node 24 or newer. Install from the root lockfile with `npm ci`, then run `npm run dev` and open `http://localhost:8080`. The regular campaign resumes the last committed action in this browser. An interrupted march resumes at the last completed hex. The ordinary campaign uses one writable tab per origin. A completed campaign offers an explicit rematch.

At an encounter, the three stance buttons resolve an offline battle. **Live confidential battle** opens the Sepolia order interface. Connect a test wallet, use **Switch network** if needed, and export the public run file for the registrar. The browser binds the selected account, both armies, the attacking side, round, contested hex and campaign history before requesting any transaction. The registration deadline is 24 hours after preparation. Registration commits this campaign to its live encounter. High Ward uses the public Ward address in the deployment's historical run. Fund the Marshal wallet with Sepolia ETH for gas.

The registrar, Ward and finalizer each use their existing role-specific environment from [the operator instructions](contracts/README.md). Keep signer configuration exclusively on the operator machines. Install the root and contracts lockfiles. With the public Sepolia RPC configured, run `npm --prefix contracts run compile -- --network sepolia` on the operator checkout. Hardhat's default local FHE mock produces a different runtime fingerprint. Exchange the public run file and the matching child record between operators; keep each role's transaction journals with that run. Never replace an unresolved journal.

For a separately authorized **future** playtest, place the export in an existing operator run directory. From `contracts/`, set these paths to the manifest and actual exported filename in each role's PowerShell session.

```powershell
$manifest = 'deployments/sepolia-0x500971d816bC4E2e15Bc0669235DDc00fBEc554B.json'
$runFile = 'smoke-runs/charter-<exported-id>.json'
```

1. The registrar independently reviews the public snapshot, sets `CHARTER_PLAYER_ADDRESS` and `CHARTER_WARD_ADDRESS` to the intended accounts, then runs `npm run smoke:sepolia -- register $manifest $runFile --resume --send`. The export already contains the run identity, so registration uses `--resume`.
2. Once registration is finalized, the Marshal selects a stance in Phaser and confirms the single order transaction in the registered wallet. Check the network and canonical child in the wallet prompt. The Ward operator independently chooses its own `CHARTER_STANCE` (0 Assault, 1 Guard, 2 Maneuver) and runs `npm run smoke:sepolia -- ward $manifest $runFile --send`. Either order may arrive first.
3. After both orders are accepted, the finalizer runs `npm run smoke:sepolia -- finalize $manifest $runFile --send`. This uses the existing compute and public-proof workflow. Run `npm run smoke:sepolia -- inspect $manifest $runFile` for an independent operator read.
4. Use **Check status** or allow the waiting screen to refresh. The game discovers recent finalization events. If discovery is unavailable or the event is older than its search window, choose **Load receipt** and select the matching public `.finalize.N.json` transaction journal. The game verifies its receipt, event and finalized child on both RPCs before applying casualties. Claim Charter Post separately after a Marshal victory.
5. After a refresh, the campaign restores its completed actions and verifies any live result again. An uncertain submission remains reserved until its slot is accepted or its nonce is demonstrably consumed at the agreed finalized block. A transaction with an unknown hash and unconsumed nonce can remain unresolved until expiry. Preserve the run and avoid replacement. After finalized evidence establishes expiry, **Back to local** archives the public encounter and resumes the offline battle with both armies intact.

PublicNode and ethPandaOps corroborate the same finalized block. Separate endpoints do not establish separate upstream infrastructure. Unsupported hash-pinned reads leave the campaign pending. The wallet, rosters, attacker, timing and final outcome are public and may allow deductions about orders. Local saves are device-local and editable by the browser user. Registration requires an operator's independent approval of the supplied campaign context.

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
- Campaign saves are local to one browser origin. The historical replay has its own checkpoint.
- Visibility is session-local and has one observation source
- Fixed 1024×768 game layout, scaled to fit the browser

## Technology

- Phaser 4
- TypeScript
- Vite
- Node's built-in test runner

This project is licensed under the MIT License.
