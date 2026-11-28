import type { HexCoordinate } from './HexGrid.ts';
import { hexDistance } from './StrategicLocations.ts';

/**
 * Player knowledge for one tile. `unknown` tiles have never been observed,
 * `discovered` tiles have been observed at least once, and `visible` tiles are
 * currently observed. Discovery is persistent; current visibility is transient.
 */
export type TileVisibilityState = 'unknown' | 'discovered' | 'visible';

/** Rectangular world bounds using the same col/row convention as HexGrid. */
export interface VisibilityBounds {
    readonly width: number;
    readonly height: number;
}

/**
 * Player-owned knowledge. World truth (GeneratedWorld / WorldTile) is never
 * copied or mutated here; this store only remembers which coordinates the
 * player has seen and which settlements the player knows about.
 */
export interface VisibilityUpdate {
    readonly visible: readonly HexCoordinate[];
    readonly newlyDiscovered: readonly HexCoordinate[];
    readonly lostSight: readonly HexCoordinate[];
    readonly ignored: readonly HexCoordinate[];
}

/** Tiers are generic observation-source classes, not unit capabilities. */
export type VisibilityTier = 'close' | 'standard' | 'extended';

export interface VisibilityRadiusConfig {
    readonly radii: Readonly<Record<VisibilityTier, number>>;
}

export const DEFAULT_VISIBILITY_RADII: Readonly<Record<VisibilityTier, number>> =
    Object.freeze({
        close: 1,
        standard: 2,
        extended: 3
    });

/** Stable map key matching the repository's established coordinate pairs. */
export function hexKey(coordinate: HexCoordinate): string {
    assertHexCoordinate(coordinate);

    return `${coordinate.col},${coordinate.row}`;
}

export function isHexCoordinate(value: unknown): value is HexCoordinate {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    const candidate = value as Partial<HexCoordinate>;

    return Number.isInteger(candidate.col) && Number.isInteger(candidate.row);
}

export function isWithinBounds(
    coordinate: HexCoordinate,
    bounds: VisibilityBounds
): boolean {
    assertHexCoordinate(coordinate);
    assertBounds(bounds);

    return coordinate.col >= 0 &&
        coordinate.col < bounds.width &&
        coordinate.row >= 0 &&
        coordinate.row < bounds.height;
}

/**
 * Hex distance on the repository's odd-column offset layout. Reuses
 * StrategicLocations.hexDistance so there is only one distance convention.
 */
export function hexScoutDistance(
    first: HexCoordinate,
    second: HexCoordinate
): number {
    assertHexCoordinate(first, 'first coordinate');
    assertHexCoordinate(second, 'second coordinate');

    return hexDistance(first, second);
}

/**
 * Enumerates the hex disk of `radius` around `origin`, clipped to world
 * bounds. Radius zero yields the origin itself when it is on the map.
 * Results are sorted by column then row, so callers get deterministic order.
 */
export function enumerateTilesInRadius(
    origin: HexCoordinate,
    radius: number,
    bounds: VisibilityBounds
): readonly HexCoordinate[] {
    assertHexCoordinate(origin, 'origin');
    assertNonNegativeInteger(radius, 'radius');
    assertBounds(bounds);

    const originAxialRow = origin.row - Math.floor(origin.col / 2);
    const tiles: HexCoordinate[] = [];

    for (let deltaCol = -radius; deltaCol <= radius; deltaCol++) {
        const minRow = Math.max(-radius, -deltaCol - radius);
        const maxRow = Math.min(radius, -deltaCol + radius);

        for (let deltaRow = minRow; deltaRow <= maxRow; deltaRow++) {
            const col = origin.col + deltaCol;
            const row = originAxialRow +
                deltaRow +
                Math.floor(col / 2);

            if (
                col >= 0 &&
                col < bounds.width &&
                row >= 0 &&
                row < bounds.height
            ) {
                tiles.push({ col, row });
            }
        }
    }

    tiles.sort(compareCoordinates);

    return Object.freeze(tiles);
}

