import * as Phaser from 'phaser';
import { COLORS, DEPTH, TEXT, UI_LAYOUT } from './Theme.ts';
import { createUiText } from './UiText.ts';

export type NoticeTone = 'info' | 'warning' | 'success';

/** Transient campaign notices (turn changes, rejected orders). */
export class Notice {
    private readonly container: Phaser.GameObjects.Container;
    private readonly background: Phaser.GameObjects.Graphics;
    private readonly text: Phaser.GameObjects.Text;
    private tween?: Phaser.Tweens.Tween;

    constructor(private readonly scene: Phaser.Scene) {
        this.container = scene.add
            .container(0, 0)
            .setScrollFactor(0)
            .setDepth(DEPTH.notice)
            .setVisible(false);
        this.background = scene.add.graphics();
        this.text = createUiText(scene, 14, 10, '', {
            size: 10,
            font: 'body',
            color: TEXT.primary,
            letterSpacing: 0.3,
            wordWrapWidth: 400
        });
        this.container.add([this.background, this.text]);
    }

    show(message: string, tone: NoticeTone = 'info'): void {
        this.tween?.stop();
        this.text.setText(message);

        const accent = tone === 'warning'
            ? COLORS.terracotta
            : tone === 'success' ? COLORS.brass : COLORS.verdigris;
        const width = Math.max(148, Math.min(440, this.text.width + 30));
        const height = this.text.height + 20;

        this.background.clear();
        this.background.fillStyle(COLORS.shadow, 0.3);
        this.background.fillRoundedRect(3, 4, width, height, 4);
        this.background.fillStyle(COLORS.panelDeep, 0.97);
        this.background.fillRoundedRect(0, 0, width, height, 4);
        this.background.lineStyle(1, COLORS.line, 0.9);
        this.background.strokeRoundedRect(0, 0, width, height, 4);
        this.background.fillStyle(accent, 0.95);
        this.background.fillRect(0, 3, 2, height - 6);

        this.container
            .setPosition(
                (UI_LAYOUT.width - width) / 2,
                UI_LAYOUT.topBarHeight + 12
            )
            .setVisible(true)
            .setAlpha(1);

        this.tween = this.scene.tweens.add({
            targets: this.container,
            alpha: 0,
            delay: 2200,
            duration: 450,
            onComplete: () => this.container.setVisible(false)
        });
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.container];
    }

    destroy(): void {
        this.tween?.stop();
        this.container.destroy(true);
    }
}
