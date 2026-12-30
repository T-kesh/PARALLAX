import {
    BEDS,
    BERRIES,
    canStand,
    centre,
    door,
    ensureClearPosition,
    EXIT,
    GATHER,
    PLAYER_RADIUS,
    WOOD,
    type Building,
    type Point
} from './Clearing.ts';

export type ResidentScheduleStage = 0 | 1 | 2 | 3;

export interface ScheduleSettlementView {
    readonly buildings: readonly Building[];
    readonly residents: readonly { readonly id: string; readonly job: string }[];
}

export interface ResidentActivityPlan {
    readonly stage: ResidentScheduleStage;
    readonly beat: number;
    /** Target ground point the resident wants to walk to and occupy. */
    readonly destination: Point;
    /** Landmark or focus point the resident naturally turns toward upon arrival. */
    readonly focus: Point;
    /** True when the resident performs an active chore/work posture at this station. */
    readonly activeWork: boolean;
    /** Human-readable activity key for verification and future behaviour hooks. */
    readonly activity: string;
}

/**
 * Derives a resident's current daily schedule stage from authoritative
 * WorldClock progress (`[0, 1)`), scaling automatically to any configured
 * day duration.
 *
 * Stages:
 * - 0: Early Morning individual camp chores (distributed across each role's domain)
 * - 1: Morning prep / heading into assigned work
 * - 2: Active daytime work cycling across role-appropriate stations
 * - 3: Evening Hearth gathering in a natural ring around the cookfire
 *
 * A small deterministic per-resident stagger keeps residents from transitioning
 * in unnatural lockstep while keeping every schedule transition bound to the day.
 */
export function scheduledStageForResident(
    dayProgress: number,
    residentIndex: number
): ResidentScheduleStage {
    const clamped = Number.isFinite(dayProgress)
        ? Math.max(0, Math.min(0.9999, dayProgress))
        : 0;
    const stagger = ((residentIndex % 4) - 1.5) * 0.018;
    const p = Math.max(0, Math.min(0.9999, clamped + stagger));

    if (p < 0.08) return 0;
    if (p < 0.22) return 1;
    if (p < 0.85) return 2;
    return 3;
}

/**
 * Computes a slow deterministic sub-stage activity beat (`0..2`) derived purely
 * from normalized day progress and resident index so active settlers naturally
 * move between local work patches without standing frozen as statues or moving
 * in lockstep. Deterministic across reloads for identical `dayProgress`.
 */
export function activityBeatForResident(
    dayProgress: number,
    residentIndex: number
): number {
    const clamped = Number.isFinite(dayProgress)
        ? Math.max(0, Math.min(0.9999, dayProgress))
        : 0;
    // Roughly 7 unhurried chore shifts over a full day cycle (~43s on a 5-min day),
    // staggered cleanly by resident index so residents spend real time at each task
    // and never pace back and forth in lockstep.
    const shifted = clamped * 7 + residentIndex * 0.41;
    return Math.floor(shifted) % 3;
}

const HEARTH_RING: readonly [number, number][] = [
    [-1.7, -0.55],  // mara: west of fire
    [-1.15, 0.95],  // oren: south-west of fire
    [1.65, -0.45],  // nell: east of fire
    [1.45, 1.05],   // ives: south-east of fire
    [0.05, 1.55],   // eda: south of fire
    [-0.95, -1.95]  // kit: north-west of fire
];

const WORK_SLOT_OFFSETS: readonly [number, number][] = [
    [0, 0],
    [0.85, 0.35],
    [-0.85, 0.4],
    [0.5, -0.75],
    [-0.75, -0.5],
    [1.1, -0.25]
];

function safeSpot(grid: Uint8Array, candidate: Point, fallback: Point): Point {
    if (canStand(grid, candidate.x, candidate.y, PLAYER_RADIUS)) {
        return { x: candidate.x, y: candidate.y };
    }
    const base = centre(fallback);
    if (canStand(grid, base.x, base.y, PLAYER_RADIUS)) {
        return base;
    }
    return ensureClearPosition(grid, candidate, PLAYER_RADIUS);
}

function offsetSlot(grid: Uint8Array, anchor: Point, slotIndex: number): Point {
    const base = centre(anchor);
    for (let attempt = 0; attempt < WORK_SLOT_OFFSETS.length; attempt++) {
        const [ox, oy] = WORK_SLOT_OFFSETS[(slotIndex + attempt) % WORK_SLOT_OFFSETS.length];
        const pt = { x: base.x + ox, y: base.y + oy };
        if (canStand(grid, pt.x, pt.y, PLAYER_RADIUS)) {
            return pt;
        }
    }
    return ensureClearPosition(grid, base, PLAYER_RADIUS);
}

