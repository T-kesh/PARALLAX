import {
    BEDS,
    BERRIES,
    centre,
    DEFINITIONS,
    door,
    GATHER,
    MEADOWS,
    occupancy,
    placementProblem,
    walkable,
    WOOD,
    type Building,
    type Plan,
    type Point
} from './Clearing.ts';
import { CampaignRuntime } from '../campaign/CampaignRuntime.ts';
import {
    canPlayerBuild,
    COMMUNITY_SHELTER_SITE,
    type ConstructionIntroState,
    type ConstructionJudgement
} from './ConstructionIntro.ts';
import {
    RESIDENT_OPENING_VOICE,
    type OpeningContribution,
    type OpeningState
} from './Opening.ts';
import {
    CAMPAIGN_STORAGE_KEY,
    type StorageLike
} from '../campaign/CampaignStore.ts';
import {
    ESCORT_SURVEY_HEXES,
    HOME_COORDINATE,
    HOME_SITE_ID,
    HOME_SITE_KEY,
    TALLYWOOD_SITE_ID,
    type WorldState
} from '../campaign/WorldState.ts';

export const PROFILE = CAMPAIGN_STORAGE_KEY;
export const SITE = HOME_SITE_KEY;
export const SURVEY = [...ESCORT_SURVEY_HEXES];
export const PEOPLE = [
    { id: 'mara', name: 'Mara Vale', role: 'Quartermaster', story: 'I counted grain through two failed harvests. I can tell you exactly how long this wagon will last.', look: 1 },
    { id: 'oren', name: 'Oren Ash', role: 'Carpenter', story: 'My mother framed the old tollhouse. Pick a dry sill and I can raise a roof here.', look: 2 },
    { id: 'nell', name: 'Nell Reed', role: 'Grower', story: 'I brought bean seed sewn into my coat. Give me a patch of light and I’ll keep it growing.', look: 3 },
    { id: 'ives', name: 'Ives Moss', role: 'Woodlander', story: 'I know the old escort road. Tallywood kept its watch fires lit all winter.', look: 4 },
    { id: 'eda', name: 'Eda Fen', role: 'Herbalist', story: 'There is good sorrel by these trees. I can help with the harvest.', look: 3 },
    { id: 'kit', name: 'Kit Fen', role: 'Sawyer', story: 'A spare bed and a sharp saw. That’s enough for me to start again.', look: 2 }
] as const;

type Resident = { id: string; job: string };

/**
 * Projection of WorldState for Settlement views and pure clearing helpers.
 * Never persisted separately; always derived from authoritative WorldState.
 */
export interface FoundingState {
    version: 1;
    layout: 1;
    site: typeof SITE;
    shift: number;
    timber: number;
    meals: number;
    nextId: number;
    buildings: Building[];
    residents: Resident[];
    leader: Point;
    known: string[];
    welcomed: boolean;
    invite: boolean;
    agreement: boolean;
    delivered: number;
    perspective: 'settlement' | 'region';
    completedShift: number | null;
    opening: OpeningState;
    construction: ConstructionIntroState;
}

export const DELIVERY = 4;

export function creating(id: string, kind: Building['kind'], p: Point, turned = false): Building {
    return {
        id,
        kind,
        ...p,
        turned,
        level: kind === 'fire' || kind === 'wagon' ? 1 : 0,
        work: 0,
        reserved: DEFINITIONS[kind].cost,
        helped: false
    };
}

export function projectFoundingState(world: WorldState): FoundingState {
    const h = world.homeSettlement;
    return {
        version: 1,
        layout: 1,
        site: SITE,
        shift: world.clock.settlementShift,
        timber: h.timber,
        meals: h.meals,
        nextId: h.nextId,
        buildings: h.buildings,
        residents: h.residents,
        leader: h.leader,
        known: world.knowledge.discoveredHexes,
        welcomed: h.welcomed,
        invite: h.invite,
        agreement: h.agreement,
        delivered: h.delivered,
        perspective: world.campaign.activePerspective === 'region' ? 'region' : 'settlement',
        completedShift: h.completedShift,
        opening: h.opening,
        construction: h.construction
    };
}

