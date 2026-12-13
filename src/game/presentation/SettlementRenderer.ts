import * as Phaser from 'phaser';
import type { SettlementType, StrategicLocation } from '../../world/StrategicLocations.ts';
import type { WorldTile } from '../../world/WorldGenerator.ts';
import { SeededRandom } from '../../world/SeededRandom.ts';
import type { FactionId } from '../../world/SettlementControl.ts';
import type { TileVisibilityState } from '../../world/Visibility.ts';
import {
    COLORS,
    DEPTH,
    FACTION_COLORS,
    SETTLEMENT_META
} from '../ui/Theme.ts';

export interface SettlementTile extends WorldTile {
    x: number;
    y: number;
}

interface SettlementPalette {
    wallLight: number;
    wallMid: number;
    wallDark: number;
    roofA: number;
    roofB: number;
    roofC: number;
    timber: number;
    stone: number;
    window: number;
}

const PALETTE: SettlementPalette = {
    wallLight: 0xe0c49b,
    wallMid: 0xc3a678,
    wallDark: 0x96805c,
    roofA: 0x945b46,
    roofB: 0xa27350,
    roofC: 0x765044,
    timber: 0x3a2f28,
    stone: 0x8a877a,
    window: 0xe6c77a
};

export class SettlementRenderer {
    private readonly base: Phaser.GameObjects.Graphics;
    private readonly state: Phaser.GameObjects.Graphics;
    private readonly control: Phaser.GameObjects.Graphics;
    private readonly development: Phaser.GameObjects.Graphics;
    private readonly hexSize: number;
    private readonly getTile: (col: number, row: number) => SettlementTile | undefined;
    private locations: readonly StrategicLocation[] = [];
    private controllers: ReadonlyMap<string, FactionId | null> = new Map();
    private selected: StrategicLocation | null = null;
    private hovered: StrategicLocation | null = null;
    private getVisibility: (col: number, row: number) => TileVisibilityState =
        () => 'unknown';
    private visibilityKey = '';
    private developmentKey = '';

    constructor(
        scene: Phaser.Scene,
        hexSize: number,
        getTile: (col: number, row: number) => SettlementTile | undefined,
        private readonly getDevelopment: (id: string) => number,
        private readonly objectiveId: string
    ) {
        this.hexSize = hexSize;
        this.getTile = getTile;
        this.base = scene.add.graphics().setDepth(DEPTH.settlements);
        this.state = scene.add.graphics().setDepth(DEPTH.settlementState);
        this.control = scene.add.graphics().setDepth(DEPTH.settlementControl);
        this.development = scene.add.graphics().setDepth(DEPTH.settlements + 0.2);
    }

    render(locations: readonly StrategicLocation[]): void {
        this.locations = [...locations].sort((a, b) =>
            (this.getTile(a.col, a.row)?.y ?? 0) - (this.getTile(b.col, b.row)?.y ?? 0));
        this.base.clear();

        for (const location of this.locations) {
            const tile = this.getTile(location.col, location.row);

            if (tile && this.getVisibility(location.col, location.row) !== 'unknown') {
                this.drawSettlement(location, tile);
            }
        }

        this.drawState();
        this.drawControl();
        this.refreshDevelopment();
    }

    /**
     * Runtime ownership layer, kept out of the deterministic base art. Passing
     * new state redraws only this layer; the world and settlement art are not
     * regenerated.
     */
    setControl(controllers: ReadonlyMap<string, FactionId | null>): void {
        this.controllers = controllers;
        this.drawControl();
    }

    /**
     * Remembered base art may remain outside sight, while selection and live
     * control markers are rendered only for currently visible settlements.
     */
    setVisibility(
        getVisibility: (col: number, row: number) => TileVisibilityState
    ): void {
        this.getVisibility = getVisibility;
        const key = this.locations.map(site => getVisibility(site.col, site.row)[0]).join('');
        if (key === this.visibilityKey) {
            this.refreshDevelopment();
            return;
        }
        this.visibilityKey = key;
        this.render(this.locations);
    }

    setSelection(location: StrategicLocation | null): void {
        if (sameLocation(this.selected, location)) {
            return;
        }

        this.selected = location;
        this.drawState();
    }

    setHovered(location: StrategicLocation | null): void {
        if (sameLocation(this.hovered, location)) {
            return;
        }

        this.hovered = location;
        this.drawState();
    }

