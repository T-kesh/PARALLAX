import * as Phaser from 'phaser';
import type { TileVisibilityState } from '../../world/Visibility.ts';
import { COLORS, DEPTH } from '../ui/Theme.ts';

export interface FogTile {
    readonly col: number;
    readonly row: number;
    readonly x: number;
    readonly y: number;
}

/**
 * One retained graphics layer redrawn only when observation changes. It sits
 * above every map-information layer and below the separate UI camera.
 */
export class FogOfWarRenderer {
    private readonly graphics: Phaser.GameObjects.Graphics;
    private readonly hexSize: number;

    constructor(scene: Phaser.Scene, hexSize: number) {
        this.hexSize = hexSize;
        this.graphics = scene.add.graphics().setDepth(DEPTH.fog);
    }

    render(
        tiles: readonly FogTile[],
        getState: (tile: FogTile) => TileVisibilityState
    ): void {
        this.graphics.clear();

        for (const tile of tiles) {
            const state = getState(tile);

            if (state === 'visible') {
                continue;
            }

            this.drawHex(tile, state);
        }
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.graphics];
    }

    destroy(): void {
        this.graphics.destroy();
    }

    private drawHex(tile: FogTile, state: 'unknown' | 'discovered'): void {
        const points = this.hexPoints(tile.x, tile.y, this.hexSize + 1.2);

        if (state === 'unknown') {
            this.graphics.fillStyle(COLORS.ink, 0.985);
            this.fillPolygon(points);
            this.graphics.lineStyle(1, COLORS.lineSoft, 0.22);
            this.strokePolygon(points);

            // Deterministic cartographic grain keeps unexplored space from
            // reading as a flat browser-black mask.
            const grain = (tile.col * 37 + tile.row * 53) % 7;
            if (grain < 3) {
                const offsetX = (grain - 1) * 5;
                const offsetY = ((tile.col + tile.row) % 3 - 1) * 4;
                this.graphics.fillStyle(COLORS.line, 0.16);
                this.graphics.fillCircle(
                    tile.x + offsetX,
                    tile.y + offsetY,
                    1.1
                );
            }
            return;
        }

        this.graphics.fillStyle(COLORS.panelDeep, 0.68);
        this.fillPolygon(points);
        this.graphics.lineStyle(0.8, COLORS.lineSoft, 0.16);
        this.strokePolygon(points);
    }

    private hexPoints(x: number, y: number, radius: number): number[] {
        const points: number[] = [];

        for (let index = 0; index < 6; index++) {
            const angle = index * Math.PI / 3;
            points.push(
                x + Math.cos(angle) * radius,
                y + Math.sin(angle) * radius
            );
        }

        return points;
    }

    private fillPolygon(points: number[]): void {
        this.graphics.beginPath();
        this.graphics.moveTo(points[0], points[1]);
        for (let index = 2; index < points.length; index += 2) {
            this.graphics.lineTo(points[index], points[index + 1]);
        }
        this.graphics.closePath();
        this.graphics.fillPath();
    }

    private strokePolygon(points: number[]): void {
        this.graphics.beginPath();
        this.graphics.moveTo(points[0], points[1]);
        for (let index = 2; index < points.length; index += 2) {
            this.graphics.lineTo(points[index], points[index + 1]);
        }
        this.graphics.closePath();
        this.graphics.strokePath();
    }
}
