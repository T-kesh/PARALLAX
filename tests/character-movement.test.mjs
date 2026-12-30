import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    AWAKENING_START,
    canStand,
    occupancy,
    project
} from '../src/founding/Clearing.ts';
import { createInitialWorldState } from '../src/campaign/WorldState.ts';
import {
    activityBeatForResident,
    resolveResidentActivityPlan
} from '../src/founding/NpcSchedule.ts';
import { creating } from '../src/founding/SettlementSession.ts';
import {
    assignLocomotionPath,
    createLocomotionState,
    PROTAGONIST_MOVEMENT_CONFIG,
    screenDeltaToWorldDelta,
    SETTLER_MOVEMENT_CONFIG,
    stepCharacterMotor,
    worldDeltaToScreenDelta
} from '../src/movement/CharacterMotor.ts';
import {
    computeGroundedPostureScale,
    computeSpriteGroundPlacement,
    DEDICATED_SETTLER_SHEETS,
    resolveDedicatedSettlerLocomotionPose,
    resolveProtagonistLocomotionPose,
    resolveSettlerLocomotionPose,
    SETTLER_WORK_RELEASE_MS,
    SETTLER_WORK_SETTLE_MS
} from '../src/movement/CharacterAnimation.ts';
import { findPath, hasLineOfSight } from '../src/movement/Navigation.ts';

function defaultGrid() {
    const world = createInitialWorldState();
    return occupancy(world.homeSettlement.buildings);
}

