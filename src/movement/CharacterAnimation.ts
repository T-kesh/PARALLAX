import { project, type Point } from '../founding/Clearing.ts';
import {
    PROTAGONIST_SPEC,
    type FacingDirection,
    type ProtagonistAction
} from '../founding/Protagonist.ts';
import type { CharacterLocomotionState } from './CharacterMotor.ts';

export interface CharacterSpritePose {
    readonly frame: number;
    readonly flipX: boolean;
    readonly facing: FacingDirection;
    /** Animation-cycle-synchronized subtle vertical lift in pixels (`0` when planted/idle). */
    readonly bobOffsetPx: number;
}

export interface SpriteGroundPlacement {
    readonly x: number;
    readonly spriteY: number;
    readonly anchorY: number;
    readonly shadowX: number;
    readonly shadowY: number;
    readonly shadowWidth: number;
    readonly shadowHeight: number;
    readonly depth: number;
}

/** Calm upright settle pause (ms) after arriving at a workstation before raising tools/loads. */
export const SETTLER_WORK_SETTLE_MS = 380;
/** Brief upright straighten-up transition (ms) when departing from work/carry posture into walking. */
export const SETTLER_WORK_RELEASE_MS = 140;

export type SettlerDirectionLayout = 'five-dir' | 'three-dir';

export interface DedicatedSettlerSheetSpec {
    readonly assetKey: string;
    readonly frameWidth: number;
    readonly frameHeight: number;
    readonly columns: number;
    readonly rows: number;
    /**
     * - `'five-dir'`: 6 rows [0=S, 1=SE/SW, 2=E/W, 3=NE/NW, 4=N, 5=Work/Carry] — full 8-direction parity.
     * - `'three-dir'`: 4 rows [0=S, 1=E/W, 2=N, 3=Work/Carry] — balanced dominant-vector directional mapping.
     */
    readonly layout: SettlerDirectionLayout;
    /** Row index holding the working/carrying posture (`5` for five-dir, `3` for three-dir). */
    readonly workRow: number;
    /** Whether each canonical walk row carries distinct left/right strides in cols 1 & 2. */
    readonly altStrideRows: readonly boolean[];
    /** True when the copied workRow col 0 working sprite faces left by default (e.g. Ives). */
    readonly workFacesLeft: boolean;
}

export interface SettlerPoseOptions {
    /** Milliseconds spent standing calmly at destination after arrival (enables 380ms settle before work). */
    readonly arrivedIdleMs?: number;
    /** Remaining milliseconds in upright straighten-up release when departing work/carry into walk. */
    readonly leavingWorkMs?: number;
    /** Previously rendered directional row (`0..4`) used for angular hysteresis on diagonal boundaries. */
    readonly previousRow?: number;
}

export interface GroundedPostureScale {
    readonly scaleX: number;
    readonly scaleY: number;
}

/**
 * Dedicated 6-row × 3-col eight-directional spritesheets for all four founding settlers:
 *   Row 0: South (front)          [idle, strideA, strideB]
 *   Row 1: Southeast (flip SW)    [idle, strideA, strideB]
 *   Row 2: East (side, flip W)    [idle, strideA, strideB]
 *   Row 3: Northeast (flip NW)    [idle, strideA, strideB]
 *   Row 4: North (straight back)  [idle, strideA, strideB]
 *   Row 5: Work / carry           [workingPose, calmRest]
 * Legacy `people.png` and `neighbours.png` remain untouched for dialogue portraits
 * and later-arriving settlers (Eda, Kit).
 */
export const DEDICATED_SETTLER_SHEETS: Readonly<Record<string, DedicatedSettlerSheetSpec>> = Object.freeze({
    mara: Object.freeze({
        assetKey: 'settler-mara',
        frameWidth: 96,
        frameHeight: 112,
        columns: 3,
        rows: 6,
        layout: 'five-dir',
        workRow: 5,
        altStrideRows: [false, true, true, true, false] as const,
        workFacesLeft: false
    }),
    oren: Object.freeze({
        assetKey: 'settler-oren',
        frameWidth: 96,
        frameHeight: 112,
        columns: 3,
        rows: 6,
        layout: 'five-dir',
        workRow: 5,
        altStrideRows: [true, true, true, false, true] as const,
        workFacesLeft: false
    }),
    nell: Object.freeze({
        assetKey: 'settler-nell',
        frameWidth: 96,
        frameHeight: 112,
        columns: 3,
        rows: 6,
        layout: 'five-dir',
        workRow: 5,
        altStrideRows: [true, false, false, false, true] as const,
        workFacesLeft: false
    }),
    ives: Object.freeze({
        assetKey: 'settler-ives',
        frameWidth: 96,
        frameHeight: 112,
        columns: 3,
        rows: 6,
        layout: 'five-dir',
        workRow: 5,
        altStrideRows: [true, false, false, false, false] as const,
        workFacesLeft: true
    })
});

