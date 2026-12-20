import { BATTLE_STANCES } from '../../world/Battle.ts';
import { charterFactionName } from '../../world/CharterChapter.ts';
import { factionLabel } from '../../world/SettlementControl.ts';
import { describeArmyStatus } from './ArmyStatus.ts';
import type {
    BattleHudState,
    ChapterHudState,
    HudCallbacks,
    HudState,
    NoticeTone,
    TooltipRoutePreview
} from './HudTypes.ts';
import {
    formatCoordinates,
    formatDefence,
    formatMovement
} from './Theme.ts';

const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = '',
    cls = ''
): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
};

function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
    const btn = el('button', label, cls);
    btn.type = 'button';
    btn.onclick = onClick;
    return btn;
}

function statRow(label: string, value: string, sub = ''): HTMLDivElement {
    const row = el('div', '', 'fd-row');
    row.append(el('span', label));
    const val = el('strong', value);
    if (sub) {
        val.append(el('em', ` ${sub}`, 'wf-stat-sub'));
    }
    row.append(val);
    return row;
}

function kvRow(label: string, value: string): HTMLDivElement {
    const row = el('div', '', 'fd-row');
    row.append(el('span', label), el('strong', value));
    return row;
}

function recruitmentReasonLabel(reason: string | null): string {
    switch (reason) {
        case 'not-on-settlement':
            return 'March Army I onto a controlled settlement to recruit.';
        case 'settlement-not-controlled':
            return 'Claim this settlement before recruiting here.';
        case 'army-animating':
        case 'pending-movement':
            return 'Complete or cancel active movement before recruiting.';
        case 'army-not-present':
            return 'Army I must occupy the settlement.';
        default:
            return 'Recruitment is currently unavailable.';
    }
}

function claimRejectionLabel(reason: string | null): string {
    switch (reason) {
        case 'not-neutral':
            return 'Settlement is already controlled.';
        case 'army-not-present':
            return 'Move Army I onto this settlement to claim it.';
        case 'army-animating':
        case 'pending-movement':
            return 'Wait for or cancel movement before claiming.';
        default:
            return 'Cannot claim right now.';
    }
}

/**
 * Responsive HTML/CSS HUD for the Warfare (Road Charter) perspective.
 * Pure projection of HudState firing HudCallbacks; zero game state owned here
 * beyond transient dossier modal review ('briefing' | 'dispatches' | null).
 */
export class WarfareHud {
    readonly root: HTMLElement;
    private readonly stats: HTMLDivElement;
    private readonly briefingStrip: HTMLElement;
    private readonly briefingTitle: HTMLElement;
    private readonly briefingText: HTMLParagraphElement;
    private readonly dispatchesButton: HTMLButtonElement;
    private readonly inspector: HTMLElement;
    private readonly dock: HTMLElement;
    private readonly armyMeta: HTMLDivElement;
    private readonly armyPips: HTMLDivElement;
    private readonly centerButton: HTMLButtonElement;
    private readonly cancelButton: HTMLButtonElement;
    private readonly endTurnButton: HTMLButtonElement;
    private readonly mapRail: HTMLElement;
    private readonly notice: HTMLOutputElement;
    private readonly tooltip: HTMLDivElement;
    private readonly modalBackdrop: HTMLDivElement;
    private readonly modalTitle: HTMLHeadingElement;
    private readonly modalDetail: HTMLDivElement;
    private readonly modalStanceHelp: HTMLParagraphElement;
    private readonly modalActions: HTMLDivElement;

    private readonly callbacks: HudCallbacks;
    private review: 'briefing' | 'dispatches' | null = 'briefing';
    private latest: HudState | null = null;
    private modalOpen = false;
    private noticeTimer = 0;