export const population = (s: FoundingState) => s.residents.length + 1;
export const beds = (s: FoundingState) => 5 + s.buildings.reduce((n, b) => n + (b.kind === 'dwelling' ? b.level * 2 : 0), 0);
export const effort = (b: Building) => b.level === 1 && b.kind === 'dwelling' ? 2 : DEFINITIONS[b.kind].effort;
export const busy = (b: Building) => b.level === 0 || b.reserved > 0;

export function jobs(s: FoundingState) {
    const options = new Map([
        ['stores', 'Keep stores'],
        ['forage', 'Gather wild food'],
        ['deadwood', 'Gather fallen timber']
    ]);
    for (const b of s.buildings) {
        const title = DEFINITIONS[b.kind].name + ' ' + b.id.slice(1);
        if (busy(b)) options.set('build/' + b.id, 'Build ' + title);
        else if (b.kind === 'garden' || b.kind === 'yard') options.set('staff/' + b.id, 'Work ' + title);
    }
    return options;
}

export function jobPoint(s: FoundingState, job: string): Point {
    if (job === 'forage') return BERRIES;
    if (job === 'deadwood') return WOOD;
    const b = s.buildings.find(b => b.id === (job === 'stores' ? 'wagon' : job.split('/')[1]));
    return b ? door(b) : GATHER;
}

export function forecast(s: FoundingState) {
    let food = 0;
    let timber = 0;
    for (const r of s.residents) {
        if (r.job === 'forage') food += 2;
        if (r.job === 'deadwood') timber++;
        if (r.job.startsWith('staff/')) {
            const b = s.buildings.find(b => b.id === r.job.slice(6));
            if (b && !busy(b)) {
                if (b.kind === 'garden') food += 5;
                if (b.kind === 'yard') timber += 3;
            }
        }
    }
    const consumed = population(s);
    const spoilage = Number(s.meals > 0 && !s.residents.some(r => r.job === 'stores'));
    return {
        food,
        timber,
        consumed,
        spoilage,
        nextMeals: Math.max(0, s.meals + food - consumed - spoilage),
        nextTimber: s.timber + timber,
        shortage: Math.max(0, consumed + spoilage - s.meals - food)
    };
}

export function welcomeProblem(s: FoundingState) {
    if (s.welcomed) return 'The Fen household has settled here.';
    if (beds(s) < population(s) + 2) return 'Two spare beds are needed.';
    if (s.meals < 2 * (population(s) + 2)) return 'Set aside 14 meals for the enlarged household.';
    return '';
}

const established = (s: FoundingState) =>
    s.agreement &&
    s.welcomed &&
    beds(s) >= population(s) &&
    s.meals >= population(s) &&
    forecast(s).food >= population(s) + forecast(s).spoilage;

export const complete = (s: FoundingState) => s.completedShift !== null;

export function deliveryProblem(s: FoundingState) {
    if (s.agreement) return 'The council has accepted the first delivery.';
    if (!s.known.includes('12,14')) return 'Survey the escort road first.';
    if (s.meals < population(s) + DELIVERY) return 'Keep one meal per resident after loading four for the escorts.';
    return '';
}

export interface DaySettlementDiff {
    readonly day: number;
    readonly completedBuildings: readonly {
        readonly id: string;
        readonly kind: Building['kind'];
        readonly level: number;
    }[];
    readonly fenArrived: boolean;
}

/**
 * Single authoritative settlement day-boundary transition shared by
 * SettlementSession.finishShift() and WorldSimulation.
 */
