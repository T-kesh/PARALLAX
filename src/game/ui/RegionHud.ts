import type { CampaignRuntime } from '../../campaign/CampaignRuntime.ts';
import { HOME_COORDINATE, HOME_SITE_ID, TALLYWOOD_SITE_ID } from '../../campaign/WorldState.ts';
import {
    complete,
    deliveryProblem,
    population,
    SettlementSession
} from '../../founding/SettlementSession.ts';
import type { RegionalKnowledge } from '../../world/RegionalKnowledge.ts';
import type { StrategicLocation } from '../../world/StrategicLocations.ts';
import type { WorldTile } from '../../world/WorldGenerator.ts';
import { formatCoordinates, formatDefence, formatMovement } from './Theme.ts';

export interface RegionHudCommands {
    onReturnToSettlement: () => void;
    onOpenWarfare: () => void;
    onCenterHome: () => void;
    onChanged: () => void;
}

export interface RegionSelection {
    tile: WorldTile;
    settlement: StrategicLocation | null;
    regionalKnowledge: RegionalKnowledge | null;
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

/**
 * DOM/CSS HUD for the live Regional hex map perspective.
 * Shares visual tokens with SettlementHud and mutates only through
 * CampaignRuntime / SettlementSession.
 */
export class RegionHud {
    readonly root = el('section', '', 'founding region-view');
    private stats = el('div', '', 'fd-stats');
    private goal = el('aside', '', 'fd-goal');
    private sheet = el('article', '', 'fd-sheet');
    private note = el('output', '', 'fd-notice');
    private dock = el('nav', '', 'fd-dock');
    private warfareButton: HTMLButtonElement;
    private warfareTab: HTMLButtonElement;
    private selection: RegionSelection | null = null;
    private frameNote = 0;

    constructor(
        private readonly runtime: CampaignRuntime,
        private readonly session: SettlementSession,
        private readonly cmd: RegionHudCommands
    ) {
        const head = el('header', '', 'fd-head');
        const brand = el('div', '', 'fd-brand');
        brand.append(el('i', '', 'fd-mark'), el('strong', 'PARALLAX'), el('span', 'FRONTIER REGION'));
        const switcher = el('nav', '', 'fd-perspectives');
        switcher.setAttribute('aria-label', 'Campaign perspective');
        const homeTab = action('Settlement', () => this.cmd.onReturnToSettlement());
        const regionTab = action('Frontier Region', () => { }, 'is-active');
        regionTab.setAttribute('aria-current', 'page');
        this.warfareTab = action('Road Charter', () => this.cmd.onOpenWarfare());
        switcher.append(homeTab, regionTab, this.warfareTab);
        head.append(brand, switcher, this.stats);

        const heading = el('div', '', 'fd-title');
        heading.append(el('small', 'PERSPECTIVE · REGION'), el('h1', 'The Frontier'));
        this.goal.prepend(heading);
        this.note.setAttribute('aria-live', 'polite');

        this.warfareButton = action('Road Charter', () => this.cmd.onOpenWarfare(), 'fd-main');
        this.dock.append(
            action('Return to clearing', () => this.cmd.onReturnToSettlement()),
            action('Center home', () => this.cmd.onCenterHome()),
            this.warfareButton
        );

        this.root.append(head, this.goal, this.note, this.sheet, this.dock);
        (document.getElementById('app') ?? document.body).append(this.root);
        this.refresh();
    }

    show() {
        this.root.hidden = false;
        this.refresh();
    }

    hide() {
        this.root.hidden = true;
    }

    setSelection(selection: RegionSelection | null) {
        this.selection = selection;
        this.refresh();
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
            command();
            this.cmd.onChanged();
            this.refresh();
            this.toast(message);
        } catch (e) {
            this.toast((e as Error).message);
        }
    }

