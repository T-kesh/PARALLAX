import * as Phaser from 'phaser';
import {
    COLORS,
    DEPTH,
    MAP_CONTROLS_LAYOUT,
    TEXT
} from './Theme.ts';

export interface MapControlCallbacks {
    onZoomIn: () => void;
    onZoomOut: () => void;
    onResetView: () => void;
}

type ControlIcon = 'zoom-in' | 'zoom-out' | 'reset';

interface ControlButton {
    icon: ControlIcon;
    zone: Phaser.GameObjects.Zone;
    hovered: boolean;
    pressed: boolean;
}

/** Compact vertical navigation rail pinned to the map's top-right corner. */
export class MapControls {
    private readonly root: Phaser.GameObjects.Container;
    private readonly chrome: Phaser.GameObjects.Graphics;
    private readonly buttons: ControlButton[] = [];

    constructor(scene: Phaser.Scene, callbacks: MapControlCallbacks) {
        const { x, y, size, gap } = MAP_CONTROLS_LAYOUT;

        this.root = scene.add
            .container(x, y)
            .setScrollFactor(0)
            .setDepth(DEPTH.hud);
        this.chrome = scene.add.graphics();
        this.root.add(this.chrome);

        this.addButton(scene, 0, size, gap, 'zoom-in', callbacks.onZoomIn);
        this.addButton(scene, 1, size, gap, 'zoom-out', callbacks.onZoomOut);
        this.addButton(scene, 2, size, gap, 'reset', callbacks.onResetView);

        this.draw();
    }

    /** Blocks map panning, picking and wheel zoom beneath the whole rail. */
    contains(x: number, y: number): boolean {
        const { x: left, y: top, width, height } = MAP_CONTROLS_LAYOUT;

        return x >= left && x <= left + width &&
            y >= top && y <= top + height;
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.root];
    }

    destroy(): void {
        this.root.destroy(true);
    }

    private addButton(
        scene: Phaser.Scene,
        index: number,
        size: number,
        gap: number,
        icon: ControlIcon,
        onClick: () => void
    ): void {
        const offsetY = index * (size + gap);
        const zone = scene.add.zone(size / 2, offsetY + size / 2, size, size);
        zone.setInteractive({ useHandCursor: true });
        this.root.add(zone);

        const button: ControlButton = {
            icon,
            zone,
            hovered: false,
            pressed: false
        };
        this.buttons.push(button);

        zone.on('pointerover', () => {
            button.hovered = true;
            this.draw();
        });
        zone.on('pointerout', () => {
            button.hovered = false;
            button.pressed = false;
            this.draw();
        });
        zone.on('pointerdown', () => {
            button.pressed = true;
            this.draw();
        });
        zone.on('pointerup', () => {
            if (!button.pressed) {
                return;
            }

            button.pressed = false;
            this.draw();
            onClick();
        });
        zone.on('pointerupoutside', () => {
            button.pressed = false;
            this.draw();
        });
    }

    private draw(): void {
        const { size, gap, height, width } = MAP_CONTROLS_LAYOUT;
        const graphics = this.chrome;

        graphics.clear();
        graphics.fillStyle(COLORS.panelDeep, 0.78);
        graphics.fillRoundedRect(0, 0, width, height, 4);
        graphics.lineStyle(1, COLORS.line, 0.9);
        graphics.strokeRoundedRect(0, 0, width, height, 4);
        graphics.fillStyle(COLORS.parchment, 0.06);
        graphics.fillRect(4, 1, width - 8, 1);

        this.buttons.forEach((button, index) => {
            const y = index * (size + gap);
            const active = button.hovered || button.pressed;

            graphics.fillStyle(
                button.pressed
                    ? COLORS.verdigrisDim
                    : active ? COLORS.panelRaised : COLORS.panel,
                button.pressed ? 0.5 : active ? 0.9 : 0.7
            );
            graphics.fillRoundedRect(1, y + 1, size - 2, size - 2, 3);
            graphics.lineStyle(1, active ? COLORS.lineBright : COLORS.lineSoft, 0.9);
            graphics.strokeRoundedRect(1, y + 1, size - 2, size - 2, 3);

            this.drawIcon(
                graphics,
                button.icon,
                size / 2,
                y + size / 2,
                button.pressed || active ? TEXT.primary : TEXT.secondary
            );
        });
    }

    private drawIcon(
        graphics: Phaser.GameObjects.Graphics,
        icon: ControlIcon,
        x: number,
        y: number,
        color: string
    ): void {
        const colorValue = Number.parseInt(color.slice(1), 16);
        const arm = 4.5;

        graphics.lineStyle(1.4, colorValue, 0.95);

        if (icon === 'zoom-in' || icon === 'zoom-out') {
            graphics.lineBetween(x - arm, y, x + arm, y);
        }

        if (icon === 'zoom-in') {
            graphics.lineBetween(x, y - arm, x, y + arm);
        }

        if (icon === 'reset') {
            graphics.lineStyle(1.2, colorValue, 0.95);
            graphics.strokeCircle(x, y, 4.2);

            for (let index = 0; index < 4; index++) {
                const angle = index * Math.PI / 2;
                const inner = 7;
                const outer = 9;

                graphics.lineBetween(
                    x + Math.cos(angle) * inner,
                    y + Math.sin(angle) * inner,
                    x + Math.cos(angle) * outer,
                    y + Math.sin(angle) * outer
                );
            }

            graphics.fillStyle(colorValue, 0.95);
            graphics.fillCircle(x, y, 1.2);
        }
    }
}
