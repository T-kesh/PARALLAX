import * as Phaser from 'phaser';
import type { Terrain } from '../../world/WorldGenerator.ts';
import { COLORS } from './Theme.ts';

export function drawCompass(
    graphics: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    radius: number,
    color: number
): void {
    graphics.lineStyle(1, color, 0.55);
    graphics.strokeCircle(x, y, radius * 0.62);

    graphics.fillStyle(color, 0.9);
    graphics.beginPath();
    graphics.moveTo(x, y - radius);
    graphics.lineTo(x + radius * 0.2, y - radius * 0.2);
    graphics.lineTo(x + radius, y);
    graphics.lineTo(x + radius * 0.2, y + radius * 0.2);
    graphics.lineTo(x, y + radius);
    graphics.lineTo(x - radius * 0.2, y + radius * 0.2);
    graphics.lineTo(x - radius, y);
    graphics.lineTo(x - radius * 0.2, y - radius * 0.2);
    graphics.closePath();
    graphics.fillPath();

    graphics.fillStyle(COLORS.ink, 1);
    graphics.fillCircle(x, y, radius * 0.16);
}

export function drawTerrainGlyph(
    graphics: Phaser.GameObjects.Graphics,
    terrain: Terrain,
    x: number,
    y: number,
    size: number,
    color: number
): void {
    graphics.lineStyle(1.2, color, 0.95);
    graphics.fillStyle(color, 0.9);

    switch (terrain) {
        case 'Grassland':
            graphics.beginPath();
            graphics.moveTo(x, y + size * 0.7);
            graphics.lineTo(x - size * 0.4, y - size * 0.5);
            graphics.moveTo(x, y + size * 0.7);
            graphics.lineTo(x + size * 0.1, y - size * 0.7);
            graphics.moveTo(x, y + size * 0.7);
            graphics.lineTo(x + size * 0.55, y - size * 0.35);
            graphics.strokePath();
            break;

        case 'Forest':
            graphics.fillTriangle(
                x,
                y - size * 0.8,
                x - size * 0.65,
                y + size * 0.25,
                x + size * 0.65,
                y + size * 0.25
            );
            graphics.fillTriangle(
                x,
                y - size * 0.25,
                x - size * 0.8,
                y + size * 0.8,
                x + size * 0.8,
                y + size * 0.8
            );
            break;

        case 'Mountain':
            graphics.fillTriangle(
                x,
                y - size * 0.85,
                x - size * 0.9,
                y + size * 0.75,
                x + size * 0.9,
                y + size * 0.75
            );
            graphics.fillStyle(COLORS.parchment, 0.65);
            graphics.fillTriangle(
                x,
                y - size * 0.85,
                x - size * 0.32,
                y - size * 0.22,
                x + size * 0.32,
                y - size * 0.22
            );
            break;

        case 'Water':
            graphics.beginPath();
            graphics.moveTo(x - size * 0.8, y - size * 0.2);
            graphics.lineTo(x - size * 0.3, y - size * 0.5);
            graphics.lineTo(x + size * 0.1, y - size * 0.2);
            graphics.lineTo(x + size * 0.5, y - size * 0.5);
            graphics.lineTo(x + size * 0.8, y - size * 0.2);
            graphics.moveTo(x - size * 0.8, y + size * 0.45);
            graphics.lineTo(x - size * 0.3, y + size * 0.15);
            graphics.lineTo(x + size * 0.1, y + size * 0.45);
            graphics.lineTo(x + size * 0.5, y + size * 0.15);
            graphics.lineTo(x + size * 0.8, y + size * 0.45);
            graphics.strokePath();
            break;
    }
}

export function drawSettlementGlyph(
    graphics: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    color: number
): void {
    graphics.fillStyle(color, 0.95);
    graphics.fillRect(x - size * 0.8, y + size * 0.05, size * 0.62, size * 0.55);
    graphics.fillRect(x + size * 0.18, y + size * 0.18, size * 0.58, size * 0.42);

    graphics.fillStyle(COLORS.ink, 0.7);
    graphics.fillTriangle(
        x - size * 0.95,
        y + size * 0.05,
        x - size * 0.49,
        y + size * 0.05,
        x - size * 0.72,
        y - size * 0.55
    );
    graphics.fillTriangle(
        x + size * 0.03,
        y + size * 0.18,
        x + size * 0.47,
        y + size * 0.18,
        x + size * 0.25,
        y - size * 0.32
    );

    graphics.lineStyle(1, color, 0.8);
    graphics.lineBetween(
        x - size * 0.49,
        y + size * 0.6,
        x + size * 0.76,
        y + size * 0.6
    );
}

export function drawArmyGlyph(
    graphics: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    color: number,
    accent: number
): void {
    graphics.lineStyle(1.4, accent, 0.9);
    graphics.lineBetween(x - size * 0.55, y + size * 0.8, x - size * 0.55, y - size * 0.8);

    graphics.fillStyle(color, 1);
    graphics.beginPath();
    graphics.moveTo(x - size * 0.5, y - size * 0.78);
    graphics.lineTo(x + size * 0.8, y - size * 0.55);
    graphics.lineTo(x + size * 0.55, y - size * 0.25);
    graphics.lineTo(x + size * 0.8, y + size * 0.02);
    graphics.lineTo(x - size * 0.5, y + size * 0.18);
    graphics.closePath();
    graphics.fillPath();

    graphics.fillStyle(accent, 0.95);
    graphics.fillCircle(x - size * 0.55, y - size * 0.82, size * 0.14);
    graphics.fillStyle(color, 0.8);
    graphics.fillRect(x - size * 0.85, y + size * 0.72, size * 0.6, size * 0.14);
}

export function drawDiamond(
    graphics: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    color: number,
    alpha = 1
): void {
    graphics.fillStyle(color, alpha);
    graphics.beginPath();
    graphics.moveTo(x, y - size);
    graphics.lineTo(x + size, y);
    graphics.lineTo(x, y + size);
    graphics.lineTo(x - size, y);
    graphics.closePath();
    graphics.fillPath();
}

export function drawSuppliesGlyph(
    graphics: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    color: number
): void {
    const half = size * 0.72;

    graphics.fillStyle(color, 0.2);
    graphics.fillRect(x - half, y - half * 0.78, half * 2, half * 1.56);
    graphics.lineStyle(1.1, color, 0.92);
    graphics.strokeRect(x - half, y - half * 0.78, half * 2, half * 1.56);
    graphics.lineBetween(x - half, y - half * 0.15, x + half, y - half * 0.15);
    graphics.lineBetween(x, y - half * 0.78, x, y + half * 0.78);
}