export function applyDaySettlement(w: WorldState, nextDayElapsedMs = 0): DaySettlementDiff {
    const h = w.homeSettlement;
    const beforeLevels = new Map(h.buildings.map(b => [b.id, b.level]));
    const wasWelcomed = h.welcomed;
    const f = forecast(projectFoundingState(w));
    h.meals = f.nextMeals;
    h.timber = f.nextTimber;
    for (const b of h.buildings.filter(busy)) {
        const total = effort(b);
        const cost = b.level ? 3 : DEFINITIONS[b.kind].cost;
        b.work += Number(b.helped) + h.residents.filter(r => r.job === 'build/' + b.id).length;
        b.helped = false;
        b.reserved = Math.ceil(Math.max(0, total - b.work) * cost / total);
        if (b.work >= total) {
            b.level++;
            b.work = 0;
            for (const r of h.residents) {
                if (r.job === 'build/' + b.id) {
                    r.job = b.kind === 'dwelling' ? 'deadwood' : 'staff/' + b.id;
                }
            }
        }
    }
    if (h.invite && !welcomeProblem(projectFoundingState(w))) {
        h.residents.push(...PEOPLE.slice(4).map(p => ({ id: p.id, job: 'forage' })));
        h.welcomed = true;
        h.invite = false;
    }
    w.clock.settlementShift++;
    w.clock.dayElapsedMs = Math.max(0, Math.floor(nextDayElapsedMs));

    const projected = projectFoundingState(w);
    if (w.homeSettlement.completedShift === null && established(projected)) {
        w.homeSettlement.completedShift = w.clock.settlementShift;
        w.campaign.milestones['founding-complete'] = w.clock.settlementShift;
    }

    const completedBuildings = h.buildings
        .filter(b => b.level > (beforeLevels.get(b.id) ?? 0))
        .map(b => ({ id: b.id, kind: b.kind, level: b.level }));

    return {
        day: w.clock.settlementShift,
        completedBuildings,
        fenArrived: !wasWelcomed && h.welcomed
    };
}

function demand(ok: unknown, message: string): asserts ok {
    if (!ok) throw Error(message);
}

/**
 * Domain service for Alder Clearing operations backed directly by the
 * authoritative CampaignRuntime / WorldState.
 */
export class SettlementSession {
    readonly runtime: CampaignRuntime;

    constructor(source: CampaignRuntime | StorageLike) {
        this.runtime = source instanceof CampaignRuntime
            ? source
            : CampaignRuntime.fromStorage(source);
    }

    get state(): FoundingState {
        return projectFoundingState(this.runtime.state);
    }

    private commit(change: (w: WorldState) => void): void {
        this.runtime.store.commit(w => {
            change(w);
            const projected = projectFoundingState(w);
            if (w.homeSettlement.completedShift === null && established(projected)) {
                w.homeSettlement.completedShift = w.clock.settlementShift;
                w.campaign.milestones['founding-complete'] = w.clock.settlementShift;
            }
        });
        this.runtime.syncDerivedFromState();
    }

    position(p: Point) {
        const current = this.runtime.state.homeSettlement.leader;
        if (p.x === current.x && p.y === current.y) return;
        demand(walkable(occupancy(this.runtime.state.homeSettlement.buildings), p.x, p.y), 'Choose reachable ground.');
        this.commit(w => {
            w.homeSettlement.leader = { ...p };
        });
    }

    finishAwakening() {
        if (this.runtime.state.homeSettlement.opening.stage !== 'awakening') return;
        this.commit(w => {
            if (w.homeSettlement.opening.stage === 'awakening') {
                w.homeSettlement.opening.stage = 'exploring';
            }
        });
    }

    markClearingArrived() {
        if (this.runtime.state.homeSettlement.opening.arrivedAtClearing) return;
        this.commit(w => {
            w.homeSettlement.opening.arrivedAtClearing = true;
        });
    }

    inspectWagon() {
        if (this.runtime.state.homeSettlement.opening.inspectedWagon) return;
        this.commit(w => {
            w.homeSettlement.opening.inspectedWagon = true;
        });
    }

    meetResident(id: string) {
        const current = this.runtime.state.homeSettlement.opening;
        const voice = RESIDENT_OPENING_VOICE[id];
        const needsRecord = !current.metResidents.includes(id);
        const needsName = Boolean(voice?.teachesClearingName && !current.learnedClearingName);
        const needsArrival = !current.arrivedAtClearing;
        const needsStage = current.stage === 'awakening' || current.stage === 'exploring';
        if (!needsRecord && !needsName && !needsArrival && !needsStage) return;

        this.commit(w => {
            const opening = w.homeSettlement.opening;
            if (!opening.metResidents.includes(id)) {
                opening.metResidents.push(id);
            }
            if (voice?.teachesClearingName) {
                opening.learnedClearingName = true;
            }
            opening.arrivedAtClearing = true;
            if (opening.stage === 'awakening' || opening.stage === 'exploring') {
                opening.stage = 'met-settler';
            }
        });
    }

