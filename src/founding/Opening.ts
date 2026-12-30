export type OpeningStage = 'awakening' | 'exploring' | 'met-settler' | 'settled';

export type OpeningContribution = 'oren-timber' | 'mara-stores' | 'restored';

export interface OpeningState {
    stage: OpeningStage;
    metResidents: string[];
    inspectedWagon: boolean;
    learnedClearingName: boolean;
    arrivedAtClearing: boolean;
    chapterTitleShown: boolean;
    helpedTask: OpeningContribution | null;
}

export const PROTAGONIST_WAKING_SPEC = Object.freeze({
    assetKey: 'protagonist-waking',
    frameWidth: 128,
    frameHeight: 112,
    frames: 4,
    /** Exact 0.625 screen scale matching PROTAGONIST_SPEC (60/96 = 70/112 = 80/128). */
    displayWidth: 80,
    displayHeight: 70,
    originX: 0.5,
    originY: 0.96
});

export const AWAKENING_TIMING = Object.freeze({
    /** Soft fade-in from dark as the protagonist first comes to on the grass. */
    fadeInMs: 1_250,
    /** Brief minimum delay so an accidental key held during page load doesn't skip waking. */
    minInputDelayMs: 450,
    /** When the second quiet waking thought ("Where is this place?") appears while resting. */
    secondThoughtMs: 2_200,
    /** Delay before showing the quiet "Press any key or click to get up" cue. */
    cueDelayMs: 1_500,
    /** Calm resting/stirring cycle between lying Frame 0 and stirring Frame 1. */
    breatheCycleMs: 1_900,
    /** Smooth rise-to-feet animation duration once the player initiates getting up. */
    riseDurationMs: 950
});

export const OPENING_THOUGHTS = Object.freeze({
    wakeFirst: 'Where am I?',
    wakeSecond: 'Where is this place?',
    trailHint: 'A worn track through the grass… someone has walked this way.',
    cairnInspect: 'Three weathered stones stacked beside an old stump. Someone marked this path.',
    clearingSight: 'Smoke ahead, and voices. People are living here.'
});

export const ACT_ONE_TITLE = Object.freeze({
    eyebrow: 'ACT I',
    title: 'A New Beginning',
    subcaption: 'PARALLAX',
    /** Background softens into optical blur first; title follows slightly after. */
    blurInMs: 720,
    titleDelayMs: 340,
    /** Total visible hold before exit begins (~3.6s at full clarity after staggered reveal). */
    holdMs: 4_800,
    /** Staggered exit: title dissolves first, then blur racks cleanly back to the live scene. */
    fadeOutMs: 1_250,
    minDismissMs: 2_200
});

export interface ResidentOpeningVoice {
    readonly sightLabel: string;
    readonly greeting: string;
    readonly context: string;
    readonly explainChoice?: string;
    readonly protagonistLine?: string;
    readonly explainReply?: string;
    readonly teachesClearingName?: boolean;
    readonly contribution?: {
        readonly task: Exclude<OpeningContribution, 'restored'>;
        readonly label: string;
        readonly protagonistOffer: string;
        readonly detail: string;
        readonly result: string;
    };
}

export const RESIDENT_OPENING_VOICE: Readonly<Record<string, ResidentOpeningVoice>> = Object.freeze({
    mara: Object.freeze({
        sightLabel: 'Woman by the wagon',
        greeting: 'Easy there. You didn’t come up with our wagon, and you’re not from Tallywood.',
        context: 'This is Alder Clearing. We’re only a few weeks into cutting shelter out of the brush, and the cold won’t wait for stragglers. Keep clear of the stores unless you mean to lend a hand.',
        explainChoice: 'Tell her you woke up in the woods without knowing how you got here',
        protagonistLine: 'I woke up down by the trees. I don’t know where I am — or how I ended up here.',
        explainReply: 'You’re not the first person these woods have turned around, though you look worse for wear than most. Catch your breath by the fire. If you’ve got steady hands, we’re short on help.',
        teachesClearingName: true,
        contribution: Object.freeze({
            task: 'mara-stores',
            label: 'Offer to help sort the damp wagon crates',
            protagonistOffer: 'If you’re short on hands, let me help stack the dry crates before the grain spoils.',
            detail: 'Grain sacks near the wagon axle took on ground damp. Stack the dry crates with Mara to earn a share at the fire.',
            result: 'Cleanly packed — better than I expected. You’ve earned a bowl by the fire, stranger. Since you’re willing to pull your weight, you can look over the camp stores with us.'
        })
    }),
    oren: Object.freeze({
        sightLabel: 'Bearded woodworker',
        greeting: 'Hold on — I don’t know you. Did Mara send you over, or did you wander off the old track?',
        context: 'Name’s Oren. This is Alder Clearing. Four of us are trying to raise proper timber walls before the rains set in, and fallen wood won’t haul itself.',
        explainChoice: 'Tell him you woke up down the trail and are getting your bearings',
        protagonistLine: 'I came to on the path south of here. I’m not looking for trouble — just trying to get my bearings.',
        explainReply: 'Strange place to wake up. We’re not looking for trouble either, stranger — just trying to make a foothold out here. Nobody in this clearing has time to sit idle.',
        teachesClearingName: true,
        contribution: Object.freeze({
            task: 'oren-timber',
            label: 'Offer to help haul and stack fallen timber',
            protagonistOffer: 'Point me at the deadwood. I can help haul and stack a load beside the wagon.',
            detail: 'Lend a hand carrying and stacking seasoned deadwood beside the wagon.',
            result: 'Steady work. All right — you’ve earned a warm meal by the fire. Stick around camp and get your bearings; there’s real work ahead before the rains set in.'
        })
    }),
    nell: Object.freeze({
        sightLabel: 'Woman in sun hat',
        greeting: 'Oh — you startled me. I didn’t hear anyone coming up the path.',
        context: 'I’m Nell. I’m gathering what wild greens I can while the light holds. If you’re trying to get your bearings, Mara keeps track of the wagon, and Oren’s usually hauling timber.',
        explainChoice: 'Ask who lives in this clearing',
        protagonistLine: 'Is there a village nearby? I didn’t expect to find anyone out in these woods.',
        explainReply: 'Just the four of us right now — Mara, Oren, Ives, and me. We’re trying to turn this clearing into somewhere worth staying. Talk to Mara or Oren if you mean to linger.'
    }),
    ives: Object.freeze({
        sightLabel: 'Cloaked woodlander',
        greeting: 'You stepped out of the brush quieter than most.',
        context: 'Ives. The dirt track west runs toward Tallywood, if you’re trying to leave. If you’re staying in this clearing, don’t get in the way of the work.',
        explainChoice: 'Ask what lies beyond the trees',
        protagonistLine: 'Where does that track go? I don’t recognise any of this country.',
        explainReply: 'Woodland and old survey roads, mostly. Tallywood’s a short walk west. Stick to the clearing until you’ve got your head straight.'
    })
});