const PROTAGONIST_DIRECTION_MAP: Readonly<Record<FacingDirection, { readonly row: number; readonly flipX: boolean }>> = Object.freeze({
    S:  { row: 0, flipX: false },
    SE: { row: 1, flipX: false },
    SW: { row: 1, flipX: true },
    E:  { row: 2, flipX: false },
    W:  { row: 2, flipX: true },
    NE: { row: 3, flipX: false },
    NW: { row: 3, flipX: true },
    N:  { row: 4, flipX: false }
});

/** Exact 5-row canonical direction map for full 8-direction settler sheets (mirrors protagonist layout). */
const FIVE_DIR_SETTLER_MAP: Readonly<Record<FacingDirection, { readonly row: 0 | 1 | 2 | 3 | 4; readonly flipX: boolean }>> = Object.freeze({
    S:  { row: 0, flipX: false },
    SE: { row: 1, flipX: false },
    SW: { row: 1, flipX: true },
    E:  { row: 2, flipX: false },
    W:  { row: 2, flipX: true },
    NE: { row: 3, flipX: false },
    NW: { row: 3, flipX: true },
    N:  { row: 4, flipX: false }
});

/**
 * Resolves a 3-row (`0=S, 1=E/W, 2=N`) directional row from facing and continuous
 * screen-space velocity/facing vector using balanced 90-degree quadrants with angular
 * hysteresis. Prevents shallow NE/NW travel from locking onto straight-back `N` and
 * causing sideways crab-shuffling, while keeping pure S and N unflipped so props stay consistent.
 */
function resolveThreeDirRow(
    facing: FacingDirection,
    facingX: number | undefined,
    facingY: number | undefined,
    previousRow?: number
): { readonly row: 0 | 1 | 2; readonly flipX: boolean } {
    if (facing === 'S') return { row: 0, flipX: false };
    if (facing === 'N') return { row: 2, flipX: false };
    if (facing === 'E') return { row: 1, flipX: false };
    if (facing === 'W') return { row: 1, flipX: true };

    const isWest = facing === 'SW' || facing === 'NW';
    const isNorth = facing === 'NE' || facing === 'NW';
    const verticalRow: 0 | 2 = isNorth ? 2 : 0;

    if (typeof facingX === 'number' && typeof facingY === 'number' && Math.hypot(facingX, facingY) > 0.01) {
        const absX = Math.abs(facingX);
        const absY = Math.abs(facingY);
        // Apply subtle hysteresis around the 45° diagonal split so curved paths never flicker
        // while still switching cleanly off straight-back N when turning onto a 45° NE/NW edge.
        const preferVertical = previousRow === verticalRow
            ? absY >= absX - 0.06
            : absY > absX + 0.06;
        if (preferVertical) {
            return { row: verticalRow, flipX: false };
        }
    }

    // Default for true ~45° diagonals (where screen horizontal motion exceeds vertical due to 0.86 verticalScale):
    // side-profile facing along the horizontal travel direction reads naturally without sideways crab-shuffling.
    return { row: 1, flipX: isWest };
}

/** 4-beat passing walk cycle: [strideA, passing/neutral, strideB, passing/neutral]. */
const FULL_WALK_COLS: readonly number[] = [1, 0, 2, 0];
/** 2-pose passing cadence for rows with one stride pose + neutral idle (identical step rhythm). */
const TWO_POSE_WALK_COLS: readonly number[] = [1, 0, 1, 0];

/**
 * Resolves the protagonist's sprite frame and subtle passing-stance lift directly
 * from shared locomotion state. Walking frames synchronize 1:1 with real ground
 * displacement (`state.stridePhase`) so feet never slide or run in place.
 */
export function resolveProtagonistLocomotionPose(
    state: Pick<CharacterLocomotionState, 'facing' | 'moving' | 'stridePhase' | 'speedRatio'>,
    actionOverride: Exclude<ProtagonistAction, 'walk'> | null,
    timeMs: number
): CharacterSpritePose {
    const { row, flipX } = PROTAGONIST_DIRECTION_MAP[state.facing];
    let col = 0;
    let bobOffsetPx = 0;

    if (state.moving) {
        // On the final braking tail after walking, gather feet into the neutral passing stance
        // so stops settle naturally instead of freezing mid-wide-stride.
        if (state.speedRatio < 0.22 && state.stridePhase >= 0.5) {
            col = 0;
            bobOffsetPx = 0;
        } else {
            const beat = Math.floor(state.stridePhase) % FULL_WALK_COLS.length;
            col = FULL_WALK_COLS[beat];
            // Grounded 0.42px passing-stance lift peaks softly on passing beats (1 & 3)
            // and plants firmly (0px) at stride contact (beats 0 & 2).
            const passingArc = Math.max(0, -Math.cos(state.stridePhase * Math.PI));
            bobOffsetPx = passingArc * 0.42 * state.speedRatio;
        }
    } else if (actionOverride === 'interact') {
        col = 3;
    } else if (actionOverride === 'work') {
        const safeTime = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : 0;
        const phase = Math.floor(safeTime / PROTAGONIST_SPEC.workBeatMs) % 3;
        col = phase === 2 ? 0 : 3;
    }

    return {
        frame: row * PROTAGONIST_SPEC.columns + col,
        flipX,
        facing: state.facing,
        bobOffsetPx
    };
}

