import type { FactionId } from './SettlementControl.ts';
import type {
    SettlementType,
    StrategicLocation
} from './StrategicLocations.ts';

export const BASE_SUPPLIES_YIELD: Readonly<Record<SettlementType, number>> =
    Object.freeze({
        Hamlet: 1,
        Village: 2,
        Town: 3
    });

export const SUPPLIES_PER_DEVELOPMENT_LEVEL = 1;

const MAX_SAFE_DEVELOPMENT_LEVEL = Number.MAX_SAFE_INTEGER -
    Math.max(...Object.values(BASE_SUPPLIES_YIELD));

export type SettlementOwnershipSnapshot = ReadonlyMap<string, FactionId | null>;

export interface SettlementYieldBreakdown {
    readonly baseYield: number;
    readonly developmentBonus: number;
    readonly totalYield: number;
}

export interface SettlementEconomyInfo {
    readonly siteId: string;
    readonly settlementType: SettlementType | null;
    readonly controller: FactionId | null;
    readonly developmentLevel: number;
    readonly baseYield: number;
    readonly developmentBonus: number;
    readonly potentialYield: number;
    readonly currentOutput: number;
}

export interface SettlementProductionContribution {
    readonly siteId: string;
    readonly settlementType: SettlementType;
    readonly controller: FactionId | null;
    readonly developmentLevel: number;
    readonly baseYield: number;
    readonly developmentBonus: number;
    readonly produced: number;
}

export interface SuppliesResolutionResult {
    readonly round: number;
    readonly faction: FactionId;
    readonly previousBalance: number;
    readonly totalProduced: number;
    readonly newBalance: number;
    readonly producingSettlementCount: number;
    readonly contributions: readonly SettlementProductionContribution[];
}

export interface SuppliesEconomyOptions {
    initialPlayerSupplies?: number;
    initialDevelopmentLevels?:
        | ReadonlyMap<string, number>
        | Readonly<Record<string, number>>;
}

function isSettlementType(value: unknown): value is SettlementType {
    return value === 'Hamlet' || value === 'Village' || value === 'Town';
}

function normalizeDevelopmentLevel(level: number): number {
    if (!Number.isFinite(level) || level <= 0) {
        return 0;
    }

    const normalized = Math.floor(level);

    return isSafeDevelopmentLevel(normalized) ? normalized : 0;
}

function isSafeDevelopmentLevel(level: number): boolean {
    return Number.isSafeInteger(level) &&
        level >= 0 &&
        level <= MAX_SAFE_DEVELOPMENT_LEVEL;
}

function normalizeInitialSupplies(amount: number | undefined): number {
    if (amount === undefined || !Number.isFinite(amount) || amount < 0) {
        return 0;
    }

    const normalized = Math.floor(amount);

    return Number.isSafeInteger(normalized) ? normalized : 0;
}

function compareSiteIds(first: string, second: string): number {
    return first < second ? -1 : first > second ? 1 : 0;
}

/**
 * Single deterministic yield calculation shared by settlement inspection and
 * round resolution.
 */
export function calculateSettlementYield(
    settlementType: SettlementType | string | null | undefined,
    developmentLevel = 0
): SettlementYieldBreakdown {
    if (!isSettlementType(settlementType)) {
        return Object.freeze({
            baseYield: 0,
            developmentBonus: 0,
            totalYield: 0
        });
    }

    const baseYield = BASE_SUPPLIES_YIELD[settlementType];
    const normalizedLevel = normalizeDevelopmentLevel(developmentLevel);
    const developmentBonus = normalizedLevel * SUPPLIES_PER_DEVELOPMENT_LEVEL;
    const totalYield = baseYield + developmentBonus;

    if (
        !Number.isSafeInteger(developmentBonus) ||
        !Number.isSafeInteger(totalYield)
    ) {
        throw new Error(
            'Settlement yield exceeds the safe integer range.'
        );
    }

    return Object.freeze({
        baseYield,
        developmentBonus,
        totalYield
    });
}

/**
 * Runtime Supplies economy keyed by stable settlement id. Economic state is
 * kept separate from generated geography and settlement ownership.
 */
