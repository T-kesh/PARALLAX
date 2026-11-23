import * as Phaser from 'phaser';
import { COLORS, DEPTH } from '../ui/Theme.ts';

export interface OverlayTile {
    col: number;
    row: number;
    x: number;
    y: number;
}

export class MapOverlays {
    private readonly selectionGraphics: Phaser.GameObjects.Graphics;
    private readonly routePreviewGraphics: Phaser.GameObjects.Graphics;
    private readonly orderGraphics: Phaser.GameObjects.Graphics;
    private readonly hoverPathGraphics: Phaser.GameObjects.Graphics;
    private readonly hoverTileGraphics: Phaser.GameObjects.Graphics;

    constructor(scene: Phaser.Scene) {
        this.hoverTileGraphics = scene.add.graphics().setDepth(DEPTH.hoverTile);
        this.routePreviewGraphics = scene.add.graphics().setDepth(DEPTH.routePreview);
        this.hoverPathGraphics = scene.add.graphics().setDepth(DEPTH.hoverPath);
        this.orderGraphics = scene.add.graphics().setDepth(DEPTH.armyOrder);
        this.selectionGraphics = scene.add.graphics().setDepth(DEPTH.selection);
    }

    drawSelection(
        tile: OverlayTile,
        radius: number,
        subdued = false
    ): void {
        const points = this.hexPoints(tile.x, tile.y, radius);
        const inner = this.hexPoints(tile.x, tile.y, radius - 3);

        this.selectionGraphics.clear();
        this.selectionGraphics.fillStyle(COLORS.brass, subdued ? 0.025 : 0.055);
        this.fillPolygon(this.selectionGraphics, points);
        this.selectionGraphics.lineStyle(
            subdued ? 4 : 5,
            COLORS.ink,
            subdued ? 0.35 : 0.55
        );
        this.strokePolygon(this.selectionGraphics, points);
        this.selectionGraphics.lineStyle(
            subdued ? 1.8 : 2.8,
            COLORS.brass,
            subdued ? 0.6 : 0.95
        );
        this.strokePolygon(this.selectionGraphics, points);
        this.selectionGraphics.lineStyle(1.1, COLORS.parchment, 0.28);
        this.strokePolygon(this.selectionGraphics, inner);

        if (subdued) {
            return;
        }

        for (let index = 0; index < 6; index++) {
            const angle = index * Math.PI / 3;
            const start = radius + 1;
            const end = radius + 4;

            this.selectionGraphics.lineStyle(1.7, COLORS.brass, 0.85);
            this.selectionGraphics.lineBetween(
                tile.x + Math.cos(angle) * start,
                tile.y + Math.sin(angle) * start,
                tile.x + Math.cos(angle) * end,
                tile.y + Math.sin(angle) * end
            );
        }

        this.selectionGraphics.fillStyle(COLORS.brass, 0.9);
        this.selectionGraphics.fillTriangle(
            tile.x - 3.5,
            tile.y - radius - 7,
            tile.x + 3.5,
            tile.y - radius - 7,
            tile.x,
            tile.y - radius - 3
        );
    }

    clearSelection(): void {
        this.selectionGraphics.clear();
    }

    drawRoutePreview(route: readonly OverlayTile[], radius: number): void {
        this.routePreviewGraphics.clear();

        if (route.length < 2) {
            return;
        }

        this.drawDashedPath(
            this.routePreviewGraphics,
            route,
            COLORS.brass,
            3.2,
            6,
            4,
            0.9
        );
        this.drawPathDots(
            this.routePreviewGraphics,
            route,
            COLORS.brass,
            2.4
        );
        this.drawDestination(
            this.routePreviewGraphics,
            route[route.length - 1],
            COLORS.brass,
            radius
        );
    }

    clearRoutePreview(): void {
        this.routePreviewGraphics.clear();
    }

    drawOrder(
        route: readonly OverlayTile[],
        radius: number,
        highlightFirst: boolean
    ): void {
        this.orderGraphics.clear();

        if (route.length < 2) {
            return;
        }

        this.strokePath(
            this.orderGraphics,
            route,
            10,
            COLORS.ink,
            0.45
        );
        this.strokePath(
            this.orderGraphics,
            route,
            4.4,
            COLORS.verdigris,
            0.92
        );

        if (highlightFirst) {
            this.strokeSegment(
                this.orderGraphics,
                route[0],
                route[1],
                3,
                COLORS.parchment,
                0.8
            );
        }

        for (let index = 1; index < route.length; index++) {
            this.drawArrow(
                this.orderGraphics,
                route[index - 1],
                route[index],
                0.56,
                4.6,
                COLORS.verdigris,
                0.95
            );
        }

        this.drawPathDots(
            this.orderGraphics,
            route,
            COLORS.verdigris,
            2.8
        );
        this.drawDestination(
            this.orderGraphics,
            route[route.length - 1],
            COLORS.verdigris,
            radius
        );
    }