/**
 * Builds a validated radius configuration for observation-source tiers.
 * Missing tiers fall back to the defaults; unknown tiers are rejected.
 */
export function createVisibilityRadius(
    overrides: Partial<Record<VisibilityTier, number>> = {}
): VisibilityRadiusConfig {
    if (typeof overrides !== 'object' || overrides === null) {
        throw new Error('Visibility radius overrides must be an object.');
    }

    const radii: Record<VisibilityTier, number> = {
        ...DEFAULT_VISIBILITY_RADII
    };

    for (const [tier, radius] of Object.entries(overrides)) {
        if (!isVisibilityTier(tier)) {
            throw new Error(`Unknown visibility tier: ${tier}`);
        }

        assertNonNegativeInteger(radius, `radius for tier "${tier}"`);
        radii[tier] = radius;
    }

    return Object.freeze({
        radii: Object.freeze(radii)
    });
}

export function getVisibilityRadius(
    config: VisibilityRadiusConfig,
    tier: VisibilityTier
): number {
    if (!isVisibilityTier(tier)) {
        throw new Error(`Unknown visibility tier: ${String(tier)}`);
    }

    const radius = config?.radii?.[tier];

    if (!Number.isInteger(radius) || radius < 0) {
        throw new Error(`Invalid radius configured for tier "${tier}".`);
    }

    return radius;
}

/** Independent knowledge store for a single player. */
export class PlayerVisibility {
    readonly playerId: string;
    readonly bounds: VisibilityBounds;
    private readonly visibleKeys = new Set<string>();
    private readonly visibleCoordinates = new Map<string, HexCoordinate>();
    private readonly discovered = new Map<string, HexCoordinate>();
    private readonly knownSettlements = new Set<string>();

    constructor(playerId: string, bounds: VisibilityBounds) {
        if (typeof playerId !== 'string' || !playerId.trim()) {
            throw new Error('Player id must not be empty.');
        }

        assertBounds(bounds);

        this.playerId = playerId;
        this.bounds = Object.freeze({
            width: bounds.width,
            height: bounds.height
        });
    }

    getState(coordinate: HexCoordinate): TileVisibilityState {
        return this.getStateFor(coordinate) ?? 'unknown';
    }

    isVisible(coordinate: HexCoordinate): boolean {
        assertHexCoordinate(coordinate);

        return this.visibleKeys.has(keyOf(coordinate));
    }

    isDiscovered(coordinate: HexCoordinate): boolean {
        assertHexCoordinate(coordinate);

        return this.discovered.has(keyOf(coordinate));
    }

    /**
     * Applies one observation update. The provided coordinates become the new
     * visible set; previously visible tiles that are absent are retained as
     * discovered. In-bounds coordinates are deduplicated; out-of-bounds
     * coordinates are reported in `ignored` and never stored.
     */
    applyObservation(
        coordinates: readonly HexCoordinate[]
    ): VisibilityUpdate {
        if (!Array.isArray(coordinates)) {
            throw new Error('Observation coordinates must be an array.');
        }

        const nextVisible = new Map<string, HexCoordinate>();
        const ignored: HexCoordinate[] = [];

        for (const coordinate of coordinates) {
            assertHexCoordinate(coordinate, 'observation coordinate');

            if (!isWithinBounds(coordinate, this.bounds)) {
                ignored.push(Object.freeze({
                    col: coordinate.col,
                    row: coordinate.row
                }));
                continue;
            }

            nextVisible.set(keyOf(coordinate), coordinate);
        }

        const newlyDiscovered: HexCoordinate[] = [];

        for (const [key, coordinate] of nextVisible) {
            if (!this.discovered.has(key)) {
                this.discovered.set(key, coordinate);
                newlyDiscovered.push(coordinate);
            }
        }

        const lostSight: HexCoordinate[] = [];

        for (const [key, coordinate] of this.visibleCoordinates) {
            if (!nextVisible.has(key)) {
                lostSight.push(coordinate);
            }
        }

        this.visibleKeys.clear();
        this.visibleCoordinates.clear();

        for (const [key, coordinate] of nextVisible) {
            this.visibleKeys.add(key);
            this.visibleCoordinates.set(key, coordinate);
        }

        return Object.freeze({
            visible: this.getVisibleTiles(),
            newlyDiscovered: Object.freeze(sortCoordinates(newlyDiscovered)),
            lostSight: Object.freeze(sortCoordinates(lostSight)),
            ignored: Object.freeze(sortCoordinates(ignored))
        });
    }

