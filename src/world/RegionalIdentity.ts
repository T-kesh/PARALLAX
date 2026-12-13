import { SeededRandom } from './SeededRandom.ts';
import type { GeographicRegion } from './GeographicalRegions.ts';
import type { HexGrid } from './HexGrid.ts';
import type { FrontierPass } from './FrontierGeography.ts';
import type { SettlementGeography, StrategicLocation } from './StrategicLocations.ts';
import type { WorldTile } from './WorldGenerator.ts';

export const REGIONAL_IDENTITY_VERSION = 1 as const;

export const REGIONAL_CHARACTERS = [
    'woodland',
    'open-country',
    'mountain-country',
    'highlands',
    'riverlands',
    'coastlands',
    'mixed'
] as const;

export type RegionalCharacter = typeof REGIONAL_CHARACTERS[number];
export type ScoredRegionalCharacter = Exclude<RegionalCharacter, 'mixed'>;

export const REGIONAL_TRAITS = [
    ...REGIONAL_CHARACTERS,
    'lush',
    'cool',
    'warm',
    'rugged',
    'island',
    'pass-country'
] as const;

export type RegionalTrait = typeof REGIONAL_TRAITS[number];

export interface RegionalMeasurements {
    readonly tileCount: number;
    readonly forestShare: number;
    readonly grasslandShare: number;
    readonly mountainShare: number;
    readonly riverDensity: number;
    readonly coastalExposure: number;
    readonly averageElevation: number;
    readonly elevationRelief: number;
    readonly averageSlope: number;
    readonly averageMoisture: number;
    readonly averageTemperature: number;
    readonly mountainRangeCount: number;
    readonly mountainPassCount: number;
}

export type RegionalCharacterScores = Readonly<Record<
    ScoredRegionalCharacter,
    number
>>;

export interface RegionalIdentity {
    readonly regionId: string;
    readonly version: typeof REGIONAL_IDENTITY_VERSION;
    readonly displayName: string;
    readonly primaryCharacter: RegionalCharacter;
    readonly secondaryTraits: readonly RegionalTrait[];
    readonly characterScores: RegionalCharacterScores;
    readonly confidence: number;
    readonly description: string;
    readonly measurements: RegionalMeasurements;
    readonly geography?: RegionalGeography;
}

export interface RegionalGeography {
    readonly traversableShare: number;
    readonly suitableSettlementTiles: number;
    readonly settlementCount: number;
    readonly boundaryEdges: Readonly<{ coast: number; mountain: number; open: number; river: number }>;
    readonly crossingIds: readonly number[];
    readonly resources: SettlementGeography['resources'];
}

interface RegionalContext {
    grid: HexGrid<WorldTile>;
    passes: readonly FrontierPass[];
    locations: readonly StrategicLocation[];
}

export const REGIONAL_CLASSIFICATION = Object.freeze({
    primaryMinimum: 0.55,
    clearLead: 0.12,
    secondaryMinimum: 0.4,
    tinyRegionMaximum: 19,
    woodland: Object.freeze({ forestStart: 0.45, forestFull: 0.68 }),
    openCountry: Object.freeze({ grassStart: 0.38, grassFull: 0.65 }),
    mountainCountry: Object.freeze({ mountainStart: 0.08, mountainFull: 0.35 }),
    highlands: Object.freeze({
        elevationStart: 0.55,
        elevationFull: 0.66,
        reliefStart: 0.28,
        reliefFull: 0.42,
        slopeStart: 0.24,
        slopeFull: 0.34
    }),
    riverlands: Object.freeze({ riverStart: 0.06, riverFull: 0.18 }),
    coastlands: Object.freeze({ coastStart: 0.13, coastFull: 0.3 }),
    traits: Object.freeze({
        lushMoisture: 0.585,
        lushForest: 0.5,
        coolTemperature: 0.6,
        warmTemperature: 0.69,
        ruggedRelief: 0.36,
        ruggedSlope: 0.3
    })
});

const SCORE_ORDER: readonly ScoredRegionalCharacter[] = [
    'woodland',
    'open-country',
    'mountain-country',
    'highlands',
    'riverlands',
    'coastlands'
];

interface IdentityDraft extends Omit<RegionalIdentity, 'displayName' | 'description'> {
    readonly anchor: Readonly<{ col: number; row: number }>;
}

