import type { OpeningState } from './Opening.ts';

export type ConstructionIntroStage =
    | 'locked'
    | 'invited'
    | 'gather-timber'
    | 'inspect-site'
    | 'recognition'
    | 'unlocked';

export type ConstructionJudgement =
    | 'stone-footing'
    | 'runoff-brace'
    | 'mortise-wedge';

export interface ConstructionIntroState {
    stage: ConstructionIntroStage;
    /** Building id of the community shelter frame staked by Oren during the event. */
    siteId: string | null;
    /** Practical foundation or joinery judgement demonstrated by the protagonist. */
    judgement: ConstructionJudgement | null;
    /** True only after completing the community construction activity and earning Mara's sign-off. */
    buildingUnlocked: boolean;
}

/**
 * Preferred dry east-rise meadow site Oren pegs for Alder Clearing's first
 * timber shelter (falls back cleanly across MEADOWS if occupied).
 */
export const COMMUNITY_SHELTER_SITE = Object.freeze({
    kind: 'dwelling' as const,
    x: 15,
    y: 8,
    turned: false
});

export interface JudgementOptionCopy {
    readonly id: ConstructionJudgement;
    readonly choiceLabel: string;
    readonly protagonistLine: string;
    readonly orenReply: string;
    readonly maraReference: string;
}

export const CONSTRUCTION_JUDGEMENT_OPTIONS: readonly JudgementOptionCopy[] = Object.freeze([
    Object.freeze({
        id: 'stone-footing',
        choiceLabel: 'Shim the low corner with flat creek stones and pack gravel underneath',
        protagonistLine: 'We shouldn’t leave timber resting on damp turf. If we bed flat creek stones under the low corner and pack gravel around it, water drains past the sill instead of sitting.',
        orenReply: 'Dry-stone footing and a gravel drain — that’s not guesswork. My mother framed tollhouses the same way when ground dipped. Grab the mallet and help me seat this beam.',
        maraReference: 'shimmed that damp corner on flat stone instead of letting good ash rot'
    }),
    Object.freeze({
        id: 'runoff-brace',
        choiceLabel: 'Cut a shallow uphill runoff trench and set a square diagonal brace',
        protagonistLine: 'If we cut a shallow catch-trench uphill and drive a diagonal brace into the corner post, rain runs clear of the sill and the frame stays square.',
        orenReply: 'A runoff cut uphill and a square brace... you’ve got a steadier eye for ground and load than you let on. Take the far end of the sill and help me pin it.',
        maraReference: 'cut a runoff channel uphill and braced the low corner square'
    }),
    Object.freeze({
        id: 'mortise-wedge',
        choiceLabel: 'Seat the corner deeper into the mortise and drive opposing oak wedges',
        protagonistLine: 'Let’s notch the corner joint a touch deeper and drive opposing oak wedges from both faces so the frame tightens instead of racking as the timber seasons.',
        orenReply: 'Opposing wedges so it draws tight as it dries. Wherever you came from, you’ve worked a timber frame before — even if you don’t recall it. Lend me your shoulder on this beam.',
        maraReference: 'wedged the corner mortise tight so the sill won’t rack when it dries'
    })
]);