export class SuppliesEconomy {
    private readonly sitesById = new Map<
        string,
        { readonly id: string; readonly settlementType: SettlementType }
    >();
    private readonly sortedSiteIds: readonly string[];
    private readonly developmentLevels = new Map<string, number>();
    private readonly balances = new Map<FactionId, number>([
        ['player', 0],
        ['eastern', 0]
    ]);
    private readonly initialPlayerSupplies: number;
    private readonly initialDevelopmentLevels = new Map<string, number>();
    private _lastResolution: SuppliesResolutionResult | null = null;

    constructor(
        sites: readonly StrategicLocation[],
        options: SuppliesEconomyOptions = {}
    ) {
        for (const site of sites) {
            if (
                !site ||
                typeof site.id !== 'string' ||
                !site.id.trim() ||
                !isSettlementType(site.settlementType) ||
                this.sitesById.has(site.id)
            ) {
                continue;
            }

            this.sitesById.set(site.id, {
                id: site.id,
                settlementType: site.settlementType
            });
            this.developmentLevels.set(site.id, 0);
        }

        this.sortedSiteIds = [...this.sitesById.keys()].sort(compareSiteIds);

        this.initialPlayerSupplies = normalizeInitialSupplies(
            options.initialPlayerSupplies
        );
        this.balances.set('player', this.initialPlayerSupplies);

        if (options.initialDevelopmentLevels) {
            const entries = options.initialDevelopmentLevels instanceof Map
                ? options.initialDevelopmentLevels.entries()
                : Object.entries(options.initialDevelopmentLevels);

            for (const [siteId, level] of entries) {
                if (
                    this.sitesById.has(siteId) &&
                    typeof level === 'number' &&
                    Number.isFinite(level) &&
                    level >= 0
                ) {
                    const normalized = Math.floor(level);

                    if (isSafeDevelopmentLevel(normalized)) {
                        this.developmentLevels.set(siteId, normalized);
                        this.initialDevelopmentLevels.set(siteId, normalized);
                    }
                }
            }
        }
    }

    get lastResolution(): SuppliesResolutionResult | null {
        return this._lastResolution;
    }

    getSupplies(faction: FactionId = 'player'): number {
        return this.balances.get(faction) ?? 0;
    }

    /**
     * Low-level mutation primitive. Gameplay should debit Supplies through a
     * domain transaction such as `recruitUnits()`.
     */
    spendSupplies(amount: number, faction: FactionId = 'player'): boolean {
        if (
            typeof amount !== 'number' ||
            !Number.isSafeInteger(amount) ||
            amount < 0
        ) {
            return false;
        }

        const balance = this.getSupplies(faction);

        if (!Number.isSafeInteger(balance) || amount > balance) {
            return false;
        }

        this.balances.set(faction, balance - amount);
        return true;
    }

    /**
     * Reconciles a faction's balance with authoritative campaign state.
     * Rejects negative, non-finite, or unsafe values.
     */
    setSupplies(amount: number, faction: FactionId = 'player'): boolean {
        if (
            typeof amount !== 'number' ||
            !Number.isSafeInteger(amount) ||
            amount < 0
        ) {
            return false;
        }

        this.balances.set(faction, amount);
        return true;
    }

    /**
     * Low-level compensation primitive used by domain transactions. Refuses to
     * create an unsafe balance.
     */
    creditSupplies(amount: number, faction: FactionId = 'player'): boolean {
        if (
            typeof amount !== 'number' ||
            !Number.isSafeInteger(amount) ||
            amount < 0
        ) {
            return false;
        }

        const balance = this.getSupplies(faction);
        const nextBalance = balance + amount;

        if (
            !Number.isSafeInteger(balance) ||
            !Number.isSafeInteger(nextBalance)
        ) {
            return false;
        }

        this.balances.set(faction, nextBalance);
        return true;
    }

    getDevelopmentLevel(siteId: string): number {
        return this.developmentLevels.get(siteId) ?? 0;
    }

    /**
     * Low-level mutation primitive for runtime development state. Gameplay
     * changes should go through a development transaction once M4 defines one.
     */
    setDevelopmentLevel(siteId: string, level: number): boolean {
        if (
            !this.sitesById.has(siteId) ||
            typeof level !== 'number' ||
            !Number.isFinite(level) ||
            level < 0
        ) {
            return false;
        }

        const normalized = Math.floor(level);

        if (!isSafeDevelopmentLevel(normalized)) {
            return false;
        }

        this.developmentLevels.set(siteId, normalized);
        return true;
    }

