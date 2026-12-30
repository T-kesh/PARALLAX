import { DEFINITIONS, type Building, type Plan, type Point } from '../../founding/Clearing.ts';
import {
    canPlayerBuild,
    CONSTRUCTION_INTRO_COPY,
    CONSTRUCTION_JUDGEMENT_OPTIONS,
    judgementCopy,
    type ConstructionJudgement
} from '../../founding/ConstructionIntro.ts';
import {
    ACT_ONE_TITLE,
    clearingDisplayName,
    isOpeningActive,
    RESIDENT_OPENING_VOICE
} from '../../founding/Opening.ts';
import {
    evaluateProvisioning,
    PROVISIONING_PACK
} from '../../campaign/Provisioning.ts';
import type { DayPhase } from '../../founding/WorldClock.ts';
import {
    beds,
    busy,
    complete,
    effort,
    forecast,
    jobs,
    PEOPLE,
    population,
    SettlementSession,
    welcomeProblem,
    type FoundingState
} from '../../founding/SettlementSession.ts';
import { ChapterTitleView } from './ChapterTitleView.ts';
import {
    DialogueView,
    protagonistPortrait,
    residentPortrait,
    type DialogueChoice
} from './DialogueView.ts';

type Panel = 'none' | 'build' | 'people' | 'ledger' | 'wagon' | 'fire' | 'building' | 'person' | 'plot';
type OpeningDialogueStep =
    | 'greeting'
    | 'protagonist-explain'
    | 'npc-explain-reply'
    | 'protagonist-offer'
    | 'npc-contribution-reply'
    | 'ci-invite-protagonist'
    | 'ci-invite-send'
    | 'ci-timber-protagonist'
    | 'ci-site-protagonist'
    | 'ci-site-reply'
    | 'ci-recog-protagonist'
    | 'ci-recog-grant';

export interface HudCommands {
    plan(kind: Plan): void;
    rotate(): void;
    place(): void;
    cancelPlan(): void;
    interact(): void;
    changed(): void;
    region(): void;
    checkpoint(): void;
    workerPositions?(): Point[];
    workAction?(): void;
}

const el = (tag: string, text = '', cls = '') => {
    const n = document.createElement(tag);
    n.textContent = text;
    n.className = cls;
    return n;
};

function action(label: string, fn: () => void, cls = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = cls;
    b.onclick = fn;
    return b;
}

function row(label: string, value: string) {
    const n = el('div', '', 'fd-row');
    n.append(el('span', label), el('strong', value));
    return n;
}

export class SettlementHud {
    readonly root = el('section', '', 'founding settlement-view');
    private head = el('header', '', 'fd-head');
    private brandPlace = el('span', 'ALDER CLEARING');
    private switcher = el('nav', '', 'fd-perspectives');
    private stats = el('div', '', 'fd-stats');
    private objective = el('aside', '', 'fd-goal');
    private prompt = action('', () => this.cmd.interact(), 'fd-context');
    private note = el('output', '', 'fd-notice');
    private dock = el('nav', '', 'fd-dock');
    private sheet = el('article', '', 'fd-sheet');
    private buildBtn!: HTMLButtonElement;
    private preview = el('div', '', 'fd-placing');
    private awakeningVeil = el('div', '', 'fd-awakening-veil');
    private awakeningThought = el('p', '', 'fd-awakening-thought');
    private awakeningCue = el('div', 'Press any key or click to get up', 'fd-awakening-cue');
    private ambientThought = el('p', '', 'fd-ambient-thought');
    private moveCue = el('div', 'Move with WASD or click the ground', 'fd-move-cue');
    private dialogue: DialogueView;
    private chapterTitle: ChapterTitleView;
    panel: Panel = 'none';
    private focusId = '';
    private dialogueStep: OpeningDialogueStep = 'greeting';
    private pendingChapterTitle = false;
    private contributionReplyText = '';
    private selectedJudgement: ConstructionJudgement = 'stone-footing';
    private explainedTo = new Set<string>();
    private frameNote = 0;
    private ambientTimer = 0;
    private provisioningLocked = false;
    private dayPhase: DayPhase = 'Morning';
    private dayProgress = 0;
    private phaseLabel?: HTMLElement;
    private phaseFill?: HTMLElement;

