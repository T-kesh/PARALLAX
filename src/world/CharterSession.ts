import type { BattleResult } from './Battle.ts';
import { CAMPAIGN_FACTIONS, type BoundCharter, type CharterFactionId } from './CharterChapter.ts';
import type { HexGrid } from './HexGrid.ts';
import type { SettlementClaimResult, FactionId } from './SettlementControl.ts';
import type { StrategicLocation } from './StrategicLocations.ts';
import type { UnitTypeId } from './UnitArchetypes.ts';
import type { PlayerVisibility, TileVisibilityState } from './Visibility.ts';
import type { WorldTile } from './WorldGenerator.ts';

interface SiteObservation {
    readonly position: Readonly<{ col: number; row: number }>;
    readonly controller: CharterFactionId | null;
    readonly occupants: readonly CharterFactionId[];
    readonly round: number;
    readonly source: 'Army I observation';
    readonly approaches: number;
    readonly riverAccess: boolean;
    readonly coastalAccess: boolean;
    readonly passAccess: boolean;
}

export type CharterEvent =
    | Readonly<{ kind: 'battle'; round: number; winner: 'player' | 'rival' }>
    | Readonly<{ kind: 'objective-claimed' | 'preparation-claimed'; round: number; siteId: string }>
    | Readonly<{ kind: 'preparation-recruited'; round: number; unitType: UnitTypeId }>;

/** Session-local journal. Hidden sites are never queried for live facts. */
export class CharterSession {
    private readonly observations = new Map<string, SiteObservation>();
    private readonly events: CharterEvent[] = [];
    private readonly bound: BoundCharter;

    constructor(bound: BoundCharter) {
        this.bound = bound;
    }

    briefing() {
        const { chapter } = this.bound;
        return {
            title: chapter.title, playerRole: chapter.playerRole, premise: chapter.premise,
            orders: chapter.orders, sponsor: chapter.factions[chapter.sponsor],
            rival: chapter.factions[chapter.rival]
        };
    }

    observe<T extends WorldTile>(
        round: number, visibility: PlayerVisibility, locations: Iterable<StrategicLocation>,
        grid: HexGrid<T>, getController: (id: string) => FactionId | null,
        getOccupants: (site: StrategicLocation) => readonly CharterFactionId[]
    ): void {
        for (const site of locations) {
            if (!visibility.isVisible(site)) continue;
            const tile = grid.get(site.col, site.row);
            if (!tile || !this.bound.identities.has(site.id)) continue;
            const neighbors = grid.getNeighbors(site).filter(neighbor => visibility.isVisible(neighbor));
            const controller = getController(site.id);
            const observation: SiteObservation = {
                position: Object.freeze({ col: site.col, row: site.row }),
                controller: controller && CAMPAIGN_FACTIONS[controller],
                occupants: Object.freeze([...getOccupants(site)]),
                round,
                source: 'Army I observation',
                approaches: neighbors.filter(neighbor =>
                    neighbor.traversable && neighbor.movementCost !== null).length,
                riverAccess: tile.riverFlow > 0 || neighbors.some(neighbor =>
                    neighbor.riverFlow > 0 ||
                    (neighbor.riverTo?.col === site.col && neighbor.riverTo.row === site.row)),
                coastalAccess: neighbors.some(neighbor => neighbor.terrain === 'Water'),
                passAccess: tile.isMountainPass || neighbors.some(neighbor => neighbor.isMountainPass)
            };
            this.observations.set(site.id, Object.freeze(observation));
        }
    }

    siteKnowledge(id: string, visibility: TileVisibilityState) {
        if (visibility === 'unknown') return null;
        const observation = this.observations.get(id);
        const identity = this.bound.identities.get(id);
        if (!observation || !identity) return null;
        return {
            identity,
            current: visibility === 'visible',
            observation
        };
    }

    reports() {
        return this.bound.chapter.reports
            .filter(report => this.observations.has(report.siteId))
            .map(({ id, source, title, account }) => ({ id, source, title, account }));
    }

    recordBattle(result: BattleResult, round: number): void {
        if (!this.events.some(event => event.kind === 'battle')) {
            this.events.push(Object.freeze({ kind: 'battle', round, winner: result.winner }));
        }
    }

    recordClaim(claim: SettlementClaimResult, round: number): void {
        if (claim.status !== 'claimed' || claim.controller !== 'player') return;
        const outcome = this.outcome();
        if (claim.siteId === this.bound.preparation.id && !outcome.preparationClaimed) {
            this.events.push(Object.freeze({ kind: 'preparation-claimed', round, siteId: claim.siteId }));
        }
        if (claim.siteId === this.bound.objective.id && outcome.rivalDefeated && !outcome.objectiveClaimed) {
            this.events.push(Object.freeze({ kind: 'objective-claimed', round, siteId: claim.siteId }));
        }
    }

    recordRecruitment(siteId: string, unitType: UnitTypeId, round: number): void {
        if (siteId === this.bound.preparation.id && this.outcome().preparationClaimed) {
            this.events.push(Object.freeze({ kind: 'preparation-recruited', round, unitType }));
        }
    }

    history(): readonly CharterEvent[] {
        return Object.freeze([...this.events]);
    }

    outcome() {
        const battle = this.events.find(event => event.kind === 'battle');
        const objectiveClaimed = this.events.some(event => event.kind === 'objective-claimed');
        return {
            rivalDefeated: battle?.winner === 'player',
            objectiveClaimed,
            preparationClaimed: this.events.some(event => event.kind === 'preparation-claimed'),
            preparationRecruits: this.events.filter(event => event.kind === 'preparation-recruited').length,
            state: objectiveClaimed ? 'completed' :
                battle?.winner === 'rival' ? 'defeated' :
                    battle ? 'secure-objective' : 'in-progress'
        } as const;
    }
}

export type CharterSiteKnowledge = NonNullable<ReturnType<CharterSession['siteKnowledge']>>;