    constructor(callbacks: HudCallbacks) {
        this.callbacks = callbacks;
        this.root = el('section', '', 'founding warfare-view');

        // 1. Unified Frontier Header
        const head = el('header', '', 'fd-head');
        const brand = el('div', '', 'fd-brand');
        brand.append(
            el('i', '', 'fd-mark'),
            el('strong', 'PARALLAX'),
            el('span', 'ROAD CHARTER')
        );

        const headNodes: HTMLElement[] = [brand];
        if (callbacks.onReturnToSettlement || callbacks.onReturnToRegion) {
            const switcher = el('nav', '', 'fd-perspectives');
            switcher.setAttribute('aria-label', 'Campaign perspective');
            if (callbacks.onReturnToSettlement) {
                switcher.append(button('Settlement', () => callbacks.onReturnToSettlement?.()));
            }
            if (callbacks.onReturnToRegion) {
                switcher.append(button('Frontier Region', () => callbacks.onReturnToRegion?.()));
            }
            const warfareTab = button('Road Charter', () => { }, 'is-active');
            warfareTab.setAttribute('aria-current', 'page');
            switcher.append(warfareTab);
            headNodes.push(switcher);
        }

        this.stats = el('div', '', 'fd-stats');
        headNodes.push(this.stats);
        head.append(...headNodes);

        // 2. Top-left Briefing Strip
        this.briefingStrip = el('aside', '', 'wf-briefing');
        const briefingCopy = el('div', '', 'wf-briefing-copy');
        this.briefingTitle = el('small', '');
        this.briefingText = el('p', '');
        briefingCopy.append(this.briefingTitle, this.briefingText);
        this.dispatchesButton = button('Dispatches 0', () => this.setReview('dispatches'), 'wf-dispatch-btn');
        this.briefingStrip.append(briefingCopy, this.dispatchesButton);

        // 3. Right Inspector Dossier
        this.inspector = el('article', '', 'fd-sheet wf-inspector');

        // 4. Bottom Command Deck
        this.dock = el('nav', '', 'fd-dock wf-dock');
        this.dock.setAttribute('aria-label', 'Field command');
        const armyBox = el('div', '', 'wf-army-box');
        this.armyMeta = el('div', '', 'wf-army-meta');
        this.armyPips = el('div', '', 'wf-army-pips');
        armyBox.append(this.armyMeta, this.armyPips);

        const dockButtons = el('div', '', 'wf-dock-actions');
        this.centerButton = button('Center Army', () => callbacks.onCenterArmy());
        this.cancelButton = button('Cancel Order', () => callbacks.onCancelOrder());
        this.endTurnButton = button('End Turn', () => callbacks.onEndTurn(), 'fd-main');
        dockButtons.append(this.centerButton, this.cancelButton, this.endTurnButton);
        this.dock.append(armyBox, dockButtons);

        // 5. Bottom-right Map Controls Rail
        this.mapRail = el('div', '', 'wf-map-rail');
        this.mapRail.setAttribute('aria-label', 'Map zoom controls');
        this.mapRail.append(
            button('+', () => callbacks.onZoomIn(), 'wf-map-btn'),
            button('−', () => callbacks.onZoomOut(), 'wf-map-btn'),
            button('Reset', () => callbacks.onResetView(), 'wf-map-btn wf-map-reset')
        );

        // 6. Notice & Tooltip
        this.notice = el('output', '', 'fd-notice wf-notice');
        this.notice.setAttribute('aria-live', 'polite');

        this.tooltip = el('div', '', 'wf-tooltip');
        this.tooltip.hidden = true;

        // 7. Modal Overlay (Briefing / Dispatches / Encounter / Victory / Defeat / Blocked)
        this.modalBackdrop = el('div', '', 'wf-modal-backdrop');
        this.modalBackdrop.hidden = true;
        const modalCard = el('div', '', 'wf-modal');
        modalCard.setAttribute('role', 'dialog');
        modalCard.setAttribute('aria-modal', 'true');
        this.modalTitle = el('h2', '');
        this.modalDetail = el('div', '', 'wf-modal-detail');
        this.modalStanceHelp = el(
            'p',
            'Assault beats Maneuver and favors Archers. Guard beats Assault and favors Spear Infantry. Maneuver beats Guard and favors Cavalry. Defenders win ties.',
            'wf-stance-help'
        );
        this.modalActions = el('div', '', 'wf-modal-actions');
        modalCard.append(this.modalTitle, this.modalDetail, this.modalStanceHelp, this.modalActions);
        this.modalBackdrop.append(modalCard);

        this.root.append(
            head,
            this.briefingStrip,
            this.inspector,
            this.notice,
            this.dock,
            this.mapRail,
            this.tooltip,
            this.modalBackdrop
        );
        (document.getElementById('app') ?? document.body).append(this.root);
    }

    get blocksCampaign(): boolean {
        return this.modalOpen;
    }

    show(): void {
        this.root.hidden = false;
        if (this.latest) {
            this.update(this.latest);
        }
    }

    hide(): void {
        this.hideTooltip();
        this.root.hidden = true;
    }

