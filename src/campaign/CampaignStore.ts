import {
    createCompletedConstructionIntroState,
    createInitialConstructionIntroState
} from '../founding/ConstructionIntro.ts';
import {
    clearingDisplayName,
    createCompletedOpeningState,
    type OpeningStage
} from '../founding/Opening.ts';
import {
    createInitialWorldState,
    ESCORT_SURVEY_HEXES,
    HOME_COORDINATE,
    HOME_SITE_ID,
    isValidActionJournal,
    TALLYWOOD_SITE_ID,
    validateWorldState,
    type CampaignAction,
    type WorldState
} from './WorldState.ts';

export const CAMPAIGN_STORAGE_KEY = 'parallax.campaign.v2';
export const LEGACY_FOUNDING_KEY = 'parallax.founding.clearing.v1';
export const LEGACY_CHARTER_KEY = 'parallax.charter.campaign.v1';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export class CampaignStorageConflict extends Error { }

export interface CampaignLoadResult {
    readonly state: WorldState;
    readonly migratedFrom: readonly ('founding-v1' | 'charter-v1')[];
}

export interface StoredWorldSummary {
    readonly exists: boolean;
    readonly source: 'v2' | 'legacy-v1' | 'none';
    readonly openingStage: OpeningStage | null;
    readonly day: number | null;
    readonly clearingName: string | null;
    readonly residentCount: number | null;
}

/**
 * Inspects local storage without mutating or migrating any saved data so the
 * entry flow can decide whether to boot straight into a new-world awakening
 * or offer Continue World / Begin New World.
 */
export function inspectStoredWorld(
    storage: StorageLike,
    key = CAMPAIGN_STORAGE_KEY
): StoredWorldSummary {
    const rawV2 = storage.getItem(key);
    if (rawV2 !== null) {
        try {
            const parsed = JSON.parse(rawV2) as Partial<WorldState>;
            const opening = parsed?.homeSettlement?.opening ?? createCompletedOpeningState();
            const day = typeof parsed?.clock?.settlementShift === 'number'
                ? parsed.clock.settlementShift
                : null;
            const residentCount = Array.isArray(parsed?.homeSettlement?.residents)
                ? parsed.homeSettlement.residents.length + 1
                : null;
            return {
                exists: true,
                source: 'v2',
                openingStage: opening.stage ?? 'settled',
                day,
                clearingName: clearingDisplayName(opening),
                residentCount
            };
        } catch {
            return {
                exists: true,
                source: 'v2',
                openingStage: null,
                day: null,
                clearingName: null,
                residentCount: null
            };
        }
    }

    if (
        key === CAMPAIGN_STORAGE_KEY &&
        (storage.getItem(LEGACY_FOUNDING_KEY) !== null || storage.getItem(LEGACY_CHARTER_KEY) !== null)
    ) {
        return {
            exists: true,
            source: 'legacy-v1',
            openingStage: 'settled',
            day: null,
            clearingName: 'Alder Clearing',
            residentCount: null
        };
    }

    return {
        exists: false,
        source: 'none',
        openingStage: null,
        day: null,
        clearingName: null,
        residentCount: null
    };
}