    /**
     * Completes the outsider's first meaningful contribution to Alder Clearing.
     * Returns `true` when the Act I chapter title announcement should play
     * (guaranteed at most once per world and persisted atomically).
     */
    completeOpeningContribution(task: Exclude<OpeningContribution, 'restored'>): boolean {
        let shouldShowChapterTitle = false;
        this.commit(w => {
            const h = w.homeSettlement;
            demand(h.opening.stage !== 'settled' && h.opening.helpedTask === null, 'You have already earned your place at the fire.');
            if (task === 'oren-timber') {
                h.timber += 1;
                if (!h.opening.metResidents.includes('oren')) h.opening.metResidents.push('oren');
            } else {
                h.meals += 1;
                if (!h.opening.metResidents.includes('mara')) h.opening.metResidents.push('mara');
            }
            shouldShowChapterTitle = !h.opening.chapterTitleShown;
            h.opening.learnedClearingName = true;
            h.opening.arrivedAtClearing = true;
            h.opening.helpedTask = task;
            h.opening.stage = 'settled';
            h.opening.chapterTitleShown = true;
            w.campaign.milestones['opening-complete'] = w.clock.settlementShift;
        });
        return shouldShowChapterTitle;
    }

    /**
     * Opens the organic construction introduction once the protagonist has earned
     * goodwill at the fire in Act I (never re-triggers once already started or unlocked).
     */
    unlockConstructionInvitation() {
        const h = this.runtime.state.homeSettlement;
        if (h.opening.stage !== 'settled' || h.construction.stage !== 'locked') return;
        this.commit(w => {
            if (w.homeSettlement.opening.stage === 'settled' && w.homeSettlement.construction.stage === 'locked') {
                w.homeSettlement.construction.stage = 'invited';
            }
        });
    }

    /**
     * Accepts Oren's invitation to help set Alder Clearing's first timber shelter frame.
     * Stakes the real community dwelling worksite on dry ground (reserving 4 camp timber
     * and assigning Oren as carpenter) and transitions to `'gather-timber'`.
     */
    acceptConstructionInvitation(people: readonly Point[] = []): string {
        let createdSiteId = '';
        this.commit(w => {
            const h = w.homeSettlement;
            demand(h.opening.stage === 'settled', 'Earn a place at the fire before joining camp projects.');
            demand(h.construction.stage === 'invited', 'No construction invitation is waiting.');
            demand(h.timber >= DEFINITIONS.dwelling.cost, 'More camp timber is needed to stake the shelter frame.');

            const candidates: Point[] = [
                { x: COMMUNITY_SHELTER_SITE.x, y: COMMUNITY_SHELTER_SITE.y },
                ...MEADOWS
            ];
            let chosen: Building | null = null;
            for (const spot of candidates) {
                const candidate = creating('b' + h.nextId, 'dwelling', spot, false);
                if (!placementProblem(h.buildings, candidate, [h.leader, ...people])) {
                    chosen = candidate;
                    break;
                }
            }
            if (!chosen) {
                // Fallback ignoring transient actor overlap (ClearingView clears actors cleanly after sync).
                for (const spot of candidates) {
                    const candidate = creating('b' + h.nextId, 'dwelling', spot, false);
                    if (!placementProblem(h.buildings, candidate, [])) {
                        chosen = candidate;
                        break;
                    }
                }
            }
            demand(chosen, 'No dry meadow ground is open for the shelter frame.');

            h.timber -= chosen.reserved;
            h.nextId++;
            h.buildings.push(chosen);
            const carpenter = h.residents.find(r => r.id === 'oren');
            if (carpenter && !carpenter.job.startsWith('build/')) {
                carpenter.job = 'build/' + chosen.id;
            }
            h.construction.siteId = chosen.id;
            h.construction.stage = 'gather-timber';
            createdSiteId = chosen.id;
        });
        return createdSiteId;
    }

