import {
    canStand,
    cellId,
    centre,
    HEIGHT,
    PLAYER_RADIUS,
    project,
    walkable,
    WIDTH,
    type Point
} from '../founding/Clearing.ts';

export interface PathOptions {
    /** Collision radius used when validating diagonal corner clearance and smoothing. */
    readonly radius?: number;
    /** Whether to run line-of-sight string-pulling to eliminate staircase zigzags. */
    readonly smooth?: boolean;
}

const NEIGHBORS: readonly [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
];

function projectedDistance(a: Point, b: Point): number {
    const pa = project(a);
    const pb = project(b);
    return Math.hypot(pb.x - pa.x, pb.y - pa.y);
}

/**
 * Checks whether a character with the given collision radius can walk in a
 * straight line from `a` to `b` without grazing any blocked tile.
 */
export function hasLineOfSight(
    grid: Uint8Array,
    a: Point,
    b: Point,
    radius = PLAYER_RADIUS
): boolean {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 0.01) return canStand(grid, b.x, b.y, radius);
    const steps = Math.max(2, Math.ceil(dist / 0.14));
    for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        if (!canStand(grid, x, y, radius)) return false;
    }
    return true;
}

/**
 * Collapses a raw grid path into natural straight segments by skipping
 * unnecessary intermediate tile centres whenever direct collision-free line of
 * sight exists.
 */
export function smoothPath(
    grid: Uint8Array,
    start: Point,
    rawWaypoints: readonly Point[],
    radius = PLAYER_RADIUS
): Point[] {
    if (rawWaypoints.length <= 1) {
        return rawWaypoints.map(p => ({ ...p }));
    }
    const result: Point[] = [];
    let anchor: Point = { ...start };
    let idx = 0;

    while (idx < rawWaypoints.length) {
        let furthest = idx;
        for (let probe = rawWaypoints.length - 1; probe > idx; probe--) {
            if (hasLineOfSight(grid, anchor, rawWaypoints[probe], radius)) {
                furthest = probe;
                break;
            }
        }
        const chosen = { ...rawWaypoints[furthest] };
        result.push(chosen);
        anchor = chosen;
        idx = furthest + 1;
    }

    return result;
}

/**
 * 8-directional A* pathfinder weighted by true projected screen distance
 * (avoiding skewed grid distortion) with strict corner-cutting prevention and
 * optional line-of-sight string-pulling.
 *
 * Returns a smooth sequence of waypoints ending at the exact walkable `to`
 * destination (or `null` when unreachable). Does NOT prepend the starting cell
 * centre, preventing backward jolts on click-to-move or route re-planning.
 */
export function findPath(
    grid: Uint8Array,
    from: Point,
    to: Point,
    options: PathOptions = {}
): Point[] | null {
    const radius = options.radius ?? PLAYER_RADIUS;
    const shouldSmooth = options.smooth !== false;

    if (!walkable(grid, from.x, from.y) || !walkable(grid, to.x, to.y)) {
        return null;
    }

    const goal: Point = canStand(grid, to.x, to.y, radius)
        ? { x: to.x, y: to.y }
        : centre(to);

    if (!canStand(grid, goal.x, goal.y, radius)) {
        // Destination tile is walkable but tight against an edge; nudge to centre.
        if (!walkable(grid, Math.floor(to.x), Math.floor(to.y))) return null;
    }

    // Fast path: direct clear walk in open ground.
    if (shouldSmooth && hasLineOfSight(grid, from, goal, radius)) {
        return [goal];
    }

    const startCell = cellId(from.x, from.y);
    const endCell = cellId(goal.x, goal.y);
    if (startCell === endCell) {
        return [goal];
    }

    const total = WIDTH * HEIGHT;
    const gScore = new Float64Array(total).fill(Infinity);
    const fScore = new Float64Array(total).fill(Infinity);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const inOpen = new Uint8Array(total);
    const open: number[] = [startCell];

    const goalPos = centre(goal);
    gScore[startCell] = 0;
    fScore[startCell] = projectedDistance(centre(from), goalPos);
    inOpen[startCell] = 1;

    while (open.length > 0) {
        // Select lowest-f node (grid has <= 1,378 cells so linear scan is <0.05ms).
        let bestIdx = 0;
        let current = open[0];
        let bestF = fScore[current];
        for (let i = 1; i < open.length; i++) {
            const candidate = open[i];
            if (fScore[candidate] < bestF) {
                bestF = fScore[candidate];
                current = candidate;
                bestIdx = i;
            }
        }

        if (current === endCell) {
            const raw: Point[] = [];
            for (let n = endCell; n !== startCell && n !== -1; n = cameFrom[n]) {
                raw.push(centre({ x: n % WIDTH, y: Math.floor(n / WIDTH) }));
            }
            raw.reverse();
            if (raw.length > 0) {
                raw[raw.length - 1] = goal;
            } else {
                raw.push(goal);
            }
            return shouldSmooth ? smoothPath(grid, from, raw, radius) : raw;
        }

        open[bestIdx] = open[open.length - 1];
        open.pop();
        inOpen[current] = 0;
        closed[current] = 1;

        const cx = current % WIDTH;
        const cy = Math.floor(current / WIDTH);
        const currentPoint = centre({ x: cx, y: cy });

        for (const [ox, oy] of NEIGHBORS) {
            const nx = cx + ox;
            const ny = cy + oy;
            if (nx < 0 || nx >= WIDTH || ny < 0 || ny >= HEIGHT) continue;
            const nCell = nx + WIDTH * ny;
            if (closed[nCell] || grid[nCell] !== 1) continue;

            // Strict corner clearance: diagonal step requires both orthogonal flank tiles walkable.
            if (ox !== 0 && oy !== 0) {
                if (grid[cx + ox + WIDTH * cy] !== 1 || grid[cx + WIDTH * (cy + oy)] !== 1) {
                    continue;
                }
            }

            const neighborPoint = centre({ x: nx, y: ny });
            const stepCost = projectedDistance(currentPoint, neighborPoint);
            const tentativeG = gScore[current] + stepCost;

            if (tentativeG < gScore[nCell]) {
                cameFrom[nCell] = current;
                gScore[nCell] = tentativeG;
                fScore[nCell] = tentativeG + projectedDistance(neighborPoint, goalPos);
                if (!inOpen[nCell]) {
                    open.push(nCell);
                    inOpen[nCell] = 1;
                }
            }
        }
    }

    return null;
}