    update(state: HudState): void {
        this.latest = state;
        this.renderTopStats(state);
        this.renderModalAndBriefing(state.battle, state.chapter);
        this.renderInspector(state);
        this.renderCommandBar(state);
    }

    showTooltip(
        title: string,
        detail: string,
        screenX: number,
        screenY: number,
        route?: TooltipRoutePreview
    ): void {
        if (this.modalOpen || this.root.hidden) {
            this.hideTooltip();
            return;
        }
        this.tooltip.replaceChildren();
        this.tooltip.append(el('strong', title, 'wf-tooltip-title'));
        if (detail) {
            const p = el('p', detail, 'wf-tooltip-detail');
            this.tooltip.append(p);
        }
        if (route) {
            const routeBox = el('div', '', `wf-tooltip-route is-${route.tone}`);
            routeBox.append(
                el('span', route.headline),
                el('em', route.status)
            );
            this.tooltip.append(routeBox);
        }
        this.tooltip.hidden = false;

        const pad = 14;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const rect = this.tooltip.getBoundingClientRect();
        let left = screenX + 16;
        let top = screenY + 16;
        if (left + rect.width + pad > vw) {
            left = Math.max(pad, screenX - rect.width - 14);
        }
        if (top + rect.height + pad > vh) {
            top = Math.max(pad, screenY - rect.height - 14);
        }
        this.tooltip.style.left = `${Math.round(left)}px`;
        this.tooltip.style.top = `${Math.round(top)}px`;
    }

    hideTooltip(): void {
        this.tooltip.hidden = true;
    }

    showNotice(message: string, tone: NoticeTone = 'info'): void {
        this.notice.textContent = message;
        this.notice.dataset.tone = tone;
        clearTimeout(this.noticeTimer);
        this.noticeTimer = window.setTimeout(() => {
            this.notice.textContent = '';
            delete this.notice.dataset.tone;
        }, 5500);
    }