    clearOrder(): void {
        this.orderGraphics.clear();
    }

    /**
     * Hover preview: dashed brass for this turn's reach, terracotta for the
     * remainder, with a dark underlay so it reads over forest and mountain.
     * A small ring marks where the army will stop this turn.
     */
    drawHoverPath(
        route: readonly OverlayTile[],
        radius: number,
        affordableSteps: number
    ): void {
        this.hoverPathGraphics.clear();

        if (route.length < 2) {
            return;
        }

        const totalSteps = route.length - 1;
        const reachableSteps = Phaser.Math.Clamp(
            Math.floor(affordableSteps),
            0,
            totalSteps
        );
        const previewColor = COLORS.brassBright;
        const blockedColor = COLORS.terracotta;

        this.strokePath(
            this.hoverPathGraphics,
            route,
            7,
            COLORS.ink,
            0.34
        );

        for (let index = 1; index < route.length; index++) {
            this.drawDashedSegment(
                this.hoverPathGraphics,
                route[index - 1],
                route[index],
                index <= reachableSteps ? previewColor : blockedColor,
                3.2,
                7,
                4.5,
                0.96
            );
        }

        for (let index = 0; index < route.length; index++) {
            const color = index <= reachableSteps ? previewColor : blockedColor;

            this.hoverPathGraphics.fillStyle(COLORS.ink, 0.92);
            this.hoverPathGraphics.fillCircle(
                route[index].x,
                route[index].y,
                3.4
            );
            this.hoverPathGraphics.fillStyle(color, 0.98);
            this.hoverPathGraphics.fillCircle(
                route[index].x,
                route[index].y,
                2.2
            );
        }

        if (reachableSteps > 0 && reachableSteps < totalSteps) {
            const stop = route[reachableSteps];

            this.hoverPathGraphics.lineStyle(1.4, COLORS.parchment, 0.85);
            this.hoverPathGraphics.strokeCircle(stop.x, stop.y, radius * 0.2);
            this.hoverPathGraphics.fillStyle(previewColor, 0.95);
            this.hoverPathGraphics.fillCircle(stop.x, stop.y, 2);
        }

        this.drawDestination(
            this.hoverPathGraphics,
            route[route.length - 1],
            reachableSteps === totalSteps ? previewColor : blockedColor,
            radius
        );
    }

    clearHoverPath(): void {
        this.hoverPathGraphics.clear();
    }

    drawHoverTile(tile: OverlayTile, radius: number): void {
        const points = this.hexPoints(tile.x, tile.y, radius - 1);

        this.hoverTileGraphics.clear();
        this.hoverTileGraphics.fillStyle(COLORS.parchment, 0.05);
        this.fillPolygon(this.hoverTileGraphics, points);
        this.hoverTileGraphics.lineStyle(1.6, COLORS.parchment, 0.32);
        this.strokePolygon(this.hoverTileGraphics, points);
    }

    clearHoverTile(): void {
        this.hoverTileGraphics.clear();
    }

    destroy(): void {
        this.selectionGraphics.destroy();
        this.routePreviewGraphics.destroy();
        this.orderGraphics.destroy();
        this.hoverPathGraphics.destroy();
        this.hoverTileGraphics.destroy();
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [
            this.selectionGraphics,
            this.routePreviewGraphics,
            this.orderGraphics,
            this.hoverPathGraphics,
            this.hoverTileGraphics
        ];
    }

    private drawDashedPath(
        graphics: Phaser.GameObjects.Graphics,
        route: readonly OverlayTile[],
        color: number,
        width: number,
        dash: number,
        gap: number,
        alpha: number
    ): void {
        for (let index = 1; index < route.length; index++) {
            this.drawDashedSegment(
                graphics,
                route[index - 1],
                route[index],
                color,
                width,
                dash,
                gap,
                alpha
            );
        }
    }

