import {
    canStand,
    ensureClearPosition,
    PLAYER_RADIUS,
    project,
    type Point
} from '../founding/Clearing.ts';
import {
    facingFromScreenDelta,
    type FacingDirection
} from '../founding/Protagonist.ts';

/**
 * Character-specific locomotion tuning.
 * All speeds and radii are expressed in projected screen pixels so horizontal,
 * vertical, and all four diagonal directions stay visually consistent despite
 * the skewed clearing grid (`project()`).
 */
export interface MovementConfig {
    /** Maximum horizontal ground speed in projected screen pixels per second. */
    readonly maxSpeedPx: number;
    /** Subtle 3/4 top-down vertical ground ratio (e.g. 0.86 keeps N/S spatial depth natural while keeping all diagonals symmetric). */
    readonly verticalScale: number;
    /** Acceleration rate in screen pixels per second^2. */
    readonly accelerationPx: number;
    /** Deceleration rate in screen pixels per second^2 when stopping or braking. */
    readonly decelerationPx: number;
    /** Velocity steering rate (higher = tighter, snappier direction changes). */
    readonly turnResponsiveness: number;
    /** Collision half-extent in grid units passed to `canStand`. */
    readonly collisionRadius: number;
    /** Distance in screen pixels from final waypoint where smooth braking begins. */
    readonly arrivalSlowRadiusPx: number;
    /** Distance in screen pixels within which a destination is considered reached. */
    readonly arrivalStopRadiusPx: number;
    /** Distance in screen pixels within which an intermediate waypoint advances smoothly without stopping. */
    readonly waypointAdvanceRadiusPx: number;
    /** Ground pixels displaced per walk animation beat (drives 1:1 foot-to-ground sync). */
    readonly strideBeatPx: number;
    /** Angular hysteresis deadband (degrees) preventing rapid facing flicker near octant borders. */
    readonly facingHysteresisDeg: number;
    /** Soft personal-space radius (screen px) used to prevent actors stacking on identical pixels. */
    readonly separationRadiusPx: number;
    /** Strength of gentle personal-space steering (px/sec). */
    readonly separationStrengthPx: number;
}

export const PROTAGONIST_MOVEMENT_CONFIG: MovementConfig = Object.freeze({
    maxSpeedPx: 168,
    verticalScale: 0.86,
    accelerationPx: 1220,
    decelerationPx: 1480,
    turnResponsiveness: 16,
    collisionRadius: PLAYER_RADIUS,
    arrivalSlowRadiusPx: 42,
    arrivalStopRadiusPx: 5,
    waypointAdvanceRadiusPx: 18,
    strideBeatPx: 21,
    facingHysteresisDeg: 9,
    separationRadiusPx: 0,
    separationStrengthPx: 0
});

export const SETTLER_MOVEMENT_CONFIG: MovementConfig = Object.freeze({
    maxSpeedPx: 86,
    verticalScale: 0.86,
    accelerationPx: 460,
    decelerationPx: 540,
    turnResponsiveness: 9.5,
    collisionRadius: PLAYER_RADIUS,
    arrivalSlowRadiusPx: 34,
    arrivalStopRadiusPx: 6,
    waypointAdvanceRadiusPx: 16,
    strideBeatPx: 17,
    facingHysteresisDeg: 11,
    separationRadiusPx: 46,
    separationStrengthPx: 42
});

export type MovementIntent =
    | { readonly kind: 'directional'; readonly screenX: number; readonly screenY: number }
    | { readonly kind: 'follow-path'; readonly faceOnArrive?: Point }
    | { readonly kind: 'stop'; readonly faceToward?: Point };

export interface PeerBody {
    readonly id: string;
    readonly foot: Point;
    readonly moving: boolean;
}

