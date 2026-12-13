import type { HexCoordinate, HexGrid } from './HexGrid.ts';
import { findHexPath } from './HexPathfinding.ts';
import { passMovementCost } from './StrategicGeography.ts';
import { hexDistance } from './StrategicLocations.ts';
import type { WorldTile } from './WorldGenerator.ts';

export interface FrontierPass {
    readonly id: number;
    readonly rangeId: number;
    readonly approaches: readonly [HexCoordinate, HexCoordinate];
    readonly route: readonly HexCoordinate[];
    readonly basinIds: readonly [number, number];
    readonly regionIds: readonly [string, string];
    readonly crossingCost: number;
    readonly alternativeCost: number | null;
}

interface Crossing {
    first: number;
    second: number;
    route: WorldTile[];
    score: number;
}

const location = ({ col, row }: HexCoordinate) => ({ col, row });
const MAX_PASS_STEP = 0.16;

/** Measure the traversable land with the ridge still closed. */
export function findLowlandBasins(tiles: readonly WorldTile[], grid: HexGrid<WorldTile>) {
    const membership = new Map<WorldTile, number>();
    const basins: WorldTile[][] = [];
    for (const tile of tiles) {
        if (!tile.traversable || membership.has(tile)) continue;
        const basin = [tile];
        const id = basins.length;
        membership.set(tile, id);
        for (let i = 0; i < basin.length; i++) {
            for (const neighbor of grid.getNeighbors(basin[i])) {
                if (!neighbor.traversable || membership.has(neighbor)) continue;
                membership.set(neighbor, id);
                basin.push(neighbor);
            }
        }
        basins.push(basin);
    }
    return { basins, membership };
}

/** Fill isolated pockets of summit terrain that the noise classified as lowland. */
export function consolidateHighPockets(basins: readonly WorldTile[][], grid: HexGrid<WorldTile>): boolean {
    let changed = false;
    for (const basin of basins) {
        if (basin.length > 4 || basin.some(tile => tile.elevation < 0.65)) continue;
        if (!basin.some(tile => grid.getNeighbors(tile).some(neighbor => neighbor.terrain === 'Mountain'))) continue;
        for (const tile of basin) tile.terrain = 'Mountain';
        changed = true;
    }
    return changed;
}

/** Trace opposing approaches through the same mountain range, favoring short, low saddles. */
export function openFrontierPasses(
    tiles: readonly WorldTile[],
    grid: HexGrid<WorldTile>,
    { basins, membership }: ReturnType<typeof findLowlandBasins>,
    updateSlopes: () => void
): Omit<FrontierPass, 'regionIds'>[] {
    const index = (tile: WorldTile) => tile.col * grid.height + tile.row;
    const previous = new Map<WorldTile, WorldTile>();
    const origins = new Map(membership);
    const costs = new Float64Array(tiles.length).fill(Infinity);
    const queue: WorldTile[][] = [tiles.filter(tile => membership.has(tile))];
    for (const tile of queue[0]) costs[index(tile)] = 0;
    for (let cost = 0; cost < queue.length; cost++) {
        for (const tile of queue[cost] ?? []) {
            if (costs[index(tile)] !== cost) continue;
            for (const next of grid.getNeighbors(tile)) {
                if (next.terrain !== 'Mountain') continue;
                const nextCost = cost + 10 + Math.round(next.elevation * 12 + Math.abs(next.elevation - tile.elevation) * 30);
                if (nextCost >= costs[index(next)]) continue;
                costs[index(next)] = nextCost;
                previous.set(next, tile);
                origins.set(next, origins.get(tile)!);
                (queue[nextCost] ??= []).push(next);
            }
        }
    }

    const approach = (tile: WorldTile) => {
        const route = [tile];
        while (previous.has(tile)) {
            tile = previous.get(tile)!;
            route.push(tile);
        }
        return route;
    };
    const candidates: Crossing[] = [];
    for (const tile of tiles) {
        const first = origins.get(tile);
        if (first === undefined) continue;
        for (const next of grid.getNeighbors(tile)) {
            const second = origins.get(next);
            if (index(tile) >= index(next) || second === undefined || first === second) continue;
            const route = [...approach(tile).reverse(), ...approach(next)];
            candidates.push({ first, second, route, score: costs[index(tile)] + costs[index(next)] +
                Math.abs(tile.elevation - next.elevation) * 30 });
        }
    }
    candidates.sort((a, b) => a.score - b.score);

    const chosen: Crossing[] = [];
    const tryOpen = (candidate: Crossing, required: boolean) => {
        const { route, first, second } = candidate;
        const start = route[0];
        const end = route[route.length - 1];
        if (route.some(tile => tile.mountainPassId !== null)) return;
        const averageRise = Math.abs(end.elevation - start.elevation) / (route.length - 1);
        if (averageRise > MAX_PASS_STEP) return;
        const crest = Math.min(0.07, (MAX_PASS_STEP - averageRise) * (route.length - 1) / Math.PI);
        const alternative = findHexPath(grid, start, end);
        if (required !== (alternative.status === 'unreachable')) return;
        if (alternative.status === 'found') {
            if (Math.min(basins[first].length, basins[second].length) < 20 ||
                chosen.some(pass => pass.route.some(tile => hexDistance(tile, start) < 5))) return;
            const estimatedCost = route.slice(1, -1).reduce((sum, tile) => sum + passMovementCost(tile), end.movementCost!);
            if (alternative.totalMovementCost < estimatedCost + 5) return;
        }
        for (const [i, tile] of route.entries()) {
            tile.mountainPassId = chosen.length;
            if (i === 0 || i === route.length - 1) continue;
            // Grade the saddle between its approaches, retaining a small crest.
            const fraction = i / (route.length - 1);
            tile.elevation = start.elevation * (1 - fraction) + end.elevation * fraction + Math.sin(Math.PI * fraction) * crest;
            tile.traversable = true;
            tile.isMountainPass = true;
            tile.movementCost = passMovementCost(tile);
            tile.defenceModifier = 0.55;
        }
        chosen.push(candidate);
    };
    for (const candidate of candidates) tryOpen(candidate, true);
    for (const candidate of candidates) tryOpen(candidate, false);
    updateSlopes();
    for (const tile of tiles) if (tile.isMountainPass) tile.movementCost = passMovementCost(tile);

    // Measure the actual detour against the final network with only this crossing closed.
    return chosen.map(({ route, first, second }, id) => {
        const start = route[0], end = route[route.length - 1];
        const mountain = route.slice(1, -1);
        mountain.forEach(tile => { tile.traversable = false; });
        const alternative = findHexPath(grid, start, end);
        mountain.forEach(tile => { tile.traversable = true; });
        return {
            id, rangeId: mountain[0].mountainRangeId!,
            approaches: [location(start), location(end)], route: route.map(location),
            basinIds: [first, second],
            crossingCost: route.slice(1).reduce((sum, tile) => sum + tile.movementCost!, 0),
            alternativeCost: alternative.totalMovementCost
        };
    });
}