    isPointerOverUi(x: number, y: number, eventTarget?: EventTarget | null): boolean {
        if (this.modalOpen) return true;
        if (eventTarget && eventTarget instanceof Node) {
            return this.root.contains(eventTarget);
        }
        const surfaces = [
            this.briefingStrip,
            this.inspector,
            this.dock,
            this.mapRail
        ];
        if (y <= 60) return true;
        return surfaces.some(surface => {
            if (surface.hidden) return false;
            const r = surface.getBoundingClientRect();
            return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
    }

    destroy(): void {
        clearTimeout(this.noticeTimer);
        this.root.remove();
    }

    private setReview(review: 'briefing' | 'dispatches' | null): void {
        this.review = review;
        if (this.latest) {
            this.renderModalAndBriefing(this.latest.battle, this.latest.chapter);
            this.renderCommandBar(this.latest);
        }
    }

    private renderTopStats(state: HudState): void {
        const w = state.world;
        const earned = w.lastSuppliesEarned !== null ? `(+${w.lastSuppliesEarned})` : '';
        this.stats.replaceChildren(
            statRow('Round', String(w.round).padStart(2, '0')),
            statRow('Supplies', String(w.supplies), earned),
            statRow('Known', `${w.knownTileCount}`, `${w.visibleTileCount} vis`),
            statRow('Sites', String(w.settlementCount))
        );
    }

    private renderModalAndBriefing(battle: BattleHudState, chapter: ChapterHudState): void {
        const encounter = battle.phase === 'encounter';
        const blocked = battle.phase === 'blocked';
        const ended = battle.phase === 'victory' || battle.phase === 'defeat';
        const review = encounter || blocked || ended ? null : this.review;
        if (blocked) this.review = null;
        this.modalOpen = encounter || blocked || ended || review !== null;

        this.briefingStrip.hidden = this.modalOpen;
        this.briefingTitle.textContent = chapter.briefing.title;
        this.briefingText.textContent = battle.message;
        this.dispatchesButton.textContent = `Dispatches (${chapter.reports.length})`;

        this.modalBackdrop.hidden = !this.modalOpen;
        if (!this.modalOpen) return;

        this.hideTooltip();
        this.modalStanceHelp.hidden = !encounter;
        this.modalDetail.replaceChildren();
        this.modalActions.replaceChildren();

        if (review === 'briefing') {
            const { title, premise, playerRole, sponsor, rival, orders } = chapter.briefing;
            this.modalTitle.textContent = title;
            this.modalDetail.append(
                el('p', `You are the ${playerRole}.`),
                el('p', premise),
                el('p', `${sponsor.name} wants the road reopened. ${rival.name} wants a permanent garrison.`),
                el('p', orders, 'wf-modal-orders')
            );
            this.modalActions.append(
                button('Begin campaign', () => this.setReview(null), 'fd-main')
            );
            return;
        }

        if (review === 'dispatches') {
            this.modalTitle.textContent = 'Field dispatches';
            if (chapter.reports.length === 0) {
                this.modalDetail.append(
                    el('p', 'No reports collected. Scout Tallywood and Charter Post to hear the two accounts.')
                );
            } else {
                for (const report of chapter.reports) {
                    const entry = el('div', '', 'wf-dispatch-entry');
                    entry.append(
                        el('small', `${charterFactionName(report.source)} · ${report.title}`),
                        el('p', report.account)
                    );
                    this.modalDetail.append(entry);
                }
            }
            this.modalActions.append(
                button('Return to map', () => this.setReview(null), 'fd-main')
            );
            return;
        }

        this.modalTitle.textContent = blocked
            ? 'Campaign paused'
            : encounter
                ? 'Battle engaged'
                : battle.phase === 'victory'
                    ? 'Chapter complete'
                    : 'Defeat';

        for (const para of battle.message.split('\n').filter(Boolean)) {
            this.modalDetail.append(el('p', para));
        }

        if (encounter) {
            const encounterId = battle.encounterId;
            for (const stance of BATTLE_STANCES) {
                const label = stance.charAt(0).toUpperCase() + stance.slice(1);
                this.modalActions.append(
                    button(label, () => this.callbacks.onBattleStance(encounterId, stance), 'fd-main')
                );
            }
        } else if (ended) {
            this.modalActions.append(
                button('New expedition', () => this.callbacks.onRematch(), 'fd-main')
            );
        }
    }

    private renderInspector(state: HudState): void {
        this.inspector.replaceChildren();
        const add = (...nodes: HTMLElement[]) => this.inspector.append(...nodes);

        if (state.armySelected) {
            this.renderArmyInspector(state, add);
            return;
        }

        if (state.tile) {
            this.renderTileInspector(state, add);
            return;
        }

        this.renderOverviewInspector(state, add);
    }

    private renderOverviewInspector(state: HudState, add: (...nodes: HTMLElement[]) => void): void {
        const w = state.world;
        const status = describeArmyStatus(state.army, state.armyAnimating, state.armyNextStepCost);
        add(
            el('small', 'CAMPAIGN DOSSIER'),
            el('h2', 'Strategic Overview'),
            kvRow('Round', `${w.round} · ${w.roundPhase.replace(/-/g, ' ')}`),
            kvRow('Supplies', String(w.supplies)),
            kvRow('Last income', w.lastSuppliesEarned === null ? '—' : `+${w.lastSuppliesEarned}`),
            kvRow('Charted hexes', `${w.knownTileCount} (${w.visibleTileCount} visible)`),
            kvRow('Known sites', `${w.settlementCount} (${w.settlementsByType.Hamlet}H · ${w.settlementsByType.Village}V · ${w.settlementsByType.Town}T)`),
            el('h3', 'Army I'),
            kvRow('Position', formatCoordinates(state.army.position.col, state.army.position.row)),
            kvRow('Movement', `${state.army.remainingMovement.toFixed(1)} / ${state.army.movementAllowance.toFixed(1)} MP`),
            kvRow('Status', status.label),
            kvRow('Strength', `${state.composition.totalUnits} units`),
            el('p', state.routeStatus, 'wf-status-note')
        );
    }

    private renderArmyInspector(state: HudState, add: (...nodes: HTMLElement[]) => void): void {
        const army = state.army;
        const status = describeArmyStatus(army, state.armyAnimating, state.armyNextStepCost);
        add(
            el('small', `FIELD FORCE · ${formatCoordinates(army.position.col, army.position.row)}`),
            el('h2', 'Army I'),
            kvRow('Readiness', `${army.remainingMovement.toFixed(1)} / ${army.movementAllowance.toFixed(1)} MP`),
            kvRow('Status', status.label),
            kvRow('Terrain', state.armyTile?.terrain ?? 'Unknown')
        );
        if (army.movementOrder && state.armyRemainingRouteCost !== null) {
            add(kvRow('Ordered route', `${army.movementOrder.remainingRoute.length} steps · ${state.armyRemainingRouteCost.toFixed(1)} MP`));
        }

        add(el('h3', `Composition (${state.composition.totalUnits})`));
        for (const unit of state.composition.units) {
            add(kvRow(unit.name, String(unit.quantity)));
        }

        this.renderRecruitmentSection(state, add);
        add(el('p', state.routeStatus, 'wf-status-note'));
    }

    private renderTileInspector(state: HudState, add: (...nodes: HTMLElement[]) => void): void {
        const tile = state.tile!;
        const site = state.settlement;
        const ctx = state.settlementContext;

        if (site && ctx) {
            add(
                el('small', `${site.settlementType.toUpperCase()} · ${formatCoordinates(tile.col, tile.row)}`),
                el('h2', ctx.political.identity.name),
                kvRow('Controller', factionLabel(ctx.control.controller)),
                kvRow('Supplies output', `${ctx.economy.currentOutput} / round (base ${ctx.economy.baseYield})`),
                kvRow('Development', `Level ${ctx.economy.developmentLevel} (+${ctx.economy.developmentBonus})`),
                kvRow('Approaches', `${ctx.approaches}${ctx.riverAccess ? ' · River' : ''}${ctx.passAccess ? ' · Pass' : ''}`)
            );

            if (ctx.control.claimable) {
                add(button('Claim Settlement', () => this.callbacks.onClaimSettlement(), 'fd-choice'));
            } else if (ctx.control.controller === null) {
                add(el('p', claimRejectionLabel(ctx.control.rejection), 'wf-hint'));
            }

            if (ctx.control.armyPresent) {
                this.renderRecruitmentSection(state, add);
            }
        } else {
            add(
                el('small', `${tile.campaignZone.toUpperCase()} · ${formatCoordinates(tile.col, tile.row)}`),
                el('h2', tile.terrain)
            );
        }

        add(
            el('h3', 'Ground'),
            kvRow('Terrain', tile.terrain),
            kvRow('Movement', formatMovement(tile.movementCost)),
            kvRow('Defence', formatDefence(tile.defenceModifier))
        );

        if (state.regionalContext && state.regionalContext.tier !== 'unknown') {
            add(kvRow('Region', state.regionalContext.displayName));
            if (state.regionalContext.description) {
                add(el('p', state.regionalContext.description, 'wf-hint'));
            }
        }

        add(el('p', state.routeStatus, 'wf-status-note'));
    }

    private renderRecruitmentSection(state: HudState, add: (...nodes: HTMLElement[]) => void): void {
        const rec = state.recruitment;
        add(el('h3', 'Recruitment'));
        if (rec.status === 'unavailable') {
            add(el('p', recruitmentReasonLabel(rec.reason), 'wf-hint'));
            return;
        }
        add(kvRow('Available Supplies', String(rec.supplies)));
        for (const opt of rec.options) {
            const cls = opt.selected ? 'fd-choice is-selected' : 'fd-choice';
            const btn = button(
                `${opt.name} · ${opt.cost} Supplies`,
                () => this.callbacks.onSelectRecruitmentUnit(opt.unitType),
                cls
            );
            btn.disabled = !opt.affordable;
            add(btn);
        }
        const confirm = button('Confirm Recruitment', () => this.callbacks.onConfirmRecruitment(), 'fd-main wf-confirm-btn');
        confirm.disabled = !rec.canConfirm;
        add(confirm);
    }

    private renderCommandBar(state: HudState): void {
        const army = state.army;
        const status = describeArmyStatus(army, state.armyAnimating, state.armyNextStepCost);
        const ratio = army.movementAllowance <= 0
            ? 0
            : Math.max(0, Math.min(1, army.remainingMovement / army.movementAllowance));
        const filled = Math.round(ratio * 8);

        this.armyMeta.replaceChildren(
            el('strong', 'ARMY I'),
            el('span', `${army.remainingMovement.toFixed(1)} / ${army.movementAllowance.toFixed(1)} MP`),
            el('em', status.label)
        );
        this.armyPips.replaceChildren();
        for (let i = 0; i < 8; i++) {
            this.armyPips.append(el('i', '', i < filled ? 'is-filled' : ''));
        }

        const locked = this.modalOpen || state.world.roundPhase === 'resolving';
        const queued = state.world.roundPhase === 'waiting-for-movement-step';
        this.cancelButton.disabled = locked || (!army.movementOrder && !state.armyAnimating);
        this.endTurnButton.disabled = locked || queued;
        this.endTurnButton.textContent = queued ? 'Queued…' : 'End Turn';
    }
}
