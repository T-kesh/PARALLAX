import * as Phaser from 'phaser';
import type { Army } from '../../world/ArmyMovement.ts';
import { COLORS, DEPTH } from '../ui/Theme.ts';

export class ArmyMarkerView {
    readonly container: Phaser.GameObjects.Container;

    private readonly base: Phaser.GameObjects.Graphics;
    private readonly selection: Phaser.GameObjects.Graphics;
    private readonly flag: Phaser.GameObjects.Graphics;
    private readonly flagTween: Phaser.Tweens.Tween;
    private readonly selectionTween: Phaser.Tweens.Tween;

    constructor(
        scene: Phaser.Scene, army: Army, x: number, y: number,
        private readonly isRival = false
    ) {
        this.container = scene.add.container(x, y).setDepth(DEPTH.army);
        this.selection = scene.add.graphics();
        this.base = scene.add.graphics();
        this.flag = scene.add.graphics().setPosition(0, -24);
        this.container.add([this.selection, this.base, this.flag]);

        this.flagTween = scene.tweens.add({
            targets: this.flag,
            rotation: { from: -0.035, to: 0.035 },
            duration: 2200,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut'
        });
        this.selectionTween = scene.tweens.add({
            targets: this.selection,
            alpha: { from: 0.62, to: 1 },
            duration: 1400,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut'
        });

        this.update(army, false, false);
    }

    update(army: Army, selected: boolean, animating: boolean): void {
        this.drawSelection(selected);
        this.drawBase(army, selected, animating);
        this.drawFlag(selected);
    }

    setPosition(x: number, y: number): void {
        this.container.setPosition(x, y);
    }

    destroy(): void {
        this.flagTween.stop();
        this.selectionTween.stop();
        this.container.destroy(true);
    }

    private drawSelection(selected: boolean): void {
        this.selection.clear();

        if (!selected) {
            return;
        }

        this.selection.fillStyle(COLORS.brass, 0.06);
        this.selection.fillCircle(0, 0, 23);
        this.selection.lineStyle(3, COLORS.ink, 0.5);
        this.selection.strokeCircle(0, 0, 23);
        this.selection.lineStyle(1.5, COLORS.brass, 0.95);
        this.selection.strokeCircle(0, 0, 23);
        this.selection.lineStyle(0.8, COLORS.parchment, 0.35);
        this.selection.strokeCircle(0, 0, 26);

        for (let index = 0; index < 4; index++) {
            const angle = index * Math.PI / 2 + Math.PI / 4;
            const inner = 24;
            const outer = 28;

            this.selection.lineStyle(1.2, COLORS.brass, 0.8);
            this.selection.lineBetween(
                Math.cos(angle) * inner,
                Math.sin(angle) * inner,
                Math.cos(angle) * outer,
                Math.sin(angle) * outer
            );
        }
    }

    private drawBase(army: Army, selected: boolean, animating: boolean): void {
        this.base.clear();

        this.base.fillStyle(COLORS.ink, 0.32);
        this.base.fillCircle(0, 1, 13);
        this.base.fillStyle(COLORS.ink, 0.4);
        this.base.fillEllipse(0, 12, 25, 7);

        this.base.lineStyle(2.6, COLORS.ink, 0.9);
        this.base.lineBetween(0, 9, 0, -24);
        this.base.lineStyle(1.3, COLORS.parchment, 0.55);
        this.base.lineBetween(-0.4, 8, -0.4, -23);
        this.base.lineStyle(1.2, COLORS.brassDim, 0.9);
        this.base.lineBetween(-4, -21, 4, -21);

        this.base.fillStyle(COLORS.ink, 0.96);
        this.base.fillCircle(0, 3, 8);
        this.base.lineStyle(1.4, selected ? COLORS.brass : COLORS.parchment, 0.95);
        this.base.strokeCircle(0, 3, 8);
        this.base.lineStyle(1, COLORS.parchment, 0.7);
        this.base.strokeCircle(0, 3, 4.5);

        this.base.fillStyle(selected ? COLORS.brass : COLORS.verdigris, 0.95);
        this.base.beginPath();
        this.base.moveTo(0, -2.5);
        this.base.lineTo(2.6, 3);
        this.base.lineTo(0, 6);
        this.base.lineTo(-2.6, 3);
        this.base.closePath();
        this.base.fillPath();

        if (!this.isRival) this.drawMovementTrack(army);

        if (animating) {
            this.base.lineStyle(1, COLORS.verdigris, 0.55);
            this.base.beginPath();
            this.base.moveTo(-14, -4);
            this.base.lineTo(-19, -4);
            this.base.moveTo(-14, 1);
            this.base.lineTo(-20, 1);
            this.base.moveTo(-14, 6);
            this.base.lineTo(-19, 6);
            this.base.strokePath();
        }
    }

    private drawMovementTrack(army: Army): void {
        const trackWidth = 32;
        const trackHeight = 4;
        const left = -trackWidth / 2;
        const top = 14;
        const gap = 2;
        const pipWidth = (trackWidth - gap * 3) / 4;
        const ratio = army.movementAllowance <= 0
            ? 0
            : Phaser.Math.Clamp(
                army.remainingMovement / army.movementAllowance,
                0,
                1
            );

        this.base.fillStyle(COLORS.ink, 0.82);
        this.base.fillRoundedRect(left - 1, top - 1, trackWidth + 2, trackHeight + 2, 2);
        this.base.lineStyle(0.7, COLORS.lineBright, 0.55);
        this.base.strokeRoundedRect(
            left - 1,
            top - 1,
            trackWidth + 2,
            trackHeight + 2,
            2
        );

        for (let index = 0; index < 4; index++) {
            const pipLeft = left + index * (pipWidth + gap);
            const fill = Phaser.Math.Clamp(ratio * 4 - index, 0, 1);

            this.base.fillStyle(COLORS.lineSoft, 0.9);
            this.base.fillRect(pipLeft, top, pipWidth, trackHeight);

            if (fill > 0) {
                this.base.fillStyle(COLORS.verdigris, 0.95);
                this.base.fillRect(
                    pipLeft,
                    top,
                    pipWidth * fill,
                    trackHeight
                );
            }
        }
    }

    private drawFlag(selected: boolean): void {
        this.flag.clear();
        const flagColor = this.isRival ? COLORS.ochre :
            selected ? COLORS.oxbloodBright : COLORS.oxblood;
        this.flag.fillStyle(flagColor, 1);
        this.flag.beginPath();
        this.flag.moveTo(0, 0);
        this.flag.lineTo(12, 1.5);
        this.flag.lineTo(9, 5);
        this.flag.lineTo(12, 8.5);
        this.flag.lineTo(0, 8.5);
        this.flag.closePath();
        this.flag.fillPath();
        this.flag.lineStyle(0.8, COLORS.parchment, 0.8);
        this.flag.strokePath();

        this.flag.lineStyle(1.1, COLORS.parchment, 0.8);
        this.flag.beginPath();
        this.flag.moveTo(3, 2.5);
        this.flag.lineTo(7, 4.5);
        this.flag.lineTo(3, 6.5);
        this.flag.strokePath();

        this.flag.fillStyle(COLORS.parchment, 0.95);
        this.flag.fillCircle(0, 0, 1.4);
    }
}
