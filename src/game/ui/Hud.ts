import type * as Phaser from 'phaser';
import { BattlePanel } from './BattlePanel.ts';
import { CommandBar } from './CommandBar.ts';
import { Inspector } from './Inspector.ts';
import { MapControls } from './MapControls.ts';
import { Notice, type NoticeTone } from './Notice.ts';
import { Tooltip } from './Tooltip.ts';
import { TopBar } from './TopBar.ts';
import { MAP_VIEWPORT } from './Theme.ts';
import type {
    HudCallbacks,
    HudState,
    TooltipRoutePreview
} from './HudTypes.ts';

export type {
    HudArmyComposition,
    HudCallbacks,
    HudCompositionUnit,
    HudRecruitmentOption,
    HudRecruitmentState,
    HudRoutePreview,
    HudSettlementContext,
    HudSettlementControl,
    HudSettlementEconomy,
    HudState,
    HudWorldSummary,
    TooltipRoutePreview,
    TooltipRouteTone
} from './HudTypes.ts';

/**
 * Screen-space shell coordinator. It owns no layout logic itself: the top bar,
 * dossier inspector, command deck, tooltip and notices render independently.
 */
export class Hud {
    private readonly battlePanel: BattlePanel;
    private readonly topBar: TopBar;
    private readonly inspector: Inspector;
    private readonly commandBar: CommandBar;
    private readonly tooltip: Tooltip;
    private readonly notice: Notice;
    private readonly mapControls: MapControls;

    constructor(scene: Phaser.Scene, callbacks: HudCallbacks) {
        this.topBar = new TopBar(scene);
        this.inspector = new Inspector(scene, callbacks);
        this.commandBar = new CommandBar(scene, callbacks);
        this.mapControls = new MapControls(scene, callbacks);
        this.tooltip = new Tooltip(scene);
        this.notice = new Notice(scene);
        this.battlePanel = new BattlePanel(scene, callbacks.onBattleStance, callbacks.onRematch,
            callbacks.onOpenReplay, callbacks.onVerifyReplay, callbacks.onLive);
    }

    update(state: HudState): void {
        this.battlePanel.render(state.battle, state.chapter);
        this.topBar.update({
            round: state.world.round,
            supplies: state.world.supplies,
            lastSuppliesEarned: state.world.lastSuppliesEarned,
            settlementCount: state.world.settlementCount,
            armyCount: state.world.armyCount,
            visibleTileCount: state.world.visibleTileCount,
            knownTileCount: state.world.knownTileCount
        });
        this.commandBar.update({
            army: state.army,
            armyTile: state.armyTile,
            armyAnimating: state.armyAnimating,
            armyNextStepCost: state.armyNextStepCost,
            roundPhase: state.world.roundPhase
        });
        this.inspector.render(state);
    }

    showTooltip(
        title: string,
        detail: string,
        x: number,
        y: number,
        route?: TooltipRoutePreview
    ): void {
        this.tooltip.show(title, detail, x, y, route);
    }

    hideTooltip(): void {
        this.tooltip.hide();
    }

    showNotice(
        message: string,
        tone: 'info' | 'warning' | 'success' = 'info'
    ): void {
        this.notice.show(message, tone as NoticeTone);
    }

    /**
     * The map owns its own viewport. Anything outside it belongs to the shell
     * and must never fall through to world picking or zoom.
     */
    isPointerOverUi(x: number, y: number): boolean {
        if (this.battlePanel.blocksMap(x, y) || this.mapControls.contains(x, y)) {
            return true;
        }

        return x < MAP_VIEWPORT.x ||
            x > MAP_VIEWPORT.x + MAP_VIEWPORT.width ||
            y < MAP_VIEWPORT.y ||
            y > MAP_VIEWPORT.y + MAP_VIEWPORT.height;
    }

    get blocksCampaign(): boolean { return this.battlePanel.blocksCampaign; }

    destroy(): void {
        this.topBar.destroy();
        this.inspector.destroy();
        this.commandBar.destroy();
        this.mapControls.destroy();
        this.tooltip.destroy();
        this.notice.destroy();
        this.battlePanel.root.destroy(true);
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [
            ...this.topBar.getRenderables(),
            ...this.inspector.getRenderables(),
            ...this.commandBar.getRenderables(),
            ...this.mapControls.getRenderables(),
            ...this.tooltip.getRenderables(),
            ...this.notice.getRenderables(),
            this.battlePanel.root
        ];
    }
}
