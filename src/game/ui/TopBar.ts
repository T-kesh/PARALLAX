import * as Phaser from 'phaser';
import {
    drawArmyGlyph,
    drawCompass,
    drawSettlementGlyph,
    drawSuppliesGlyph
} from './UiIcons.ts';
import { createUiText } from './UiText.ts';
import { COLORS, DEPTH, TEXT, UI_LAYOUT } from './Theme.ts';

export interface TopBarState {
    round: number;
    supplies: number;
    lastSuppliesEarned: number | null;
    settlementCount: number;
    armyCount: number;
    visibleTileCount: number;
    knownTileCount: number;
}

/** Campaign banner: identity, round, supplies and the world counters. */
export class TopBar {
    private readonly root: Phaser.GameObjects.Container;
    private readonly chrome: Phaser.GameObjects.Graphics;
    private readonly roundValue: Phaser.GameObjects.Text;
    private readonly suppliesValue: Phaser.GameObjects.Text;
    private readonly lastEarnedValue: Phaser.GameObjects.Text;
    private readonly settlementValue: Phaser.GameObjects.Text;
    private readonly armyValue: Phaser.GameObjects.Text;
    private readonly visibleValue: Phaser.GameObjects.Text;
    private readonly knownValue: Phaser.GameObjects.Text;

    constructor(scene: Phaser.Scene) {
        this.root = scene.add
            .container(0, 0)
            .setScrollFactor(0)
            .setDepth(DEPTH.hud);
        this.chrome = scene.add.graphics();
        this.root.add(this.chrome);

        this.drawChrome();

        const brand = createUiText(scene, 52, 15, 'PARALLAX', {
            size: 16,
            font: 'display',
            color: TEXT.primary,
            letterSpacing: 3.4
        });
        const brandSub = createUiText(
            scene,
            53,
            34,
            'CAMPAIGN DOSSIER',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 2.2
            }
        );
        const roundLabel = createUiText(
            scene,
            UI_LAYOUT.width / 2,
            21,
            'CAMPAIGN ROUND',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.9,
                originX: 0.5,
                originY: 0.5
            }
        );
        this.roundValue = createUiText(
            scene,
            UI_LAYOUT.width / 2,
            35,
            '01',
            {
                size: 14,
                font: 'display',
                color: TEXT.primary,
                letterSpacing: 1.4,
                originX: 0.5,
                originY: 0.5
            }
        );
        const suppliesLabel = createUiText(
            scene,
            628,
            35,
            'SUPPLIES',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.2
            }
        );
        this.suppliesValue = createUiText(
            scene,
            628,
            17,
            '0',
            {
                size: 13,
                font: 'display',
                color: TEXT.accentBright,
                letterSpacing: 0.6
            }
        );
        const visibleLabel = createUiText(
            scene,
            196,
            35,
            'VISIBLE',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.2
            }
        );
        this.visibleValue = createUiText(
            scene,
            196,
            17,
            '0',
            {
                size: 13,
                font: 'display',
                color: TEXT.primary,
                letterSpacing: 0.6
            }
        );
        const knownLabel = createUiText(
            scene,
            300,
            35,
            'KNOWN',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.2
            }
        );
        this.knownValue = createUiText(
            scene,
            300,
            17,
            '0',
            {
                size: 13,
                font: 'display',
                color: TEXT.primary,
                letterSpacing: 0.6
            }
        );
        const lastEarnedLabel = createUiText(
            scene,
            704,
            35,
            'LAST ROUND',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.2
            }
        );
        this.lastEarnedValue = createUiText(
            scene,
            704,
            17,
            '—',
            {
                size: 13,
                font: 'display',
                color: TEXT.muted,
                letterSpacing: 0.6
            }
        );
        const settlementLabel = createUiText(
            scene,
            826,
            35,
            'SETTLEMENTS',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.2
            }
        );
        this.settlementValue = createUiText(
            scene,
            826,
            17,
            '0',
            {
                size: 13,
                font: 'display',
                color: TEXT.primary,
                letterSpacing: 0.6
            }
        );
        const armyLabel = createUiText(
            scene,
            946,
            35,
            'ARMY BANNERS',
            {
                size: 7,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 1.2
            }
        );
        this.armyValue = createUiText(
            scene,
            946,
            17,
            '1',
            {
                size: 13,
                font: 'display',
                color: TEXT.primary,
                letterSpacing: 0.6
            }
        );

        this.root.add([
            brand,
            brandSub,
            roundLabel,
            this.roundValue,
            visibleLabel,
            this.visibleValue,
            knownLabel,
            this.knownValue,
            suppliesLabel,
            this.suppliesValue,
            lastEarnedLabel,
            this.lastEarnedValue,
            settlementLabel,
            this.settlementValue,
            armyLabel,
            this.armyValue
        ]);
    }

    update(state: TopBarState): void {
        this.roundValue.setText(String(state.round).padStart(2, '0'));
        this.suppliesValue.setText(String(state.supplies));
        if (state.lastSuppliesEarned === null) {
            this.lastEarnedValue.setText('—');
            this.lastEarnedValue.setColor(TEXT.muted);
        } else {
            this.lastEarnedValue.setText(`+${state.lastSuppliesEarned}`);
            this.lastEarnedValue.setColor(
                state.lastSuppliesEarned > 0 ? TEXT.verdigris : TEXT.secondary
            );
        }
        this.settlementValue.setText(String(state.settlementCount));
        this.armyValue.setText(String(state.armyCount));
        this.visibleValue.setText(String(state.visibleTileCount));
        this.knownValue.setText(String(state.knownTileCount));
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.root];
    }

    destroy(): void {
        this.root.destroy(true);
    }

    private drawChrome(): void {
        const graphics = this.chrome;
        const width = UI_LAYOUT.width;
        const height = UI_LAYOUT.topBarHeight;

        graphics.fillStyle(COLORS.panelDeep, 0.98);
        graphics.fillRect(0, 0, width, height);
        graphics.lineStyle(1, COLORS.line, 0.9);
        graphics.lineBetween(0, height - 0.5, width, height - 0.5);
        graphics.lineStyle(1, COLORS.parchment, 0.08);
        graphics.lineBetween(0, 0.5, width, 0.5);

        drawCompass(graphics, 29, 30, 12, COLORS.brass);

        graphics.lineStyle(1, COLORS.lineSoft, 0.9);
        graphics.lineBetween(174, 16, 174, 44);

        graphics.fillStyle(COLORS.panelGlass, 0.9);
        graphics.fillRoundedRect(442, 13, 140, 34, 4);
        graphics.lineStyle(1, COLORS.line, 0.95);
        graphics.strokeRoundedRect(442, 13, 140, 34, 4);
        graphics.lineStyle(1, COLORS.parchment, 0.08);
        graphics.lineBetween(456, 14, 568, 14);
        graphics.fillStyle(COLORS.brass, 0.55);
        graphics.fillRect(485, 47, 54, 1);

        graphics.lineStyle(1, COLORS.lineSoft, 0.9);
        graphics.lineBetween(278, 16, 278, 44);
        graphics.lineBetween(794, 16, 794, 44);
        graphics.lineBetween(906, 16, 906, 44);

        drawSuppliesGlyph(graphics, 614, 28, 7, COLORS.brass);
        drawSettlementGlyph(graphics, 812, 28, 7, COLORS.sage);
        drawArmyGlyph(graphics, 932, 29, 7, COLORS.oxblood, COLORS.parchment);
    }
}