/**
 * Resolves a founding settler's pose from their dedicated multi-directional spritesheet:
 *   - Supports full 5-direction (6-row) and 3-direction (4-row) sheets under one unified pipeline
 *   - Dedicated upright idle frames in every canonical direction
 *   - Braking-tail settle into neutral passing stance before stopping
 *   - Smooth `walk -> upright stand (380ms) -> working/carrying` and `work -> straighten (140ms) -> walk` transitions
 */
export function resolveDedicatedSettlerLocomotionPose(
    state: Pick<CharacterLocomotionState, 'facing' | 'moving' | 'stridePhase' | 'speedRatio'> &
        Partial<Pick<CharacterLocomotionState, 'facingX' | 'facingY'>>,
    spec: DedicatedSettlerSheetSpec,
    working: boolean,
    timeMs: number,
    optionsOrIdleMs: number | SettlerPoseOptions = SETTLER_WORK_SETTLE_MS
): CharacterSpritePose {
    const opts: SettlerPoseOptions = typeof optionsOrIdleMs === 'number'
        ? { arrivedIdleMs: optionsOrIdleMs }
        : optionsOrIdleMs;
    const arrivedIdleMs = opts.arrivedIdleMs ?? SETTLER_WORK_SETTLE_MS;
    const leavingWorkMs = opts.leavingWorkMs ?? 0;

    const dir = spec.layout === 'five-dir'
        ? FIVE_DIR_SETTLER_MAP[state.facing]
        : resolveThreeDirRow(state.facing, state.facingX, state.facingY, opts.previousRow);

    let row: number = dir.row;
    let col = 0;
    let flipX = dir.flipX;
    let bobOffsetPx = 0;

    if (state.moving) {
        // Brief upright straighten-up when departing a crouched/carrying work posture,
        // or braking-tail foot gather when decelerating smoothly to a halt.
        const straighteningOutOfWork = leavingWorkMs > 0 && state.speedRatio < 0.35;
        const brakingTailSettle = state.speedRatio < 0.22 && state.stridePhase >= 0.5;
        if (straighteningOutOfWork || brakingTailSettle) {
            col = 0;
            bobOffsetPx = 0;
        } else {
            const cycle = spec.altStrideRows[dir.row] ? FULL_WALK_COLS : TWO_POSE_WALK_COLS;
            const beat = Math.floor(state.stridePhase) % cycle.length;
            col = cycle[beat];
            const passingArc = Math.max(0, -Math.cos(state.stridePhase * Math.PI));
            bobOffsetPx = passingArc * 0.38 * state.speedRatio;
        }
    } else if (working && arrivedIdleMs >= SETTLER_WORK_SETTLE_MS) {
        const safeTime = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : 0;
        // Steady working/carrying posture with an unhurried upright breather every ~7.2 seconds
        const breather = Math.floor(safeTime / 2400) % 4 === 3;
        if (!breather) {
            row = spec.workRow;
            col = 0;
            const wantsLeft = state.facing === 'W' || state.facing === 'SW' || state.facing === 'NW';
            flipX = spec.workFacesLeft ? !wantsLeft : wantsLeft;
        }
    }

    return {
        frame: row * spec.columns + col,
        flipX,
        facing: state.facing,
        bobOffsetPx
    };
}

/**
 * Computes restrained, ground-anchored breathing and work-settle posture scaling
 * (applied around `originY = 0.99` so boots remain 100% locked to the ground):
 *   - Moving: exact `1.0 / 1.0` (zero squash-stretch distortion while striding)
 *   - Standing idle: slow ~4.0s breath (`+1.2%` height / `-0.4%` width) staggered per resident
 *   - Entering work/carry: subtle `180ms` grounded weight-settle dip (`0.985 -> 1.000`) plus calm steady work breath
 */
