import * as Phaser from 'phaser';
import { COLORS, DEPTH, TEXT, UI_LAYOUT } from './Theme.ts';
import { createUiText } from './UiText.ts';

/** Single shared pointer tooltip, kept out of the dossier panel. */
export class Tooltip {
    private readonly container: Phaser.GameObjects.Container;
    private readonly background: Phaser.GameObjects.Graphics;
    private readonly title: Phaser.GameObjects.Text;
    private readonly detail: Phaser.GameObjects.Text;
    private key = '';

    constructor(scene: Phaser.Scene) {
        this.container = scene.add
            .container(0, 0)
            .setScrollFactor(0)
            .setDepth(DEPTH.tooltip)
            .setVisible(false);
        this.background = scene.add.graphics();
        this.title = createUiText(scene, 13, 9, '', {
            size: 10,
            font: 'display',
            color: TEXT.primary,
            letterSpacing: 0.7,
            wordWrapWidth: 238
        });
        this.detail = createUiText(scene, 13, 25, '', {
            size: 9,
            font: 'body',
            color: TEXT.secondary,
            lineSpacing: 3,
            wordWrapWidth: 238
        });
        this.container.add([this.background, this.title, this.detail]);
    }

    show(title: string, detail: string, x: number, y: number): void {
        const key = `${title}|${detail}`;

        if (key !== this.key) {
            this.key = key;
            this.title.setText(title);
            this.detail.setText(detail);
            this.title.setY(9);
            this.detail.setY(9 + this.title.height + 3);
            this.draw();
        }

        const width = this.width();
        const height = this.height();
        const screenX = Phaser.Math.Clamp(
            x + 18,
            12,
            UI_LAYOUT.width - width - 12
        );
        const screenY = Phaser.Math.Clamp(
            y + 20,
            UI_LAYOUT.topBarHeight + 8,
            UI_LAYOUT.height - height - 12
        );

        this.container
            .setPosition(screenX, screenY)
            .setVisible(true)
            .setAlpha(1);
    }

    hide(): void {
        this.container.setVisible(false);
        this.key = '';
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.container];
    }

    destroy(): void {
        this.container.destroy(true);
    }

    private width(): number {
        return Math.max(
            132,
            Math.min(
                280,
                Math.max(this.title.width, this.detail.width) + 26
            )
        );
    }

    private height(): number {
        return 9 + this.title.height + 3 + this.detail.height + 9;
    }

    private draw(): void {
        const width = this.width();
        const height = this.height();

        this.background.clear();
        this.background.fillStyle(COLORS.shadow, 0.35);
        this.background.fillRoundedRect(3, 4, width, height, 4);
        this.background.fillStyle(COLORS.panelDeep, 0.97);
        this.background.fillRoundedRect(0, 0, width, height, 4);
        this.background.lineStyle(1, COLORS.line, 0.95);
        this.background.strokeRoundedRect(0, 0, width, height, 4);
        this.background.fillStyle(COLORS.brass, 0.8);
        this.background.fillRect(0, 4, 2, height - 8);
    }
}