export const CONSTRUCTION_INTRO_COPY = Object.freeze({
    orenCallout: 'Oren calls over: “Got a minute? Could use a second pair of hands with a frame.”',
    invitation: Object.freeze({
        orenLines: Object.freeze([
            'Night damp crept under the canvas tents again. Mara cleared four timbers from the wagon so I can start framing a dry timber shelter on the east rise.',
            'I can handle the heavy adze work, but squaring sills and hauling cut braces goes twice as fast with a second pair of hands. You pulled your weight earlier — want to help set the first frame?'
        ]),
        acceptChoice: 'Offer to help set the shelter frame',
        declineChoice: 'Not right now',
        protagonistAccept: 'I’ll help. Show me where you’re setting the sills and what needs hauling first.',
        orenSendForTimber: 'Good. I’ve pegged the dry ground just northeast of the fire. Go fetch the seasoned ash braces from beside the supply wagon and bring them over — I’ll meet you at the pegs.'
    }),
    timberPickup: Object.freeze({
        maraLines: Object.freeze([
            'Oren sent you for the seasoned braces? Good — take the dry ash off the upper rack beside the wagon.',
            'Leave the green stack underneath to cure another day, and mind the cut mortise edges when you shoulder them.'
        ]),
        pickChoice: 'Shoulder the seasoned ash braces',
        protagonistPick: 'Got the dry ones off the top tier. I’ll carry them over to Oren’s pegs.',
        afterThought: 'Dry, seasoned ash braces. Carry them east to Oren’s staked shelter frame.'
    }),
    worksite: Object.freeze({
        orenInspectLines: Object.freeze([
            'Good eye taking the dry top tier — saves us warping later. Help me lay the corner sill along these pegs — hold on.',
            'Ground dips a hand’s breadth along this south corner. If autumn rain pools under the beam, we’ll lose the sill before winter. How would you handle a dip like this?'
        ]),
        afterWorkOrenLines: Object.freeze([
            'Solid and square — that saved me half a day of fussing on my own. I’ll keep raising the walls as the day moves on.',
            'Go let Mara know the foundation’s set. She’s the one who keeps tally on camp timber and signs off on where new work goes.'
        ]),
        worksiteReminder: 'Oren’s timber frame is staked here. Fetch the seasoned ash braces from beside the supply wagon first.'
    }),
    recognition: Object.freeze({
        maraOpening: (judgementRef: string) => [
            `Oren called over that you ${judgementRef} — and checked the dry stack before hauling. That takes judgement, not just willing hands.`,
            'I don’t hand camp timber to someone just for being pleasant around the fire. Everything we cut comes hard out of these woods. Still, if you can read dry ground and square a sill, we’re better off having your eye on what goes up next.'
        ],
        protagonistReply: 'I’m not here to take over or give orders — just tell me what Alder Clearing still needs and what timber can be spared.',
        maraGrantLines: Object.freeze([
            'Fair enough. From here on, you can mark out foundations inside the cleared meadow — timber dwellings, kitchen gardens, and timber yards — wherever the ground is clear of trees, tents, workstations, and the west road.',
            'Every foundation reserves timber from camp stores: 4 for a dwelling, 3 for a garden or yard. If plans change before a frame finishes, unused timber returns to the wagon. Oren and any builders raise the walls each day, and you can lend a hand once a day at any active scaffold.'
        ]),
        maraGrantDetail: 'Building stays within Alder Clearing’s surveyed meadow — the household has no claim beyond the woodland border.',
        acceptLabel: 'Understood — keep building in Alder Clearing'
    }),
    lockedPlotObservation: 'Dry, level meadow ground. Oren and Mara decide where camp timber goes — pitch in on their shelter frame before marking foundations of your own.'
});

export function createInitialConstructionIntroState(): ConstructionIntroState {
    return {
        stage: 'locked',
        siteId: null,
        judgement: null,
        buildingUnlocked: false
    };
}

/**
 * Used for migrated v1 saves, pre-Act-I v2 saves, or worlds that already
 * placed buildings before this milestone so existing progress never regresses.
 */
export function createCompletedConstructionIntroState(): ConstructionIntroState {
    return {
        stage: 'unlocked',
        siteId: null,
        judgement: null,
        buildingUnlocked: true
    };
}

export function canPlayerBuild(construction: ConstructionIntroState): boolean {
    return construction.buildingUnlocked && construction.stage === 'unlocked';
}

export function isConstructionIntroActive(
    opening: OpeningState,
    construction: ConstructionIntroState
): boolean {
    return opening.stage === 'settled' && !canPlayerBuild(construction);
}

export function judgementCopy(id: ConstructionJudgement | null): JudgementOptionCopy {
    return CONSTRUCTION_JUDGEMENT_OPTIONS.find(o => o.id === id) ?? CONSTRUCTION_JUDGEMENT_OPTIONS[0];
}

export function isValidConstructionIntroState(value: unknown): value is ConstructionIntroState {
    if (!value || typeof value !== 'object') return false;
    const c = value as Record<string, unknown>;
    if (
        c.stage !== 'locked' &&
        c.stage !== 'invited' &&
        c.stage !== 'gather-timber' &&
        c.stage !== 'inspect-site' &&
        c.stage !== 'recognition' &&
        c.stage !== 'unlocked'
    ) {
        return false;
    }
    if (c.siteId !== null && (typeof c.siteId !== 'string' || !c.siteId.trim())) {
        return false;
    }
    if (
        c.judgement !== null &&
        c.judgement !== 'stone-footing' &&
        c.judgement !== 'runoff-brace' &&
        c.judgement !== 'mortise-wedge'
    ) {
        return false;
    }
    if (typeof c.buildingUnlocked !== 'boolean') {
        return false;
    }
    if (c.buildingUnlocked && c.stage !== 'unlocked') {
        return false;
    }
    return true;
}
