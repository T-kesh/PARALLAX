import * as Phaser from 'phaser';
import type { Army } from '../../world/ArmyMovement.ts';
import type { ArmyUnitCount } from '../../world/ArmyComposition.ts';
import { COLORS, DEPTH } from '../ui/Theme.ts';

export class ArmyMarkerView {
    readonly container: Phaser.GameObjects.Container;

    private readonly base: Phaser.GameObjects.Graphics;
    private readonly selection: Phaser.GameObjects.Graphics;
    private readonly flag: Phaser.GameObjects.Graphics;
    private readonly formation: Phaser.GameObjects.Graphics;
    private readonly flagTween: Phaser.Tweens.Tween;
    private readonly selectionTween: Phaser.Tweens.Tween;
    private readonly strideTween: Phaser.Tweens.Tween;
    private lastState = '';

    constructor(
        scene: Phaser.Scene, army: Army, x: number, y: number,
        private readonly isRival = false
    ) {
        this.container = scene.add.container(x, y).setDepth(DEPTH.army);
        this.selection = scene.add.graphics();
        this.base = scene.add.graphics();
        this.formation = scene.add.graphics();
        this.flag = scene.add.graphics().setPosition(2, -37);
        this.container.add([this.selection, this.base, this.formation, this.flag]);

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
        this.strideTween = scene.tweens.add({ targets: this.formation, y: { from: 0, to: -2.2 },
            duration: 95, yoyo: true, repeat: -1, paused: true, ease: 'Sine.easeInOut' });

        this.update(army, false, false);
    }

    update(army: Army, selected: boolean, animating: boolean, units: readonly ArmyUnitCount[] = []): void {
        const key = [selected, animating, army.remainingMovement, army.movementAllowance,
            ...units.map(unit => `${unit.unitType}:${unit.quantity}`)].join('|');
        if (key === this.lastState) return;
        this.lastState = key;
        this.drawSelection(selected);
        this.drawBase(army, selected, animating);
        this.drawFormation(units);
        this.drawFlag(selected);
        if (animating) this.strideTween.resume();
        else {
            this.strideTween.pause();
            this.formation.y = 0;
        }
    }

    setPosition(x: number, y: number): void {
        this.container.setPosition(x, y);
    }

    destroy(): void {
        this.flagTween.stop();
        this.selectionTween.stop();
        this.strideTween.stop();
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

        this.base.fillStyle(COLORS.ink, 0.49);
        this.base.fillEllipse(4, 7, 37, 16);
        this.base.lineStyle(2.8, COLORS.ink, 0.86);
        this.base.lineBetween(2, 7, 2, -38);
        this.base.lineStyle(1.3, COLORS.parchment, 0.78);
        this.base.lineBetween(1, 6, 1, -38);
        this.base.fillStyle(selected ? COLORS.brass : COLORS.parchment);
        this.base.fillCircle(2, -38, 2);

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

    private drawFormation(units: readonly ArmyUnitCount[]): void {
        const g = this.formation;
        g.clear();
        // Each silhouette represents a unit type. The dossier retains exact counts.
        const color = this.isRival ? COLORS.ochre : COLORS.oxbloodBright;
        for (const [i, unit] of units.entries()) {
            const x = (i - (units.length - 1) / 2) * 13;
            const y = i % 2 ? 5 : 1;
            const mounted = unit.unitType === 'cavalry';
            const head = y - (mounted ? 18 : 13);
            g.fillStyle(COLORS.ink, 0.68);
            g.fillEllipse(x + 3, y + 3, mounted ? 17 : 11, 5);
            if (mounted) {
                g.fillStyle(0x604339);
                g.fillEllipse(x, y - 5, 16, 8);
                g.fillRoundedRect(x + 4, y - 13, 6, 9, 2);
                g.lineStyle(2, 0x49342c);
                g.lineBetween(x - 5, y - 5, x - 6, y + 2);
                g.lineBetween(x + 5, y - 5, x + 6, y + 1);
            } else {
                g.fillStyle(0x3b322a);
                g.fillRect(x - 3.6, y - 5, 2.5, 6);
                g.fillRect(x + 1.2, y - 5, 2.5, 5);
            }
            g.fillStyle(COLORS.ink);
            g.fillRoundedRect(x - 5, head + 3, 10, 9, 3);
            g.fillStyle(color);
            g.fillRoundedRect(x - 4, head + 4, 8, 7, 2);
            g.fillStyle(0xd1bba2);
            g.fillCircle(x, head, 3.3);
            g.fillStyle(0x827f78);
            g.fillEllipse(x - 0.5, head - 1.3, 6.8, 4);
            if (unit.unitType === 'archer') {
                g.lineStyle(1, 0xe7c187);
                g.strokeEllipse(x + 5, head + 6, 5, 12);
                g.lineBetween(x + 3, head, x + 3, head + 12);
            } else {
                g.lineStyle(1.1, 0xd4bb91);
                g.lineBetween(x + 5, head - 10, x + 5, y);
                g.fillStyle(COLORS.parchment);
                g.fillTriangle(x + 5, head - 13, x + 7, head - 8, x + 3, head - 8);
            }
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
        this.flag.lineTo(19, 1.5);
        this.flag.lineTo(this.isRival ? 18 : 14, 6);
        this.flag.lineTo(19, 11.5);
        this.flag.lineTo(0, 11.5);
        this.flag.closePath();
        this.flag.fillPath();
        this.flag.lineStyle(0.8, COLORS.parchment, 0.8);
        this.flag.strokePath();

        this.flag.lineStyle(1.1, COLORS.parchment, 0.8);
        this.flag.beginPath();
        this.flag.moveTo(5, 8);
        this.flag.lineTo(9, 3);
        this.flag.lineTo(13, 8);
        if (this.isRival) {
            this.flag.moveTo(7, 7);
            this.flag.lineTo(11, 7);
        }
        this.flag.strokePath();

        this.flag.fillStyle(COLORS.parchment, 0.95);
        this.flag.fillCircle(0, 0, 1.4);
    }
}
