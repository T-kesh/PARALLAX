import { Noise } from './Noise.ts';
import { HexGrid } from './HexGrid.ts';
import { assignStrategicGeography } from './StrategicGeography.ts';
import { consolidateHighPockets, findLowlandBasins, openFrontierPasses, type FrontierPass } from './FrontierGeography.ts';
import {
    generateStrategicLocations,
    type StrategicLocation
} from './StrategicLocations.ts';
import {
    generateGeographicRegions,
    type GeographicRegion
} from './GeographicalRegions.ts';
import {
    generateRegionalIdentities,
    type RegionalIdentity
} from './RegionalIdentity.ts';

export type Terrain = 'Grassland' | 'Forest' | 'Mountain' | 'Water';
export type GeographyVersion = 1 | 2;

export interface WorldGenerationOptions {
    readonly geographyVersion?: GeographyVersion;
    readonly charterSites?: readonly { col: number; row: number }[];
}

export type CampaignZone =
    | 'Western homeland'
    | 'Neutral frontier'
    | 'Eastern homeland';

/** @deprecated Use CampaignZone for the scenario bands. */
export type Region = CampaignZone;

export interface WorldTile {
    col: number;
    row: number;
    terrain: Terrain;
    campaignZone: CampaignZone;
    /** @deprecated Compatibility alias for campaignZone. */
    region: CampaignZone;
    /** Water tiles deliberately have no land-region membership. */
    geographicRegionId: string | null;
    continentalness: number;
    elevation: number;
    moisture: number;
    temperature: number;
    mountainFactor: number;
    mountainRangeId: number | null;
    mountainPassId: number | null;
    isMountainPass: boolean;
    traversable: boolean;
    movementCost: number | null;
    defenceModifier: number;
    waterDepth: number;
    slope: number;
    riverFlow: number;
    riverTo: { col: number; row: number } | null;
    woodland?: 'broadleaf' | 'mixed' | 'conifer';
}

export interface GeneratedWorld {
    seed: string | number;
    width: number;
    height: number;
    tiles: WorldTile[];
    geographicRegions: GeographicRegion[];
    regionalIdentities: RegionalIdentity[];
    locations: StrategicLocation[];
    geographyVersion: GeographyVersion;
    passes: FrontierPass[];
}

interface FlowNode {
    index: number;
    elevation: number;
}

export class WorldGenerator {
    private readonly seed: string | number;
    private readonly elevationNoise: Noise;
    private readonly moistureNoise: Noise;
    private readonly ridgeNoise: Noise;
    private readonly warpNoise: Noise;
    private readonly temperatureNoise: Noise;
    private readonly options: WorldGenerationOptions;

    constructor(seed: string | number, options: WorldGenerationOptions = {}) {
        this.seed = seed;
        this.options = options;
        this.elevationNoise = new Noise(`${seed}-elevation`);
        this.moistureNoise = new Noise(`${seed}-moisture`);
        this.ridgeNoise = new Noise(`${seed}-ridges`);
        this.warpNoise = new Noise(`${seed}-warp`);
        this.temperatureNoise = new Noise(`${seed}-temperature`);
    }

