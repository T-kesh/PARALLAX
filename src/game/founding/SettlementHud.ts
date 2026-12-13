import { DEFINITIONS, type Building, type Plan } from '../../founding/Clearing.ts';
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
    welcomeProblem
} from '../../founding/SettlementSession.ts';

type Panel = 'none' | 'build' | 'people' | 'shift' | 'wagon' | 'fire' | 'building' | 'person' | 'plot';

export interface HudCommands {
    plan(kind: Plan): void;
    rotate(): void;
    place(): void;
    cancelPlan(): void;
    interact(): void;
    changed(): void;
    region(): void;
    checkpoint(): void;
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
    private stats = el('div', '', 'fd-stats');
    private objective = el('aside', '', 'fd-goal');
    private prompt = action('', () => this.cmd.interact(), 'fd-context');
    private note = el('output', '', 'fd-notice');
    private dock = el('nav', '', 'fd-dock');
    private sheet = el('article', '', 'fd-sheet');
    private preview = el('div', '', 'fd-placing');
    panel: Panel = 'none';
    private focusId = '';
    private frameNote = 0;

    constructor(private session: SettlementSession, private cmd: HudCommands) {
        const head = el('header', '', 'fd-head');
        const brand = el('div', '', 'fd-brand');
        brand.append(el('i', '', 'fd-mark'), el('strong', 'PARALLAX'), el('span', 'ALDER CLEARING'));
        const switcher = el('nav', '', 'fd-perspectives');
        switcher.setAttribute('aria-label', 'Campaign perspective');
        const homeTab = action('Settlement', () => { }, 'is-active');
        homeTab.setAttribute('aria-current', 'page');
        const regionTab = action('Frontier Region', () => this.cmd.region());
        switcher.append(homeTab, regionTab);
        head.append(brand, switcher, this.stats);

        const heading = el('div', '', 'fd-title');
        heading.append(el('small', 'CHAPTER I · FOUNDING'), el('h1', 'Alder Clearing'));
        this.objective.prepend(heading);
        this.note.setAttribute('aria-live', 'polite');

        this.root.append(head, this.objective, this.note, this.prompt, this.sheet, this.dock, this.preview);
        this.dock.append(
            action('Build', () => this.open('build')),
            action('People', () => this.open('people')),
            action('Region', () => this.cmd.region()),
            action('Review shift', () => this.open('shift'), 'fd-main')
        );
        (document.getElementById('app') ?? document.body).append(this.root);
        this.prompt.hidden = true;
        this.preview.hidden = true;
        this.sheet.hidden = true;
        this.refresh();
    }

    get focused() {
        return this.panel !== 'none' || !this.preview.hidden;
    }

    show() {
        this.root.hidden = false;
        this.refresh();
    }

    hide() {
        this.panel = 'none';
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
        this.refresh();
    }