function tryMigrateLegacy(storage: StorageLike): CampaignLoadResult | null {
    const rawFounding = storage.getItem(LEGACY_FOUNDING_KEY);
    const rawCharter = storage.getItem(LEGACY_CHARTER_KEY);

    if (rawFounding === null && rawCharter === null) {
        return null;
    }

    const migratedFrom: ('founding-v1' | 'charter-v1')[] = [];
    const next = createInitialWorldState();

    if (rawFounding !== null) {
        let parsed: Record<string, unknown>;
        try {
            parsed = JSON.parse(rawFounding);
        } catch {
            throw new CampaignStorageConflict(
                'Incompatible legacy founding save. Original data has been preserved.'
            );
        }
        if (!parsed || parsed.version !== 1 || parsed.layout !== 1) {
            throw new CampaignStorageConflict(
                'Incompatible legacy founding save. Original data has been preserved.'
            );
        }
        next.clock.settlementShift = Number(parsed.shift);
        next.homeSettlement = {
            site: typeof parsed.site === 'string' ? parsed.site : next.homeSettlement.site,
            layout: 1,
            timber: Number(parsed.timber),
            meals: Number(parsed.meals),
            nextId: Number(parsed.nextId),
            buildings: structuredClone(parsed.buildings as WorldState['homeSettlement']['buildings']),
            residents: structuredClone(parsed.residents as WorldState['homeSettlement']['residents']),
            leader: structuredClone(parsed.leader as WorldState['homeSettlement']['leader']),
            welcomed: Boolean(parsed.welcomed),
            invite: Boolean(parsed.invite),
            agreement: Boolean(parsed.agreement),
            delivered: Number(parsed.delivered),
            completedShift: parsed.completedShift === null ? null : Number(parsed.completedShift),
            opening: createCompletedOpeningState(),
            construction: createCompletedConstructionIntroState()
        };
        const known = Array.isArray(parsed.known) ? (parsed.known as string[]) : [ESCORT_SURVEY_HEXES[0]];
        next.knowledge.discoveredHexes = [...new Set(known)];
        if (next.knowledge.discoveredHexes.includes('12,14')) {
            if (!next.knowledge.discoveredSites.includes(TALLYWOOD_SITE_ID)) {
                next.knowledge.discoveredSites.push(TALLYWOOD_SITE_ID);
            }
            next.settlements[TALLYWOOD_SITE_ID] = {
                siteId: TALLYWOOD_SITE_ID,
                controller: null,
                developmentLevel: 0,
                relation: next.homeSettlement.agreement ? 'agreement' : 'neutral',
                agreements: next.homeSettlement.agreement ? ['tallywood-escort-provisions'] : [],
                deliveredMeals: next.homeSettlement.delivered
            };
            next.routes.push({
                id: 'alder-to-tallywood',
                fromSiteId: HOME_SITE_ID,
                toSiteId: TALLYWOOD_SITE_ID,
                kind: 'escort',
                status: next.homeSettlement.agreement ? 'active' : 'surveyed',
                path: [
                    { ...HOME_COORDINATE },
                    { col: 12, row: 14 }
                ]
            });
        }
        if (next.homeSettlement.completedShift !== null) {
            next.campaign.milestones['founding-complete'] = next.homeSettlement.completedShift;
        }
        if (parsed.perspective === 'region') {
            next.campaign.activePerspective = 'region';
        }
        migratedFrom.push('founding-v1');
    }

    if (rawCharter !== null) {
        let parsed: Record<string, unknown>;
        try {
            parsed = JSON.parse(rawCharter);
        } catch {
            throw new CampaignStorageConflict(
                'Incompatible legacy charter save. Original data has been preserved.'
            );
        }
        const geo = parsed?.geographyVersion === undefined ? 1 : parsed.geographyVersion;
        const previousExpeditions = parsed?.previousExpeditions === undefined ? [] : parsed.previousExpeditions;
        if (
            parsed?.version !== 1 ||
            (geo !== 1 && geo !== 2) ||
            !isValidActionJournal(parsed.actions) ||
            !Array.isArray(previousExpeditions) ||
            previousExpeditions.some(j => !isValidActionJournal(j))
        ) {
            throw new CampaignStorageConflict(
                'Incompatible legacy charter save. Original data has been preserved.'
            );
        }
        next.warfare = {
            geographyVersion: geo,
            actions: structuredClone(parsed.actions as CampaignAction[]),
            previousExpeditions: structuredClone(previousExpeditions as CampaignAction[][])
        };
        if (rawFounding === null && (parsed.actions as CampaignAction[]).length > 0) {
            next.campaign.activePerspective = 'warfare';
        }
        migratedFrom.push('charter-v1');
    }

    validateWorldState(next);
    return { state: next, migratedFrom };
}

/**
 * Single authoritative localStorage store for WorldState.
 * Uses clone -> mutate -> validate -> compare-and-swap write so storage quota
 * errors or validation failures never corrupt in-memory or persisted state.
 */
export class CampaignStore {
    private readonly storage: StorageLike;
    private readonly key: string;
    private raw: string | null;
    private _state: WorldState;
    readonly migratedFrom: readonly ('founding-v1' | 'charter-v1')[];

