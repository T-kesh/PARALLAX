import type {
    RegionalCharacter,
    RegionalIdentity,
    RegionalTrait
} from './RegionalIdentity.ts';
import type { PlayerVisibility } from './Visibility.ts';
import type { WorldTile } from './WorldGenerator.ts';

export type RegionKnowledgeTier =
    | 'unknown'
    | 'encountered'
    | 'surveyed'
    | 'charted'
    | 'fully-explored';

export const REGIONAL_KNOWLEDGE_THRESHOLDS = Object.freeze({
    surveyedTiles: 6,
    chartedTiles: 24,
    woodlandTiles: 4,
    openCountryTiles: 4,
    mountainTiles: 3,
    elevatedTiles: 4,
    riverTiles: 2,
    coastalTiles: 2,
    climateTiles: 4,
    ruggedTiles: 3
});

export type RegionalKnowledge =
    | Readonly<{
        regionId: string;
        tier: 'unknown';
        observedTileCount: 0;
        displayName: null;
        primaryCharacter: null;
        observedTraits: readonly RegionalTrait[];
        description: null;
    }>
    | Readonly<{
        regionId: string;
        tier: 'encountered';
        observedTileCount: number;
        displayName: 'Uncharted region';
        primaryCharacter: null;
        observedTraits: readonly RegionalTrait[];
        description: null;
    }>
    | Readonly<{
        regionId: string;
        tier: 'surveyed' | 'charted' | 'fully-explored';
        observedTileCount: number;
        displayName: string;
        primaryCharacter: RegionalCharacter;
        observedTraits: readonly RegionalTrait[];
        description: string;
    }>;

interface KnowledgeInput {
    readonly regionId: string;
    readonly regionTiles: readonly WorldTile[];
    readonly allTiles: readonly WorldTile[];
    readonly visibility: PlayerVisibility;
    readonly completeIdentity: RegionalIdentity;
}

/**
 * Security boundary between complete world truth and player-facing regional
 * information. Until every member tile is discovered, every fact is derived
 * exclusively from persistent discovered observations.
 */
export function projectRegionalKnowledge(
    input: KnowledgeInput
): RegionalKnowledge {
    const members = input.regionTiles.filter(tile =>
        tile.geographicRegionId === input.regionId
    );
    const discovered = members.filter(tile =>
        input.visibility.isDiscovered(tile)
    );

    if (discovered.length === 0) {
        return Object.freeze({
            regionId: input.regionId,
            tier: 'unknown',
            observedTileCount: 0,
            displayName: null,
            primaryCharacter: null,
            observedTraits: Object.freeze([]),
            description: null
        });
    }

    if (discovered.length === members.length) {
        return Object.freeze({
            regionId: input.regionId,
            tier: 'fully-explored',
            observedTileCount: discovered.length,
            displayName: input.completeIdentity.displayName,
            primaryCharacter: input.completeIdentity.primaryCharacter,
            observedTraits: Object.freeze([
                ...input.completeIdentity.secondaryTraits
            ]),
            description: input.completeIdentity.description
        });
    }

    if (discovered.length < REGIONAL_KNOWLEDGE_THRESHOLDS.surveyedTiles) {
        return Object.freeze({
            regionId: input.regionId,
            tier: 'encountered',
            observedTileCount: discovered.length,
            displayName: 'Uncharted region',
            primaryCharacter: null,
            observedTraits: Object.freeze([]),
            description: null
        });
    }

    const evidence = collectObservedEvidence(
        discovered,
        input.allTiles,
        input.visibility
    );
    const traits = observedTraits(evidence);
    const primaryCharacter = observedPrimary(traits, evidence);
    const tier = discovered.length >=
        REGIONAL_KNOWLEDGE_THRESHOLDS.chartedTiles
        ? 'charted'
        : 'surveyed';

    return Object.freeze({
        regionId: input.regionId,
        tier,
        observedTileCount: discovered.length,
        displayName: observedName(primaryCharacter, traits),
        primaryCharacter,
        observedTraits: Object.freeze(traits),
        description: describeObservations(primaryCharacter, traits, tier)
    });
}

interface ObservedEvidence {
    readonly woodland: number;
    readonly openCountry: number;
    readonly mountainCountry: number;
    readonly highlands: number;
    readonly riverlands: number;
    readonly coastlands: number;
    readonly lush: number;
    readonly cool: number;
    readonly warm: number;
    readonly rugged: number;
    readonly passCountry: number;
}

function collectObservedEvidence(
    discovered: readonly WorldTile[],
    allTiles: readonly WorldTile[],
    visibility: PlayerVisibility
): ObservedEvidence {
    const coordinates = new Map(allTiles.map(tile =>
        [`${tile.col},${tile.row}`, tile]
    ));
    let minimumElevation = Number.POSITIVE_INFINITY;
    let maximumElevation = Number.NEGATIVE_INFINITY;
    const evidence = {
        woodland: 0,
        openCountry: 0,
        mountainCountry: 0,
        highlands: 0,
        riverlands: 0,
        coastlands: 0,
        lush: 0,
        cool: 0,
        warm: 0,
        rugged: 0,
        passCountry: 0
    };

    for (const tile of discovered) {
        evidence.woodland += Number(tile.terrain === 'Forest');
        evidence.openCountry += Number(tile.terrain === 'Grassland');
        evidence.mountainCountry += Number(tile.terrain === 'Mountain');
        evidence.highlands += Number(tile.elevation >= 0.59);
        evidence.riverlands += Number(
            tile.riverFlow > 0 || tile.riverTo !== null
        );
        evidence.coastlands += Number(
            hasDiscoveredWaterNeighbor(tile, coordinates, visibility)
        );
        evidence.lush += Number(
            tile.terrain === 'Forest' && tile.moisture >= 0.585
        );
        evidence.cool += Number(tile.temperature <= 0.6);
        evidence.warm += Number(tile.temperature >= 0.69);
        evidence.rugged += Number(tile.slope >= 0.3);
        evidence.passCountry += Number(tile.mountainPassId !== null);
        minimumElevation = Math.min(minimumElevation, tile.elevation);
        maximumElevation = Math.max(maximumElevation, tile.elevation);
    }

    if (maximumElevation - minimumElevation < 0.12) {
        evidence.highlands = 0;
    }

    return Object.freeze(evidence);
}

