import * as Phaser from 'phaser';
import type { Army } from '../../world/ArmyMovement.ts';
import type { WorldTile } from '../../world/WorldGenerator.ts';
import { UiButton } from './UiButton.ts';
import { drawArmyGlyph } from './UiIcons.ts';
import { createUiText } from './UiText.ts';
import {
    COLORS,
    DEPTH,
    TEXT,
    UI_LAYOUT,
    formatCoordinates
} from './Theme.ts';
import type { HudCallbacks } from './HudTypes.ts';

export interface CommandBarState {
    army: Army;
    armyTile: WorldTile | null;
    armySelected: boolean;
    armyAnimating: boolean;
}

/** Bottom command deck: army readiness first, then real commands. */
export class CommandBar {
    private readonly root: Phaser.GameObjects.Container;
    private readonly chrome: Phaser.GameObjects.Graphics;
    private readonly title: Phaser.GameObjects.Text;
    private readonly subtitle: Phaser.GameObjects.Text;
    private readonly readiness: Phaser.GameObjects.Text;
    private readonly status: Phaser.GameObjects.Text;
    private readonly pips: Phaser.GameObjects.Graphics;
    private readonly centerButton: UiButton;
    private readonly cancelButton: UiButton;
    private readonly endTurnButton: UiButton;

    constructor(scene: Phaser.Scene, callbacks: HudCallbacks) {
        this.root = scene.add
            .container(0, 0)
            .setScrollFactor(0)
            .setDepth(DEPTH.hud);
        this.chrome = scene.add.graphics();
        this.pips = scene.add.graphics();
        this.root.add([this.chrome, this.pips]);

        this.drawChrome();

        this.title = createUiText(scene, 52, 714, 'ARMY I', {
            size: 11,
            font: 'display',
            color: TEXT.primary,
            letterSpacing: 1.3
        });
        this.subtitle = createUiText(scene, 52, 732, '', {
            size: 8,
            font: 'body',
            color: TEXT.secondary,
            letterSpacing: 0.4
        });
        this.readiness = createUiText(scene, 200, 742, '', {
            size: 9,
            font: 'body',
            color: TEXT.primary,
            letterSpacing: 0.3
        });
        this.status = createUiText(scene, 322, 743, '', {
            size: 8,
            font: 'body',
            color: TEXT.accent,
            letterSpacing: 1.4,
            originX: 1,
            originY: 0
        });

        const fieldCommand = createUiText(scene, 352, 714, 'FIELD COMMAND', {
            size: 8,
            font: 'body',
            color: TEXT.accent,
            letterSpacing: 1.8
        });
        const hintOne = createUiText(
            scene,
            352,
            731,
            'DRAG PAN  ·  SCROLL ZOOM  ·  HOVER FOR ROUTE',
            {
                size: 7.5,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 0.9
            }
        );
        const hintTwo = createUiText(
            scene,
            352,
            746,
            'CLICK TILE TO MARCH  ·  T END TURN  ·  ESC CANCEL',
            {
                size: 7.5,
                font: 'body',
                color: TEXT.muted,
                letterSpacing: 0.9
            }
        );

        this.centerButton = new UiButton(
            scene,
            632,
            719,
            112,
            34,
            'Center Army',
            callbacks.onCenterArmy
        );
        this.cancelButton = new UiButton(
            scene,
            752,
            719,
            124,
            34,
            'Cancel Order',
            callbacks.onCancelOrder
        );
        this.endTurnButton = new UiButton(
            scene,
            884,
            719,
            124,
            34,
            'End Turn',
            callbacks.onEndTurn,
            'accent'
        );

        this.root.add([
            this.title,
            this.subtitle,
            this.readiness,
            this.status,
            fieldCommand,
            hintOne,
            hintTwo,
            this.centerButton.container,
            this.cancelButton.container,
            this.endTurnButton.container
        ]);
    }

    update(state: CommandBarState): void {
        const army = state.army;
        const tile = state.armyTile;
        const ratio = army.movementAllowance <= 0
            ? 0
            : Phaser.Math.Clamp(
                army.remainingMovement / army.movementAllowance,
                0,
                1
            );
        const status = state.armyAnimating
            ? 'MOVING'
            : army.movementOrder
                ? 'ORDERED'
                : army.remainingMovement <= 0
                    ? 'EXHAUSTED'
                    : state.armySelected ? 'SELECTED' : 'HOLDING';

        this.subtitle.setText(
            tile
                ? `${tile.terrain.toUpperCase()}  ·  ` +
                    `${formatCoordinates(army.position.col, army.position.row)}`
                : formatCoordinates(army.position.col, army.position.row)
        );
        this.readiness.setText(
            `${army.remainingMovement.toFixed(1)} / ` +
            `${army.movementAllowance.toFixed(1)} MP`
        );
        this.status.setText(status);
        this.status.setColor(
            status === 'MOVING' || status === 'ORDERED'
                ? TEXT.verdigris
                : status === 'EXHAUSTED'
                    ? TEXT.danger
                    : status === 'SELECTED'
                        ? TEXT.accent
                        : TEXT.muted
        );
        this.drawPips(ratio);

        this.centerButton.setEnabled(true);
        this.cancelButton.setEnabled(
            army.movementOrder !== null || state.armyAnimating
        );
        this.endTurnButton.setEnabled(true);
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.root];
    }

    destroy(): void {
        this.root.destroy(true);
    }

    private drawPips(ratio: number): void {
        const graphics = this.pips;
        const x = 52;
        const y = 748;
        const pipWidth = 32;
        const height = 4;
        const gap = 3;

        graphics.clear();

        for (let index = 0; index < 4; index++) {
            const pipX = x + index * (pipWidth + gap);
            const fill = Phaser.Math.Clamp(ratio * 4 - index, 0, 1);

            graphics.fillStyle(COLORS.panelDeep, 0.95);
            graphics.fillRect(pipX, y, pipWidth, height);
            graphics.lineStyle(1, COLORS.lineSoft, 0.9);
            graphics.strokeRect(pipX, y, pipWidth, height);

            if (fill > 0) {
                graphics.fillStyle(COLORS.verdigris, 0.95);
                graphics.fillRect(pipX, y, Math.max(1, pipWidth * fill), height);
            }
        }
    }

    private drawChrome(): void {
        const graphics = this.chrome;
        const width = UI_LAYOUT.width;
        const top = UI_LAYOUT.bottomBarY;

        graphics.fillStyle(COLORS.panelDeep, 0.98);
        graphics.fillRect(0, top, width, UI_LAYOUT.bottomBarHeight);
        graphics.lineStyle(1, COLORS.line, 0.9);
        graphics.lineBetween(0, top + 0.5, width, top + 0.5);
        graphics.lineStyle(1, COLORS.parchment, 0.06);
        graphics.lineBetween(0, UI_LAYOUT.height - 0.5, width, UI_LAYOUT.height - 0.5);

        drawArmyGlyph(
            graphics,
            32,
            top + 32,
            10,
            COLORS.oxblood,
            COLORS.parchment
        );

        graphics.lineStyle(1, COLORS.lineSoft, 0.9);
        graphics.lineBetween(334, top + 12, 334, top + 52);
        graphics.lineBetween(620, top + 12, 620, top + 52);
    }
}