    refresh() {
        const w = this.runtime.state;
        const s = this.session.state;
        const total = population(s);
        const summary = this.runtime.getHomeRegionalSummary();

        this.stats.replaceChildren(
            row('Shift', String(w.clock.settlementShift).padStart(2, '0')),
            row('Round', String(w.clock.regionalRound).padStart(2, '0')),
            row('Meals', String(s.meals)),
            row('Timber', String(s.timber)),
            row('Supplies', String(w.economy.supplies))
        );

        this.goal.querySelector('p')?.remove();
        const hint = complete(s)
            ? 'Chapter I complete. The council road is open to the Broken Road Charter.'
            : !summary.neighbour
                ? 'Survey the escort road west toward Tallywood.'
                : !s.agreement
                    ? 'Deliver four surplus meals to Tallywood to seal the council agreement.'
                    : 'Agreement sealed. Return to Alder Clearing or march on the Road Charter.';
        this.goal.append(el('p', hint));
        if (!this.goal.querySelector('.fd-controls')) {
            this.goal.append(el('div', 'Drag to pan · Scroll to zoom · Click discovered hex · R/Esc to return', 'fd-controls'));
        }
        this.goal.append(this.goal.querySelector('.fd-controls')!);

        this.warfareButton.hidden = !s.agreement;
        this.warfareTab.hidden = !s.agreement;

        const add = (...nodes: HTMLElement[]) => this.sheet.append(...nodes);
        const message = (t: string) => add(el('p', t));
        const choose = (label: string, fn: () => void) => add(action(label, fn, 'fd-choice'));

        this.sheet.replaceChildren();

        if (this.selection) {
            const { tile, settlement, regionalKnowledge } = this.selection;
            const isHome = tile.col === HOME_COORDINATE.col && tile.row === HOME_COORDINATE.row;
            const isTallywood = settlement?.id === TALLYWOOD_SITE_ID;
            const identity = settlement ? this.runtime.boundChapter.identities.get(settlement.id) : null;
            const siteRecord = settlement ? w.settlements[settlement.id] : isHome ? w.settlements[HOME_SITE_ID] : null;

            const title = isHome
                ? 'Alder Clearing'
                : identity?.name ?? (settlement ? settlement.settlementType : tile.terrain);

            add(
                el('small', `SURVEYED HEX · ${formatCoordinates(tile.col, tile.row)}`),
                el('h2', title)
            );
            add(
                row('Terrain', tile.terrain),
                row('Movement', formatMovement(tile.movementCost)),
                row('Defence', formatDefence(tile.defenceModifier))
            );
            if (regionalKnowledge && regionalKnowledge.tier !== 'unknown') {
                add(row('Region', regionalKnowledge.displayName));
            }
            if (isHome) {
                add(
                    row('Control', 'Alder Household'),
                    row('Population', String(total)),
                    row('Stores', `${s.meals} meals · ${s.timber} timber`)
                );
                choose('Enter Alder Clearing', () => this.cmd.onReturnToSettlement());
            } else if (settlement && identity) {
                add(
                    row('Settlement', settlement.settlementType),
                    row('Relation', siteRecord?.relation ?? 'neutral')
                );
                message(identity.purpose);
                if (isTallywood) {
                    this.renderTallywoodActions(add, message, choose, total);
                }
            }
            add(el('h3', 'Regional survey'));
        } else {
            add(
                el('small', 'VALE COMPACT · FIELD SURVEY'),
                el('h2', 'The escort road')
            );
        }

        message(summary.knowledge?.description ?? 'Only the founding clearing has been surveyed.');
        add(row('Charted hexes', String(w.knowledge.discoveredHexes.length)));

        if (!summary.neighbour) {
            choose('Survey the Tallywood road', () =>
                this.run(() => this.session.survey(), 'The escort road is recorded on the regional map.')
            );
        } else if (!this.selection || this.selection.settlement?.id !== TALLYWOOD_SITE_ID) {
            add(el('h3', summary.neighbour.name));
            message(summary.neighbour.purpose + ' Its timber stands are tended by the charter council.');
            this.renderTallywoodActions(add, message, choose, total);
        }
    }

    private renderTallywoodActions(
        add: (...nodes: HTMLElement[]) => void,
        message: (t: string) => void,
        choose: (label: string, fn: () => void) => void,
        total: number
    ) {
        const s = this.session.state;
        add(row('Wagon meals', String(s.meals)), row('Keep at home', String(total)));
        message(deliveryProblem(s) || 'Four surplus meals will provision the council’s road escorts.');
        if (!s.agreement) {
            choose('Deliver 4 meals', () =>
                this.run(() => this.session.deliver(), 'Agreement sealed. The council offers a road commission.')
            );
        } else {
            message('Road commission active. Your household and regional survey carry forward.');
            choose('Open Broken Road Charter', () => this.cmd.onOpenWarfare());
        }
    }

    destroy() {
        clearTimeout(this.frameNote);
        this.root.remove();
    }
}