export function computeGroundedPostureScale(
    moving: boolean,
    inWorkPose: boolean,
    timeMs: number,
    arrivedIdleMs: number,
    phaseOffsetMs = 0
): GroundedPostureScale {
    if (moving) {
        return { scaleX: 1, scaleY: 1 };
    }
    const safeTime = Number.isFinite(timeMs) ? timeMs : 0;
    if (inWorkPose) {
        const sinceWork = Math.max(0, arrivedIdleMs - SETTLER_WORK_SETTLE_MS);
        // Subtle grounded crouch-settle right as tools/materials are lifted (0..180ms)
        const settleDip = sinceWork < 180
            ? Math.sin((sinceWork / 180) * Math.PI) * 0.016
            : 0;
        const workBreath = Math.sin((safeTime + phaseOffsetMs) * 0.0022) * 0.009;
        return {
            scaleX: 1 + settleDip * 0.5 - workBreath * 0.35,
            scaleY: 1 - settleDip + workBreath
        };
    }
    // Restrained ~4.0s calm breathing wave while standing upright (feet remain locked at originY=0.99)
    const breath = Math.sin((safeTime + phaseOffsetMs) * 0.00157);
    return {
        scaleX: 1 - breath * 0.004,
        scaleY: 1 + breath * 0.012
    };
}

/**
 * Resolves a settler NPC's sprite frame and grounded lift from shared locomotion
 * state using the legacy 4-row `people.png` / `neighbours.png` spritesheets
 * (used for later-arriving Fen settlers Eda and Kit):
 *   Row 0: idle / front stride A
 *   Row 1: front stride B (triggered immediately on movement start to prevent first-step slide)
 *   Row 2: back-facing walk/idle (orientation locked on pure N, stepped with restrained lift)
 *   Row 3: working / carrying posture
 */
export function resolveSettlerLocomotionPose(
    state: Pick<CharacterLocomotionState, 'facing' | 'facingX' | 'moving' | 'stridePhase' | 'speedRatio'> &
        Partial<Pick<CharacterLocomotionState, 'facingY'>>,
    sheetColumns: number,
    column: number,
    working: boolean,
    timeMs: number,
    previousFlipX = false
): CharacterSpritePose {
    const facing = state.facing;
    // Only use static back Row 2 when genuinely heading steeply Northward; shallow NE/NW keeps front-side stride
    const hasVec = typeof state.facingY === 'number' && Math.hypot(state.facingX, state.facingY) > 0.01;
    const isBack = facing === 'N' || (
        (facing === 'NE' || facing === 'NW') && (!hasVec || Math.abs(state.facingY!) > Math.abs(state.facingX) + 0.12)
    );

    // Determine horizontal orientation cleanly from facing with hysteresis on pure N/S
    let flipX = previousFlipX;
    if (facing === 'W' || facing === 'SW' || facing === 'NW') {
        flipX = true;
    } else if (facing === 'E' || facing === 'SE' || facing === 'NE') {
        flipX = false;
    } else if (!isBack && Math.abs(state.facingX) > 0.22) {
        flipX = state.facingX < 0;
    }

    let row = 0;
    let bobOffsetPx = 0;
    if (working && !state.moving) {
        const safeTime = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : 0;
        row = Math.floor(safeTime / 2400) % 4 !== 3 ? 3 : 0;
    } else if (isBack) {
        row = 2;
        if (state.moving && !(state.speedRatio < 0.22 && state.stridePhase >= 0.5)) {
            // Single-frame back pose gets a restrained 1-arc-per-step lift synchronized with stridePhase
            bobOffsetPx = Math.abs(Math.sin(state.stridePhase * Math.PI)) * 0.72 * state.speedRatio;
        }
    } else if (state.moving) {
        if (state.speedRatio < 0.22 && state.stridePhase >= 0.5) {
            row = 0;
            bobOffsetPx = 0;
        } else {
            // Start immediately on Row 1 (alternating off resting Row 0) so the very first step visibly lifts!
            row = (Math.floor(state.stridePhase) + 1) % 2;
            bobOffsetPx = Math.abs(Math.sin(state.stridePhase * Math.PI)) * 0.52 * state.speedRatio;
        }
    } else {
        row = 0;
    }

    return {
        frame: row * sheetColumns + column,
        flipX,
        facing,
        bobOffsetPx
    };
}

/**
 * Shared ground projection, depth sorting, animation-matched stride lift, and
 * ground-anchored shadow scaling used by both the protagonist and autonomous NPCs.
 */
export function computeSpriteGroundPlacement(
    foot: Point,
    bobOffsetPx = 0,
    baseShadowWidth = 22,
    baseShadowHeight = 7
): SpriteGroundPlacement {
    const p = project(foot);
    const lift = Math.max(0, bobOffsetPx);
    // Ground shadow stays planted on the earth and contracts imperceptibly as feet lift mid-stride
    const shadowScale = Math.max(0.88, 1 - lift * 0.04);
    return {
        x: p.x,
        spriteY: p.y - lift,
        anchorY: p.y,
        shadowX: p.x,
        shadowY: p.y - 2,
        shadowWidth: baseShadowWidth * shadowScale,
        shadowHeight: baseShadowHeight * shadowScale,
        depth: p.y + 1
    };
}