describe('Shared Character Movement Engine', () => {
    it('inverts Clearing.project() exactly so screen-space velocity maps cleanly to grid coordinates', () => {
        for (const [sx, sy] of [[100, 0], [0, 100], [80, -60], [-75, 45], [-40, -90]]) {
            const world = screenDeltaToWorldDelta(sx, sy);
            const roundTrip = worldDeltaToScreenDelta(world.x, world.y);
            assert.ok(Math.abs(roundTrip.x - sx) < 1e-6);
            assert.ok(Math.abs(roundTrip.y - sy) < 1e-6);
        }
    });

    it('produces symmetric 8-direction movement speeds without skewed diagonal asymmetry', () => {
        const grid = defaultGrid();
        const origin = { x: 14.5, y: 14.5 };

        const measure = (sx, sy) => {
            const state = createLocomotionState(origin, 'S');
            for (let i = 0; i < 30; i++) {
                stepCharacterMotor(
                    state,
                    { kind: 'directional', screenX: sx, screenY: sy },
                    PROTAGONIST_MOVEMENT_CONFIG,
                    grid,
                    16
                );
            }
            const p0 = project(origin);
            const p1 = project(state.foot);
            return {
                speed: state.speedPx,
                facing: state.facing,
                dist: Math.hypot(p1.x - p0.x, p1.y - p0.y)
            };
        };

        const east = measure(1, 0);
        const west = measure(-1, 0);
        const north = measure(0, -1);
        const south = measure(0, 1);
        const ne = measure(1, -1);
        const nw = measure(-1, -1);
        const se = measure(1, 1);
        const sw = measure(-1, 1);

        assert.equal(east.facing, 'E');
        assert.equal(west.facing, 'W');
        assert.equal(north.facing, 'N');
        assert.equal(south.facing, 'S');
        assert.equal(ne.facing, 'NE');
        assert.equal(nw.facing, 'NW');
        assert.equal(se.facing, 'SE');
        assert.equal(sw.facing, 'SW');

        // Horizontal symmetry (E === W)
        assert.ok(Math.abs(east.speed - west.speed) < 0.5, `E=${east.speed} vs W=${west.speed}`);
        // Vertical symmetry (N === S)
        assert.ok(Math.abs(north.speed - south.speed) < 0.5, `N=${north.speed} vs S=${south.speed}`);
        // Exact 4-way diagonal symmetry (eliminates old 27% SW vs SE distortion)
        assert.ok(Math.abs(ne.speed - nw.speed) < 0.5, `NE=${ne.speed} vs NW=${nw.speed}`);
        assert.ok(Math.abs(se.speed - sw.speed) < 0.5, `SE=${se.speed} vs SW=${sw.speed}`);
        assert.ok(Math.abs(ne.speed - se.speed) < 0.5, `NE=${ne.speed} vs SE=${se.speed}`);
        // Diagonal speed lies cleanly between vertical and horizontal speeds (never > maxSpeedPx)
        assert.ok(ne.speed > north.speed && ne.speed < east.speed);
    });

    it('accelerates smoothly from rest and decelerates cleanly without abrupt velocity snapping', () => {
        const grid = defaultGrid();
        const state = createLocomotionState({ x: 14.5, y: 14.5 }, 'E');

        // First 16ms tick should accelerate gradually rather than jumping to 100% maxSpeedPx
        stepCharacterMotor(state, { kind: 'directional', screenX: 1, screenY: 0 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        assert.ok(state.speedPx > 5 && state.speedPx < PROTAGONIST_MOVEMENT_CONFIG.maxSpeedPx * 0.5);

        // Ramp to cruising speed
        for (let i = 0; i < 20; i++) {
            stepCharacterMotor(state, { kind: 'directional', screenX: 1, screenY: 0 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        }
        assert.ok(Math.abs(state.speedPx - PROTAGONIST_MOVEMENT_CONFIG.maxSpeedPx) < 2);

        // Release input: should decelerate smoothly over a few frames instead of freezing in 1 frame
        stepCharacterMotor(state, { kind: 'stop' }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        assert.ok(state.speedPx > 50 && state.speedPx < PROTAGONIST_MOVEMENT_CONFIG.maxSpeedPx);

        for (let i = 0; i < 15; i++) {
            stepCharacterMotor(state, { kind: 'stop' }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        }
        assert.equal(state.moving, false);
        assert.equal(state.velX, 0);
        assert.equal(state.velY, 0);
        const idlePose = resolveProtagonistLocomotionPose(state, 'idle', 0);
        assert.equal(idlePose.bobOffsetPx, 0);
    });

    it('prevents running in place when pushing directly against a blocked obstacle', () => {
        const grid = defaultGrid();
        // Stand immediately south of the supply wagon (x=9..11, y=8..9 blocked)
        const state = createLocomotionState({ x: 10.5, y: 10.16 }, 'N');
        for (let i = 0; i < 12; i++) {
            stepCharacterMotor(state, { kind: 'directional', screenX: 0, screenY: -1 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        }
        // Once pressed directly against the solid south face, character stops advancing and plays idle instead of walking in place
        const phaseBefore = state.stridePhase;
        for (let i = 0; i < 8; i++) {
            stepCharacterMotor(state, { kind: 'directional', screenX: 0, screenY: -1 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        }
        assert.equal(state.moving, false, 'Blocked character must not report moving/running in place');
        assert.equal(state.stridePhase, phaseBefore, 'Stride phase must not advance when displacement is zero');
        assert.equal(canStand(grid, state.foot.x, state.foot.y), true);
    });

    it('synchronizes protagonist walk animation frames 1:1 with ground displacement and holds diagonal facing on uneven key release', () => {
        const grid = defaultGrid();
        const state = createLocomotionState({ x: 14.5, y: 14.5 }, 'S');

        // Walk NE until at least 2 stride beats occur
        const seenFrames = new Set();
        for (let i = 0; i < 35; i++) {
            stepCharacterMotor(state, { kind: 'directional', screenX: 1, screenY: -1 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
            const pose = resolveProtagonistLocomotionPose(state, 'idle', i * 16);
            seenFrames.add(pose.frame);
        }
        assert.equal(state.facing, 'NE');
        // Row 3 (NE) frames: 12 (idle/passing), 13 (strideA), 14 (strideB)
        assert.ok(seenFrames.has(13) && seenFrames.has(14), 'Walk cycle should traverse both stride frames cleanly');

        // Release both keys with a 1-frame stagger (release D, hold W briefly while decelerating -> stop)
        stepCharacterMotor(state, { kind: 'stop' }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        assert.equal(state.facing, 'NE', 'Diagonal facing should not jitter when stopping');
    });

    it('uses 8-directional smoothed A* pathfinding to avoid staircase zigzags and navigate around obstacles', () => {
        const grid = defaultGrid();
        // Open meadow walk should smooth directly into a single straight waypoint (not a 10-tile staircase!)
        const direct = findPath(grid, { x: 13.5, y: 14.5 }, { x: 18.5, y: 11.5 });
        assert.ok(direct !== null);
        assert.equal(direct.length, 1, 'Open meadow walk should collapse to a single direct line');
        assert.equal(hasLineOfSight(grid, { x: 13.5, y: 14.5 }, direct[0]), true);

        // Long winding woodland journey from Awakening Hollow all the way to Alder Clearing succeeds smoothly
        const woodlandRoute = findPath(grid, AWAKENING_START, { x: 13.5, y: 12.5 });
        assert.ok(woodlandRoute !== null && woodlandRoute.length >= 2 && woodlandRoute.length < 18,
            'Smoothed woodland route should curve cleanly without raw 40-tile staircases: len=' + woodlandRoute?.length);
    });

    it('guides click-to-move and autonomous NPCs smoothly along routes, pauses for conversation, and resumes cleanly', () => {
        const grid = defaultGrid();
        const npc = createLocomotionState({ x: 11.5, y: 12.5 }, 'S');
        const dest = { x: 17.5, y: 14.5 };
        const path = findPath(grid, npc.foot, dest, { radius: SETTLER_MOVEMENT_CONFIG.collisionRadius });
        assert.ok(path && path.length >= 1);
        assignLocomotionPath(npc, path);

        // Walk halfway toward destination
        for (let i = 0; i < 45; i++) {
            stepCharacterMotor(npc, { kind: 'follow-path', faceOnArrive: dest }, SETTLER_MOVEMENT_CONFIG, grid, 20);
        }
        assert.equal(npc.moving, true);
        assert.equal(npc.arrived, false);

        // Interrupt for a conversation: NPC decelerates smoothly and faces the player to the north-west
        const playerPos = { x: npc.foot.x - 1.5, y: npc.foot.y - 1.2 };
        for (let i = 0; i < 20; i++) {
            stepCharacterMotor(npc, { kind: 'stop', faceToward: playerPos }, SETTLER_MOVEMENT_CONFIG, grid, 20);
        }
        assert.equal(npc.moving, false);
        assert.ok(npc.facing === 'NW' || npc.facing === 'W' || npc.facing === 'N');

        // Conversation ends: resume existing path without replanning loss and arrive smoothly at destination
        for (let i = 0; i < 260 && !npc.arrived; i++) {
            stepCharacterMotor(npc, { kind: 'follow-path', faceOnArrive: dest }, SETTLER_MOVEMENT_CONFIG, grid, 20);
        }
        assert.equal(npc.arrived, true);
        const pNpc = project(npc.foot);
        const pDest = project(dest);
        assert.ok(Math.hypot(pNpc.x - pDest.x, pNpc.y - pDest.y) <= SETTLER_MOVEMENT_CONFIG.arrivalStopRadiusPx + 2);
    });

    it('keeps northward-walking settlers free of jarring body mirror-flips and separates overlapping peers', () => {
        const grid = defaultGrid();
        const walker = createLocomotionState({ x: 14.5, y: 15.5 }, 'N');
        const northPath = findPath(grid, walker.foot, { x: 14.5, y: 11.5 });
        assert.ok(northPath);
        assignLocomotionPath(walker, northPath);

        const flips = new Set();
        let prevFlip = false;
        for (let i = 0; i < 40; i++) {
            stepCharacterMotor(walker, { kind: 'follow-path' }, SETTLER_MOVEMENT_CONFIG, grid, 25);
            const pose = resolveSettlerLocomotionPose(walker, 4, 2, false, i * 25, prevFlip);
            prevFlip = pose.flipX;
            if (walker.moving) {
                // Row 2 (back-facing): col 2 -> frame 10
                assert.equal(pose.frame, 10);
                flips.add(pose.flipX);
            }
        }
        assert.equal(flips.size, 1, 'North-walking NPC must NOT alternate flipX every beat');

        // Peer separation nudges two overlapping settlers apart naturally
        const a = createLocomotionState({ x: 15.0, y: 14.0 }, 'S');
        const b = createLocomotionState({ x: 15.05, y: 14.02 }, 'S');
        for (let i = 0; i < 25; i++) {
            const peers = [
                { id: 'mara', foot: a.foot, moving: a.moving },
                { id: 'oren', foot: b.foot, moving: b.moving }
            ];
            stepCharacterMotor(a, { kind: 'stop' }, SETTLER_MOVEMENT_CONFIG, grid, 25, peers, 'mara');
            stepCharacterMotor(b, { kind: 'stop' }, SETTLER_MOVEMENT_CONFIG, grid, 25, peers, 'oren');
        }
        const pa = project(a.foot);
        const pb = project(b.foot);
        assert.ok(Math.hypot(pa.x - pb.x, pa.y - pb.y) >= 16, 'Overlapping NPCs should separate politely');

        // Ground placement keeps shadow anchored while sprite lifts gently on stride bob
        const place = computeSpriteGroundPlacement({ x: 14, y: 14 }, 1.4);
        assert.ok(place.spriteY < place.anchorY);
        assert.equal(place.depth, project({ x: 14, y: 14 }).y + 1);
    });

    it('distributes residents naturally across independent role activities on a fresh world and across all day phases', () => {
        const world = createInitialWorldState();
        const hs = world.homeSettlement;
        const grid = occupancy(hs.buildings);

        // Fresh world (dayProgress = 0): all 4 residents occupy distinct, widely distributed clearing domains
        const dawnPlans = hs.residents.map((_, i) => resolveResidentActivityPlan(hs, grid, i, 0));
        assert.equal(dawnPlans[0].activity, 'morning-wagon-check');
        assert.equal(dawnPlans[1].activity, 'morning-timber-check');
        assert.equal(dawnPlans[2].activity, 'morning-wild-greens');
        assert.equal(dawnPlans[3].activity, 'morning-road-watch');

        // Minimum pairwise screen separation at dawn must be wide (>= 150 px), proving zero clumping at BEDS
        for (let i = 0; i < dawnPlans.length; i++) {
            assert.equal(canStand(grid, dawnPlans[i].destination.x, dawnPlans[i].destination.y), true);
            for (let j = i + 1; j < dawnPlans.length; j++) {
                const pi = project(dawnPlans[i].destination);
                const pj = project(dawnPlans[j].destination);
                const distPx = Math.hypot(pi.x - pj.x, pi.y - pj.y);
                assert.ok(
                    distPx >= 150,
                    `Residents ${hs.residents[i].id} and ${hs.residents[j].id} started too close: ${distPx.toFixed(1)}px`
                );
            }
        }

        // Midday / Evening work beats keep Nell and Ives on separate foraging territories and stay walkable even with new buildings
        const expandedBuildings = [
            ...hs.buildings,
            creating('b1', 'dwelling', { x: 15, y: 8 }),
            creating('b2', 'garden', { x: 17, y: 14 })
        ];
        expandedBuildings[2].level = 1;
        expandedBuildings[2].reserved = 0;
        const expandedGrid = occupancy(expandedBuildings);
        const expandedView = {
            buildings: expandedBuildings,
            residents: [
                ...hs.residents,
                { id: 'eda', job: 'forage' },
                { id: 'kit', job: 'deadwood' }
            ]
        };

        for (const progress of [0.0, 0.14, 0.35, 0.62, 0.92]) {
            const plans = expandedView.residents.map((_, i) =>
                resolveResidentActivityPlan(expandedView, expandedGrid, i, progress)
            );
            for (const plan of plans) {
                assert.equal(canStand(expandedGrid, plan.destination.x, plan.destination.y), true);
            }
            // Even during Hearth gathering (0.92), residents form a spaced ring (>= 45px apart) rather than overlapping
            for (let i = 0; i < plans.length; i++) {
                for (let j = i + 1; j < plans.length; j++) {
                    const pi = project(plans[i].destination);
                    const pj = project(plans[j].destination);
                    const sep = Math.hypot(pi.x - pj.x, pi.y - pj.y);
                    assert.ok(
                        sep >= 42,
                        `Residents ${i} and ${j} overlap at progress=${progress}: ${sep.toFixed(1)}px`
                    );
                }
            }
        }

        // Deterministic reload parity: identical progress always yields identical beat and destination
        const beatA = activityBeatForResident(0.42, 2);
        const beatB = activityBeatForResident(0.42, 2);
        assert.equal(beatA, beatB);
        assert.deepEqual(
            resolveResidentActivityPlan(hs, grid, 2, 0.42),
            resolveResidentActivityPlan(hs, grid, 2, 0.42)
        );
    });

    it('delivers frame-rate independent movement, immediate settler first-step stride, clean 180-degree reversals, and full-day autonomy without sticking or clipping', () => {
        const world = createInitialWorldState();
        const hs = world.homeSettlement;
        const grid = occupancy(hs.buildings);

        // 1. Frame-rate independence: walking 1.0s at 60fps (16ms), 30fps (33ms), and 20fps (50ms) travels ~same distance
        const runForOneSecond = dtMs => {
            const st = createLocomotionState({ x: 12.0, y: 14.5 }, 'E');
            const steps = Math.round(1000 / dtMs);
            for (let i = 0; i < steps; i++) {
                stepCharacterMotor(st, { kind: 'directional', screenX: 1, screenY: 0 }, PROTAGONIST_MOVEMENT_CONFIG, grid, dtMs);
            }
            const p0 = project({ x: 12.0, y: 14.5 });
            const p1 = project(st.foot);
            return Math.hypot(p1.x - p0.x, p1.y - p0.y);
        };
        const d60 = runForOneSecond(16);
        const d30 = runForOneSecond(33);
        const d20 = runForOneSecond(50);
        assert.ok(Math.abs(d60 - d30) < 8, `60fps (${d60.toFixed(1)}) vs 30fps (${d30.toFixed(1)}) diverged`);
        assert.ok(Math.abs(d60 - d20) < 12, `60fps (${d60.toFixed(1)}) vs 20fps (${d20.toFixed(1)}) diverged`);

        // 2. Sharp 180-degree reversal (E -> W) commits cleanly without strobing through N/S intermediate frames
        const rev = createLocomotionState({ x: 14.5, y: 14.5 }, 'E');
        for (let i = 0; i < 15; i++) {
            stepCharacterMotor(rev, { kind: 'directional', screenX: 1, screenY: 0 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
        }
        assert.equal(rev.facing, 'E');
        const reversalFacings = new Set();
        for (let i = 0; i < 20; i++) {
            stepCharacterMotor(rev, { kind: 'directional', screenX: -1, screenY: 0 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
            reversalFacings.add(rev.facing);
        }
        assert.equal(rev.facing, 'W');
        assert.equal(reversalFacings.has('S'), false, '180-degree E->W reversal must not flash S');
        assert.equal(reversalFacings.has('N'), false, '180-degree E->W reversal must not flash N');

        // 3. Settler first-step stride switches immediately off resting Row 0 on movement start (zero initial slide)
        const settler = createLocomotionState({ x: 13.0, y: 14.5 }, 'S');
        const idlePose = resolveSettlerLocomotionPose(settler, 4, 1, false, 0, false);
        assert.equal(idlePose.frame, 1); // Row 0, col 1
        for (let i = 0; i < 4; i++) {
            stepCharacterMotor(settler, { kind: 'directional', screenX: 0, screenY: 1 }, SETTLER_MOVEMENT_CONFIG, grid, 20);
        }
        assert.equal(settler.moving, true);
        const firstStepPose = resolveSettlerLocomotionPose(settler, 4, 1, false, 80, false);
        assert.equal(firstStepPose.frame, 5, 'First step should immediately enter Row 1 (col 1 -> frame 5) to avoid sliding on Row 0');
        assert.ok(firstStepPose.bobOffsetPx > 0);

        // 4. Full-day multi-transition autonomy simulation (Morning -> Midday -> Evening -> Hearth)
        // Verify zero clipping through buildings/trees, zero stuck states, and every settler reaches Hearth cleanly.
        const actors = hs.residents.map((r, i) => {
            const init = resolveResidentActivityPlan(hs, grid, i, 0);
            return {
                id: r.id,
                motor: createLocomotionState(init.destination, 'S'),
                stage: init.stage,
                beat: init.beat,
                goalDest: init.destination,
                goalAnchor: init.focus
            };
        });

        // Step across 0.0 -> 0.96 in 240 simulated ticks representing transitions across the full day
        for (let step = 0; step < 240; step++) {
            const progress = Math.min(0.96, (step / 239) * 0.96);
            const peers = actors.map(a => ({ id: a.id, foot: a.motor.foot, moving: a.motor.moving }));
            for (let i = 0; i < actors.length; i++) {
                const a = actors[i];
                const plan = resolveResidentActivityPlan(hs, grid, i, progress);
                if (a.stage !== plan.stage || a.beat !== plan.beat) {
                    const changed = Math.hypot(plan.destination.x - a.goalDest.x, plan.destination.y - a.goalDest.y) > 0.25;
                    a.stage = plan.stage;
                    a.beat = plan.beat;
                    a.goalAnchor = plan.focus;
                    if (changed) {
                        a.goalDest = plan.destination;
                        const path = findPath(grid, a.motor.foot, plan.destination, {
                            radius: SETTLER_MOVEMENT_CONFIG.collisionRadius
                        });
                        assignLocomotionPath(a.motor, path ?? []);
                    }
                }
                // Run 5 locomotion sub-ticks per progress sample (200ms real locomotion per sample)
                for (let sub = 0; sub < 5; sub++) {
                    stepCharacterMotor(
                        a.motor,
                        { kind: 'follow-path', faceOnArrive: a.goalAnchor },
                        SETTLER_MOVEMENT_CONFIG,
                        grid,
                        40,
                        peers,
                        a.id
                    );
                    assert.equal(canStand(grid, a.motor.foot.x, a.motor.foot.y), true,
                        `Resident ${a.id} clipped obstacle at step=${step}`);
                }
            }
        }
        // Settle at Hearth (progress 0.96) and verify all 4 settlers arrived peacefully around the cookfire
        for (let settle = 0; settle < 120; settle++) {
            const peers = actors.map(a => ({ id: a.id, foot: a.motor.foot, moving: a.motor.moving }));
            for (const a of actors) {
                stepCharacterMotor(
                    a.motor,
                    { kind: 'follow-path', faceOnArrive: a.goalAnchor },
                    SETTLER_MOVEMENT_CONFIG,
                    grid,
                    40,
                    peers,
                    a.id
                );
            }
        }
        for (const a of actors) {
            assert.equal(a.motor.arrived, true, `Resident ${a.id} failed to arrive cleanly at Hearth`);
            assert.equal(a.motor.moving, false, `Resident ${a.id} still sliding after arriving at Hearth`);
        }
    });

    it('ships valid dedicated multi-directional walk sheets for founding settlers while keeping legacy sheets intact', () => {
        const readPngDims = relPath => {
            const png = readFileSync(new URL(relPath, import.meta.url));
            assert.equal(png.toString('ascii', 1, 4), 'PNG', `${relPath} must be PNG`);
            return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
        };

        for (const [id, spec] of Object.entries(DEDICATED_SETTLER_SHEETS)) {
            const dims = readPngDims(`../public/founding/${spec.assetKey}.png`);
            assert.equal(dims.width, spec.frameWidth * spec.columns, `${id} sheet width`);
            assert.equal(dims.height, spec.frameHeight * spec.rows, `${id} sheet height`);
        }
        // Legacy sheets stay untouched for DialogueView portraits and Eda/Kit fallback
        assert.deepEqual(readPngDims('../public/founding/people.png'), { width: 384, height: 448 });
        assert.deepEqual(readPngDims('../public/founding/neighbours.png'), { width: 288, height: 448 });
    });

    it('resolves protagonist back-walk alternation, braking-tail settle, and calm NPC walk-to-idle-to-work transitions', () => {
        const grid = defaultGrid();

        // 1. Protagonist walking directly North (away from camera) traverses [strideA, passing, strideB, passing] on Row 4
        const northWalker = createLocomotionState({ x: 14.5, y: 16.5 }, 'N');
        const northCols = [];
        for (let i = 0; i < 45; i++) {
            stepCharacterMotor(northWalker, { kind: 'directional', screenX: 0, screenY: -1 }, PROTAGONIST_MOVEMENT_CONFIG, grid, 16);
            const pose = resolveProtagonistLocomotionPose(northWalker, 'idle', i * 16);
            assert.equal(Math.floor(pose.frame / 4), 4, 'North walk must stay on Row 4');
            assert.equal(pose.flipX, false, 'Straight-back N walk must never flip horizontally');
            const col = pose.frame % 4;
            if (northCols[northCols.length - 1] !== col) northCols.push(col);
        }
        assert.ok(northCols.includes(1) && northCols.includes(0) && northCols.includes(2),
            `North walk should alternate strideA, passing, strideB: got [${northCols.join(',')}]`);

        // 2. Braking-tail settle gathers feet cleanly into neutral col 0 before coming to rest
        const braking = resolveProtagonistLocomotionPose(
            { facing: 'N', moving: true, stridePhase: 2.3, speedRatio: 0.18 },
            null,
            0
        );
        assert.equal(braking.frame, 16, 'Braking tail should settle into Row 4 col 0 neutral stance');
        assert.equal(braking.bobOffsetPx, 0);

        // 3. All four founding settlers use full 6-row five-dir sheets (0=S, 1=SE/SW, 2=E/W, 3=NE/NW, 4=N, 5=Work/Carry)
        const dirChecks = [
            ['S',  0, false],
            ['SE', 3, false],
            ['SW', 3, true],
            ['E',  6, false],
            ['W',  6, true],
            ['NE', 9, false],
            ['NW', 9, true],
            ['N',  12, false]
        ];
        for (const [id, spec] of Object.entries(DEDICATED_SETTLER_SHEETS)) {
            assert.equal(spec.layout, 'five-dir', `${id} must use five-dir 8-direction layout`);
            assert.equal(spec.rows, 6);
            assert.equal(spec.workRow, 5);
            for (const [facing, expectedIdleFrame, expectedFlip] of dirChecks) {
                const pose = resolveDedicatedSettlerLocomotionPose(
                    { facing, moving: false, stridePhase: 0, speedRatio: 0 },
                    spec,
                    false,
                    0
                );
                assert.equal(pose.frame, expectedIdleFrame, `${id} idle ${facing}`);
                assert.equal(pose.flipX, expectedFlip, `${id} flipX ${facing}`);
            }
        }

        const oren = DEDICATED_SETTLER_SHEETS.oren;
        const mara = DEDICATED_SETTLER_SHEETS.mara;
        // Full 3-frame alternating cycle on Oren North (Row 4): beats 0,1,2,3 -> cols 1,0,2,0 -> frames 13,12,14,12
        const orenNorthCycle = [0.2, 1.2, 2.2, 3.2].map(p =>
            resolveDedicatedSettlerLocomotionPose({ facing: 'N', moving: true, stridePhase: p, speedRatio: 1 }, oren, false, 0)
        );
        assert.deepEqual(orenNorthCycle.map(p => p.frame), [13, 12, 14, 12]);
        assert.equal(orenNorthCycle.every(p => p.flipX === false), true);
        // Oren SE & E also run full 3-frame alternating cycles
        assert.deepEqual(
            [0.2, 1.2, 2.2, 3.2].map(p =>
                resolveDedicatedSettlerLocomotionPose({ facing: 'SE', moving: true, stridePhase: p, speedRatio: 1 }, oren, false, 0).frame
            ),
            [4, 3, 5, 3]
        );
        // Mara SE, E, and NE run full 3-frame alternating cycles [1, 0, 2, 0]
        assert.deepEqual(
            [0.2, 1.2, 2.2, 3.2].map(p =>
                resolveDedicatedSettlerLocomotionPose({ facing: 'SE', moving: true, stridePhase: p, speedRatio: 1 }, mara, false, 0).frame
            ),
            [4, 3, 5, 3]
        );
        assert.deepEqual(
            [0.2, 1.2, 2.2, 3.2].map(p =>
                resolveDedicatedSettlerLocomotionPose({ facing: 'E', moving: true, stridePhase: p, speedRatio: 1 }, mara, false, 0).frame
            ),
            [7, 6, 8, 6]
        );
        assert.deepEqual(
            [0.2, 1.2, 2.2, 3.2].map(p =>
                resolveDedicatedSettlerLocomotionPose({ facing: 'NE', moving: true, stridePhase: p, speedRatio: 1 }, mara, false, 0).frame
            ),
            [10, 9, 11, 9]
        );
        // Mara straight-back N runs clean 2-pose passing cadence on Row 4: [13, 12, 13, 12]
        assert.deepEqual(
            [0.2, 1.2, 2.2, 3.2].map(p =>
                resolveDedicatedSettlerLocomotionPose({ facing: 'N', moving: true, stridePhase: p, speedRatio: 1 }, mara, false, 0).frame
            ),
            [13, 12, 13, 12]
        );
        // Mara Row 5 provisions-carrying pose
        const maraCarry = resolveDedicatedSettlerLocomotionPose(
            { facing: 'E', moving: false, stridePhase: 0, speedRatio: 0 },
            mara,
            true,
            100,
            SETTLER_WORK_SETTLE_MS
        );
        assert.equal(maraCarry.frame, 15);

        // Verify three-dir dominant-vector fallback still prevents shallow NE/NW sideways crab-shuffling for any 3-dir sheet
        const mockThreeDir = {
            assetKey: 'settler-test',
            frameWidth: 96,
            frameHeight: 112,
            columns: 3,
            rows: 4,
            layout: 'three-dir',
            workRow: 3,
            altStrideRows: [true, true, true],
            workFacesLeft: false
        };
        const shallowNe = resolveDedicatedSettlerLocomotionPose(
            { facing: 'NE', facingX: 0.91, facingY: -0.41, moving: true, stridePhase: 0.2, speedRatio: 1 },
            mockThreeDir,
            false,
            0
        );
        assert.equal(Math.floor(shallowNe.frame / 3), 1, 'Shallow NE travel uses side-profile Row 1 instead of crab-walking flat-back');
        assert.equal(shallowNe.flipX, false);

        const shallowNw = resolveDedicatedSettlerLocomotionPose(
            { facing: 'NW', facingX: -0.91, facingY: -0.41, moving: true, stridePhase: 0.2, speedRatio: 1 },
            mockThreeDir,
            false,
            0
        );
        assert.equal(Math.floor(shallowNw.frame / 3), 1, 'Shallow NW travel uses mirrored side-profile Row 1');
        assert.equal(shallowNw.flipX, true);

        const steepNe = resolveDedicatedSettlerLocomotionPose(
            { facing: 'NE', facingX: 0.35, facingY: -0.94, moving: true, stridePhase: 0.2, speedRatio: 1 },
            mockThreeDir,
            false,
            0
        );
        assert.equal(Math.floor(steepNe.frame / 3), 2, 'Steep northward NE travel uses back-facing Row 2');
        assert.equal(steepNe.flipX, false);

        // Work-to-walk straighten-up release holds upright col 0 briefly while accelerating out of work
        const departingWork = resolveDedicatedSettlerLocomotionPose(
            { facing: 'E', moving: true, stridePhase: 0.1, speedRatio: 0.25 },
            oren,
            false,
            0,
            { leavingWorkMs: SETTLER_WORK_RELEASE_MS }
        );
        assert.equal(departingWork.frame, 6, 'Departing work posture should straighten upright (Row 2 col 0) before stepping into strideA');
        assert.equal(departingWork.bobOffsetPx, 0);

        // Grounded idle breathing & work-settle posture scaling stay exact 1.0 when walking and subtle when idle/working
        assert.deepEqual(computeGroundedPostureScale(true, false, 1000, 0), { scaleX: 1, scaleY: 1 });
        const idleBreath = computeGroundedPostureScale(false, false, 1000, 0);
        assert.ok(idleBreath.scaleY > 0.98 && idleBreath.scaleY < 1.02 && idleBreath.scaleY !== 1);
        const workSettle = computeGroundedPostureScale(false, true, 0, SETTLER_WORK_SETTLE_MS + 90);
        assert.ok(workSettle.scaleY < 1.0 && workSettle.scaleY > 0.97, 'Entering work applies brief grounded weight settle');

        // 4. Calm walk -> upright stand (arrivedIdleMs < 380) -> Row 5 working posture (arrivedIdleMs >= 380)
        const justArrived = resolveDedicatedSettlerLocomotionPose(
            { facing: 'E', moving: false, stridePhase: 0, speedRatio: 0 },
            oren,
            true,
            100,
            SETTLER_WORK_SETTLE_MS - 100
        );
        assert.equal(justArrived.frame, 6, 'Settler should stand upright briefly after arriving before raising tools');

        const settledWorking = resolveDedicatedSettlerLocomotionPose(
            { facing: 'E', moving: false, stridePhase: 0, speedRatio: 0 },
            oren,
            true,
            100,
            SETTLER_WORK_SETTLE_MS
        );
        assert.equal(settledWorking.frame, 15, 'Settler enters Row 5 col 0 working pose after settle pause');
        assert.equal(settledWorking.flipX, false);

        // Ives Row 5 working sprite faces left by default, so facing East flips cleanly toward his workstation
        const ivesWorkingEast = resolveDedicatedSettlerLocomotionPose(
            { facing: 'E', moving: false, stridePhase: 0, speedRatio: 0 },
            DEDICATED_SETTLER_SHEETS.ives,
            true,
            100,
            SETTLER_WORK_SETTLE_MS
        );
        assert.equal(ivesWorkingEast.frame, 15);
        assert.equal(ivesWorkingEast.flipX, true);
    });
});