    close() {
        if (!this.preview.hidden) {
            this.cmd.cancelPlan();
            return;
        }
        this.open('none');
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

    refresh() {
        const s = this.session.state;
        const total = population(s);
        this.stats.replaceChildren(
            row('Shift', String(s.shift).padStart(2, '0')),
            row('Meals', String(s.meals)),
            row('Timber', String(s.timber)),
            row('Beds', total + ' / ' + beds(s))
        );
        this.objective.querySelector('p')?.remove();
        const hint = complete(s)
            ? 'Chapter complete · The council road is open.'
            : s.buildings.length === 2
                ? 'Find your people. Choose shelter or food first.'
                : !s.welcomed
                    ? 'Prepare two beds and 14 meals for the Fen household.'
                    : !s.agreement
                        ? 'Open Region to survey the escort road and send Tallywood four meals.'
                        : 'Keep the household fed with a sustainable shift.';
        this.objective.append(el('p', hint));
        if (!this.objective.querySelector('.fd-controls')) {
            this.objective.append(el('div', 'WASD or click to walk · E to interact · R for Region', 'fd-controls'));
        }
        this.objective.append(this.objective.querySelector('.fd-controls')!);
        this.sheet.hidden = this.panel === 'none';
        this.dock.hidden = !this.preview.hidden;
        if (this.panel === 'none') return;
        this.prompt.hidden = true;

        const title: Record<Panel, string> = {
            none: '',
            build: 'Lay a foundation',
            people: 'The household',
            shift: 'Review the work shift',
            wagon: 'The supply wagon',
            fire: 'Around the cookfire',
            building: 'Worksite',
            person: '',
            plot: 'Surveyed clearing'
        };
        this.sheet.replaceChildren(
            el('small', 'ALDER CLEARING'),
            action('×', () => this.close(), 'fd-close'),
            el('h2', title[this.panel])
        );

        const add = (...nodes: HTMLElement[]) => this.sheet.append(...nodes);
        const message = (t: string) => add(el('p', t));
        const choose = (label: string, fn: () => void) => add(action(label, fn, 'fd-choice'));
        const lines = forecast(s);

        if (this.panel === 'build' || this.panel === 'plot') {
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
        } else if (this.panel === 'person') {
            const r = s.residents.find(r => r.id === this.focusId)!;
            const p = PEOPLE.find(p => p.id === r.id)!;
            this.sheet.querySelector('h2')!.textContent = p.name;
            add(el('small', p.role));
            add(el('blockquote', '“' + p.story + '”', 'fd-quote'));
            if (p.id === 'mara') {
                message('We have ' + s.meals + ' meals. The next shift needs ' + total + ' and brings in ' + lines.food + '. A keeper saves one meal from spoilage when the wagon has food.');
            }
            if (p.id === 'oren') {
                message('I can frame one section each shift. Help me at the scaffold to finish a second.');
            }
            add(row('Current work', jobs(s).get(r.job)!));
            const select = document.createElement('select');
            select.setAttribute('aria-label', 'New assignment');
            for (const [id, label] of jobs(s)) {
                const o = document.createElement('option');
                o.value = id;
                o.textContent = label;
                select.append(o);
            }
            select.value = r.job;
            add(select);
            choose('Assign work', () => this.run(() => this.session.assign(r.id, select.value), p.name + ' is heading to work.'));
        } else if (this.panel === 'building') {
            const b = s.buildings.find(b => b.id === this.focusId);
            if (!b) {
                this.open('none');
                return;
            }
            this.sheet.querySelector('h2')!.textContent = DEFINITIONS[b.kind].name;
            message(DEFINITIONS[b.kind].purpose);
            if (busy(b)) {
                add(row('Construction', b.work + ' / ' + effort(b)), row('Unused reserved timber', String(b.reserved)));
                choose(
                    b.helped ? 'Work prepared' : 'Help build this shift',
                    () => this.run(() => this.session.help(b.id), 'Timber prepared. Your help counts at the shift boundary.')
                );
                choose(
                    'Cancel · return ' + b.reserved + ' timber',
                    () => this.run(() => this.session.cancel(b.id), 'Unused timber returned to the wagon.')
                );
            } else if (b.kind === 'dwelling' && b.level === 1) {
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
        } else if (this.panel === 'shift' || this.panel === 'wagon') {
            message(
                this.panel === 'shift'
                    ? 'Workers complete their assignments and the household shares a meal.'
                    : 'Mara keeps the unreserved stock here.'
            );
            add(
                row('Meals in store', String(s.meals)),
                row('Food gathered', '+' + lines.food),
                row('Meals needed', '−' + lines.consumed),
                row('Unattended store loss', '−' + lines.spoilage),
                row('Meals after shift', String(lines.nextMeals)),
                row('Timber available', String(s.timber)),
                row('Timber gathered', '+' + lines.timber),
                row('Timber after shift', String(lines.nextTimber)),
                row('Reserved for building', String(s.buildings.reduce((n, b) => n + b.reserved, 0)))
            );
            if (lines.shortage) message('Short by ' + lines.shortage + ' meals. Assign foragers or gardeners to recover.');
            if (s.invite) message('The Fens arrive if the meal reserve reaches 14 after this shift.');
            for (const b of s.buildings.filter(busy)) add(row(DEFINITIONS[b.kind].name, this.workSummary(b)));
            if (this.panel === 'shift') {
                choose('Finish shift ' + s.shift, () => {
                    const beforeLevels = new Map(this.session.state.buildings.map(b => [b.id, b.level]));
                    const wasWelcomed = this.session.state.welcomed;
                    let summary = 'Shift settled. The ledger and worksites are up to date.';
                    this.run(() => {
                        this.session.finishShift();
                        this.panel = 'none';
                        const after = this.session.state;
                        const finished = after.buildings.filter(b => b.level > (beforeLevels.get(b.id) ?? 0));
                        const notes: string[] = [];
                        for (const b of finished) {
                            notes.push(b.level === 2 ? DEFINITIONS[b.kind].name + ' loft completed.' : DEFINITIONS[b.kind].name + ' completed.');
                        }
                        if (!wasWelcomed && after.welcomed) {
                            notes.push('Eda and Kit Fen arrived at Alder Clearing.');
                        }
                        if (notes.length > 0) summary = notes.join(' ');
                    }, '');
                    this.toast(summary);
                });
            } else {
                choose('Review assignments', () => this.open('people'));
            }
        }
    }

    private workSummary(b: Building) {
        return b.work + ' / ' + effort(b) + ' · ' +
            (this.session.state.residents.some(r => r.job === 'build/' + b.id) ? 'builder assigned' : 'needs builder') +
            (b.helped ? ' + your help' : '');
    }

    destroy() {
        clearTimeout(this.frameNote);
        this.root.remove();
    }
}
