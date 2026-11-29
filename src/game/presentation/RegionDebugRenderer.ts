import * as Phaser from 'phaser';
import type { HexGrid } from '../../world/HexGrid.ts';
import type { TileVisibilityState } from '../../world/Visibility.ts';
import { COLORS, DEPTH } from '../ui/Theme.ts';

export interface RegionDebugTile {
    readonly col: number;
    readonly row: number;
    readonly x: number;
    readonly y: number;
    readonly geographicRegionId: string | null;
}

/** Toggleable diagnostics that never draw information for unknown tiles. */
export class RegionDebugRenderer {
    private readonly graphics: Phaser.GameObjects.Graphics;
    private readonly radius: number;

    constructor(scene: Phaser.Scene, radius: number) {
        this.radius = radius;
        this.graphics = scene.add.graphics()
            .setDepth(DEPTH.regionDebug)
            .setVisible(false);
    }

    render(
        tiles: readonly RegionDebugTile[],
        grid: HexGrid<RegionDebugTile>,
        getVisibility: (tile: RegionDebugTile) => TileVisibilityState
    ): void {
        this.graphics.clear();

        for (const tile of tiles) {
            if (
                tile.geographicRegionId === null ||
                getVisibility(tile) === 'unknown'
            ) {
                continue;
            }

            this.graphics.fillStyle(regionColor(tile.geographicRegionId), 0.1);
            this.fillPolygon(this.hexPoints(tile));
        }

        this.graphics.lineStyle(3.2, COLORS.brassBright, 0.96);

        for (const tile of tiles) {
            if (
                tile.geographicRegionId === null ||
                getVisibility(tile) === 'unknown'
            ) {
                continue;
            }

            for (const entry of grid.getNeighborEntries(tile)) {
                const neighbor = entry.tile;

                if (
                    neighbor.geographicRegionId === null ||
                    getVisibility(neighbor) === 'unknown' ||
                    neighbor.geographicRegionId === tile.geographicRegionId ||
                    compareCoordinates(tile, neighbor) >= 0
                ) {
                    continue;
                }

                const firstVertex = (entry.direction + 4) % 6;
                const secondVertex = (entry.direction + 5) % 6;
                const firstAngle = firstVertex * Math.PI / 3;
                const secondAngle = secondVertex * Math.PI / 3;

                this.graphics.beginPath();
                this.graphics.moveTo(
                    tile.x + Math.cos(firstAngle) * this.radius,
                    tile.y + Math.sin(firstAngle) * this.radius
                );
                this.graphics.lineTo(
                    tile.x + Math.cos(secondAngle) * this.radius,
                    tile.y + Math.sin(secondAngle) * this.radius
                );
                this.graphics.strokePath();
            }
        }
    }

    private hexPoints(tile: RegionDebugTile): number[] {
        const points: number[] = [];

        for (let index = 0; index < 6; index++) {
            const angle = index * Math.PI / 3;
            points.push(
                tile.x + Math.cos(angle) * (this.radius - 1),
                tile.y + Math.sin(angle) * (this.radius - 1)
            );
        }

        return points;
    }

    private fillPolygon(points: readonly number[]): void {
        this.graphics.beginPath();
        this.graphics.moveTo(points[0], points[1]);

        for (let index = 2; index < points.length; index += 2) {
            this.graphics.lineTo(points[index], points[index + 1]);
        }

        this.graphics.closePath();
        this.graphics.fillPath();
    }

    toggle(): boolean {
        const visible = !this.graphics.visible;
        this.graphics.setVisible(visible);
        return visible;
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.graphics];
    }

    destroy(): void {
        this.graphics.destroy();
    }
}

const REGION_COLORS = [
    COLORS.brass,
    COLORS.verdigris,
    COLORS.terracotta,
    COLORS.ochre
] as const;

function regionColor(regionId: string): number {
    let hash = 0;

    for (let index = 0; index < regionId.length; index++) {
        hash = (hash * 31 + regionId.charCodeAt(index)) >>> 0;
    }

    return REGION_COLORS[hash % REGION_COLORS.length];
}

function compareCoordinates(
    first: RegionDebugTile,
    second: RegionDebugTile
): number {
    return first.col - second.col || first.row - second.row;
}