export function generateRegionalIdentities(
    seed: string | number,
    regions: readonly GeographicRegion[],
    tiles: readonly WorldTile[],
    context?: RegionalContext
): RegionalIdentity[] {
    const regionsPerLandmass = new Map<number, number>();

    for (const region of regions) {
        regionsPerLandmass.set(
            region.landmassId,
            (regionsPerLandmass.get(region.landmassId) ?? 0) + 1
        );
    }

    const drafts = regions.map(region => {
        const members = tiles.filter(tile =>
            tile.geographicRegionId === region.id
        );
        const measurements = measureRegion(members, tiles);
        const scores = scoreRegionalCharacters(measurements);
        const ranked = rankScores(scores);
        const first = ranked[0];
        const second = ranked[1];
        const tinyIsland = measurements.tileCount <=
                REGIONAL_CLASSIFICATION.tinyRegionMaximum &&
            measurements.coastalExposure >= 0.5 &&
            regionsPerLandmass.get(region.landmassId) === 1;
        const mixed = !tinyIsland && (
            first.score < REGIONAL_CLASSIFICATION.primaryMinimum ||
            first.score - second.score < REGIONAL_CLASSIFICATION.clearLead
        );
        const primaryCharacter: RegionalCharacter = tinyIsland
            ? 'coastlands'
            : mixed ? 'mixed' : first.character;
        const secondaryTraits = selectSecondaryTraits(
            primaryCharacter,
            ranked,
            measurements,
            regionsPerLandmass.get(region.landmassId) === 1
        );

        return {
            regionId: region.id,
            version: REGIONAL_IDENTITY_VERSION,
            anchor: region.anchor,
            primaryCharacter,
            secondaryTraits,
            characterScores: scores,
            confidence: clamp01(first.score - second.score),
            measurements,
            ...(context && { geography: profileRegion(region.id, members, context) })
        } satisfies IdentityDraft;
    });

    const baseNames = drafts.map(draft => createBaseName(seed, draft));
    const nameCounts = new Map<string, number>();

    for (const name of baseNames) {
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    }

    const width = Math.max(1, ...tiles.map(tile => tile.col + 1));
    const height = Math.max(1, ...tiles.map(tile => tile.row + 1));
    const usedNames = new Set<string>();

    return drafts.map((draft, index) => {
        const baseName = baseNames[index];
        let displayName = nameCounts.get(baseName) === 1
            ? baseName
            : `${positionQualifier(draft.anchor, width, height)} ${baseName}`;
        let suffix = 2;

        while (usedNames.has(displayName)) {
            displayName = `${positionQualifier(draft.anchor, width, height)} ` +
                `${baseName} ${suffix++}`;
        }
        usedNames.add(displayName);

        return Object.freeze({
            regionId: draft.regionId,
            version: draft.version,
            displayName,
            primaryCharacter: draft.primaryCharacter,
            secondaryTraits: Object.freeze([...draft.secondaryTraits]),
            characterScores: draft.characterScores,
            confidence: draft.confidence,
            description: describeRegionalIdentity(draft),
            measurements: draft.measurements,
            ...(draft.geography && { geography: draft.geography })
        });
    });
}

function profileRegion(id: string, members: readonly WorldTile[], { grid, passes, locations }: RegionalContext): RegionalGeography {
    const boundaryEdges = { coast: 0, mountain: 0, open: 0, river: 0 };
    let traversable = 0;
    let suitableSettlementTiles = 0;
    for (const tile of members) {
        const neighbors = grid.getNeighbors(tile);
        traversable += Number(tile.traversable);
        if (tile.traversable && tile.terrain !== 'Mountain' && tile.slope <= 0.85 &&
            tile.elevation >= 0.4 && tile.elevation <= 0.9 && neighbors.filter(n => n.traversable).length >= 2) {
            suitableSettlementTiles++;
        }
        for (const neighbor of neighbors) {
            if (neighbor.geographicRegionId === id) continue;
            if (neighbor.terrain === 'Water') boundaryEdges.coast++;
            else if (tile.terrain === 'Mountain' || neighbor.terrain === 'Mountain') boundaryEdges.mountain++;
            else if (tile.riverTo?.col === neighbor.col && tile.riverTo.row === neighbor.row ||
                neighbor.riverTo?.col === tile.col && neighbor.riverTo.row === tile.row) boundaryEdges.river++;
            else boundaryEdges.open++;
        }
    }
    const sites = locations.filter(site => grid.get(site.col, site.row)?.geographicRegionId === id);
    return {
        traversableShare: traversable / members.length,
        suitableSettlementTiles,
        settlementCount: sites.length,
        boundaryEdges,
        crossingIds: passes.filter(pass => pass.regionIds.includes(id)).map(pass => pass.id),
        resources: [...new Set(sites.flatMap(site => site.geography?.resources ?? []))].sort()
    };
}