    generate(width = 30, height = 24): GeneratedWorld {
        if (
            !Number.isInteger(width) ||
            !Number.isInteger(height) ||
            width < 10 ||
            height < 10
        ) {
            throw new Error('World dimensions must be integers of at least 10.');
        }

        const tiles: WorldTile[] = [];
        const geographyVersion = this.options.geographyVersion ?? (this.seed === 'parallax-alpha-002' ? 1 : 2);
        const ridgePhase = this.ridgeNoise.sample(23, 5) * 6;

        for (let col = 0; col < width; col++) {
            for (let row = 0; row < height; row++) {
                const x = (col / (width - 1)) * 2 - 1;
                const y = (row / (height - 1)) * 2 - 1;
                const warpX = (this.warpNoise.sample(x * 2.4 + 17, y * 2.4 + 61) - 0.5) * 0.24;
                const warpY = (this.warpNoise.sample(x * 2.4 + 83, y * 2.4 + 29) - 0.5) * 0.24;
                const warpedX = x + warpX;
                const warpedY = y + warpY;

                const surface = this.generateElevation(
                    x,
                    y,
                    warpedX,
                    warpedY
                );
                const ridgeCenter = (this.options.charterSites ? 0.69 : 0.5) * (width - 1) +
                    Math.sin(y * 2.4 + ridgePhase) * Math.min(2.6, width * 0.08);
                const distanceToRidge = Math.abs(col - ridgeCenter);
                const hasRidge = geographyVersion === 2 && surface.elevation >= 0.39;
                const ridge = hasRidge && distanceToRidge < 1.28;
                const elevation = hasRidge
                    ? this.clamp(surface.elevation + Math.max(0, 1 - distanceToRidge / 3.8) * 0.17, 0, 1)
                    : surface.elevation;
                const baseMoisture = this.generateMoisture(warpedX, warpedY, y);
                const moisture = hasRidge
                    ? this.clamp(baseMoisture + (col < ridgeCenter ? 0.05 : -0.07) * Math.min(1, distanceToRidge / 4), 0, 1)
                    : baseMoisture;
                const temperature = this.generateTemperature(
                    warpedY,
                    elevation
                );
                const mountainFactor = this.generateMountainFactor(
                    warpedX,
                    warpedY
                );
                const terrain = ridge ? 'Mountain' : this.determineTerrain(
                    elevation,
                    moisture,
                    temperature,
                    mountainFactor
                );

                tiles.push({
                    col,
                    row,
                    terrain,
                    campaignZone: this.determineCampaignZone(col, width),
                    region: this.determineCampaignZone(col, width),
                    geographicRegionId: null,
                    continentalness: surface.continentalness,
                    elevation,
                    moisture,
                    temperature,
                    mountainFactor,
                    mountainRangeId: null,
                    mountainPassId: null,
                    isMountainPass: false,
                    traversable: terrain !== 'Water' &&
                        terrain !== 'Mountain',
                    movementCost: terrain === 'Water' ||
                        terrain === 'Mountain'
                        ? null
                        : terrain === 'Forest' ? 1.35 : 1,
                    defenceModifier: terrain === 'Mountain'
                        ? 0.7
                        : terrain === 'Forest' ? 0.25 : 0,
                    waterDepth: terrain === 'Water'
                        ? this.clamp((0.39 - elevation) / 0.3, 0, 1)
                        : 0,
                    slope: 0,
                    riverFlow: 0,
                    riverTo: null
                });
            }
        }

        const grid = new HexGrid(width, height, tiles);

        this.calculateSlopes(tiles, grid);
        assignStrategicGeography(tiles, grid, geographyVersion === 1);
        let lowlands = geographyVersion === 2 ? findLowlandBasins(tiles, grid) : undefined;
        if (lowlands) {
            if (consolidateHighPockets(lowlands.basins, grid)) {
                assignStrategicGeography(tiles, grid, false);
                lowlands = findLowlandBasins(tiles, grid);
            }
            for (const tile of tiles) {
                if (tile.terrain === 'Forest') {
                    tile.woodland = tile.temperature < 0.62 || tile.elevation > 0.69 ? 'conifer' :
                        tile.temperature > 0.73 && tile.elevation < 0.58 ? 'broadleaf' : 'mixed';
                }
            }
        }
        const crossings = lowlands ? openFrontierPasses(tiles, grid, lowlands, () => this.calculateSlopes(tiles, grid)) : [];
        this.traceWatersheds(tiles, grid, height);
        const geographicRegions = generateGeographicRegions(
            this.seed,
            tiles,
            grid,
            lowlands?.basins
        );
        const passes = crossings.map((crossing): FrontierPass => ({
            ...crossing,
            regionIds: crossing.approaches.map(({ col, row }) => grid.get(col, row)!.geographicRegionId!) as [string, string]
        }));
        const locations = generateStrategicLocations(this.seed, tiles, grid, geographyVersion === 2
            ? { basinMembership: lowlands!.membership, passes, reserved: this.options.charterSites ?? [] } : undefined);
        const regionalIdentities = generateRegionalIdentities(
            this.seed,
            geographicRegions,
            tiles,
            geographyVersion === 2 ? { grid, passes, locations } : undefined
        );

        return {
            seed: this.seed,
            width,
            height,
            tiles,
            geographicRegions,
            regionalIdentities,
            locations,
            geographyVersion,
            passes
        };
    }

