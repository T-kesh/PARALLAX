import type { Point } from './Clearing.ts';

export type FacingDirection = 'S' | 'SE' | 'E' | 'NE' | 'N' | 'NW' | 'W' | 'SW';

export type ProtagonistAction = 'idle' | 'walk' | 'interact' | 'work';

export interface ProtagonistPose {
    readonly facing: FacingDirection;
    readonly action: ProtagonistAction;
    readonly row: number;
    readonly col: number;
    readonly frame: number;
    readonly flipX: boolean;
}

/**
 * Authoritative sprite-sheet and animation specification for the protagonist.
 *
 * Uses 5 canonical facing rows (S, SE, E, NE, N) mirrored horizontally for
 * SW, W, and NW to provide full 8-direction coverage without duplicating art.
 * Each row contains 4 frames:
 *   0 = idle / passing stance
 *   1 = walk stride A
 *   2 = walk stride B
 *   3 = interact / work posture
 */
export const PROTAGONIST_SPEC = Object.freeze({
    assetKey: 'protagonist',
    frameWidth: 96,
    frameHeight: 112,
    columns: 4,
    rows: 5,
    displayWidth: 60,
    displayHeight: 70,
    originX: 0.5,
    originY: 0.99,
    walkBeatMs: 165,
    workBeatMs: 420,
    interactHoldMs: 650
});

const DIRECTION_MAP: Readonly<Record<FacingDirection, { readonly row: number; readonly flipX: boolean }>> = Object.freeze({
    S:  { row: 0, flipX: false },
    SE: { row: 1, flipX: false },
    SW: { row: 1, flipX: true },
    E:  { row: 2, flipX: false },
    W:  { row: 2, flipX: true },
    NE: { row: 3, flipX: false },
    NW: { row: 3, flipX: true },
    N:  { row: 4, flipX: false }
});

/** Ordered octants starting at East (angle 0) going clockwise in screen space (+Y down). */
const OCTANT_DIRECTIONS: readonly FacingDirection[] = [
    'E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'
];

/** 4-beat passing walk cycle using [walkA, idle, walkB, idle] for smooth strides. */
const WALK_CYCLE_COLS: readonly number[] = [1, 0, 2, 0];

/**
 * Converts a clearing world-space delta `(dx, dy)` into the projected screen-space
 * vector matching `Clearing.project()` (`screenX = 49*dx - 12*dy`, `screenY = 34*dy`),
 * then resolves the closest of the 8 compass facing directions.
 */
export function facingFromWorldDelta(
    dx: number,
    dy: number,
    fallback: FacingDirection = 'S'
): FacingDirection {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return fallback;
    }
    const screenX = dx * 49 - dy * 12;
    const screenY = dy * 34;
    return facingFromScreenDelta(screenX, screenY, fallback);
}

/**
 * Resolves the closest of the 8 compass facing directions from a screen-space
 * direction vector (+X right, +Y down). Returns `fallback` for near-zero vectors.
 */
export function facingFromScreenDelta(
    screenX: number,
    screenY: number,
    fallback: FacingDirection = 'S'
): FacingDirection {
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) {
        return fallback;
    }
    if (Math.hypot(screenX, screenY) < 0.001) {
        return fallback;
    }
    const angle = Math.atan2(screenY, screenX); // [-PI, PI], 0 = East, +PI/2 = South
    const octant = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
    return OCTANT_DIRECTIONS[octant];
}

/**
 * Computes the facing direction from one clearing point toward another
 * (e.g., turning the protagonist smoothly toward an NPC or worksite on interaction).
 */
export function facingBetweenPoints(
    from: Point,
    to: Point,
    fallback: FacingDirection = 'S'
): FacingDirection {
    return facingFromWorldDelta(to.x - from.x, to.y - from.y, fallback);
}

/**
 * Resolves the exact spritesheet frame and horizontal flip for the protagonist's
 * current facing, action state, and animation timestamp.
 */
export function resolveProtagonistPose(
    facing: FacingDirection,
    action: ProtagonistAction,
    timeMs: number
): ProtagonistPose {
    const safeTime = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : 0;
    const { row, flipX } = DIRECTION_MAP[facing];

    let col = 0;
    if (action === 'walk') {
        const beat = Math.floor(safeTime / PROTAGONIST_SPEC.walkBeatMs) % WALK_CYCLE_COLS.length;
        col = WALK_CYCLE_COLS[beat];
    } else if (action === 'interact') {
        col = 3;
    } else if (action === 'work') {
        const phase = Math.floor(safeTime / PROTAGONIST_SPEC.workBeatMs) % 3;
        col = phase === 2 ? 0 : 3;
    }

    return {
        facing,
        action,
        row,
        col,
        frame: row * PROTAGONIST_SPEC.columns + col,
        flipX
    };
}