export function measureRegion(
    members: readonly WorldTile[],
    allTiles: readonly WorldTile[] = members
): RegionalMeasurements {
    if (members.length === 0) {
        throw new Error('A regional identity requires at least one tile.');
    }

    const coordinateMap = new Map(allTiles.map(tile =>
        [`${tile.col},${tile.row}`, tile]
    ));
    let forest = 0;
    let grassland = 0;
    let mountain = 0;
    let rivers = 0;
    let coastal = 0;
    let elevation = 0;
    let moisture = 0;
    let temperature = 0;
    let slope = 0;
    let minimumElevation = Number.POSITIVE_INFINITY;
    let maximumElevation = Number.NEGATIVE_INFINITY;
    const ranges = new Set<number>();
    const passes = new Set<number>();

    for (const tile of members) {
        forest += Number(tile.terrain === 'Forest');
        grassland += Number(tile.terrain === 'Grassland');
        mountain += Number(tile.terrain === 'Mountain');
        rivers += Number(tile.riverFlow > 0 || tile.riverTo !== null);
        coastal += Number(hasWaterNeighbor(tile, coordinateMap));
        elevation += tile.elevation;
        moisture += tile.moisture;
        temperature += tile.temperature;
        slope += tile.slope;
        minimumElevation = Math.min(minimumElevation, tile.elevation);
        maximumElevation = Math.max(maximumElevation, tile.elevation);

        if (tile.mountainRangeId !== null) {
            ranges.add(tile.mountainRangeId);
        }
        if (tile.mountainPassId !== null) {
            passes.add(tile.mountainPassId);
        }
    }

    const count = members.length;

    return Object.freeze({
        tileCount: count,
        forestShare: forest / count,
        grasslandShare: grassland / count,
        mountainShare: mountain / count,
        riverDensity: rivers / count,
        coastalExposure: coastal / count,
        averageElevation: elevation / count,
        elevationRelief: maximumElevation - minimumElevation,
        averageSlope: slope / count,
        averageMoisture: moisture / count,
        averageTemperature: temperature / count,
        mountainRangeCount: ranges.size,
        mountainPassCount: passes.size
    });
}

export function scoreRegionalCharacters(
    measurements: RegionalMeasurements
): RegionalCharacterScores {
    const c = REGIONAL_CLASSIFICATION;
    const woodland = 0.85 * normalize(
        measurements.forestShare,
        c.woodland.forestStart,
        c.woodland.forestFull
    ) + 0.15 * normalize(measurements.averageMoisture, 0.565, 0.6);
    const openCountry = 0.9 * normalize(
        measurements.grasslandShare,
        c.openCountry.grassStart,
        c.openCountry.grassFull
    ) + 0.1 * (1 - normalize(measurements.mountainShare, 0.08, 0.25));
    const mountainCountry = 0.82 * normalize(
        measurements.mountainShare,
        c.mountainCountry.mountainStart,
        c.mountainCountry.mountainFull
    ) + 0.18 * normalize(measurements.mountainRangeCount, 1, 3);
    const highlands = 0.45 * normalize(
        measurements.averageElevation,
        c.highlands.elevationStart,
        c.highlands.elevationFull
    ) + 0.3 * normalize(
        measurements.elevationRelief,
        c.highlands.reliefStart,
        c.highlands.reliefFull
    ) + 0.25 * normalize(
        measurements.averageSlope,
        c.highlands.slopeStart,
        c.highlands.slopeFull
    );
    const riverlands = normalize(
        measurements.riverDensity,
        c.riverlands.riverStart,
        c.riverlands.riverFull
    );
    const coastlands = normalize(
        measurements.coastalExposure,
        c.coastlands.coastStart,
        c.coastlands.coastFull
    );

    return Object.freeze({
        woodland: clamp01(woodland),
        'open-country': clamp01(openCountry),
        'mountain-country': clamp01(mountainCountry),
        highlands: clamp01(highlands),
        riverlands: clamp01(riverlands),
        coastlands: clamp01(coastlands)
    });
}

function selectSecondaryTraits(
    primary: RegionalCharacter,
    ranked: readonly { character: ScoredRegionalCharacter; score: number }[],
    measurements: RegionalMeasurements,
    soleRegionOnLandmass: boolean
): readonly RegionalTrait[] {
    const traits: RegionalTrait[] = [];
    const physicalLimit = primary === 'mixed' ? 2 : 2;

    for (const entry of ranked) {
        if (
            entry.character !== primary &&
            (primary === 'mixed' ||
                entry.score >= REGIONAL_CLASSIFICATION.secondaryMinimum) &&
            traits.length < physicalLimit
        ) {
            traits.push(entry.character);
        }
    }

    const t = REGIONAL_CLASSIFICATION.traits;
    if (
        measurements.averageMoisture >= t.lushMoisture &&
        measurements.forestShare >= t.lushForest
    ) traits.push('lush');
    if (measurements.averageTemperature <= t.coolTemperature) traits.push('cool');
    if (measurements.averageTemperature >= t.warmTemperature) traits.push('warm');
    if (
        measurements.elevationRelief >= t.ruggedRelief ||
        measurements.averageSlope >= t.ruggedSlope
    ) traits.push('rugged');
    if (
        soleRegionOnLandmass &&
        measurements.coastalExposure >= 0.5
    ) traits.push('island');
    if (measurements.mountainPassCount > 0) traits.push('pass-country');

    return Object.freeze([...new Set(traits)]);
}

