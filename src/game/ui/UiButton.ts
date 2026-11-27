import * as Phaser from 'phaser';
import { COLORS, FONTS, TEXT } from './Theme.ts';
import { createUiText } from './UiText.ts';

export type UiButtonTone = 'default' | 'accent' | 'danger';

export class UiButton {
    readonly container: Phaser.GameObjects.Container;

    private readonly background: Phaser.GameObjects.Graphics;
    private readonly label: Phaser.GameObjects.Text;
    private readonly zone: Phaser.GameObjects.Zone;
    private readonly width: number;
    private readonly height: number;
    private readonly onClick: () => void;
    private tone: UiButtonTone;
    private enabled = true;
    private hovered = false;
    private pressed = false;

    constructor(
        scene: Phaser.Scene,
        x: number,
        y: number,
        width: number,
        height: number,
        label: string,
        onClick: () => void,
        tone: UiButtonTone = 'default'
    ) {
        this.width = width;
        this.height = height;
        this.onClick = onClick;
        this.tone = tone;
        this.container = scene.add.container(x, y).setScrollFactor(0);
        this.background = scene.add.graphics();
        this.label = createUiText(
            scene,
            width / 2,
            height / 2,
            label.toUpperCase(),
            {
                size: 9,
                font: 'body',
                color: TEXT.primary,
                letterSpacing: 1.4,
                originX: 0.5,
                originY: 0.5
            }
        );
        this.zone = scene.add.zone(width / 2, height / 2, width, height);
        this.zone.setInteractive({ useHandCursor: true });

        this.container.add([this.background, this.label, this.zone]);

        this.zone.on('pointerover', () => {
            if (!this.enabled) {
                return;
            }

            this.hovered = true;
            this.draw();
        });

        this.zone.on('pointerout', () => {
            this.hovered = false;
            this.pressed = false;
            this.draw();
        });

        this.zone.on('pointerdown', () => {
            if (!this.enabled) {
                return;
            }

            this.pressed = true;
            this.draw();
        });

        this.zone.on('pointerup', () => {
            if (!this.enabled || !this.pressed) {
                return;
            }

            this.pressed = false;
            this.draw();
            this.onClick();
        });

        this.zone.on('pointerupoutside', () => {
            this.pressed = false;
            this.draw();
        });

        this.draw();
    }

    setEnabled(enabled: boolean): void {
        if (this.enabled === enabled) {
            return;
        }

        this.enabled = enabled;
        this.hovered = false;
        this.pressed = false;

        if (enabled) {
            this.zone.setInteractive({ useHandCursor: true });
        } else {
            this.zone.disableInteractive();
        }

        this.draw();
    }

    setVisible(visible: boolean): void {
        this.container.setVisible(visible);
    }

    setLabel(label: string): void {
        this.label.setText(label.toUpperCase());
    }

    setTone(tone: UiButtonTone): void {
        if (this.tone === tone) {
            return;
        }

        this.tone = tone;
        this.draw();
    }

    destroy(): void {
        this.container.destroy(true);
    }

    private draw(): void {
        const background = this.background;
        const labelColor = this.tone === 'accent'
            ? TEXT.accent
            : this.tone === 'danger'
                ? TEXT.danger
                : TEXT.primary;
        const borderColor = this.tone === 'accent'
            ? COLORS.brassDim
            : this.tone === 'danger'
                ? COLORS.terracotta
                : COLORS.line;

        background.clear();

        if (!this.enabled) {
            background.fillStyle(COLORS.panelDeep, 0.45);
            background.fillRoundedRect(0, 0, this.width, this.height, 4);
            background.lineStyle(1, COLORS.lineSoft, 0.65);
            background.strokeRoundedRect(0, 0, this.width, this.height, 4);
            this.label.setColor(TEXT.muted);
            this.label.setAlpha(0.55);
            return;
        }

        if (this.pressed) {
            background.fillStyle(COLORS.verdigrisDim, 0.28);
            background.fillRoundedRect(0, 0, this.width, this.height, 4);
            background.lineStyle(1, COLORS.verdigris, 0.9);
            background.strokeRoundedRect(0, 0, this.width, this.height, 4);
        } else if (this.hovered) {
            background.fillStyle(COLORS.panelRaised, 0.98);
            background.fillRoundedRect(0, 0, this.width, this.height, 4);
            background.lineStyle(1, borderColor === COLORS.line
                ? COLORS.lineBright
                : borderColor, 1);
            background.strokeRoundedRect(0, 0, this.width, this.height, 4);
        } else {
            background.fillStyle(COLORS.panelDeep, 0.82);
            background.fillRoundedRect(0, 0, this.width, this.height, 4);
            background.lineStyle(1, borderColor, 0.9);
            background.strokeRoundedRect(0, 0, this.width, this.height, 4);
        }

        background.lineStyle(1, COLORS.parchment, this.hovered ? 0.14 : 0.07);
        background.lineBetween(6, 1, this.width - 6, 1);

        this.label.setColor(labelColor);
        this.label.setAlpha(1);
        this.label.setFontFamily(FONTS.body);
    }
}