function observedTraits(evidence: ObservedEvidence): RegionalTrait[] {
    const t = REGIONAL_KNOWLEDGE_THRESHOLDS;
    const traits: RegionalTrait[] = [];

    if (evidence.woodland >= t.woodlandTiles) traits.push('woodland');
    if (evidence.openCountry >= t.openCountryTiles) traits.push('open-country');
    if (evidence.mountainCountry >= t.mountainTiles) traits.push('mountain-country');
    if (evidence.highlands >= t.elevatedTiles) traits.push('highlands');
    if (evidence.riverlands >= t.riverTiles) traits.push('riverlands');
    if (evidence.coastlands >= t.coastalTiles) traits.push('coastlands');
    if (evidence.lush >= t.climateTiles) traits.push('lush');
    if (evidence.cool >= t.climateTiles) traits.push('cool');
    if (evidence.warm >= t.climateTiles) traits.push('warm');
    if (evidence.rugged >= t.ruggedTiles) traits.push('rugged');
    if (evidence.passCountry > 0) traits.push('pass-country');

    return traits;
}

function observedPrimary(
    traits: readonly RegionalTrait[],
    evidence: ObservedEvidence
): RegionalCharacter {
    const candidates: { character: Exclude<RegionalCharacter, 'mixed'>; evidence: number }[] = [
        { character: 'woodland', evidence: evidence.woodland },
        { character: 'open-country', evidence: evidence.openCountry },
        { character: 'mountain-country', evidence: evidence.mountainCountry },
        { character: 'highlands', evidence: evidence.highlands },
        { character: 'riverlands', evidence: evidence.riverlands },
        { character: 'coastlands', evidence: evidence.coastlands }
    ];
    const supported = candidates.filter(candidate =>
        traits.includes(candidate.character)
    ).sort((first, second) =>
        second.evidence - first.evidence ||
        candidates.indexOf(first) - candidates.indexOf(second)
    );

    if (supported.length === 0) {
        return 'mixed';
    }

    if (
        supported.length > 1 &&
        supported[0].evidence === supported[1].evidence
    ) {
        return 'mixed';
    }

    return supported[0].character;
}

function observedName(
    primary: RegionalCharacter,
    traits: readonly RegionalTrait[]
): string {
    if (primary === 'mixed') {
        return 'Surveyed Mixed Country';
    }

    const names: Record<Exclude<RegionalCharacter, 'mixed'>, string> = {
        woodland: 'Surveyed Woodlands',
        'open-country': 'Surveyed Open Country',
        'mountain-country': 'Surveyed Mountain Country',
        highlands: 'Surveyed Highlands',
        riverlands: 'Surveyed Riverlands',
        coastlands: 'Surveyed Coastlands'
    };
    const qualifier = traits.includes('rugged') ? 'Rugged ' :
        traits.includes('lush') ? 'Lush ' : '';

    return `${qualifier}${names[primary]}`;
}

function describeObservations(
    primary: RegionalCharacter,
    traits: readonly RegionalTrait[],
    tier: 'surveyed' | 'charted'
): string {
    const labels: Partial<Record<RegionalTrait, string>> = {
        woodland: 'forest cover',
        'open-country': 'open ground',
        'mountain-country': 'mountain terrain',
        highlands: 'elevated ground',
        riverlands: 'river courses',
        coastlands: 'a discovered coast',
        lush: 'lush forest',
        cool: 'cool conditions',
        warm: 'warm conditions',
        rugged: 'rugged slopes',
        'pass-country': 'a mountain pass'
    };
    const facts = traits.map(trait => labels[trait]).filter(Boolean);

    if (facts.length === 0 || primary === 'mixed') {
        return tier === 'charted'
            ? 'Observed terrain remains varied, with no single character dominant.'
            : 'Current observations show a mixture of terrain.';
    }

    const detail = tier === 'charted' ? facts : facts.slice(0, 2);
    return `Observed terrain includes ${joinList(detail as string[])}.`;
}

function hasDiscoveredWaterNeighbor(
    tile: WorldTile,
    coordinates: ReadonlyMap<string, WorldTile>,
    visibility: PlayerVisibility
): boolean {
    const offsets = tile.col % 2 === 0
        ? [[0, -1], [1, -1], [1, 0], [0, 1], [-1, 0], [-1, -1]]
        : [[0, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];

    return offsets.some(([dc, dr]) => {
        const neighbor = coordinates.get(`${tile.col + dc},${tile.row + dr}`);
        return neighbor?.terrain === 'Water' &&
            visibility.isDiscovered(neighbor);
    });
}

function joinList(values: readonly string[]): string {
    if (values.length <= 1) return values[0] ?? 'varied ground';
    if (values.length === 2) return `${values[0]} and ${values[1]}`;
    return `${values.slice(0, -1).join(', ')}, and ` +
        `${values[values.length - 1]}`;
}