    constructor(private session: SettlementSession, private cmd: HudCommands) {
        const brand = el('div', '', 'fd-brand');
        brand.append(el('i', '', 'fd-mark'), el('strong', 'PARALLAX'), this.brandPlace);
        this.switcher.setAttribute('aria-label', 'World perspective');
        const homeTab = action('Settlement', () => { }, 'is-active');
        homeTab.setAttribute('aria-current', 'page');
        const regionTab = action('Frontier Region', () => this.cmd.region());
        this.switcher.append(homeTab, regionTab);
        this.head.append(brand, this.switcher, this.stats);

        const heading = el('div', '', 'fd-title');
        heading.append(el('small', 'ACT I · A NEW BEGINNING'), el('h1', 'Alder Clearing'));
        this.objective.prepend(heading);
        this.note.setAttribute('aria-live', 'polite');

        this.awakeningVeil.hidden = true;
        this.awakeningThought.hidden = true;
        this.awakeningCue.hidden = true;
        this.ambientThought.hidden = true;
        this.moveCue.hidden = true;

        this.root.append(
            this.awakeningVeil,
            this.awakeningThought,
            this.awakeningCue,
            this.ambientThought,
            this.head,
            this.objective,
            this.note,
            this.prompt,
            this.moveCue,
            this.sheet,
            this.dock,
            this.preview
        );
        this.dialogue = new DialogueView(this.root);
        this.chapterTitle = new ChapterTitleView(this.root);
        this.buildBtn = action('Build', () => this.open('build'));
        this.dock.append(
            this.buildBtn,
            action('People', () => this.open('people')),
            action('Ledger', () => this.open('ledger')),
            action('Region', () => this.cmd.region(), 'fd-main')
        );
        (document.getElementById('app') ?? document.body).append(this.root);
        this.prompt.hidden = true;
        this.preview.hidden = true;
        this.sheet.hidden = true;
        this.refresh();
    }

    showAwakeningPrompt(line: string) {
        this.awakeningVeil.hidden = false;
        this.awakeningVeil.classList.remove('is-lifted');
        void this.awakeningVeil.offsetWidth;
        this.awakeningVeil.classList.add('is-lifted');
        this.awakeningThought.textContent = '“' + line + '”';
        this.awakeningThought.hidden = false;
        this.awakeningCue.hidden = true;
        this.refresh();
    }

    setAwakeningThought(line: string) {
        const next = '“' + line + '”';
        if (this.awakeningThought.textContent === next) return;
        this.awakeningThought.textContent = next;
        this.awakeningThought.hidden = false;
    }

    showAwakeningCue(visible: boolean) {
        this.awakeningCue.hidden = !visible;
    }

    clearAwakeningPrompt() {
        this.awakeningVeil.hidden = true;
        this.awakeningThought.hidden = true;
        this.awakeningCue.hidden = true;
    }

    showAmbientThought(line: string, durationMs = 4_200, quoted = true) {
        if (this.panel !== 'none' || this.chapterTitle.isActive) return;
        this.ambientThought.textContent = quoted ? '“' + line + '”' : line;
        this.ambientThought.hidden = false;
        clearTimeout(this.ambientTimer);
        this.ambientTimer = window.setTimeout(() => {
            this.ambientThought.hidden = true;
        }, durationMs);
    }

    clearAmbientThought() {
        clearTimeout(this.ambientTimer);
        this.ambientThought.hidden = true;
    }

    showMovementCue(visible: boolean) {
        this.moveCue.hidden = !visible;
    }

    get chapterTitleActive() {
        return this.chapterTitle.isActive;
    }

    get focused() {
        return this.panel !== 'none' || !this.preview.hidden || this.chapterTitle.isActive;
    }

    /** True while the player is actively interacting with a person, worksite, or clearing fixture. */
    get interacting() {
        return this.panel === 'person' ||
            this.panel === 'building' ||
            this.panel === 'fire' ||
            this.panel === 'wagon' ||
            this.panel === 'plot';
    }

    /** Returns the resident id when in an active NPC conversation, otherwise null. */
    get conversingNpcId(): string | null {
        return this.panel === 'person' && this.focusId ? this.focusId : null;
    }

    show() {
        this.root.hidden = false;
        this.refresh();
    }

    hide() {
        this.panel = 'none';
        this.dialogueStep = 'greeting';
        this.dialogue.hide();
        this.clearAmbientThought();
        this.preview.hidden = true;
        this.prompt.hidden = true;
        this.root.hidden = true;
    }

    toast(message: string) {
        this.note.textContent = message;
        clearTimeout(this.frameNote);
        this.frameNote = window.setTimeout(() => {
            this.note.textContent = '';
        }, 5500);
    }

    private run(command: () => void, message: string) {
        try {
            this.cmd.checkpoint();
            command();
            this.cmd.changed();
            this.refresh();
            this.toast(message);
        } catch (e) {
            this.toast((e as Error).message);
        }
    }

    target(text: string) {
        this.prompt.hidden = !text || this.focused;
        if (this.prompt.textContent !== text) this.prompt.textContent = text;
    }

    open(panel: Panel, id = '') {
        this.panel = panel;
        this.focusId = id;
        this.dialogueStep = 'greeting';
        this.contributionReplyText = '';
        if (panel !== 'none') {
            this.clearAmbientThought();
        }
        this.refresh();
    }

    close() {
        if (this.chapterTitle.isActive) return;
        if (!this.preview.hidden) {
            this.cmd.cancelPlan();
            return;
        }
        if (this.pendingChapterTitle && this.panel === 'person') {
            this.triggerChapterTitle();
            return;
        }
        this.open('none');
    }

