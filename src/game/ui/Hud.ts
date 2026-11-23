import type * as Phaser from 'phaser';
import { CommandBar } from './CommandBar.ts';
import { Inspector } from './Inspector.ts';
import { Notice, type NoticeTone } from './Notice.ts';
import { Tooltip } from './Tooltip.ts';
import { TopBar } from './TopBar.ts';
import { MAP_VIEWPORT } from './Theme.ts';
import type { HudCallbacks, HudState } from './HudTypes.ts';

export type {
    HudCallbacks,
    HudSettlementContext,
    HudState,
    HudWorldSummary
} from './HudTypes.ts';

/**
 * Screen-space shell coordinator. It owns no layout logic itself: the top bar,
 * dossier inspector, command deck, tooltip and notices render independently.
 */
export class Hud {
    private readonly topBar: TopBar;
    private readonly inspector: Inspector;
    private readonly commandBar: CommandBar;
    private readonly tooltip: Tooltip;
    private readonly notice: Notice;

    constructor(scene: Phaser.Scene, callbacks: HudCallbacks) {
        this.topBar = new TopBar(scene);
        this.inspector = new Inspector(scene);
        this.commandBar = new CommandBar(scene, callbacks);
        this.tooltip = new Tooltip(scene);
        this.notice = new Notice(scene);
    }

    update(state: HudState): void {
        this.topBar.update({
            turn: state.world.turn,
            settlementCount: state.world.settlementCount,
            armyCount: state.world.armyCount
        });
        this.commandBar.update({
            army: state.army,
            armyTile: state.armyTile,
            armySelected: state.armySelected,
            armyAnimating: state.armyAnimating
        });
        this.inspector.render(state);
    }

    showTooltip(title: string, detail: string, x: number, y: number): void {
        this.tooltip.show(title, detail, x, y);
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
        return x < MAP_VIEWPORT.x ||
            x > MAP_VIEWPORT.x + MAP_VIEWPORT.width ||
            y < MAP_VIEWPORT.y ||
            y > MAP_VIEWPORT.y + MAP_VIEWPORT.height;
    }

    destroy(): void {
        this.topBar.destroy();
        this.inspector.destroy();
        this.commandBar.destroy();
        this.tooltip.destroy();
        this.notice.destroy();
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [
            ...this.topBar.getRenderables(),
            ...this.inspector.getRenderables(),
            ...this.commandBar.getRenderables(),
            ...this.tooltip.getRenderables(),
            ...this.notice.getRenderables()
        ];
    }
}