    /** Records fetching seasoned ash sill timbers from the supply wagon. */
    gatherConstructionTimber() {
        this.commit(w => {
            const c = w.homeSettlement.construction;
            demand(c.stage === 'gather-timber', 'No sill timbers are waiting to be hauled.');
            c.stage = 'inspect-site';
        });
    }

    /**
     * Completes the physical sill-setting and practical judgement step at Oren's
     * shelter frame, visibly advancing the real worksite and moving to Mara's recognition.
     */
    completeConstructionTask(judgement: ConstructionJudgement) {
        this.commit(w => {
            const h = w.homeSettlement;
            const c = h.construction;
            demand(c.stage === 'inspect-site', 'Bring the seasoned timbers to Oren’s shelter frame first.');
            c.judgement = judgement;
            c.stage = 'recognition';

            const site = c.siteId ? h.buildings.find(b => b.id === c.siteId) : undefined;
            if (site && busy(site)) {
                const total = effort(site);
                const cost = site.level ? 3 : DEFINITIONS[site.kind].cost;
                site.work = Math.min(total - 1, site.work + 1);
                site.helped = true;
                site.reserved = Math.ceil(Math.max(0, total - site.work) * cost / total);
            }
        });
    }

    /**
     * Completes Mara's recognition conversation and permanently grants earned
     * building participation within Alder Clearing's surveyed meadow.
     */
    completeConstructionIntro() {
        this.commit(w => {
            const c = w.homeSettlement.construction;
            demand(c.stage === 'recognition', 'Help set the shelter frame with Oren before requesting building access.');
            c.stage = 'unlocked';
            c.buildingUnlocked = true;
            w.campaign.milestones['construction-earned'] = w.clock.settlementShift;
        });
    }

    view(p: FoundingState['perspective']) {
        this.runtime.setPerspective(p);
    }

    place(
        kind: Plan,
        p: Point,
        turned: boolean,
        people: readonly Point[] = [],
        options?: { readonly requireUnlocked?: boolean }
    ) {
        this.commit(w => {
            const h = w.homeSettlement;
            if (options?.requireUnlocked) {
                demand(
                    canPlayerBuild(h.construction),
                    'Help Oren set Alder Clearing’s first shelter frame and speak with Mara before laying foundations.'
                );
            }
            const b = creating('b' + h.nextId, kind, p, turned);
            const problem = placementProblem(h.buildings, b, [h.leader, ...people]);
            demand(!problem, problem);
            demand(h.timber >= b.reserved, 'More available timber is needed.');
            h.timber -= b.reserved;
            h.nextId++;
            h.buildings.push(b);
            const carpenter = h.residents.find(r => r.id === 'oren')!;
            if (!carpenter.job.startsWith('build/')) carpenter.job = 'build/' + b.id;
        });
    }

    help(id: string) {
        this.commit(w => {
            const b = w.homeSettlement.buildings.find(b => b.id === id);
            demand(b && busy(b) && !b.helped, 'Work is already prepared for this shift.');
            b.helped = true;
        });
    }

    upgrade(id: string) {
        this.commit(w => {
            const h = w.homeSettlement;
            const b = h.buildings.find(b => b.id === id);
            demand(b?.kind === 'dwelling' && b.level === 1 && !busy(b) && h.timber >= 3, 'The loft needs a finished dwelling and 3 timber.');
            b.reserved = 3;
            h.timber -= 3;
            const carpenter = h.residents.find(r => r.id === 'oren')!;
            if (!carpenter.job.startsWith('build/')) carpenter.job = 'build/' + id;
        });
    }

    cancel(id: string) {
        this.commit(w => {
            const h = w.homeSettlement;
            const b = h.buildings.find(b => b.id === id);
            demand(b && busy(b), 'Only unfinished work can be cancelled.');
            demand(
                h.construction.siteId !== id || canPlayerBuild(h.construction),
                'Oren’s community shelter frame cannot be torn down while you are still helping set it.'
            );
            h.timber += b.reserved;
            b.reserved = 0;
            b.work = 0;
            b.helped = false;
            if (!b.level) h.buildings = h.buildings.filter(other => other !== b);
            for (const r of h.residents) if (r.job === 'build/' + id) r.job = 'deadwood';
        });
    }

