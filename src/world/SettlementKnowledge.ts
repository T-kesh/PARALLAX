import type { PlayerVisibility } from './Visibility.ts';
import type {
    SettlementType,
    StrategicLocation
} from './StrategicLocations.ts';
import type { CampaignZone } from './WorldGenerator.ts';

export interface KnownSettlementSummary {
    readonly count: number;
    readonly byRegion: Readonly<Record<CampaignZone, number>>;
    readonly byType: Readonly<Record<SettlementType, number>>;
}

/**
 * Projects world settlements through player knowledge for campaign-level UI.
 * Unknown sites never contribute to counters, tiers, or regional totals.
 */
export function summarizeKnownSettlements(
    locations: readonly StrategicLocation[],
    visibility: PlayerVisibility,
    getRegion: (location: StrategicLocation) => CampaignZone | null
): KnownSettlementSummary {
    const byRegion: Record<CampaignZone, number> = {
        'Western homeland': 0,
        'Neutral frontier': 0,
        'Eastern homeland': 0
    };
    const byType: Record<SettlementType, number> = {
        Hamlet: 0,
        Village: 0,
        Town: 0
    };
    let count = 0;

    for (const location of locations) {
        if (!visibility.hasSettlementKnowledge(location.id)) {
            continue;
        }

        count++;
        byType[location.settlementType]++;
        const region = getRegion(location);
        if (region) {
            byRegion[region]++;
        }
    }

    return Object.freeze({
        count,
        byRegion: Object.freeze(byRegion),
        byType: Object.freeze(byType)
    });
}