    /** Ends all current visibility while preserving discovery. */
    clearVisibility(): VisibilityUpdate {
        return this.applyObservation([]);
    }

    getVisibleTiles(): readonly HexCoordinate[] {
        return Object.freeze(
            sortCoordinates([...this.visibleCoordinates.values()])
        );
    }

    /** Every tile ever observed, including tiles that are currently visible. */
    getDiscoveredTiles(): readonly HexCoordinate[] {
        return Object.freeze(sortCoordinates([...this.discovered.values()]));
    }

    getVisibleTileCount(): number {
        return this.visibleKeys.size;
    }

    getDiscoveredTileCount(): number {
        return this.discovered.size;
    }

    /** Discovered tiles are permanently known, so this equals discovery size. */
    getKnownTileCount(): number {
        return this.discovered.size;
    }

    /**
     * Remembers stable settlement ids independently of tile visibility.
     * Returns only the ids that were newly learned, in first-seen order.
     */
    recordSettlementIds(ids: readonly string[]): readonly string[] {
        if (!Array.isArray(ids)) {
            throw new Error('Settlement ids must be an array.');
        }

        const learned: string[] = [];

        for (const id of ids) {
            if (typeof id !== 'string' || !id.trim()) {
                throw new Error('Settlement id must be a non-empty string.');
            }

            if (!this.knownSettlements.has(id)) {
                this.knownSettlements.add(id);
                learned.push(id);
            }
        }

        return Object.freeze(learned);
    }

    hasSettlementKnowledge(id: string): boolean {
        return this.knownSettlements.has(id);
    }

    getKnownSettlementIds(): readonly string[] {
        return Object.freeze([...this.knownSettlements].sort());
    }

    private getStateFor(
        coordinate: HexCoordinate
    ): TileVisibilityState | undefined {
        assertHexCoordinate(coordinate);

        const key = keyOf(coordinate);

        if (this.visibleKeys.has(key)) {
            return 'visible';
        }

        if (this.discovered.has(key)) {
            return 'discovered';
        }

        return undefined;
    }
}

function keyOf(coordinate: HexCoordinate): string {
    return `${coordinate.col},${coordinate.row}`;
}

function isVisibilityTier(value: string): value is VisibilityTier {
    return value === 'close' || value === 'standard' || value === 'extended';
}

function assertHexCoordinate(
    coordinate: HexCoordinate,
    label = 'coordinate'
): void {
    if (!isHexCoordinate(coordinate)) {
        throw new Error(`Invalid hex ${label}: expected integer col and row.`);
    }
}

function assertNonNegativeInteger(value: number, label: string): void {
    if (!Number.isInteger(value) || value < 0) {
        throw new Error(`Invalid ${label}: expected a non-negative integer.`);
    }
}

function assertBounds(bounds: VisibilityBounds): void {
    if (
        typeof bounds !== 'object' ||
        bounds === null ||
        !Number.isInteger(bounds.width) ||
        !Number.isInteger(bounds.height) ||
        bounds.width < 1 ||
        bounds.height < 1
    ) {
        throw new Error('Visibility bounds must be positive integers.');
    }
}

function compareCoordinates(
    first: HexCoordinate,
    second: HexCoordinate
): number {
    return first.col - second.col || first.row - second.row;
}

function sortCoordinates(
    coordinates: readonly HexCoordinate[]
): HexCoordinate[] {
    return [...coordinates]
        .sort(compareCoordinates)
        .map(coordinate => Object.freeze({
            col: coordinate.col,
            row: coordinate.row
        }));
}