    private triggerChapterTitle() {
        this.pendingChapterTitle = false;
        this.panel = 'none';
        this.focusId = '';
        this.dialogueStep = 'greeting';
        this.dialogue.hide();
        this.sheet.hidden = true;
        this.prompt.hidden = true;
        this.clearAmbientThought();
        // Temporarily clear HUD chrome so the blurred live clearing + Act I title breathe cleanly.
        this.head.hidden = true;
        this.objective.hidden = true;
        this.dock.hidden = true;
        this.chapterTitle.play(
            ACT_ONE_TITLE.eyebrow,
            ACT_ONE_TITLE.title,
            () => {
                this.refresh();
            },
            ACT_ONE_TITLE.subcaption
        );
    }

    planning(label?: string) {
        this.preview.hidden = !label;
        this.dock.hidden = !!label;
        this.prompt.hidden = true;
        if (label) {
            this.open('none');
            this.preview.replaceChildren(
                el('strong', label),
                el('span', '', 'fd-valid'),
                action('Rotate', () => this.cmd.rotate()),
                action('Place', () => this.cmd.place(), 'fd-main'),
                action('Cancel', () => this.cmd.cancelPlan())
            );
        }
    }

    placement(message: string, valid: boolean) {
        const n = this.preview.querySelector('.fd-valid');
        if (n) {
            if (n.textContent !== message) n.textContent = message;
            n.classList.toggle('is-ok', valid);
            n.classList.toggle('is-err', !valid);
        }
        const b = this.preview.querySelector<HTMLButtonElement>('.fd-main');
        if (b) b.disabled = !valid;
    }

    setTimeOfDay(phase: DayPhase, progress: number) {
        const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
        if (phase === this.dayPhase && pct === Math.round(this.dayProgress * 100)) {
            return;
        }
        this.dayPhase = phase;
        this.dayProgress = progress;
        if (this.phaseLabel) {
            this.phaseLabel.textContent = phase;
        }
        if (this.phaseFill) {
            this.phaseFill.style.width = `${pct}%`;
        }
    }