function createBaseName(seed: string | number, draft: IdentityDraft): string {
    const random = new SeededRandom(
        `${seed}-regional-identity-v${REGIONAL_IDENTITY_VERSION}-${draft.regionId}`
    );
    const nouns: Record<RegionalCharacter, readonly string[]> = {
        woodland: ['Woodlands', 'Forest'],
        'open-country': ['Open Country', 'Plains'],
        'mountain-country': ['Mountain Country', 'Ridges'],
        highlands: ['Highlands', 'Uplands'],
        riverlands: ['Riverlands', 'River Country'],
        coastlands: ['Coast', 'Coastlands'],
        mixed: ['Varied Country', 'Mixed Lands']
    };
    const adjective = draft.secondaryTraits
        .map(traitAdjective)
        .find(value => value !== null);
    const noun = random.pick([...nouns[draft.primaryCharacter]]);

    return adjective ? `${adjective} ${noun}` : noun;
}

function describeRegionalIdentity(draft: IdentityDraft): string {
    const m = draft.measurements;
    const cover = m.forestShare >= 0.55
        ? 'predominantly forested'
        : m.grasslandShare >= 0.48
            ? 'predominantly open country'
            : 'a mixture of forest and open ground';
    const clauses = [`A ${cover} region`];

    if (m.mountainShare >= 0.18) {
        clauses.push('broken by concentrated mountain terrain');
    } else if (
        draft.primaryCharacter === 'highlands' ||
        draft.secondaryTraits.includes('highlands')
    ) {
        clauses.push('with elevated and uneven ground through its interior');
    }
    if (
        draft.primaryCharacter === 'riverlands' ||
        draft.secondaryTraits.includes('riverlands')
    ) {
        clauses.push('crossed by frequent river courses');
    }
    if (
        draft.primaryCharacter === 'coastlands' ||
        draft.secondaryTraits.includes('coastlands')
    ) {
        clauses.push('with substantial exposure along its coast');
    }
    if (draft.secondaryTraits.includes('island')) {
        clauses.push('occupying a small separate landmass');
    }

    return `${clauses.join(', ')}.`;
}

function rankScores(scores: RegionalCharacterScores) {
    return SCORE_ORDER.map(character => ({
        character,
        score: scores[character]
    })).sort((first, second) =>
        second.score - first.score ||
        SCORE_ORDER.indexOf(first.character) - SCORE_ORDER.indexOf(second.character)
    );
}

function traitAdjective(trait: RegionalTrait): string | null {
    const adjectives: Partial<Record<RegionalTrait, string>> = {
        woodland: 'Wooded',
        'open-country': 'Open',
        'mountain-country': 'Mountain',
        highlands: 'Highland',
        riverlands: 'Rivered',
        coastlands: 'Coastal',
        lush: 'Lush',
        cool: 'Cool',
        warm: 'Warm',
        rugged: 'Rugged',
        island: 'Island',
        'pass-country': 'Pass'
    };

    return adjectives[trait] ?? null;
}

function positionQualifier(
    anchor: Readonly<{ col: number; row: number }>,
    width: number,
    height: number
): string {
    const x = width <= 1 ? 0.5 : anchor.col / (width - 1);
    const y = height <= 1 ? 0.5 : anchor.row / (height - 1);

    if (x < 0.4 && y < 0.4) return 'Northwestern';
    if (x > 0.6 && y < 0.4) return 'Northeastern';
    if (x < 0.4 && y > 0.6) return 'Southwestern';
    if (x > 0.6 && y > 0.6) return 'Southeastern';

    if (Math.abs(x - 0.5) > Math.abs(y - 0.5)) {
        return x < 0.5 ? 'Western' : 'Eastern';
    }

    if (Math.abs(y - 0.5) > 0.15) {
        return y < 0.5 ? 'Northern' : 'Southern';
    }

    return 'Central';
}

function hasWaterNeighbor(
    tile: WorldTile,
    coordinates: ReadonlyMap<string, WorldTile>
): boolean {
    const offsets = tile.col % 2 === 0
        ? [[0, -1], [1, -1], [1, 0], [0, 1], [-1, 0], [-1, -1]]
        : [[0, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];

    return offsets.some(([dc, dr]) =>
        coordinates.get(`${tile.col + dc},${tile.row + dr}`)?.terrain === 'Water'
    );
}

function normalize(value: number, start: number, end: number): number {
    return clamp01((value - start) / (end - start));
}

function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}