    private drawDashedSegment(
        graphics: Phaser.GameObjects.Graphics,
        start: OverlayTile,
        end: OverlayTile,
        color: number,
        width: number,
        dash: number,
        gap: number,
        alpha: number
    ): void {
        const deltaX = end.x - start.x;
        const deltaY = end.y - start.y;
        const length = Math.hypot(deltaX, deltaY);

        if (length <= 0) {
            return;
        }

        const unitX = deltaX / length;
        const unitY = deltaY / length;
        let distance = 0;

        graphics.lineStyle(width, color, alpha);

        while (distance < length) {
            const dashEnd = Math.min(distance + dash, length);

            graphics.beginPath();
            graphics.moveTo(
                start.x + unitX * distance,
                start.y + unitY * distance
            );
            graphics.lineTo(
                start.x + unitX * dashEnd,
                start.y + unitY * dashEnd
            );
            graphics.strokePath();
            distance += dash + gap;
        }
    }

    private strokePath(
        graphics: Phaser.GameObjects.Graphics,
        route: readonly OverlayTile[],
        width: number,
        color: number,
        alpha: number
    ): void {
        graphics.lineStyle(width, color, alpha);
        graphics.beginPath();
        graphics.moveTo(route[0].x, route[0].y);

        for (let index = 1; index < route.length; index++) {
            graphics.lineTo(route[index].x, route[index].y);
        }

        graphics.strokePath();
    }

    private strokeSegment(
        graphics: Phaser.GameObjects.Graphics,
        start: OverlayTile,
        end: OverlayTile,
        width: number,
        color: number,
        alpha: number
    ): void {
        graphics.lineStyle(width, color, alpha);
        graphics.beginPath();
        graphics.moveTo(start.x, start.y);
        graphics.lineTo(end.x, end.y);
        graphics.strokePath();
    }

    private drawArrow(
        graphics: Phaser.GameObjects.Graphics,
        start: OverlayTile,
        end: OverlayTile,
        fraction: number,
        size: number,
        color: number,
        alpha: number
    ): void {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const tipX = start.x + (end.x - start.x) * fraction;
        const tipY = start.y + (end.y - start.y) * fraction;
        const spread = 0.52;

        graphics.lineStyle(2.2, color, alpha);
        graphics.beginPath();
        graphics.moveTo(
            tipX - Math.cos(angle - spread) * size,
            tipY - Math.sin(angle - spread) * size
        );
        graphics.lineTo(tipX, tipY);
        graphics.lineTo(
            tipX - Math.cos(angle + spread) * size,
            tipY - Math.sin(angle + spread) * size
        );
        graphics.strokePath();
    }

    private drawPathDots(
        graphics: Phaser.GameObjects.Graphics,
        route: readonly OverlayTile[],
        color: number,
        radius: number
    ): void {
        for (const tile of route) {
            graphics.fillStyle(COLORS.ink, 0.9);
            graphics.fillCircle(tile.x, tile.y, radius + 1);
            graphics.fillStyle(color, 0.95);
            graphics.fillCircle(tile.x, tile.y, radius);
        }
    }

    private drawDestination(
        graphics: Phaser.GameObjects.Graphics,
        tile: OverlayTile,
        color: number,
        radius: number
    ): void {
        graphics.lineStyle(2, color, 0.9);
        graphics.strokeCircle(tile.x, tile.y, radius * 0.34);
        graphics.fillStyle(color, 0.85);
        graphics.fillTriangle(
            tile.x - 3,
            tile.y - radius * 0.45,
            tile.x + 3,
            tile.y - radius * 0.45,
            tile.x,
            tile.y - radius * 0.25
        );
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

    private fillPolygon(
        graphics: Phaser.GameObjects.Graphics,
        points: number[]
    ): void {
        if (points.length < 6) {
            return;
        }

        graphics.beginPath();
        graphics.moveTo(points[0], points[1]);

        for (let index = 2; index < points.length; index += 2) {
            graphics.lineTo(points[index], points[index + 1]);
        }

        graphics.closePath();
        graphics.fillPath();
    }

    private strokePolygon(
        graphics: Phaser.GameObjects.Graphics,
        points: number[]
    ): void {
        if (points.length < 6) {
            return;
        }

        graphics.beginPath();
        graphics.moveTo(points[0], points[1]);

        for (let index = 2; index < points.length; index += 2) {
            graphics.lineTo(points[index], points[index + 1]);
        }

        graphics.closePath();
        graphics.strokePath();
    }
}