    refresh() {
        const s = this.session.state;
        const opening = s.opening;
        const openingActive = isOpeningActive(opening);
        const waking = opening.stage === 'awakening';
        const titlePlaying = this.chapterTitle.isActive;
        const placeName = clearingDisplayName(opening);
        this.brandPlace.textContent = placeName.toUpperCase();

        // Keep screen chrome clear during awakening and the Act I title announcement.
        // During early exploration, keep only the quiet place header until the player earns a place in camp.
        this.head.hidden = waking || titlePlaying;
        this.switcher.hidden = openingActive || titlePlaying;
        this.stats.hidden = openingActive || titlePlaying;
        this.objective.hidden = openingActive || titlePlaying;

        const total = population(s);
        const dayCell = el('div', '', 'fd-row fd-day-cell');
        dayCell.append(el('span', 'Day'));
        const dayVal = el('strong', String(s.shift).padStart(2, '0'));
        this.phaseLabel = el('em', this.dayPhase, 'fd-day-phase');
        dayVal.append(this.phaseLabel);
        const bar = el('div', '', 'fd-day-bar');
        this.phaseFill = el('i', '');
        this.phaseFill.style.width = `${Math.max(0, Math.min(100, Math.round(this.dayProgress * 100)))}%`;
        bar.append(this.phaseFill);
        dayCell.append(dayVal, bar);

        const statNodes: HTMLElement[] = [
            dayCell,
            row('Meals', String(s.meals)),
            row('Timber', String(s.timber)),
            row('Beds', total + ' / ' + beds(s))
        ];
        const supplies = this.session.runtime.state.economy.supplies;
        if (s.agreement || supplies > 0) {
            statNodes.push(row('Supplies', String(supplies)));
        }
        this.stats.replaceChildren(...statNodes);
        this.objective.querySelector('p')?.remove();
        const buildUnlocked = canPlayerBuild(s.construction);
        const hint = complete(s)
            ? 'Alder Clearing is established and the woodland road to Tallywood is open.'
            : !buildUnlocked
                ? s.construction.stage === 'invited'
                    ? 'Oren Ash wants a second pair of hands to set Alder Clearing’s first timber shelter frame.'
                    : s.construction.stage === 'gather-timber'
                        ? 'Fetch the seasoned ash braces from beside the supply wagon for Oren’s shelter frame.'
                        : s.construction.stage === 'inspect-site'
                            ? 'Carry the seasoned timbers to Oren’s staked shelter frame northeast of the fire.'
                            : s.construction.stage === 'recognition'
                                ? 'The shelter sill is set. Speak with Mara Vale about the work.'
                                : 'Explore Alder Clearing and see how the settlers keep camp running.'
                : s.buildings.length === 2
                    ? 'Alder Clearing needs shelter and steady food before the cold sets in.'
                    : !s.welcomed
                        ? 'Prepare two beds and 14 meals for the Fen household.'
                        : !s.agreement
                            ? 'Open Region to survey the woodland road and send Tallywood four meals.'
                            : 'Keep the household fed with a sustainable daily harvest.';
        this.objective.append(el('p', hint));
        const controlsHint = buildUnlocked
            ? 'WASD or click to walk · E to interact · B to build · R for Region'
            : 'WASD or click to walk · E to interact · R for Region';
        let controlsEl = this.objective.querySelector('.fd-controls');
        if (!controlsEl) {
            controlsEl = el('div', controlsHint, 'fd-controls');
        } else if (controlsEl.textContent !== controlsHint) {
            controlsEl.textContent = controlsHint;
        }
        this.objective.append(controlsEl);
        const inConversation = this.panel === 'person' && !titlePlaying;
        this.sheet.hidden = this.panel === 'none' || inConversation || titlePlaying;
        this.buildBtn.hidden = !buildUnlocked;
        this.dock.hidden = openingActive || !this.preview.hidden || inConversation || titlePlaying;
        if (!inConversation) {
            this.dialogue.hide();
        }
        if (this.panel === 'none' || titlePlaying) return;
        this.prompt.hidden = true;

        if (inConversation) {
            this.renderConversation(s, openingActive);
            return;
        }

        const title: Record<Panel, string> = {
            none: '',
            build: 'Lay a foundation',
            people: 'The household',
            ledger: 'Daily ledger',
            wagon: openingActive ? 'Freight wagon' : 'The supply wagon',
            fire: openingActive ? 'Camp cookfire' : 'Around the cookfire',
            building: 'Worksite',
            person: '',
            plot: openingActive ? 'Cleared meadow' : 'Surveyed clearing'
        };
        this.sheet.replaceChildren(
            el('small', placeName.toUpperCase()),
            action('×', () => this.close(), 'fd-close'),
            el('h2', title[this.panel])
        );

        const add = (...nodes: HTMLElement[]) => this.sheet.append(...nodes);
        const message = (t: string) => add(el('p', t));
        const choose = (label: string, fn: () => void) => add(action(label, fn, 'fd-choice'));
        const lines = forecast(s);

        // Stranger-perspective grounded inspections before earning a place in camp.
        if (openingActive) {
            if (this.panel === 'wagon') {
                message('A canvas-covered freight wagon, rutted from a long road. Sacks of grain, lashed timber tools, and chalk tallies along the sideboard — someone here keeps careful count.');
                message('Best not to rifle through another camp’s stores without speaking to whoever tends it.');
                return;
            }
            if (this.panel === 'fire') {
                message('A low stone-ringed hearth with fresh ash and a simmering iron kettle. Whoever camped here intends to stay.');
                return;
            }
            if (this.panel === 'plot') {
                message('Freshly cut stumps and stacked brush mark the edge of the meadow. The people here are only beginning to carve a settlement out of the woods.');
                return;
            }
        }

        if (this.panel === 'build' || this.panel === 'plot') {
            if (!buildUnlocked) {
                this.sheet.querySelector('h2')!.textContent = 'Cleared meadow';
                message(CONSTRUCTION_INTRO_COPY.lockedPlotObservation);
                return;
            }
            add(row('Timber available', String(s.timber)));
            message('Point at open ground to preview, click to set the footprint, then Place. Reserved timber returns if cancelled.');
            for (const k of ['dwelling', 'garden', 'yard'] as Plan[]) {
                const d = DEFINITIONS[k];
                const affordable = s.timber >= d.cost;
                const btn = action(d.name + '  ·  ' + d.cost + ' timber', () => this.cmd.plan(k), 'fd-choice');
                btn.disabled = !affordable;
                add(btn);
                const meta = el('div', '', 'fd-meta');
                meta.append(
                    el('span', d.effort + ' shifts to build'),
                    el('span', affordable ? 'Ready to site' : 'Needs ' + (d.cost - s.timber) + ' more timber')
                );
                add(meta);
                message(d.purpose);
            }
        } else if (this.panel === 'people') {
            for (const r of s.residents) {
                const p = PEOPLE.find(p => p.id === r.id)!;
                choose(p.name + '  ·  ' + p.role, () => this.open('person', p.id));
                message(jobs(s).get(r.job) ?? r.job);
            }
        } else if (this.panel === 'building') {
            const b = s.buildings.find(b => b.id === this.focusId);
            if (!b) {
                this.open('none');
                return;
            }
            this.sheet.querySelector('h2')!.textContent = DEFINITIONS[b.kind].name;
            message(DEFINITIONS[b.kind].purpose);
            if (b.id === s.construction.siteId && s.construction.stage === 'gather-timber') {
                add(row('Construction', b.work + ' / ' + effort(b)));
                message(CONSTRUCTION_INTRO_COPY.worksite.worksiteReminder);
                return;
            }
            if (busy(b)) {
                add(row('Construction', b.work + ' / ' + effort(b)), row('Unused reserved timber', String(b.reserved)));
                choose(
                    b.helped ? 'Work prepared' : 'Help build today',
                    () => this.run(() => {
                        this.session.help(b.id);
                        this.cmd.workAction?.();
                    }, 'Timber prepared. Your help counts when the day’s work settles.')
                );
                if (buildUnlocked || b.id !== s.construction.siteId) {
                    choose(
                        'Cancel · return ' + b.reserved + ' timber',
                        () => this.run(() => this.session.cancel(b.id), 'Unused timber returned to the wagon.')
                    );
                }
            } else if (b.kind === 'dwelling' && b.level === 1 && buildUnlocked) {
                choose('Add a loft · 3 timber', () => this.run(() => this.session.upgrade(b.id), 'Loft timbers reserved.'));
            } else {
                choose('Manage workers', () => this.open('people'));
            }
        } else if (this.panel === 'fire') {
            message(
                s.welcomed
                    ? 'Eda and Kit have joined the household.'
                    : welcomeProblem(s) || 'Eda and Kit are waiting beside the road. There is room to offer them a home.'
            );
            add(row('Beds occupied', total + ' / ' + beds(s)), row('Meal reserve', String(s.meals)));
            if (!s.welcomed) {
                choose(
                    s.invite ? 'Invitation sent' : 'Welcome Eda and Kit',
                    () => this.run(() => this.session.welcome(), 'Invited. They arrive after a shift with two beds and 14 meals available.')
                );
            }
        } else if (this.panel === 'ledger' || this.panel === 'wagon') {
            message(
                this.panel === 'ledger'
                    ? 'Time moves continuously across the frontier, even while you view the regional map or speak with residents. Work and stores settle automatically at the end of each day.'
                    : 'Mara keeps the unreserved stock here.'
            );
            add(
                row('Current day', `Day ${s.shift} · ${this.dayPhase}`),
                row('Meals in store', String(s.meals)),
                row('Food gathered / day', '+' + lines.food),
                row('Meals needed / day', '−' + lines.consumed),
                row('Unattended store loss', '−' + lines.spoilage),
                row('Projected meals', String(lines.nextMeals)),
                row('Timber available', String(s.timber)),
                row('Timber gathered / day', '+' + lines.timber),
                row('Projected timber', String(lines.nextTimber)),
                row('Reserved for building', String(s.buildings.reduce((n, b) => n + b.reserved, 0)))
            );
            if (lines.shortage) message('Short by ' + lines.shortage + ' meals. Assign foragers or gardeners to recover.');
            if (s.invite) message('The Fens arrive at day’s end if the meal reserve reaches 14.');
            for (const b of s.buildings.filter(busy)) add(row(DEFINITIONS[b.kind].name, this.workSummary(b)));
            if (this.panel === 'ledger') {
                choose('Manage household work', () => this.open('people'));
            } else {
                const world = this.session.runtime.state;
                const evalProv = evaluateProvisioning(world);
                add(
                    el('h3', 'Regional provisioning'),
                    row('Regional Supplies', String(world.economy.supplies)),
                    row('Household meal floor', `${evalProv.mealFloor} meals kept`),
                    row(
                        'Crate cost',
                        `${PROVISIONING_PACK.meals} meals + ${PROVISIONING_PACK.timber} timber → +${PROVISIONING_PACK.supplies} Supplies`
                    )
                );
                if (!evalProv.eligible) {
                    message(evalProv.message);
                } else {
                    message(
                        `Leaves ${evalProv.mealsAfter} meals and ${evalProv.timberAfter} timber in the wagon.`
                    );
                }
                const packBtn = action(
                    `Pack ${PROVISIONING_PACK.supplies} regional Supplies`,
                    () => {
                        if (this.provisioningLocked) return;
                        this.provisioningLocked = true;
                        try {
                            this.cmd.checkpoint();
                            const result = this.session.runtime.packRegionalSupplies('wagon');
                            this.cmd.changed();
                            this.refresh();
                            this.toast(result.message);
                        } finally {
                            this.provisioningLocked = false;
                        }
                    },
                    'fd-choice'
                );
                packBtn.disabled = !evalProv.eligible;
                add(packBtn);
                if (world.economy.ledger.length > 0) {
                    const totalPacked = world.economy.ledger.reduce((n, tx) => n + tx.suppliesGained, 0);
                    add(row('Provisioned to date', `+${totalPacked} Supplies (${world.economy.ledger.length} crates)`));
                }
                choose('Review assignments', () => this.open('people'));
            }
        }
    }