export interface CharacterLocomotionState {
    /** Authoritative foot coordinate in clearing grid space. */
    foot: Point;
    /** Current smoothed ground velocity in projected screen pixels/sec. */
    velX: number;
    velY: number;
    /** Actual post-collision speed achieved during the last step (px/sec). */
    speedPx: number;
    /** Normalized actual speed ratio `[0, 1]` relative to `config.maxSpeedPx` for animation scaling. */
    speedRatio: number;
    /** True when the character is genuinely translating across the ground. */
    moving: boolean;
    /** Current 8-direction compass facing (smoothed with angular hysteresis). */
    facing: FacingDirection;
    /** Continuous screen-space facing unit vector (used for interaction cones and smooth turning). */
    facingX: number;
    facingY: number;
    /** Displacement-driven continuous stride cycle `[0, 4)` synced 1:1 with ground distance moved. */
    stridePhase: number;
    /** Active navigation path waypoints in grid coordinates. */
    path: Point[];
    /** Current waypoint index along `path`. */
    waypointIndex: number;
    /** True when the most recent path reached its destination. */
    arrived: boolean;
    /** Consecutive milliseconds spent unable to make progress along a path (prevents permanent obstacle pinning). */
    stuckMs: number;
    /** Brief timer holding diagonal facing when player releases two diagonal keys slightly unevenly. */
    diagonalGraceMs: number;
    /** Last active diagonal facing during grace window. */
    lastDiagonalFacing: FacingDirection | null;
}

const DIRECTION_ANGLES: Readonly<Record<FacingDirection, number>> = Object.freeze({
    E: 0,
    SE: Math.PI / 4,
    S: Math.PI / 2,
    SW: (3 * Math.PI) / 4,
    W: Math.PI,
    NW: (-3 * Math.PI) / 4,
    N: -Math.PI / 2,
    NE: -Math.PI / 4
});

const DIAGONALS = new Set<FacingDirection>(['NE', 'NW', 'SE', 'SW']);

function normalizeAngle(rad: number): number {
    let a = rad;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
}

/**
 * Exact inverse Jacobian of `Clearing.project(p)`:
 *   dScreenX = 49 * dx - 12 * dy
 *   dScreenY = 34 * dy
 * Converts a projected screen-space displacement `(sx, sy)` into clearing grid
 * displacement `(dx, dy)` with zero diagonal distortion.
 */
export function screenDeltaToWorldDelta(screenDx: number, screenDy: number): Point {
    const dy = screenDy / 34;
    const dx = (screenDx + 12 * dy) / 49;
    return { x: dx, y: dy };
}

/**
 * Projects a clearing world-space delta `(dx, dy)` into screen pixels.
 */
export function worldDeltaToScreenDelta(dx: number, dy: number): Point {
    return {
        x: dx * 49 - dy * 12,
        y: dy * 34
    };
}

/**
 * Creates a clean initial locomotion state at `foot`, facing `initialFacing`.
 */
export function createLocomotionState(
    foot: Point,
    initialFacing: FacingDirection = 'S'
): CharacterLocomotionState {
    const angle = DIRECTION_ANGLES[initialFacing];
    return {
        foot: { x: foot.x, y: foot.y },
        velX: 0,
        velY: 0,
        speedPx: 0,
        speedRatio: 0,
        moving: false,
        facing: initialFacing,
        facingX: Math.cos(angle),
        facingY: Math.sin(angle),
        stridePhase: 0,
        path: [],
        waypointIndex: 0,
        arrived: true,
        stuckMs: 0,
        diagonalGraceMs: 0,
        lastDiagonalFacing: null
    };
}

/**
 * Assigns a new smoothed navigation path to a character without resetting
 * existing momentum (allowing smooth turns when re-clicking mid-stride).
 */
export function assignLocomotionPath(
    state: CharacterLocomotionState,
    waypoints: readonly Point[]
): void {
    state.path = waypoints.map(p => ({ x: p.x, y: p.y }));
    state.waypointIndex = 0;
    state.arrived = waypoints.length === 0;
    state.stuckMs = 0;
}

export function clearLocomotionPath(state: CharacterLocomotionState): void {
    state.path = [];
    state.waypointIndex = 0;
    state.arrived = true;
    state.stuckMs = 0;
}

/**
 * Snaps a character cleanly to a new teleport/reconcile position (e.g. after
 * loading a save or schedule catch-up) and clears residual momentum.
 */
export function teleportLocomotion(
    state: CharacterLocomotionState,
    foot: Point,
    facing?: FacingDirection
): void {
    state.foot = { x: foot.x, y: foot.y };
    state.velX = 0;
    state.velY = 0;
    state.speedPx = 0;
    state.speedRatio = 0;
    state.moving = false;
    state.stridePhase = 0;
    clearLocomotionPath(state);
    if (facing) {
        setLocomotionFacing(state, facing);
    }
}