    destroy(): void {
        this.base.destroy();
        this.state.destroy();
        this.control.destroy();
        this.development.destroy();
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.base, this.development, this.state, this.control];
    }

    refreshDevelopment(): void {
        const projects = this.locations.filter(site => this.isVisible(site))
            .map(site => ({ site, level: this.getDevelopment(site.id) })).filter(project => project.level > 0);
        const key = projects.map(({ site, level }) => `${site.id}:${level}`).join('|');
        if (key === this.developmentKey) return;
        this.developmentKey = key;
        const graphics = this.development;
        graphics.clear();
        for (const { site, level } of projects) {
            const tile = this.getTile(site.col, site.row);
            if (!tile) continue;
            for (let plot = 0; plot < Math.min(level, 3); plot++) {
                const x = tile.x - 14 + plot * 9;
                const y = tile.y + 17 - plot * 1.5;
                graphics.fillStyle(0x352b21, 0.82);
                graphics.fillEllipse(x + 2, y + 2, 10, 6);
                graphics.fillStyle(plot === 2 ? 0xcdb67d : 0x9c8553);
                graphics.fillRect(x - 3, y - 3, 7, 5);
                graphics.lineStyle(0.9, 0xf2d496, 0.86);
                for (let furrow = 0; furrow < 3; furrow++) {
                    graphics.lineBetween(x - 2 + furrow * 2, y - 3, x - 3 + furrow * 2, y + 1);
                }
            }
        }
    }

    private drawControl(): void {
        this.control.clear();

        for (const location of this.locations) {
            if (this.getVisibility(location.col, location.row) !== 'visible') {
                continue;
            }

            const controller = this.controllers.get(location.id);

            if (!controller) {
                continue;
            }

            const tile = this.getTile(location.col, location.row);

            if (tile) {
                this.drawControlPennant(location, tile, controller);
            }
        }
    }

    private drawControlPennant(
        location: StrategicLocation,
        tile: SettlementTile,
        controller: FactionId
    ): void {
        const markerY = tile.y - (
            location.settlementType === 'Town'
                ? 21
                : location.settlementType === 'Village' ? 19 : 17
        ) * (location.settlementType === 'Town'
            ? 2.3
            : location.settlementType === 'Village' ? 1.9 : 1.55);
        const offsetX = location.settlementType === 'Town'
            ? 21
            : location.settlementType === 'Village' ? 19 : 17;
        const x = tile.x + offsetX;
        const topY = markerY - 8;
        const baseY = markerY + 8;
        const color = FACTION_COLORS[controller];

        this.control.lineStyle(3.2, COLORS.ink, 0.5);
        this.control.lineBetween(x, baseY, x, topY);
        this.control.lineStyle(1.1, COLORS.parchmentDim, 0.85);
        this.control.lineBetween(x, baseY, x, topY);

        this.control.fillStyle(COLORS.ink, 0.5);
        this.control.fillTriangle(
            x + 1,
            topY - 2,
            x + 12,
            topY + 2.5,
            x + 1,
            topY + 7
        );
        this.control.fillStyle(color, 0.96);
        this.control.fillTriangle(
            x,
            topY - 1,
            x + 10,
            topY + 2.5,
            x,
            topY + 6
        );
        this.control.fillStyle(COLORS.parchment, 0.9);
        this.control.fillCircle(x, topY, 1.3);
    }

    private drawSettlement(
        location: StrategicLocation,
        tile: SettlementTile
    ): void {
        const random = new SeededRandom(`${location.id}-settlement-art`);
        const scale = location.settlementType === 'Town'
            ? 2.3
            : location.settlementType === 'Village' ? 1.9 : 1.55;

        this.drawGround(tile.x, tile.y, scale, random);
        if (location.id === this.objectiveId) {
            this.base.lineStyle(3, PALETTE.wallDark, 0.94);
            this.base.lineBetween(tile.x - 12, tile.y - 6, tile.x + 13, tile.y - 2);
            this.drawTower(tile.x + 13, tile.y - 4, 1.3);
            this.drawTower(tile.x - 11, tile.y - 8, 1.1);
        }

        switch (location.settlementType) {
            case 'Hamlet':
                this.drawHamlet(tile.x, tile.y, scale, random);
                break;
            case 'Village':
                this.drawVillage(tile.x, tile.y, scale, random);
                break;
            case 'Town':
                this.drawTown(tile.x, tile.y, scale, random);
                break;
        }

        this.drawTypeMarker(
            tile.x,
            tile.y - (location.settlementType === 'Town'
                ? 21
                : location.settlementType === 'Village' ? 19 : 17) * scale,
            location.settlementType
        );
    }

    private drawGround(
        x: number,
        y: number,
        scale: number,
        random: SeededRandom
    ): void {
        const outer = this.makeBlob(
            x,
            y + 5 * scale,
            17 * scale,
            8.5 * scale,
            9,
            random,
            0.82,
            1.18
        );
        const inner = this.makeBlob(
            x,
            y + 4 * scale,
            11 * scale,
            5.5 * scale,
            8,
            random,
            0.85,
            1.12
        );

        this.base.fillStyle(0x101c16, 0.62);
        this.fillPolygon(this.base, outer);
        this.base.lineStyle(1, 0x0a1410, 0.5);
        this.strokePolygon(this.base, outer);
        this.base.fillStyle(0x46563a, 0.5);
        this.fillPolygon(this.base, inner);
        this.base.lineStyle(0.8, 0xc9c08e, 0.14);
        this.strokePolygon(this.base, inner);

        this.base.lineStyle(0.8, 0xc9c08e, 0.18);
        for (let index = 0; index < 5; index++) {
            const angle = random.range(0, Math.PI * 2);
            const radius = random.range(10, 18) * scale;
            const tuftX = x + Math.cos(angle) * radius;
            const tuftY = y + 4 * scale + Math.sin(angle) * radius * 0.5;

            this.base.beginPath();
            this.base.moveTo(tuftX, tuftY);
            this.base.lineTo(tuftX - 1, tuftY - 2.5);
            this.base.moveTo(tuftX, tuftY);
            this.base.lineTo(tuftX + 1.5, tuftY - 2);
            this.base.strokePath();
        }
    }

    private drawHamlet(
        x: number,
        y: number,
        scale: number,
        random: SeededRandom
    ): void {
        this.drawCottage(
            x - 4.5 * scale,
            y + 1 * scale,
            8 * scale,
            5.5 * scale,
            PALETTE.roofA,
            PALETTE.wallMid,
            random
        );
        this.drawCottage(
            x + 4 * scale,
            y - 0.5 * scale,
            7 * scale,
            5 * scale,
            PALETTE.roofB,
            PALETTE.wallLight,
            random
        );
        this.drawCottage(
            x + 1 * scale,
            y + 5 * scale,
            5 * scale,
            3.5 * scale,
            PALETTE.roofC,
            PALETTE.wallDark,
            random,
            false
        );

        this.drawFence(x, y + 7 * scale, 14 * scale, scale);
        this.drawBanner(
            x + 9 * scale,
            y + 1 * scale,
            12 * scale,
            SETTLEMENT_META.Hamlet.color,
            scale
        );
    }

    private drawVillage(
        x: number,
        y: number,
        scale: number,
        random: SeededRandom
    ): void {
        this.drawHall(
            x - 1 * scale,
            y - 2 * scale,
            11 * scale,
            7 * scale,
            scale
        );
        this.drawCottage(
            x - 9 * scale,
            y + 3 * scale,
            7 * scale,
            5 * scale,
            PALETTE.roofB,
            PALETTE.wallMid,
            random
        );
        this.drawCottage(
            x + 8 * scale,
            y + 3.5 * scale,
            8 * scale,
            5.5 * scale,
            PALETTE.roofA,
            PALETTE.wallLight,
            random
        );
        this.drawCottage(
            x - 7 * scale,
            y - 7 * scale,
            6 * scale,
            4.5 * scale,
            PALETTE.roofC,
            PALETTE.wallDark,
            random
        );
        this.drawCottage(
            x + 8 * scale,
            y - 5 * scale,
            6.5 * scale,
            4.5 * scale,
            PALETTE.roofA,
            PALETTE.wallMid,
            random
        );

        this.drawWell(x + 4 * scale, y + 8 * scale, scale);
        this.drawFence(x - 3 * scale, y + 8 * scale, 10 * scale, scale);
        this.drawSmoke(x - 1 * scale, y - 8 * scale, scale, random);
        this.drawBanner(
            x - 12 * scale,
            y - 2 * scale,
            15 * scale,
            SETTLEMENT_META.Village.color,
            scale
        );
        this.drawBanner(
            x + 12 * scale,
            y - 1 * scale,
            11 * scale,
            SETTLEMENT_META.Village.color,
            scale
        );
    }

    private drawTown(
        x: number,
        y: number,
        scale: number,
        random: SeededRandom
    ): void {
        this.drawTownWall(x, y + 2 * scale, scale);

        this.drawTower(x - 1 * scale, y - 6 * scale, scale);
        this.drawHall(
            x - 8 * scale,
            y + 1 * scale,
            9 * scale,
            6 * scale,
            scale
        );
        this.drawCottage(
            x + 7 * scale,
            y - 1 * scale,
            7 * scale,
            5 * scale,
            PALETTE.roofB,
            PALETTE.wallLight,
            random
        );
        this.drawCottage(
            x - 7 * scale,
            y + 7 * scale,
            7 * scale,
            5 * scale,
            PALETTE.roofA,
            PALETTE.wallMid,
            random
        );
        this.drawCottage(
            x + 7 * scale,
            y + 6 * scale,
            7 * scale,
            5 * scale,
            PALETTE.roofC,
            PALETTE.wallDark,
            random
        );
        this.drawCottage(
            x + 1 * scale,
            y + 8 * scale,
            6 * scale,
            4 * scale,
            PALETTE.roofB,
            PALETTE.wallMid,
            random
        );
        this.drawCottage(
            x - 1 * scale,
            y + 3 * scale,
            5.5 * scale,
            4 * scale,
            PALETTE.roofA,
            PALETTE.wallLight,
            random,
            false
        );

        this.drawGatehouse(x, y + 10 * scale, scale);
        this.drawWell(x + 4 * scale, y + 2 * scale, scale);
        this.drawSmoke(x - 1 * scale, y - 14 * scale, scale, random);
        this.drawSmoke(x + 7 * scale, y - 3 * scale, scale, random);
        this.drawBanner(
            x - 13 * scale,
            y - 3 * scale,
            18 * scale,
            SETTLEMENT_META.Town.color,
            scale
        );
        this.drawBanner(
            x + 13 * scale,
            y - 2 * scale,
            14 * scale,
            SETTLEMENT_META.Town.color,
            scale
        );
        this.drawBanner(
            x + 1 * scale,
            y - 15 * scale,
            12 * scale,
            SETTLEMENT_META.Town.color,
            scale
        );
    }

    private drawCottage(
        x: number,
        y: number,
        width: number,
        height: number,
        roofColor: number,
        wallColor: number,
        random: SeededRandom,
        chimney = true
    ): void {
        this.base.fillStyle(0x1b241f, 0.4);
        this.base.fillEllipse(x + 1, y + height * 0.65, width * 1.15, height * 0.55);

        this.base.fillStyle(wallColor, 1);
        this.base.fillRect(
            x - width / 2,
            y - height / 2,
            width,
            height
        );
        this.base.lineStyle(0.8, PALETTE.timber, 0.95);
        this.base.strokeRect(
            x - width / 2,
            y - height / 2,
            width,
            height
        );

        this.base.fillStyle(roofColor, 1);
        this.base.fillTriangle(
            x - width / 2 - 1.5,
            y - height / 2 + 1,
            x + width / 2 + 1.5,
            y - height / 2 + 1,
            x,
            y - height / 2 - height * 0.72
        );
        this.base.lineStyle(0.7, 0xd9c59b, 0.35);
        this.base.lineBetween(
            x - width / 2 - 0.5,
            y - height / 2 + 1,
            x,
            y - height / 2 - height * 0.64
        );

        if (chimney) {
            this.base.fillStyle(0x4a3a30, 1);
            this.base.fillRect(
                x + width * 0.2,
                y - height * 0.95,
                Math.max(1.4, width * 0.12),
                height * 0.55
            );
        }

        this.base.fillStyle(0x2a211c, 0.95);
        this.base.fillRect(
            x - width * 0.12,
            y + height * 0.05,
            Math.max(1.6, width * 0.24),
            height * 0.45
        );

        this.base.fillStyle(PALETTE.window, 0.85);
        const windowX = x - width * 0.34;
        const windowY = y - height * 0.12;

        if (random.next() > 0.35) {
            this.base.fillRect(windowX, windowY, 1.8, 1.8);
        }
    }

    private drawHall(
        x: number,
        y: number,
        width: number,
        height: number,
        scale: number
    ): void {
        this.base.fillStyle(0x1b241f, 0.42);
        this.base.fillEllipse(x + 1, y + height * 0.7, width * 1.2, height * 0.6);

        this.base.fillStyle(PALETTE.wallLight, 1);
        this.base.fillRect(
            x - width / 2,
            y - height / 2,
            width,
            height
        );
        this.base.lineStyle(0.9, PALETTE.timber, 0.95);
        this.base.strokeRect(
            x - width / 2,
            y - height / 2,
            width,
            height
        );

        this.base.fillStyle(PALETTE.roofB, 1);
        this.base.fillTriangle(
            x - width / 2 - 2,
            y - height / 2 + 1,
            x + width / 2 + 2,
            y - height / 2 + 1,
            x,
            y - height / 2 - height * 0.9
        );
        this.base.lineStyle(0.8, 0xe0cda5, 0.4);
        this.base.lineBetween(
            x - width / 2,
            y - height / 2 + 1,
            x,
            y - height / 2 - height * 0.82
        );

        this.base.fillStyle(0x3a2d26, 1);
        this.base.fillRect(
            x - width * 0.08,
            y + height * 0.04,
            Math.max(2, width * 0.16),
            height * 0.46
        );
        this.base.fillStyle(PALETTE.window, 0.9);
        this.base.fillRect(x - width * 0.32, y - height * 0.12, 2, 2);
        this.base.fillRect(x + width * 0.24, y - height * 0.12, 2, 2);

        this.base.lineStyle(1.2, PALETTE.timber, 0.8);
        this.base.lineBetween(
            x + width * 0.4,
            y - height * 0.4,
            x + width * 0.4,
            y - height * 1.1
        );
        this.base.fillStyle(SETTLEMENT_META.Village.color, 0.9);
        this.base.fillTriangle(
            x + width * 0.4,
            y - height * 1.1,
            x + width * 0.4 + 6 * scale,
            y - height * 1.02,
            x + width * 0.4,
            y - height * 0.92
        );
    }

    private drawTower(x: number, y: number, scale: number): void {
        const width = 9 * scale;
        const height = 13 * scale;

        this.base.fillStyle(0x1b241f, 0.42);
        this.base.fillEllipse(x + 1, y + height * 0.55, width * 1.3, height * 0.45);
        this.base.fillStyle(PALETTE.stone, 1);
        this.base.fillRect(x - width / 2, y - height / 2, width, height);
        this.base.lineStyle(0.9, 0x4d4b43, 1);
        this.base.strokeRect(x - width / 2, y - height / 2, width, height);

        this.base.fillStyle(0x6f6c60, 1);
        for (let index = 0; index < 4; index++) {
            this.base.fillRect(
                x - width / 2 + index * (width / 4) + 0.4,
                y - height / 2 - 2.2,
                width / 8,
                2.4
            );
        }

        this.base.fillStyle(PALETTE.roofC, 1);
        this.base.fillTriangle(
            x - width / 2 - 1,
            y - height / 2 - 2,
            x + width / 2 + 1,
            y - height / 2 - 2,
            x,
            y - height / 2 - 7 * scale
        );

        this.base.fillStyle(0x2a211c, 0.95);
        this.base.fillRect(
            x - width * 0.13,
            y + height * 0.08,
            Math.max(2, width * 0.26),
            height * 0.42
        );
        this.base.fillStyle(PALETTE.window, 0.9);
        this.base.fillRect(x - width * 0.28, y - height * 0.18, 2, 2);
        this.base.fillRect(x + width * 0.16, y - height * 0.18, 2, 2);
    }

    private drawTownWall(x: number, y: number, scale: number): void {
        const points = this.makeBlob(
            x,
            y,
            18 * scale,
            10 * scale,
            10,
            new SeededRandom('town-wall'),
            0.9,
            1.1
        );

        this.base.lineStyle(4.5 * scale, 0x2a2a24, 0.75);
        this.strokePolygon(this.base, points);
        this.base.lineStyle(2.2 * scale, PALETTE.stone, 0.95);
        this.strokePolygon(this.base, points);

        for (let index = 0; index < points.length; index += 2) {
            const px = points[index];
            const py = points[index + 1];
            const angle = Math.atan2(py - y, px - x);

            this.base.lineStyle(1.4 * scale, 0x6f6c60, 0.9);
            this.base.lineBetween(
                px,
                py,
                px + Math.cos(angle) * 2.4 * scale,
                py + Math.sin(angle) * 2.4 * scale
            );
        }
    }

    private drawGatehouse(x: number, y: number, scale: number): void {
        const width = 8 * scale;
        const height = 6 * scale;

        this.base.fillStyle(PALETTE.stone, 1);
        this.base.fillRect(x - width / 2, y - height / 2, width, height);
        this.base.lineStyle(0.9, 0x4d4b43, 1);
        this.base.strokeRect(x - width / 2, y - height / 2, width, height);
        this.base.fillStyle(0x211d1a, 1);
        this.base.fillRect(
            x - width * 0.18,
            y - height * 0.05,
            width * 0.36,
            height * 0.55
        );
        this.base.fillStyle(PALETTE.roofC, 1);
        this.base.fillTriangle(
            x - width / 2 - 1,
            y - height / 2,
            x + width / 2 + 1,
            y - height / 2,
            x,
            y - height / 2 - 4 * scale
        );
    }

    private drawWell(x: number, y: number, scale: number): void {
        this.base.fillStyle(0x2a2a24, 0.8);
        this.base.fillEllipse(x, y + 1, 6 * scale, 3 * scale);
        this.base.lineStyle(1.2 * scale, PALETTE.stone, 0.95);
        this.base.strokeEllipse(x, y, 5 * scale, 2.5 * scale);
        this.base.lineStyle(0.8, PALETTE.timber, 0.9);
        this.base.lineBetween(x - 2 * scale, y, x - 2 * scale, y - 4 * scale);
        this.base.lineBetween(x + 2 * scale, y, x + 2 * scale, y - 4 * scale);
        this.base.lineBetween(x - 2.5 * scale, y - 4 * scale, x + 2.5 * scale, y - 4 * scale);
    }

    private drawFence(
        x: number,
        y: number,
        width: number,
        scale: number
    ): void {
        this.base.lineStyle(0.8, PALETTE.timber, 0.8);
        this.base.lineBetween(x - width / 2, y, x + width / 2, y);
        this.base.lineBetween(x - width / 2, y + 2.2 * scale, x + width / 2, y + 2.2 * scale);

        for (let index = 0; index < 4; index++) {
            const postX = x - width / 2 + index * (width / 3);
            this.base.lineBetween(
                postX,
                y - 1.5 * scale,
                postX,
                y + 3 * scale
            );
        }
    }

    private drawBanner(
        x: number,
        y: number,
        height: number,
        color: number,
        scale = 1
    ): void {
        const flagWidth = 7 * scale;
        const flagHeight = 8 * scale;

        this.base.lineStyle(1.4, PALETTE.timber, 0.95);
        this.base.lineBetween(x, y, x, y - height);
        this.base.fillStyle(color, 0.98);
        this.base.beginPath();
        this.base.moveTo(x, y - height);
        this.base.lineTo(x + flagWidth, y - height + 1.5 * scale);
        this.base.lineTo(x + flagWidth * 0.72, y - height + flagHeight * 0.6);
        this.base.lineTo(x + flagWidth, y - height + flagHeight);
        this.base.lineTo(x, y - height + flagHeight);
        this.base.closePath();
        this.base.fillPath();
        this.base.lineStyle(0.7, COLORS.parchment, 0.55);
        this.base.strokePath();
        this.base.fillStyle(COLORS.parchment, 0.9);
        this.base.fillCircle(x, y - height - 0.5, 1.3 * scale);
    }

    private drawSmoke(
        x: number,
        y: number,
        scale: number,
        random: SeededRandom
    ): void {
        for (let index = 0; index < 3; index++) {
            const drift = random.range(-2, 2) * scale;
            const rise = index * 3.2 * scale;
            this.base.fillStyle(0xd8d2c0, 0.09 - index * 0.02);
            this.base.fillEllipse(
                x + drift,
                y - rise,
                (4 + index * 1.8) * scale,
                (2.4 + index * 0.8) * scale
            );
        }
    }

    private drawTypeMarker(
        x: number,
        y: number,
        type: SettlementType
    ): void {
        const color = SETTLEMENT_META[type].color;
        const count = type === 'Town' ? 3 : type === 'Village' ? 2 : 1;
        const size = type === 'Town' ? 10 : type === 'Village' ? 9 : 8;

        this.base.fillStyle(COLORS.ink, 0.55);
        this.base.fillCircle(x, y + 1, size + 4);
        this.base.lineStyle(1, COLORS.parchment, 0.22);
        this.base.strokeCircle(x, y + 1, size + 4);

        this.base.fillStyle(COLORS.ink, 0.95);
        this.base.beginPath();
        this.base.moveTo(x, y - size);
        this.base.lineTo(x + size, y);
        this.base.lineTo(x, y + size);
        this.base.lineTo(x - size, y);
        this.base.closePath();
        this.base.fillPath();
        this.base.lineStyle(1.2, color, 0.98);
        this.base.strokePath();
        this.base.lineStyle(0.6, COLORS.parchment, 0.25);
        this.base.strokePath();

        this.base.fillStyle(COLORS.parchment, 0.95);
        for (let index = 0; index < count; index++) {
            const offset = (index - (count - 1) / 2) * 3.2;
            this.base.fillCircle(x + offset, y, 1.1);
        }
    }

    private drawState(): void {
        this.state.clear();

        if (this.selected && this.isVisible(this.selected)) {
            this.drawStateRing(this.selected, true);
        }

        if (
            this.hovered &&
            this.isVisible(this.hovered) &&
            !sameLocation(this.hovered, this.selected)
        ) {
            this.drawStateRing(this.hovered, false);
        }
    }

    private isVisible(location: StrategicLocation): boolean {
        return this.getVisibility(location.col, location.row) === 'visible';
    }

    private drawStateRing(
        location: StrategicLocation,
        selected: boolean
    ): void {
        const tile = this.getTile(location.col, location.row);

        if (!tile) {
            return;
        }

        const radius = this.hexSize * stateRadius(location, selected);
        const points = this.hexPoints(tile.x, tile.y, radius);

        if (selected) {
            this.state.fillStyle(COLORS.brass, 0.06);
            this.fillPolygon(this.state, points);
            this.state.lineStyle(5, COLORS.ink, 0.55);
            this.strokePolygon(this.state, points);
            this.state.lineStyle(2.6, COLORS.brass, 1);
            this.strokePolygon(this.state, points);
            this.state.lineStyle(1.2, COLORS.parchment, 0.45);
            this.strokePolygon(
                this.state,
                this.hexPoints(tile.x, tile.y, radius - 3)
            );

            for (let index = 0; index < 6; index++) {
                const angle = index * Math.PI / 3;
                const inner = radius + 1;
                const outer = radius + 5;

                this.state.lineStyle(1.4, COLORS.brass, 0.9);
                this.state.lineBetween(
                    tile.x + Math.cos(angle) * inner,
                    tile.y + Math.sin(angle) * inner,
                    tile.x + Math.cos(angle) * outer,
                    tile.y + Math.sin(angle) * outer
                );
            }

            this.state.fillStyle(COLORS.brass, 0.95);
            this.state.fillTriangle(
                tile.x - 4,
                tile.y - radius - 8,
                tile.x + 4,
                tile.y - radius - 8,
                tile.x,
                tile.y - radius - 3
            );
        } else {
            this.state.lineStyle(1.2, COLORS.parchment, 0.4);
            this.strokePolygon(this.state, points);
        }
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

    private makeBlob(
        x: number,
        y: number,
        radiusX: number,
        radiusY: number,
        sides: number,
        random: SeededRandom,
        minimumScale: number,
        maximumScale: number
    ): number[] {
        const points: number[] = [];

        for (let index = 0; index < sides; index++) {
            const angle = -Math.PI / 2 + index * Math.PI * 2 / sides;
            const radiusScale = random.range(minimumScale, maximumScale);

            points.push(
                x + Math.cos(angle) * radiusX * radiusScale,
                y + Math.sin(angle) * radiusY * radiusScale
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

function stateRadius(
    location: StrategicLocation,
    selected: boolean
): number {
    const base = location.settlementType === 'Town'
        ? 1.85
        : location.settlementType === 'Village' ? 1.6 : 1.4;

    return base + (selected ? 0.1 : 0);
}

function sameLocation(
    first: StrategicLocation | null,
    second: StrategicLocation | null
): boolean {
    if (first === null || second === null) {
        return first === second;
    }

    return first.id === second.id;
}