function findBuilding(state: ScheduleSettlementView, id: string): Building | undefined {
    return state.buildings.find(b => b.id === id);
}

/**
 * Resolves a resident's current autonomous activity destination and focus point
 * strictly from world state, assigned role/job, and WorldClock progress.
 *
 * Keeps NPC behaviour & destination scheduling completely independent of the
 * protagonist's position and completely separate from the locomotion engine.
 */
export function resolveResidentActivityPlan(
    state: ScheduleSettlementView,
    grid: Uint8Array,
    residentIndex: number,
    dayProgress: number
): ResidentActivityPlan {
    const resident = state.residents[residentIndex];
    const id = resident?.id ?? `resident-${residentIndex}`;
    const job = resident?.job ?? 'forage';
    const stage = scheduledStageForResident(dayProgress, residentIndex);
    const beat = activityBeatForResident(dayProgress, residentIndex);

    const wagon = findBuilding(state, 'wagon') ?? state.buildings[0];
    const wagonDoor = wagon ? centre(door(wagon)) : { x: 10.5, y: 10.5 };
    const wagonFocus = wagon ? { x: wagon.x + 1.5, y: wagon.y + 1.0 } : { x: 10.5, y: 9.0 };
    const fire = findBuilding(state, 'fire');
    const fireFocus = fire ? { x: fire.x + 0.5, y: fire.y + 0.5 } : { x: 14.5, y: 10.5 };

    // Stage 3: Hearth — natural ring around the cookfire facing the fire.
    if (stage === 3) {
        const [ox, oy] = HEARTH_RING[residentIndex % HEARTH_RING.length];
        const hearthBase = centre(GATHER);
        const dest = safeSpot(grid, { x: hearthBase.x + ox, y: hearthBase.y + oy }, GATHER);
        return {
            stage,
            beat,
            destination: dest,
            focus: fireFocus,
            activeWork: false,
            activity: 'hearth-fire'
        };
    }

    // Stage 0: Early Morning — residents are ALREADY independently distributed across
    // their authentic roles in Alder Clearing instead of clustering together at BEDS.
    if (stage === 0) {
        if (id === 'mara') {
            return {
                stage,
                beat,
                destination: safeSpot(grid, { x: wagonDoor.x + 0.15, y: wagonDoor.y + 0.2 }, wagonDoor),
                focus: wagonFocus,
                activeWork: false,
                activity: 'morning-wagon-check'
            };
        }
        if (id === 'oren') {
            return {
                stage,
                beat,
                destination: safeSpot(grid, { x: 6.4, y: 8.6 }, WOOD),
                focus: centre(WOOD),
                activeWork: true,
                activity: 'morning-timber-check'
            };
        }
        if (id === 'nell') {
            return {
                stage,
                beat,
                destination: safeSpot(grid, { x: 19.2, y: 9.8 }, BERRIES),
                focus: centre(BERRIES),
                activeWork: true,
                activity: 'morning-wild-greens'
            };
        }
        if (id === 'ives') {
            return {
                stage,
                beat,
                destination: safeSpot(grid, { x: 4.5, y: 11.4 }, EXIT),
                focus: centre(EXIT),
                activeWork: false,
                activity: 'morning-road-watch'
            };
        }
        // Later arrivals (Eda, Kit, etc.): step out from their dwelling or camp tents spaced apart.
        const home = state.buildings.find(b => b.kind === 'dwelling' && b.level > 0);
        const homeAnchor = home ? door(home) : BEDS;
        const homeBase = centre(homeAnchor);
        const side = residentIndex % 2 === 0 ? -0.55 : 0.75;
        return {
            stage,
            beat,
            destination: safeSpot(grid, { x: homeBase.x + side, y: homeBase.y + 0.35 }, homeAnchor),
            focus: fireFocus,
            activeWork: false,
            activity: 'morning-household'
        };
    }

    // Stage 1 & Stage 2: Assigned work activities with subtle, realistic per-role chore circuits.
    if (job.startsWith('build/')) {
        const site = findBuilding(state, job.slice(6));
        if (stage === 1 && beat === 0) {
            // Brief tool/timber pickup near wagon before heading to scaffold
            return {
                stage,
                beat,
                destination: offsetSlot(grid, wagonDoor, residentIndex),
                focus: wagonFocus,
                activeWork: false,
                activity: 'fetch-build-tools'
            };
        }
        const siteDoor = site ? door(site) : GATHER;
        const siteFocus = site ? { x: site.x + 1.2, y: site.y + 0.8 } : fireFocus;
        return {
            stage,
            beat,
            destination: offsetSlot(grid, siteDoor, residentIndex),
            focus: siteFocus,
            activeWork: stage === 2,
            activity: 'build-structure'
        };
    }

    if (job.startsWith('staff/')) {
        const site = findBuilding(state, job.slice(6));
        const siteDoor = site ? door(site) : GATHER;
        const siteFocus = site ? { x: site.x + 1.2, y: site.y + 0.8 } : fireFocus;
        return {
            stage,
            beat,
            destination: offsetSlot(grid, siteDoor, residentIndex + beat),
            focus: siteFocus,
            activeWork: stage === 2,
            activity: 'staff-worksite'
        };
    }

    if (job === 'stores') {
        const storeSpots: readonly { readonly pt: Point; readonly focus: Point; readonly activity: string }[] = [
            { pt: { x: wagonDoor.x + 0.1, y: wagonDoor.y + 0.2 }, focus: wagonFocus, activity: 'tend-wagon-ledger' },
            { pt: { x: wagonDoor.x + 2.0, y: wagonDoor.y - 0.8 }, focus: wagonFocus, activity: 'check-wagon-crates' },
            { pt: { x: 13.3, y: 11.4 }, focus: fireFocus, activity: 'tend-cookfire-pot' }
        ];
        const chosen = storeSpots[beat % storeSpots.length];
        return {
            stage,
            beat,
            destination: safeSpot(grid, chosen.pt, wagonDoor),
            focus: chosen.focus,
            activeWork: false,
            activity: chosen.activity
        };
    }

    if (job === 'deadwood') {
        const woodRank = state.residents
            .slice(0, residentIndex)
            .filter(r => r.job === 'deadwood').length;
        const woodGroups: readonly (readonly { readonly pt: Point; readonly focus: Point; readonly activity: string }[])[] = [
            [
                { pt: { x: 5.4, y: 7.5 }, focus: { x: 4.5, y: 6.5 }, activity: 'cut-fallen-timber' },
                { pt: { x: wagonDoor.x - 1.9, y: wagonDoor.y - 0.4 }, focus: wagonFocus, activity: 'stack-wagon-timber' }
            ],
            [
                { pt: { x: 7.4, y: 5.6 }, focus: { x: 6.4, y: 4.8 }, activity: 'clear-north-deadwood' },
                { pt: { x: 4.4, y: 9.2 }, focus: { x: 3.5, y: 8.6 }, activity: 'gather-west-brush' }
            ]
        ];
        const group = woodGroups[woodRank % woodGroups.length];
        const chosen = group[beat % group.length];
        return {
            stage,
            beat,
            destination: safeSpot(grid, chosen.pt, WOOD),
            focus: chosen.focus,
            activeWork: stage === 2,
            activity: chosen.activity
        };
    }

    // Default 'forage' — give Ives (woodlander) and each forager disjoint natural patches
    // across the clearing so multiple foragers never crowd the same tile.
    if (id === 'ives') {
        const scoutSpots: readonly { readonly pt: Point; readonly focus: Point; readonly activity: string }[] = [
            { pt: { x: 4.5, y: 11.4 }, focus: centre(EXIT), activity: 'watch-tallywood-road' },
            { pt: { x: 12.6, y: 5.2 }, focus: { x: 12.6, y: 4.2 }, activity: 'forage-north-brush' },
            { pt: { x: 16.2, y: 5.4 }, focus: { x: 16.6, y: 4.4 }, activity: 'scout-northeast-trees' }
        ];
        const chosen = scoutSpots[beat % scoutSpots.length];
        return {
            stage,
            beat,
            destination: safeSpot(grid, chosen.pt, EXIT),
            focus: chosen.focus,
            activeWork: stage === 2 && beat !== 0,
            activity: chosen.activity
        };
    }

    const forageRank = state.residents
        .slice(0, residentIndex)
        .filter(r => r.job === 'forage' && r.id !== 'ives').length;
    const forageGroups: readonly (readonly { readonly pt: Point; readonly focus: Point; readonly activity: string }[])[] = [
        [
            { pt: { x: 19.3, y: 9.5 }, focus: { x: 20.2, y: 9.2 }, activity: 'gather-berries' },
            { pt: { x: 18.8, y: 12.2 }, focus: { x: 19.8, y: 12.4 }, activity: 'pick-meadow-greens' }
        ],
        [
            { pt: { x: 17.8, y: 6.4 }, focus: { x: 18.6, y: 5.6 }, activity: 'forage-northeast-herbs' },
            { pt: { x: 15.8, y: 15.8 }, focus: { x: 16.6, y: 16.4 }, activity: 'gather-south-sorrel' }
        ]
    ];
    const group = forageGroups[forageRank % forageGroups.length];
    const chosen = group[beat % group.length];
    return {
        stage,
        beat,
        destination: safeSpot(grid, chosen.pt, BERRIES),
        focus: chosen.focus,
        activeWork: stage === 2,
        activity: chosen.activity
    };
}