    assign(id: string, job: string) {
        this.commit(w => {
            const h = w.homeSettlement;
            const projected = projectFoundingState(w);
            const person = h.residents.find(r => r.id === id);
            demand(person && jobs(projected).has(job), 'That job is unavailable.');
            const b = h.buildings.find(b => b.id === job.split('/')[1]);
            const limit = job.startsWith('build/') || job === 'stores' ? 1 : b ? DEFINITIONS[b.kind].capacity : Infinity;
            demand(h.residents.filter(r => r !== person && r.job === job).length < limit, 'All places on that job are filled.');
            person.job = job;
        });
    }

    welcome() {
        this.commit(w => {
            const problem = welcomeProblem(projectFoundingState(w));
            demand(!problem, problem);
            w.homeSettlement.invite = true;
        });
    }

    finishShift(nextDayElapsedMs = 0) {
        this.commit(w => {
            applyDaySettlement(w, nextDayElapsedMs);
        });
    }

    survey() {
        this.commit(w => {
            const existing = new Set(w.knowledge.discoveredHexes);
            for (const key of ESCORT_SURVEY_HEXES) {
                if (!existing.has(key)) {
                    existing.add(key);
                    w.knowledge.discoveredHexes.push(key);
                }
            }
            if (!w.knowledge.discoveredSites.includes(TALLYWOOD_SITE_ID)) {
                w.knowledge.discoveredSites.push(TALLYWOOD_SITE_ID);
            }
            const tallywood = w.settlements[TALLYWOOD_SITE_ID] ?? {
                siteId: TALLYWOOD_SITE_ID,
                controller: null,
                developmentLevel: 0,
                relation: 'neutral',
                agreements: [],
                deliveredMeals: 0
            };
            if (tallywood.relation === 'unknown') tallywood.relation = 'neutral';
            w.settlements[TALLYWOOD_SITE_ID] = tallywood;
            if (!w.routes.some(r => r.id === 'alder-to-tallywood')) {
                w.routes.push({
                    id: 'alder-to-tallywood',
                    fromSiteId: HOME_SITE_ID,
                    toSiteId: TALLYWOOD_SITE_ID,
                    kind: 'escort',
                    status: 'surveyed',
                    path: [
                        { ...HOME_COORDINATE },
                        { col: 12, row: 14 }
                    ]
                });
            }
        });
    }

    deliver() {
        this.commit(w => {
            const issue = deliveryProblem(projectFoundingState(w));
            demand(!issue, issue);
            w.homeSettlement.meals -= DELIVERY;
            w.homeSettlement.delivered = DELIVERY;
            w.homeSettlement.agreement = true;
            const tallywood = w.settlements[TALLYWOOD_SITE_ID] ?? {
                siteId: TALLYWOOD_SITE_ID,
                controller: null,
                developmentLevel: 0,
                relation: 'agreement',
                agreements: [],
                deliveredMeals: 0
            };
            tallywood.relation = 'agreement';
            tallywood.deliveredMeals = DELIVERY;
            if (!tallywood.agreements.includes('tallywood-escort-provisions')) {
                tallywood.agreements.push('tallywood-escort-provisions');
            }
            w.settlements[TALLYWOOD_SITE_ID] = tallywood;
            const route = w.routes.find(r => r.id === 'alder-to-tallywood');
            if (route) {
                route.status = 'active';
            }
            w.campaign.milestones['tallywood-agreement'] = w.clock.settlementShift;
        });
    }
}

export function routine(s: FoundingState, index: number, stage: number) {
    const r = s.residents[index];
    if (stage === 0) {
        if (index < 4) return centre(BEDS);
        const home = s.buildings.find(b => b.kind === 'dwelling' && b.level > 0);
        return centre(home ? door(home) : BEDS);
    }
    if (stage === 3) return centre(GATHER);
    if (stage === 1 && r.job.startsWith('build/')) return centre(door(s.buildings[0]));
    return centre(jobPoint(s, r.job));
}
