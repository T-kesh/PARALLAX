export interface Point { x: number; y: number }
export type Kind = 'wagon' | 'fire' | 'dwelling' | 'garden' | 'yard';
export type Plan = Exclude<Kind, 'wagon' | 'fire'>;
export interface Building extends Point {
    id: string; kind: Kind; turned: boolean; level: number; work: number; reserved: number; helped: boolean;
}
export const DEFINITIONS = {
    wagon: { name: 'Supply wagon', cost: 0, width: 3, height: 2, effort: 0, capacity: 1, purpose: 'Inventory and the quartermaster’s ledger.' },
    fire: { name: 'Cookfire', cost: 0, width: 1, height: 1, effort: 0, capacity: 1, purpose: 'Gather the household and welcome travellers.' },
    dwelling: { name: 'Timber dwelling', cost: 4, width: 3, height: 2, effort: 3, capacity: 1, purpose: 'Two beds. A loft adds two more.' },
    garden: { name: 'Kitchen garden', cost: 3, width: 3, height: 2, effort: 2, capacity: 2, purpose: 'Each gardener harvests 5 meals per shift.' },
    yard: { name: 'Timber yard', cost: 3, width: 2, height: 2, effort: 2, capacity: 2, purpose: 'Each woodworker cuts 3 timber per shift.' }
} as const;
export const WIDTH = 26, HEIGHT = 21;
export const PLAYER_RADIUS = 0.13;
export const EXIT = { x: 2, y: 11 }, GATHER = { x: 14, y: 12 }, WOOD = { x: 5, y: 7 };
export const BERRIES = { x: 19, y: 9 }, BEDS = { x: 8, y: 14 };
export const START = { x: 11.5, y: 11.5 };
export const FIXED = [EXIT, GATHER, WOOD, BERRIES, BEDS];
export const MEADOWS = [{ x: 15, y: 8 }, { x: 9, y: 15 }, { x: 14, y: 6 }, { x: 17, y: 14 }];
export const TREES = [[2.5,5,210],[4,3.4,154],[19,2.5,181],[23.7,9,195],[24.1,15.4,182],[3,18.6,205],[21.8,19.2,193]] as const;
export function project(p: Point): Point { return { x: 66 + p.x * 49 + (HEIGHT - p.y) * 12, y: 90 + p.y * 34 }; }
export function unproject(p: Point): Point {
    const y = (p.y - 90) / 34;
    return { x: (p.x - 66 - (HEIGHT - y) * 12) / 49, y };
}
export function size(b: Pick<Building, 'kind' | 'turned'>) {
    const d = DEFINITIONS[b.kind];
    return b.turned ? { w: d.height, h: d.width } : { w: d.width, h: d.height };
}
export function door(b: Building): Point {
    const { w, h } = size(b);
    return b.turned ? { x: b.x - 1, y: b.y + h - 1 } : { x: b.x + Math.floor(w / 2), y: b.y + h };
}
export const centre = (p: Point) => ({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 });
export const cellId = (x: number, y: number) => Math.floor(x) + WIDTH * Math.floor(y);
export const WORLD_WIDTH = 1536, WORLD_HEIGHT = 1024;
export const WOODLAND_PROPS: readonly (Point & {
    frame: 0 | 1 | 2 | 3; w: number; blocks: boolean;
})[] = [];

// The grid reserves a trunk or boulder cell. Only hard bases extend the
// collision boundary beyond the reserved cell. Measure in the
// projected ground plane so a long fallen log can lie diagonally across it.
function solidBase(anchor: Point, rx: number, ry: number, angle = 0, offsetY = 0) {
    const { x, y } = project(centre(anchor));
    return { x, y: y + offsetY, cell: cellId(anchor.x, anchor.y),
        rx, ry, cos: Math.cos(angle), sin: Math.sin(angle) };
}
const solidBases = [
    // The two tents share a row, with the right-hand one pitched farther back.
    solidBase({x:6,y:13}, 41, 13, -0.16, 5),
    solidBase({x:7,y:13}, 39, 11, -0.18, -12),
    ...TREES.map(([x,y,w]) => solidBase({x,y}, w * 0.14, w * 0.07)),
    ...WOODLAND_PROPS.filter(p => p.blocks && p.frame !== 2).map(p => {
        if (p.frame === 1) return solidBase(p, p.w * 0.37, p.w * 0.09, -0.45);
        if (p.frame === 3) return solidBase(p, p.w * 0.33, p.w * 0.15);
        return solidBase(p, p.w * 0.26, p.w * 0.14, -0.08);
    })
];