    constructor(storage: StorageLike, key = CAMPAIGN_STORAGE_KEY) {
        this.storage = storage;
        this.key = key;
        this.raw = storage.getItem(key);

        if (this.raw !== null) {
            let parsed: unknown;
            try {
                parsed = JSON.parse(this.raw);
                // Backward-compatible hydration for M1/M2/M3A v2 saves lacking economy.ledger or clock.dayElapsedMs.
                if (parsed && typeof parsed === 'object') {
                    const obj = parsed as Record<string, unknown>;
                    if (
                        obj.economy &&
                        typeof obj.economy === 'object' &&
                        !('ledger' in obj.economy)
                    ) {
                        (obj.economy as Record<string, unknown>).ledger = [];
                    }
                    if (
                        obj.clock &&
                        typeof obj.clock === 'object' &&
                        !('dayElapsedMs' in obj.clock)
                    ) {
                        (obj.clock as Record<string, unknown>).dayElapsedMs = 0;
                    }
                    if (
                        obj.homeSettlement &&
                        typeof obj.homeSettlement === 'object'
                    ) {
                        const hs = obj.homeSettlement as Record<string, unknown>;
                        const hadNoOpening = !('opening' in hs);
                        if (hadNoOpening) {
                            // Pre-Act-I saves already belong to an active settlement; do not replay awakening.
                            hs.opening = createCompletedOpeningState();
                        } else if (hs.opening && typeof hs.opening === 'object') {
                            const op = hs.opening as Record<string, unknown>;
                            const isSettled = op.stage === 'settled';
                            if (!('arrivedAtClearing' in op)) {
                                op.arrivedAtClearing = isSettled || op.stage === 'met-settler';
                            }
                            if (!('chapterTitleShown' in op)) {
                                op.chapterTitleShown = isSettled;
                            }
                        }
                        if (!('construction' in hs)) {
                            const hasExtraBuildings = Array.isArray(hs.buildings) && hs.buildings.length > 2;
                            const completedShift = hs.completedShift !== null && hs.completedShift !== undefined;
                            // Pre-Act-I saves or worlds that already started building keep immediate Build access;
                            // newer Act I saves with only Wagon + Cookfire organically experience the construction intro.
                            hs.construction = (hadNoOpening || hasExtraBuildings || completedShift)
                                ? createCompletedConstructionIntroState()
                                : createInitialConstructionIntroState();
                        }
                    }
                }
                validateWorldState(parsed);
            } catch {
                throw new CampaignStorageConflict(
                    'Incompatible campaign save. The original data has been preserved.'
                );
            }
            this._state = parsed;
            this.migratedFrom = Object.freeze([]);
            return;
        }

        const migrated = key === CAMPAIGN_STORAGE_KEY ? tryMigrateLegacy(storage) : null;
        if (migrated) {
            const serialized = JSON.stringify(migrated.state);
            // Persist migrated v2 state while leaving legacy v1 keys untouched.
            this.storage.setItem(this.key, serialized);
            this.raw = serialized;
            this._state = migrated.state;
            this.migratedFrom = Object.freeze(migrated.migratedFrom);
            return;
        }

        this._state = createInitialWorldState();
        this.migratedFrom = Object.freeze([]);
    }

    get state(): WorldState {
        return this._state;
    }

    /**
     * Explicitly starts a brand-new world in Alder Clearing at the Act I
     * awakening stage and persists it immediately into the v2 key.
     * Because the v2 key is written directly, any lingering legacy v1 keys are
     * safely bypassed and will never silently resurrect an old world on reload.
     */
    static createFreshWorld(
        storage: StorageLike,
        key = CAMPAIGN_STORAGE_KEY
    ): CampaignStore {
        const fresh = createInitialWorldState();
        validateWorldState(fresh);
        storage.setItem(key, JSON.stringify(fresh));
        return new CampaignStore(storage, key);
    }

    commit(mutator: (draft: WorldState) => void): WorldState {
        const next = structuredClone(this._state);
        mutator(next);
        validateWorldState(next);

        if (this.storage.getItem(this.key) !== this.raw) {
            throw new CampaignStorageConflict(
                'The campaign record changed in another tab. Reload to resume.'
            );
        }

        const serialized = JSON.stringify(next);
        this.storage.setItem(this.key, serialized);
        this.raw = serialized;
        this._state = next;
        return this._state;
    }
}