export function setLocomotionFacing(
    state: CharacterLocomotionState,
    facing: FacingDirection
): void {
    const angle = DIRECTION_ANGLES[facing];
    state.facing = facing;
    state.facingX = Math.cos(angle);
    state.facingY = Math.sin(angle);
    state.diagonalGraceMs = 0;
    state.lastDiagonalFacing = null;
}

export function faceLocomotionToward(
    state: CharacterLocomotionState,
    target: Point
): void {
    const s = worldDeltaToScreenDelta(target.x - state.foot.x, target.y - state.foot.y);
    const len = Math.hypot(s.x, s.y);
    if (len < 0.01) return;
    state.facingX = s.x / len;
    state.facingY = s.y / len;
    state.facing = facingFromScreenDelta(s.x, s.y, state.facing);
    state.diagonalGraceMs = 0;
    state.lastDiagonalFacing = null;
}

function steerFacingAngle(
    state: CharacterLocomotionState,
    tx: number,
    ty: number,
    blend: number
): boolean {
    const currentAngle = Math.atan2(state.facingY, state.facingX);
    const targetAngle = Math.atan2(ty, tx);
    const diff = normalizeAngle(targetAngle - currentAngle);
    // Deliberate sharp reversal (> 120 deg, e.g. immediate E -> W key switch):
    // commit decisively without strobing through 3 unrelated intermediate octants.
    if (Math.abs(diff) > (120 * Math.PI) / 180) {
        state.facingX = tx;
        state.facingY = ty;
        return true;
    }
    const nextAngle = normalizeAngle(currentAngle + diff * blend);
    state.facingX = Math.cos(nextAngle);
    state.facingY = Math.sin(nextAngle);
    return false;
}

/**
 * Resolves 8-direction facing from a screen-space vector with angular
 * hysteresis around the 45-degree octant boundaries so slight curves or
 * diagonal key releases never cause visual chatter.
 */
function resolveFacingWithHysteresis(
    screenX: number,
    screenY: number,
    current: FacingDirection,
    hysteresisDeg: number
): FacingDirection {
    if (Math.hypot(screenX, screenY) < 0.01) return current;
    const candidate = facingFromScreenDelta(screenX, screenY, current);
    if (candidate === current) return current;

    const inputAngle = Math.atan2(screenY, screenX);
    const currentCenter = DIRECTION_ANGLES[current];
    const diff = Math.abs(normalizeAngle(inputAngle - currentCenter));
    const keepThreshold = Math.PI / 8 + (hysteresisDeg * Math.PI) / 180;
    return diff < keepThreshold ? current : candidate;
}

/**
 * Attempts to apply a projected screen-space displacement with clean collision
 * resolution and natural wall/corner sliding so characters never snag harshly
 * on tile edges or run in place against obstacles.
 */