    /**
     * Read-only inspection summary for a settlement given an observed
     * controller. Safely returns zeroes for unknown or invalid references.
     */
    getSettlementInfo(
        site: StrategicLocation | null | undefined,
        controller: FactionId | null
    ): SettlementEconomyInfo {
        if (
            !site ||
            typeof site.id !== 'string' ||
            !this.sitesById.has(site.id)
        ) {
            return Object.freeze({
                siteId: site?.id ?? '',
                settlementType: null,
                controller: null,
                developmentLevel: 0,
                baseYield: 0,
                developmentBonus: 0,
                potentialYield: 0,
                currentOutput: 0
            });
        }

        const registered = this.sitesById.get(site.id)!;
        const developmentLevel = this.getDevelopmentLevel(registered.id);
        const yieldBreakdown = calculateSettlementYield(
            registered.settlementType,
            developmentLevel
        );
        const currentOutput = controller === 'player'
            ? yieldBreakdown.totalYield
            : 0;

        return Object.freeze({
            siteId: registered.id,
            settlementType: registered.settlementType,
            controller,
            developmentLevel,
            baseYield: yieldBreakdown.baseYield,
            developmentBonus: yieldBreakdown.developmentBonus,
            potentialYield: yieldBreakdown.totalYield,
            currentOutput
        });
    }

    /**
     * Resolves player Supplies production for `round` using the stable
     * ownership snapshot observed at the round-resolution boundary.
     */
    resolveRound(
        round: number,
        ownershipSnapshot: SettlementOwnershipSnapshot
    ): SuppliesResolutionResult {
        if (!Number.isInteger(round) || round < 1) {
            throw new Error(`Invalid round number for economy resolution: ${round}`);
        }

        const previousBalance = this.getSupplies('player');

        if (!Number.isSafeInteger(previousBalance)) {
            throw new Error(
                'Player Supplies balance exceeds the safe integer range.'
            );
        }

        const contributions: SettlementProductionContribution[] = [];
        let totalProduced = 0;
        let producingSettlementCount = 0;

        for (const siteId of this.sortedSiteIds) {
            const site = this.sitesById.get(siteId)!;
            const controller = ownershipSnapshot.get(siteId) ?? null;
            const developmentLevel = this.getDevelopmentLevel(siteId);

            if (controller === 'player') {
                const yieldBreakdown = calculateSettlementYield(
                    site.settlementType,
                    developmentLevel
                );
                const nextProduced = totalProduced +
                    yieldBreakdown.totalYield;

                if (!Number.isSafeInteger(nextProduced)) {
                    throw new Error(
                        'Supplies production exceeds the safe integer range.'
                    );
                }

                totalProduced = nextProduced;
                producingSettlementCount++;

                contributions.push(Object.freeze({
                    siteId,
                    settlementType: site.settlementType,
                    controller,
                    developmentLevel,
                    baseYield: yieldBreakdown.baseYield,
                    developmentBonus: yieldBreakdown.developmentBonus,
                    produced: yieldBreakdown.totalYield
                }));
            } else {
                contributions.push(Object.freeze({
                    siteId,
                    settlementType: site.settlementType,
                    controller,
                    developmentLevel,
                    baseYield: 0,
                    developmentBonus: 0,
                    produced: 0
                }));
            }
        }

        const newBalance = previousBalance + totalProduced;

        if (!Number.isSafeInteger(newBalance)) {
            throw new Error(
                'Supplies balance would exceed the safe integer range.'
            );
        }

        this.balances.set('player', newBalance);

        const result: SuppliesResolutionResult = Object.freeze({
            round,
            faction: 'player',
            previousBalance,
            totalProduced,
            newBalance,
            producingSettlementCount,
            contributions: Object.freeze(contributions)
        });

        this._lastResolution = result;
        return result;
    }

    reset(): void {
        this.balances.set('player', this.initialPlayerSupplies);
        this.balances.set('eastern', 0);

        for (const siteId of this.sortedSiteIds) {
            this.developmentLevels.set(
                siteId,
                this.initialDevelopmentLevels.get(siteId) ?? 0
            );
        }

        this._lastResolution = null;
    }
}