export function createInitialOpeningState(): OpeningState {
    return {
        stage: 'awakening',
        metResidents: [],
        inspectedWagon: false,
        learnedClearingName: false,
        arrivedAtClearing: false,
        chapterTitleShown: false,
        helpedTask: null
    };
}

/**
 * Used when loading pre-Act-I saves or migrated v1 saves so existing worlds
 * never replay the awakening sequence, chapter announcement, or lose access to settlement tools.
 */
export function createCompletedOpeningState(): OpeningState {
    return {
        stage: 'settled',
        metResidents: ['mara', 'oren', 'nell', 'ives'],
        inspectedWagon: true,
        learnedClearingName: true,
        arrivedAtClearing: true,
        chapterTitleShown: true,
        helpedTask: 'restored'
    };
}

export function isOpeningActive(opening: OpeningState): boolean {
    return opening.stage !== 'settled';
}

/**
 * Resolves the initial scene perspective on boot:
 * - An unfinished Act I opening ALWAYS starts physically in Alder Clearing
 *   (never on the regional map).
 * - Once settled, dormant 'warfare' saves resume safely on the Frontier Region
 *   map while 'region' and 'settlement' resume where the player left off.
 */
export function resolveStartupPerspective(
    opening: OpeningState,
    persistedPerspective: 'settlement' | 'region' | 'warfare'
): 'settlement' | 'region' {
    if (isOpeningActive(opening)) {
        return 'settlement';
    }
    return persistedPerspective === 'region' || persistedPerspective === 'warfare'
        ? 'region'
        : 'settlement';
}

export function hasMetResident(opening: OpeningState, residentId: string): boolean {
    return opening.stage === 'settled' || opening.metResidents.includes(residentId);
}

export function residentDisplayName(
    opening: OpeningState,
    residentId: string,
    fullName: string
): string {
    if (hasMetResident(opening, residentId)) {
        return fullName;
    }
    return RESIDENT_OPENING_VOICE[residentId]?.sightLabel ?? 'Settler';
}

export function clearingDisplayName(opening: OpeningState): string {
    return opening.learnedClearingName || opening.stage === 'settled'
        ? 'Alder Clearing'
        : 'Unfamiliar Woodland';
}

export function isValidOpeningState(value: unknown): value is OpeningState {
    if (!value || typeof value !== 'object') return false;
    const o = value as Record<string, unknown>;
    if (
        o.stage !== 'awakening' &&
        o.stage !== 'exploring' &&
        o.stage !== 'met-settler' &&
        o.stage !== 'settled'
    ) {
        return false;
    }
    if (!Array.isArray(o.metResidents)) return false;
    for (const id of o.metResidents) {
        if (typeof id !== 'string' || !id.trim()) return false;
    }
    if (typeof o.inspectedWagon !== 'boolean') return false;
    if (typeof o.learnedClearingName !== 'boolean') return false;
    if (typeof o.arrivedAtClearing !== 'boolean') return false;
    if (typeof o.chapterTitleShown !== 'boolean') return false;
    if (
        o.helpedTask !== null &&
        o.helpedTask !== 'oren-timber' &&
        o.helpedTask !== 'mara-stores' &&
        o.helpedTask !== 'restored'
    ) {
        return false;
    }
    return true;
}