function clearOfScenery(grid: Uint8Array, x: number, y: number, radius: number) {
    const p = project({x,y});
    for (const b of solidBases) {
        if (grid[b.cell] !== 0) continue;
        const dx = p.x - b.x, dy = p.y - b.y;
        if (Math.abs(dx) > b.rx + 49 * radius || Math.abs(dy) > b.rx + 34 * radius) continue;
        const u = (dx * b.cos + dy * b.sin) / (b.rx + 49 * radius);
        const v = (dy * b.cos - dx * b.sin) / (b.ry + 34 * radius);
        if (u * u + v * v < 1) return false;
    }
    return true;
}
function meadow(x: number, y: number) {
    return x >= 2 && x < WIDTH - 2 && y >= 3 && y < HEIGHT - 2 &&
        !(x < 5 && y < 6) && !(x > 21 && y > 15);
}
export function occupancy(buildings: readonly Building[]) {
    const grid = new Uint8Array(WIDTH * HEIGHT);
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) grid[cellId(x, y)] = Number(meadow(x, y));
    for (const [x,y] of TREES) grid[cellId(x,y)] = 0;
    for (const x of [6,7]) grid[cellId(x,13)] = 0;
    for (const b of buildings) {
        const { w, h } = size(b);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) grid[cellId(b.x + i, b.y + j)] = 0;
    }
    return grid;
}
export function walkable(grid: Uint8Array, x: number, y: number) {
    return x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT && grid[cellId(x, y)] === 1;
}

/** Checks whether a character's collision box is completely on walkable ground. */
export function canStand(grid: Uint8Array, x: number, y: number, radius = PLAYER_RADIUS): boolean {
    return walkable(grid, x - radius, y - radius) &&
        walkable(grid, x + radius, y - radius) &&
        walkable(grid, x - radius, y + radius) &&
        walkable(grid, x + radius, y + radius) &&
        clearOfScenery(grid, x, y, radius);
}

/**
 * Ensures a character foot position has full collision clearance from blocked
 * tiles (e.g. after a building is placed nearby or when loading an older save).
 * Returns the original point unchanged if already clear.
 */
export function ensureClearPosition(grid: Uint8Array, foot: Point, radius = PLAYER_RADIUS): Point {
    if (canStand(grid, foot.x, foot.y, radius)) {
        return { x: foot.x, y: foot.y };
    }

    // First, try nudging inside the current tile away from blocked neighbour edges.
    const cx = Math.floor(foot.x);
    const cy = Math.floor(foot.y);
    if (walkable(grid, cx, cy)) {
        const margin = radius + 0.02;
        let nx = foot.x;
        let ny = foot.y;
        if (!walkable(grid, cx - 1, cy)) nx = Math.max(nx, cx + margin);
        if (!walkable(grid, cx + 1, cy)) nx = Math.min(nx, cx + 1 - margin);
        if (!walkable(grid, cx, cy - 1)) ny = Math.max(ny, cy + margin);
        if (!walkable(grid, cx, cy + 1)) ny = Math.min(ny, cy + 1 - margin);
        if (canStand(grid, nx, ny, radius)) {
            return { x: nx, y: ny };
        }
        const mid = centre({ x: cx, y: cy });
        if (canStand(grid, mid.x, mid.y, radius)) {
            return mid;
        }
    }

    // Fallback: nearest walkable tile centre (BFS ring search).
    let best: Point | null = null;
    let bestDist = Infinity;
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            if (!walkable(grid, x, y)) continue;
            const c = centre({ x, y });
            if (!canStand(grid, c.x, c.y, radius)) continue;
            const d = Math.hypot(c.x - foot.x, c.y - foot.y);
            if (d < bestDist) {
                bestDist = d;
                best = c;
            }
        }
    }
    return best ?? { ...START };
}
export function route(grid: Uint8Array, from: Point, to: Point): Point[] | null {
    if (!walkable(grid, from.x, from.y) || !walkable(grid, to.x, to.y)) return null;
    const first = cellId(from.x, from.y), last = cellId(to.x, to.y);
    const prev = new Int16Array(grid.length).fill(-1);
    const queue = [first]; prev[first] = first;
    for (let i = 0; i < queue.length && prev[last] < 0; i++) {
        const n = queue[i];
        for (const k of [n + 1, n - 1, n + WIDTH, n - WIDTH]) {
            if (grid[k] && prev[k] === -1) { prev[k] = n; queue.push(k); }
        }
    }
    if (prev[last] < 0) return null;
    const path: Point[] = [];
    for (let n = last; n !== first; n = prev[n]) path.push(centre({ x: n % WIDTH, y: Math.floor(n / WIDTH) }));
    return path.reverse();
}
export function placementProblem(buildings: Building[], candidate: Building, people: readonly Point[]) {
    if (!Number.isInteger(candidate.x) || !Number.isInteger(candidate.y)) return 'Choose ground within the clearing.';
    const grid = occupancy(buildings), { w, h } = size(candidate);
    const pad = PLAYER_RADIUS + 0.02;
    const overlapsFixed = (p: Point) =>
        p.x >= candidate.x && p.x < candidate.x + w && p.y >= candidate.y && p.y < candidate.y + h;
    const overlapsPerson = (p: Point) =>
        p.x + pad > candidate.x && p.x - pad < candidate.x + w &&
        p.y + pad > candidate.y && p.y - pad < candidate.y + h;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = candidate.x + i, y = candidate.y + j;
        if (!walkable(grid, x, y)) return 'The footprint crosses trees or an existing building.';
        if (y === EXIT.y) return 'Keep the council road clear.';
    }
    if (FIXED.some(overlapsFixed) || people.some(overlapsPerson)) {
        return 'Leave people, sleeping places and workstations clear.';
    }
    const next = [...buildings, candidate], proposed = occupancy(next);
    for (const point of [...FIXED, ...next.map(door), ...people]) {
        if (!route(proposed, EXIT, point)) return 'Leave an open route to every entrance and workstation.';
    }
    return '';
}