    private generateElevation(
        x: number,
        y: number,
        warpedX: number,
        warpedY: number
    ): { continentalness: number; elevation: number } {
        const continentalNoise = this.elevationNoise.fractal(
            warpedX * 2.15 + 12,
            warpedY * 2.15 + 24,
            4,
            0.52,
            2
        );
        const detail = this.elevationNoise.fractal(
            warpedX * 6.4 + 41,
            warpedY * 6.4 + 17,
            3,
            0.48,
            2
        );
        const landmass = 1 - (x * x * 0.3 + y * y * 0.72);
        const continentalness = this.clamp(
            0.5 +
            (landmass - 0.5) * 0.72 +
            (continentalNoise - 0.5) * 0.65,
            0,
            1
        );
        const elevation = this.clamp(
            0.09 +
            continentalness * 0.72 +
            (detail - 0.5) * 0.14,
            0,
            1
        );

        return { continentalness, elevation };
    }

    private generateMoisture(x: number, y: number, latitude: number): number {
        const field = this.moistureNoise.fractal(
            x * 3.2 + 73,
            y * 3.2 + 29,
            4,
            0.5,
            2
        );
        const latitudeMoisture = 1 - Math.abs(latitude) * 0.38;

        return this.clamp(field * 0.78 + latitudeMoisture * 0.22, 0, 1);
    }

    private generateTemperature(y: number, elevation: number): number {
        const variation = this.temperatureNoise.sample(
            y * 3.1 + 103,
            elevation * 3.1 + 47
        );

        return this.clamp(
            1 - Math.abs(y) * 0.5 - elevation * 0.24 +
            (variation - 0.5) * 0.12,
            0,
            1
        );
    }

    private generateMountainFactor(x: number, y: number): number {
        const ridgeNoise = this.ridgeNoise.fractal(
            x * 2.15 + 91,
            y * 2.15 + 53,
            4,
            0.52,
            2
        );

        return 1 - Math.abs(ridgeNoise * 2 - 1);
    }

    private determineTerrain(
        elevation: number,
        moisture: number,
        temperature: number,
        mountainFactor: number
    ): Terrain {
        if (elevation < 0.39) {
            return 'Water';
        }

        if (elevation > 0.68 && mountainFactor > 0.68) {
            return 'Mountain';
        }

        if (moisture > 0.56 && temperature > 0.18) {
            return 'Forest';
        }

        return 'Grassland';
    }

    private calculateSlopes(
        tiles: WorldTile[],
        grid: HexGrid<WorldTile>
    ): void {
        for (const tile of tiles) {
            let maximumRise = 0;

            for (const neighbor of grid.getNeighbors(tile)) {
                maximumRise = Math.max(
                    maximumRise,
                    Math.abs(tile.elevation - neighbor.elevation)
                );
            }

            tile.slope = this.clamp(maximumRise * 4, 0, 1);
        }
    }