function moveWithCollision(
    grid: Uint8Array,
    foot: Point,
    screenDx: number,
    screenDy: number,
    radius: number
): { next: Point; movedScreenX: number; movedScreenY: number; blocked: boolean } {
    const startScreen = project(foot);
    const worldStep = screenDeltaToWorldDelta(screenDx, screenDy);
    const candidateX = foot.x + worldStep.x;
    const candidateY = foot.y + worldStep.y;

    // 1. Direct unobstructed move
    if (canStand(grid, candidateX, candidateY, radius)) {
        const next = { x: candidateX, y: candidateY };
        const endScreen = project(next);
        return {
            next,
            movedScreenX: endScreen.x - startScreen.x,
            movedScreenY: endScreen.y - startScreen.y,
            blocked: false
        };
    }

    // 2. Try clean sliding along screen-horizontal, screen-vertical, or grid-axis tangents
    //    and pick whichever candidate advances furthest in the intended screen direction.
    const wantLen = Math.hypot(screenDx, screenDy) || 1;
    const dirX = screenDx / wantLen;
    const dirY = screenDy / wantLen;

    const horizontalStep = screenDeltaToWorldDelta(screenDx, 0);
    const verticalStep = screenDeltaToWorldDelta(0, screenDy);

    const probes: Point[] = [
        { x: foot.x + worldStep.x, y: foot.y },
        { x: foot.x, y: foot.y + worldStep.y },
        { x: foot.x + horizontalStep.x, y: foot.y + horizontalStep.y },
        { x: foot.x + verticalStep.x, y: foot.y + verticalStep.y }
    ];

    // Subtle corner-easing nudge when grazing a single blocked tile corner while moving mostly cardinally
    const nudge = Math.min(0.06, wantLen / 49);
    probes.push(
        { x: foot.x + worldStep.x, y: foot.y + nudge },
        { x: foot.x + worldStep.x, y: foot.y - nudge },
        { x: foot.x + nudge, y: foot.y + worldStep.y },
        { x: foot.x - nudge, y: foot.y + worldStep.y }
    );

    let best: Point | null = null;
    let bestScore = 0.05;
    for (const p of probes) {
        if (!canStand(grid, p.x, p.y, radius)) continue;
        const ps = project(p);
        const mx = ps.x - startScreen.x;
        const my = ps.y - startScreen.y;
        const progress = mx * dirX + my * dirY;
        if (progress > bestScore) {
            bestScore = progress;
            best = p;
        }
    }

    if (best) {
        const endScreen = project(best);
        return {
            next: best,
            movedScreenX: endScreen.x - startScreen.x,
            movedScreenY: endScreen.y - startScreen.y,
            blocked: true
        };
    }

    return {
        next: { x: foot.x, y: foot.y },
        movedScreenX: 0,
        movedScreenY: 0,
        blocked: true
    };
}

/**
 * Advances a single character's shared locomotion engine by `dtMs` milliseconds.
 *
 * Handles:
 *  - Normalized 8-direction speed with symmetric diagonals
 *  - Smooth acceleration, turning, and braking deceleration
 *  - Waypoint following with smooth corner transitions and arrival braking
 *  - Gentle personal-space separation between active peers
 *  - Collision-aware sliding (never running in place against obstacles)
 *  - Displacement-synchronized stride phase and subtle vertical step bob
 *  - Hysteresis-stabilized 8-direction facing
 */