    private renderConversation(s: FoundingState, openingActive: boolean) {
        const resIndex = s.residents.findIndex(res => res.id === this.focusId);
        const r = resIndex >= 0 ? s.residents[resIndex] : undefined;
        const p = PEOPLE.find(person => person.id === this.focusId);
        if (!r || !p) {
            this.open('none');
            return;
        }

        // First-contribution reply beat (immediately followed by the Act I chapter title)
        if (this.dialogueStep === 'npc-contribution-reply') {
            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: [this.contributionReplyText],
                choices: [
                    {
                        label: 'Continue',
                        kind: 'primary',
                        onSelect: () => {
                            if (this.pendingChapterTitle) {
                                this.triggerChapterTitle();
                            } else {
                                this.open('none');
                            }
                        }
                    }
                ],
                onClose: () => {
                    if (this.pendingChapterTitle) {
                        this.triggerChapterTitle();
                    } else {
                        this.open('none');
                    }
                }
            });
            return;
        }

        if (openingActive) {
            const voice = RESIDENT_OPENING_VOICE[p.id];
            if (this.dialogueStep === 'protagonist-explain' && voice?.protagonistLine) {
                this.dialogue.render({
                    perspective: 'protagonist',
                    speakerName: 'You',
                    speakerRole: 'Outsider',
                    portrait: protagonistPortrait(false),
                    lines: [voice.protagonistLine],
                    choices: [
                        {
                            label: 'Continue',
                            kind: 'primary',
                            onSelect: () => {
                                this.explainedTo.add(p.id);
                                this.dialogueStep = 'npc-explain-reply';
                                this.refresh();
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return;
            }

            if (this.dialogueStep === 'protagonist-offer' && voice?.contribution) {
                const contrib = voice.contribution;
                this.dialogue.render({
                    perspective: 'protagonist',
                    speakerName: 'You',
                    speakerRole: 'Outsider',
                    portrait: protagonistPortrait(true),
                    lines: [contrib.protagonistOffer],
                    detail: contrib.detail,
                    choices: [
                        {
                            label: 'Lend a hand',
                            kind: 'primary',
                            onSelect: () => {
                                try {
                                    this.cmd.checkpoint();
                                    const shouldAnnounce = this.session.completeOpeningContribution(contrib.task);
                                    this.cmd.workAction?.();
                                    this.cmd.changed();
                                    this.pendingChapterTitle = shouldAnnounce;
                                    this.contributionReplyText = contrib.result;
                                    this.dialogueStep = 'npc-contribution-reply';
                                    this.refresh();
                                } catch (e) {
                                    this.toast((e as Error).message);
                                }
                            }
                        },
                        {
                            label: 'Not right now',
                            onSelect: () => {
                                this.dialogueStep = 'greeting';
                                this.refresh();
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return;
            }

            if (this.dialogueStep === 'npc-explain-reply' && voice?.explainReply) {
                const choices: DialogueChoice[] = [];
                if (voice.contribution) {
                    choices.push({
                        label: voice.contribution.label,
                        kind: 'contribution',
                        onSelect: () => {
                            this.dialogueStep = 'protagonist-offer';
                            this.refresh();
                        }
                    });
                }
                choices.push({
                    label: voice.contribution ? 'Step back' : 'Continue',
                    kind: voice.contribution ? 'secondary' : 'primary',
                    onSelect: () => this.open('none')
                });
                this.dialogue.render({
                    perspective: 'npc',
                    speakerName: p.name,
                    speakerRole: p.role,
                    portrait: residentPortrait(resIndex, p.look, true),
                    lines: [voice.explainReply],
                    choices,
                    onClose: () => this.open('none')
                });
                return;
            }

            // Default opening greeting beat
            const choices: DialogueChoice[] = [];
            if (voice?.explainChoice && voice.protagonistLine && !this.explainedTo.has(p.id)) {
                choices.push({
                    label: voice.explainChoice,
                    kind: 'primary',
                    onSelect: () => {
                        this.dialogueStep = 'protagonist-explain';
                        this.refresh();
                    }
                });
            }
            if (voice?.contribution) {
                choices.push({
                    label: voice.contribution.label,
                    kind: 'contribution',
                    onSelect: () => {
                        this.dialogueStep = 'protagonist-offer';
                        this.refresh();
                    }
                });
            }
            choices.push({
                label: 'Step back',
                onSelect: () => this.open('none')
            });
            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, this.explainedTo.has(p.id)),
                lines: voice ? [voice.greeting, voice.context] : [p.story],
                choices,
                onClose: () => this.open('none')
            });
            return;
        }

        // Organic Construction Introduction story scenes (dual-perspective NPC <-> Protagonist)
        if (this.renderConstructionIntroConversation(s, resIndex, p)) {
            return;
        }

        // Settled camp conversation + inline work assignment controls
        const lines = [p.story];
        const f = forecast(s);
        const total = population(s);
        let detail: string | undefined;
        if (p.id === 'mara') {
            detail = `We have ${s.meals} meals. The next day needs ${total} and brings in ${f.food}. A keeper prevents one meal from spoiling.`;
        } else if (p.id === 'oren') {
            detail = s.construction.stage === 'gather-timber'
                ? 'Grab the seasoned ash braces from beside the supply wagon — I’ll keep squaring the pegs here.'
                : s.construction.stage === 'recognition'
                    ? 'The shelter sill is set square. Let Mara know when you pass the wagon.'
                    : 'I can frame one section each day. Lend a hand at a scaffold to advance a second.';
        }
        const jobOptions = jobs(s);
        this.dialogue.render({
            perspective: 'npc',
            speakerName: p.name,
            speakerRole: p.role,
            portrait: residentPortrait(resIndex, p.look, true),
            lines,
            detail,
            work: {
                currentLabel: jobOptions.get(r.job) ?? r.job,
                options: jobOptions,
                currentValue: r.job,
                onAssign: nextJob => this.run(() => this.session.assign(r.id, nextJob), p.name + ' is heading to work.')
            },
            onClose: () => this.open('none')
        });
    }

    private renderConstructionIntroConversation(
        s: FoundingState,
        resIndex: number,
        p: (typeof PEOPLE)[number]
    ): boolean {
        const c = s.construction;

        // 1. Oren invites the protagonist to help frame the first timber shelter
        if (p.id === 'oren' && c.stage === 'invited') {
            if (this.dialogueStep === 'ci-invite-protagonist') {
                this.dialogue.render({
                    perspective: 'protagonist',
                    speakerName: 'You',
                    speakerRole: 'Newcomer',
                    portrait: protagonistPortrait(true),
                    lines: [CONSTRUCTION_INTRO_COPY.invitation.protagonistAccept],
                    choices: [
                        {
                            label: 'Continue',
                            kind: 'primary',
                            onSelect: () => {
                                try {
                                    this.cmd.checkpoint();
                                    this.session.acceptConstructionInvitation(this.cmd.workerPositions?.() ?? []);
                                    this.cmd.changed();
                                    this.dialogueStep = 'ci-invite-send';
                                    this.refresh();
                                } catch (e) {
                                    this.toast((e as Error).message);
                                }
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return true;
            }

            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: [...CONSTRUCTION_INTRO_COPY.invitation.orenLines],
                choices: [
                    {
                        label: CONSTRUCTION_INTRO_COPY.invitation.acceptChoice,
                        kind: 'contribution',
                        onSelect: () => {
                            this.dialogueStep = 'ci-invite-protagonist';
                            this.refresh();
                        }
                    },
                    {
                        label: CONSTRUCTION_INTRO_COPY.invitation.declineChoice,
                        onSelect: () => this.open('none')
                    }
                ],
                onClose: () => this.open('none')
            });
            return true;
        }

        // Oren follow-up beat immediately after staking the shelter frame
        if (p.id === 'oren' && c.stage === 'gather-timber' && this.dialogueStep === 'ci-invite-send') {
            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: [CONSTRUCTION_INTRO_COPY.invitation.orenSendForTimber],
                detail: 'Oren has staked the shelter pegs northeast of the cookfire. Fetch the seasoned ash braces beside the supply wagon.',
                choices: [
                    {
                        label: 'Head to the supply wagon',
                        kind: 'primary',
                        onSelect: () => this.open('none')
                    }
                ],
                onClose: () => this.open('none')
            });
            return true;
        }

        // 2. Fetching seasoned ash braces beside the supply wagon with Mara
        if (p.id === 'mara' && c.stage === 'gather-timber') {
            if (this.dialogueStep === 'ci-timber-protagonist') {
                this.dialogue.render({
                    perspective: 'protagonist',
                    speakerName: 'You',
                    speakerRole: 'Newcomer',
                    portrait: protagonistPortrait(true),
                    lines: [CONSTRUCTION_INTRO_COPY.timberPickup.protagonistPick],
                    choices: [
                        {
                            label: 'Carry the timbers to Oren’s pegs',
                            kind: 'primary',
                            onSelect: () => {
                                try {
                                    this.cmd.checkpoint();
                                    this.session.gatherConstructionTimber();
                                    this.cmd.workAction?.();
                                    this.cmd.changed();
                                    this.open('none');
                                    this.showAmbientThought(CONSTRUCTION_INTRO_COPY.timberPickup.afterThought, 4_800);
                                } catch (e) {
                                    this.toast((e as Error).message);
                                }
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return true;
            }

            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: [...CONSTRUCTION_INTRO_COPY.timberPickup.maraLines],
                choices: [
                    {
                        label: CONSTRUCTION_INTRO_COPY.timberPickup.pickChoice,
                        kind: 'contribution',
                        onSelect: () => {
                            this.dialogueStep = 'ci-timber-protagonist';
                            this.refresh();
                        }
                    },
                    {
                        label: 'Step back',
                        onSelect: () => this.open('none')
                    }
                ],
                onClose: () => this.open('none')
            });
            return true;
        }

        // 3. Setting the sills & demonstrating practical building judgement at Oren's worksite
        if (p.id === 'oren' && c.stage === 'inspect-site') {
            if (this.dialogueStep === 'ci-site-protagonist') {
                const chosen = judgementCopy(this.selectedJudgement);
                this.dialogue.render({
                    perspective: 'protagonist',
                    speakerName: 'You',
                    speakerRole: 'Newcomer',
                    portrait: protagonistPortrait(true),
                    lines: [chosen.protagonistLine],
                    choices: [
                        {
                            label: 'Help seat and brace the corner sill',
                            kind: 'primary',
                            onSelect: () => {
                                try {
                                    this.cmd.checkpoint();
                                    this.session.completeConstructionTask(this.selectedJudgement);
                                    this.cmd.workAction?.();
                                    this.cmd.changed();
                                    this.dialogueStep = 'ci-site-reply';
                                    this.refresh();
                                } catch (e) {
                                    this.toast((e as Error).message);
                                }
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return true;
            }

            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: [...CONSTRUCTION_INTRO_COPY.worksite.orenInspectLines],
                choices: CONSTRUCTION_JUDGEMENT_OPTIONS.map(opt => ({
                    label: opt.choiceLabel,
                    kind: 'contribution' as const,
                    onSelect: () => {
                        this.selectedJudgement = opt.id;
                        this.dialogueStep = 'ci-site-protagonist';
                        this.refresh();
                    }
                })),
                onClose: () => this.open('none')
            });
            return true;
        }

        // Oren's immediate response right after the protagonist sets and braces the corner sill
        if (p.id === 'oren' && c.stage === 'recognition' && this.dialogueStep === 'ci-site-reply') {
            const chosen = judgementCopy(c.judgement);
            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: [chosen.orenReply, ...CONSTRUCTION_INTRO_COPY.worksite.afterWorkOrenLines],
                detail: 'The shelter scaffold advanced on the east rise. Speak with Mara Vale.',
                choices: [
                    {
                        label: 'Go speak with Mara',
                        kind: 'primary',
                        onSelect: () => this.open('none')
                    }
                ],
                onClose: () => this.open('none')
            });
            return true;
        }

        // 4. Mara recognises demonstrated practical judgement and introduces building access
        if (p.id === 'mara' && c.stage === 'recognition') {
            if (this.dialogueStep === 'ci-recog-protagonist') {
                this.dialogue.render({
                    perspective: 'protagonist',
                    speakerName: 'You',
                    speakerRole: 'Newcomer',
                    portrait: protagonistPortrait(false),
                    lines: [CONSTRUCTION_INTRO_COPY.recognition.protagonistReply],
                    choices: [
                        {
                            label: 'Continue',
                            kind: 'primary',
                            onSelect: () => {
                                this.dialogueStep = 'ci-recog-grant';
                                this.refresh();
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return true;
            }

            if (this.dialogueStep === 'ci-recog-grant') {
                this.dialogue.render({
                    perspective: 'npc',
                    speakerName: p.name,
                    speakerRole: p.role,
                    portrait: residentPortrait(resIndex, p.look, true),
                    lines: [...CONSTRUCTION_INTRO_COPY.recognition.maraGrantLines],
                    detail: CONSTRUCTION_INTRO_COPY.recognition.maraGrantDetail,
                    choices: [
                        {
                            label: CONSTRUCTION_INTRO_COPY.recognition.acceptLabel,
                            kind: 'primary',
                            onSelect: () => {
                                try {
                                    this.cmd.checkpoint();
                                    this.session.completeConstructionIntro();
                                    this.cmd.changed();
                                    this.open('none');
                                    this.toast('Building access earned — use Build (B) or inspect open meadow ground in Alder Clearing.');
                                } catch (e) {
                                    this.toast((e as Error).message);
                                }
                            }
                        }
                    ],
                    onClose: () => this.open('none')
                });
                return true;
            }

            const chosen = judgementCopy(c.judgement);
            this.dialogue.render({
                perspective: 'npc',
                speakerName: p.name,
                speakerRole: p.role,
                portrait: residentPortrait(resIndex, p.look, true),
                lines: CONSTRUCTION_INTRO_COPY.recognition.maraOpening(chosen.maraReference),
                choices: [
                    {
                        label: 'Tell her you only want to help where timber can be spared',
                        kind: 'primary',
                        onSelect: () => {
                            this.dialogueStep = 'ci-recog-protagonist';
                            this.refresh();
                        }
                    },
                    {
                        label: 'Step back',
                        onSelect: () => this.open('none')
                    }
                ],
                onClose: () => this.open('none')
            });
            return true;
        }

        return false;
    }

    private workSummary(b: Building) {
        return b.work + ' / ' + effort(b) + ' · ' +
            (this.session.state.residents.some(r => r.job === 'build/' + b.id) ? 'builder assigned' : 'needs builder') +
            (b.helped ? ' + your help' : '');
    }

    destroy() {
        clearTimeout(this.frameNote);
        clearTimeout(this.ambientTimer);
        this.dialogue.destroy();
        this.chapterTitle.destroy();
        this.root.remove();
    }
}