    private traceWatersheds(
        tiles: WorldTile[],
        grid: HexGrid<WorldTile>,
        height: number
    ): void {
        const count = tiles.length;
        const visited = new Uint8Array(count);
        const filledElevation = new Float32Array(count);
        const downstream = new Int32Array(count);
        downstream.fill(-1);
        const open: FlowNode[] = [];

        for (let index = 0; index < count; index++) {
            const tile = tiles[index];
            filledElevation[index] = tile.elevation;

            if (tile.terrain === 'Water') {
                visited[index] = 1;
                this.push(open, { index, elevation: tile.elevation });
            }
        }

        if (open.length === 0) {
            let lowestIndex = 0;

            for (let index = 1; index < count; index++) {
                if (tiles[index].elevation < tiles[lowestIndex].elevation) {
                    lowestIndex = index;
                }
            }

            visited[lowestIndex] = 1;
            this.push(open, {
                index: lowestIndex,
                elevation: tiles[lowestIndex].elevation
            });
        }

        while (open.length > 0) {
            const current = this.pop(open);
            const tile = tiles[current.index];

            for (const neighbor of grid.getNeighbors(tile)) {
                const neighborIndex = neighbor.col * height + neighbor.row;

                if (visited[neighborIndex]) {
                    continue;
                }

                visited[neighborIndex] = 1;
                downstream[neighborIndex] = current.index;
                filledElevation[neighborIndex] = Math.max(
                    neighbor.elevation,
                    filledElevation[current.index] + 0.00001
                );
                this.push(open, {
                    index: neighborIndex,
                    elevation: filledElevation[neighborIndex]
                });
            }
        }

        const order = Array.from({ length: count }, (_, index) => index)
            .sort((a, b) => filledElevation[b] - filledElevation[a]);
        const flow = new Float32Array(count);

        for (let index = 0; index < count; index++) {
            if (tiles[index].terrain !== 'Water') {
                flow[index] = 1;
            }
        }

        for (const index of order) {
            const next = downstream[index];

            if (next >= 0) {
                flow[next] += flow[index];
            }
        }

        const riverThreshold = Math.max(8, Math.round(Math.sqrt(count) * 0.85));

        for (let index = 0; index < count; index++) {
            const next = downstream[index];

            if (
                tiles[index].terrain === 'Water' ||
                next < 0 ||
                flow[index] < riverThreshold
            ) {
                continue;
            }

            tiles[index].riverFlow = this.clamp(
                0.4 + (flow[index] - riverThreshold) / (riverThreshold * 2),
                0.4,
                1
            );
            tiles[index].riverTo = {
                col: tiles[next].col,
                row: tiles[next].row
            };
        }
    }

    private push(heap: FlowNode[], value: FlowNode): void {
        heap.push(value);
        let index = heap.length - 1;

        while (index > 0) {
            const parent = Math.floor((index - 1) / 2);

            if (heap[parent].elevation <= value.elevation) {
                break;
            }

            heap[index] = heap[parent];
            index = parent;
        }

        heap[index] = value;
    }

    private pop(heap: FlowNode[]): FlowNode {
        const minimum = heap[0];
        const last = heap.pop();

        if (heap.length > 0 && last) {
            let index = 0;

            while (true) {
                const left = index * 2 + 1;
                const right = left + 1;

                if (left >= heap.length) {
                    break;
                }

                const child = right < heap.length &&
                    heap[right].elevation < heap[left].elevation
                    ? right
                    : left;

                if (heap[child].elevation >= last.elevation) {
                    break;
                }

                heap[index] = heap[child];
                index = child;
            }

            heap[index] = last;
        }

        return minimum;
    }

    private determineCampaignZone(
        col: number,
        width: number
    ): CampaignZone {
        const homelandSize = Math.floor(width / 6);

        if (col < homelandSize) {
            return 'Western homeland';
        }

        if (col >= width - homelandSize) {
            return 'Eastern homeland';
        }

        return 'Neutral frontier';
    }

    private clamp(value: number, min: number, max: number): number {
        return Math.max(min, Math.min(max, value));
    }
}