export function stepCharacterMotor(
    state: CharacterLocomotionState,
    intent: MovementIntent,
    config: MovementConfig,
    grid: Uint8Array,
    dtMs: number,
    peers: readonly PeerBody[] = [],
    selfId = ''
): void {
    const dt = Math.max(0, Math.min(0.05, dtMs / 1000));
    if (dt <= 0) return;

    if (!canStand(grid, state.foot.x, state.foot.y, config.collisionRadius)) {
        state.foot = ensureClearPosition(grid, state.foot, config.collisionRadius);
    }

    // 1. Determine desired screen-space velocity from character controller intent.
    let desiredVx = 0;
    let desiredVy = 0;
    let hasActiveInput = false;
    let explicitFacePoint: Point | undefined;

    if (intent.kind === 'directional') {
        const mag = Math.hypot(intent.screenX, intent.screenY);
        if (mag > 0.01) {
            hasActiveInput = true;
            const nx = intent.screenX / mag;
            const ny = intent.screenY / mag;
            desiredVx = nx * config.maxSpeedPx;
            desiredVy = ny * config.maxSpeedPx * config.verticalScale;

            // Track brief diagonal grace so releasing W+D 1-2 frames apart doesn't snap facing on stop.
            const rawDir = facingFromScreenDelta(nx, ny, state.facing);
            if (DIAGONALS.has(rawDir)) {
                state.lastDiagonalFacing = rawDir;
                state.diagonalGraceMs = 95;
            }
        }
    } else if (intent.kind === 'follow-path') {
        while (state.waypointIndex < state.path.length) {
            const wp = state.path[state.waypointIndex];
            const isFinal = state.waypointIndex === state.path.length - 1;
            const deltaS = worldDeltaToScreenDelta(wp.x - state.foot.x, wp.y - state.foot.y);
            const distPx = Math.hypot(deltaS.x, deltaS.y);
            const reach = isFinal ? config.arrivalStopRadiusPx : config.waypointAdvanceRadiusPx;

            if (distPx <= reach) {
                state.waypointIndex++;
                if (isFinal) {
                    state.arrived = true;
                    explicitFacePoint = intent.faceOnArrive;
                }
                continue;
            }

            hasActiveInput = true;
            state.arrived = false;
            const dirX = deltaS.x / distPx;
            const dirY = deltaS.y / distPx;
            // Smooth arrival braking curve when approaching the final destination
            const speedScale = isFinal && distPx < config.arrivalSlowRadiusPx
                ? Math.max(0.22, distPx / config.arrivalSlowRadiusPx)
                : 1.0;
            // Apply symmetric 3/4 vertical perspective scaling based on angle
            const angleSpeed = config.maxSpeedPx / Math.hypot(dirX, dirY / config.verticalScale);
            const targetSpeed = angleSpeed * speedScale;
            desiredVx = dirX * targetSpeed;
            desiredVy = dirY * targetSpeed;
            break;
        }
        // Keep orienting smoothly toward the destination landmark even after braking finishes
        if (state.waypointIndex >= state.path.length) {
            state.arrived = true;
            explicitFacePoint = intent.faceOnArrive;
        }
    } else {
        explicitFacePoint = intent.faceToward;
    }

    if (state.diagonalGraceMs > 0) {
        state.diagonalGraceMs = Math.max(0, state.diagonalGraceMs - dtMs);
        if (state.diagonalGraceMs === 0) state.lastDiagonalFacing = null;
    }

    // 2. Subtle personal-space separation steering (keeps autonomous settlers from stacking on identical pixels).
    if (config.separationRadiusPx > 0 && config.separationStrengthPx > 0 && peers.length > 0) {
        const myScreen = project(state.foot);
        let sepX = 0;
        let sepY = 0;
        for (const peer of peers) {
            if (peer.id === selfId) continue;
            const ps = project(peer.foot);
            const ox = myScreen.x - ps.x;
            const oy = myScreen.y - ps.y;
            const d = Math.hypot(ox, oy);
            if (d > 0.01 && d < config.separationRadiusPx) {
                const push = (1 - d / config.separationRadiusPx) * config.separationStrengthPx;
                sepX += (ox / d) * push;
                sepY += (oy / d) * push;
            } else if (d <= 0.01) {
                // Deterministic tie-breaker when two actors start on identical coordinates
                const hash = (selfId.charCodeAt(0) || 1) - (peer.id.charCodeAt(0) || 0);
                sepX += (hash >= 0 ? 1 : -1) * config.separationStrengthPx * 0.6;
            }
        }
        // Only apply separation while actively moving OR when genuinely overlapping too tightly (<~20px),
        // preventing standing settlers from nervously shuffling sideways whenever a neighbor walks past.
        if (hasActiveInput || Math.hypot(sepX, sepY) > config.separationStrengthPx * 0.55) {
            desiredVx += sepX;
            desiredVy += sepY;
            const maxAllowed = config.maxSpeedPx * 1.08;
            const total = Math.hypot(desiredVx, desiredVy);
            if (total > maxAllowed) {
                desiredVx = (desiredVx / total) * maxAllowed;
                desiredVy = (desiredVy / total) * maxAllowed;
            }
        }
    }

    // 3. Smooth acceleration, turning, and deceleration integration.
    const desiredSpeed = Math.hypot(desiredVx, desiredVy);
    const currentSpeed = Math.hypot(state.velX, state.velY);

    if (desiredSpeed > 1) {
        const deltaVx = desiredVx - state.velX;
        const deltaVy = desiredVy - state.velY;
        const deltaLen = Math.hypot(deltaVx, deltaVy);
        // Combine smooth steering responsiveness with bounded acceleration
        const blend = 1 - Math.exp(-config.turnResponsiveness * dt);
        const maxDelta = Math.max(config.accelerationPx * dt, deltaLen * blend);
        if (deltaLen <= maxDelta || deltaLen < 0.001) {
            state.velX = desiredVx;
            state.velY = desiredVy;
        } else {
            state.velX += (deltaVx / deltaLen) * maxDelta;
            state.velY += (deltaVy / deltaLen) * maxDelta;
        }
    } else if (currentSpeed > 0.01) {
        const drop = config.decelerationPx * dt;
        if (currentSpeed <= drop) {
            state.velX = 0;
            state.velY = 0;
        } else {
            const scale = (currentSpeed - drop) / currentSpeed;
            state.velX *= scale;
            state.velY *= scale;
        }
    } else {
        state.velX = 0;
        state.velY = 0;
    }

    // 4. Apply collision-aware displacement.
    const stepScreenX = state.velX * dt;
    const stepScreenY = state.velY * dt;
    let movedPx = 0;
    let movedScreenX = 0;
    let movedScreenY = 0;

    if (Math.hypot(stepScreenX, stepScreenY) > 0.001) {
        const resolved = moveWithCollision(
            grid,
            state.foot,
            stepScreenX,
            stepScreenY,
            config.collisionRadius
        );
        state.foot = resolved.next;
        movedScreenX = resolved.movedScreenX;
        movedScreenY = resolved.movedScreenY;
        movedPx = Math.hypot(movedScreenX, movedScreenY);

        if (resolved.blocked) {
            // Match internal velocity to actual post-collision slide so momentum never builds into walls
            state.velX = movedScreenX / dt;
            state.velY = movedScreenY / dt;
        }
    }

    // 5. Compute actual ground speed, stuck-path safety, & displacement-driven stride phase.
    state.speedPx = movedPx / dt;
    state.speedRatio = Math.min(1, state.speedPx / Math.max(1, config.maxSpeedPx));
    const minMovingSpeedPx = Math.max(10, config.maxSpeedPx * 0.14);
    state.moving = state.speedPx >= minMovingSpeedPx;

    if (intent.kind === 'follow-path' && hasActiveInput && movedPx < 0.15) {
        state.stuckMs += dtMs;
        if (state.stuckMs >= 450) {
            clearLocomotionPath(state);
            state.velX = 0;
            state.velY = 0;
            state.speedPx = 0;
            state.speedRatio = 0;
            state.moving = false;
            explicitFacePoint = intent.faceOnArrive;
        }
    } else {
        state.stuckMs = 0;
    }

    if (state.moving) {
        state.stridePhase = (state.stridePhase + movedPx / config.strideBeatPx) % 4;
    } else if (state.speedPx < 2) {
        state.stridePhase = 0;
    }

    // 6. Update directional facing cleanly (velocity-driven while moving, explicit turn when stopped).
    if (state.moving) {
        const fx = hasActiveInput ? (movedScreenX * 0.65 + desiredVx * dt * 0.35) : movedScreenX;
        const fy = hasActiveInput ? (movedScreenY * 0.65 + desiredVy * dt * 0.35) : movedScreenY;
        const flen = Math.hypot(fx, fy);
        if (flen > 0.01) {
            const turnBlend = 1 - Math.exp(-config.turnResponsiveness * 1.35 * dt);
            const reversed = steerFacingAngle(state, fx / flen, fy / flen, turnBlend);

            // Preserve diagonal facing during brief uneven key-release grace window
            const shouldHoldDiagonal =
                !reversed &&
                intent.kind === 'directional' &&
                state.diagonalGraceMs > 0 &&
                state.lastDiagonalFacing !== null &&
                desiredSpeed < config.maxSpeedPx * 0.5;
            if (!shouldHoldDiagonal) {
                state.facing = reversed
                    ? facingFromScreenDelta(state.facingX, state.facingY, state.facing)
                    : resolveFacingWithHysteresis(
                        state.facingX,
                        state.facingY,
                        state.facing,
                        config.facingHysteresisDeg
                    );
            }
        }
    } else if (explicitFacePoint) {
        const delta = worldDeltaToScreenDelta(
            explicitFacePoint.x - state.foot.x,
            explicitFacePoint.y - state.foot.y
        );
        const len = Math.hypot(delta.x, delta.y);
        if (len > 0.05) {
            const turnBlend = 1 - Math.exp(-14 * dt);
            const reversed = steerFacingAngle(state, delta.x / len, delta.y / len, turnBlend);
            state.facing = reversed
                ? facingFromScreenDelta(state.facingX, state.facingY, state.facing)
                : resolveFacingWithHysteresis(
                    state.facingX,
                    state.facingY,
                    state.facing,
                    config.facingHysteresisDeg * 0.5
                );
        }
    }
}
