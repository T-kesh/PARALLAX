import type Phaser from 'phaser';
import type { HexGrid } from '../../world/HexGrid.ts';
import { findHexPath } from '../../world/HexPathfinding.ts';
import type { StrategicLocation } from '../../world/StrategicLocations.ts';
import type { TileVisibilityState } from '../../world/Visibility.ts';
import type { SceneryTile } from './TerrainScenery.ts';

type Edge = readonly [SceneryTile, SceneryTile];
const edgeKey = (a: SceneryTile, b: SceneryTile, height: number) => {
    const first = a.col * height + a.row, second = b.col * height + b.row;
    return first < second ? `${first}:${second}` : `${second}:${first}`;
};

export class WorldRoutes {
    readonly graphics: Phaser.GameObjects.Graphics;
    private readonly texture: Phaser.Textures.CanvasTexture;
    private readonly image: Phaser.GameObjects.Image;
    private readonly shimmer: Phaser.GameObjects.Graphics;
    private readonly animation: Phaser.Tweens.Tween;
    private readonly rivers: Edge[] = [];
    private readonly shores: Edge[] = [];
    private readonly roads = new Map<string, Edge>();
    private readonly water: SceneryTile[] = [];
    private visibilityKey = '';

    constructor(
        scene: Phaser.Scene,
        tiles: readonly SceneryTile[],
        grid: HexGrid<SceneryTile>,
        sites: readonly StrategicLocation[],
        width: number,
        height: number,
        textureKey = 'parallax-surveyed-routes'
    ) {
        if (scene.textures.exists(textureKey)) {
            scene.textures.remove(textureKey);
        }
        const texture = scene.textures.createCanvas(textureKey, width, height);
        if (!texture) throw Error('Could not allocate the surveyed routes texture.');
        this.texture = texture;
        this.image = scene.add.image(0, 0, texture.key).setOrigin(0).setDepth(1);
        this.graphics = scene.add.graphics().setVisible(false);
        this.shimmer = scene.add.graphics().setDepth(1.1);
        this.animation = scene.tweens.add({ targets: this.shimmer, alpha: { from: 0.28, to: 0.73 },
            duration: 2800, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });
        for (const tile of tiles) {
            if (tile.riverTo) {
                const end = grid.get(tile.riverTo.col, tile.riverTo.row);
                if (end) {
                    this.rivers.push([tile, end]);
                }
            }
            if (tile.terrain === 'Water') {
                this.water.push(tile);
                for (const neighbor of grid.getNeighbors(tile)) {
                    if (neighbor.terrain !== 'Water') this.shores.push([tile, neighbor]);
                }
            }
            if (tile.mountainPassId !== null && tile.traversable) {
                for (const neighbor of grid.getNeighbors(tile)) {
                    if (neighbor.traversable && neighbor.mountainPassId === tile.mountainPassId) {
                        this.roads.set(edgeKey(tile, neighbor, grid.height), [tile, neighbor]);
                    }
                }
            }
        }
        // A local road follows the same viable terrain as a march. Keep only links
        // between close sites so wilderness remains visibly undeveloped.
        for (const [i, site] of sites.entries()) {
            const from = grid.get(site.col, site.row);
            if (!from) continue;
            const near = sites.slice(i + 1).filter(other => Math.hypot(other.col - site.col, other.row - site.row) < 7)
                .sort((a, b) => Math.hypot(a.col - site.col, a.row - site.row) - Math.hypot(b.col - site.col, b.row - site.row));
            if (!near.length) continue;
            const path = findHexPath(grid, from, near[0]);
            if (path.status !== 'found' || path.stepCount > 8) continue;
            for (const [index, end] of path.route.slice(1).entries()) {
                const start = path.route[index];
                this.roads.set(edgeKey(start, end, grid.height), [start, end]);
            }
        }
    }

    render(tiles: readonly SceneryTile[], getState: (tile: SceneryTile) => TileVisibilityState) {
        const states = new Map(tiles.map(tile => [tile, getState(tile)]));
        const key = [...states.values()].map(state => state[0]).join('');
        if (key === this.visibilityKey) return;
        this.visibilityKey = key;
        const known = (tile: SceneryTile) => {
            const state = states.get(tile);
            return state === 'visible' || state === 'discovered';
        };
        this.graphics.clear();
        this.shimmer.clear();
        const graphics = this.graphics;
        for (const [water, land] of this.shores) {
            if (!known(water) || !known(land)) continue;
            const dx = (land.x - water.x) * 0.5, dy = (land.y - water.y) * 0.5;
            const length = Math.hypot(dx, dy);
            const x = water.x + dx, y = water.y + dy, nx = -dy / length, ny = dx / length;
            const bend = ((land.col * 19 + land.row * 17) % 13 - 6) / length;
            const stroke = (width: number, color: number, alpha: number, offset: number) => {
                const ox = x + offset * dx, oy = y + offset * dy;
                graphics.lineStyle(width, color, alpha);
                graphics.beginPath();
                graphics.moveTo(ox - nx * 14, oy - ny * 14);
                graphics.lineTo(ox - nx * 7 + dx * bend * 0.65, oy - ny * 7 + dy * bend * 0.65);
                graphics.lineTo(ox + dx * bend, oy + dy * bend);
                graphics.lineTo(ox + nx * 7 + dx * bend * 0.65, oy + ny * 7 + dy * bend * 0.65);
                graphics.lineTo(ox + nx * 14, oy + ny * 14);
                graphics.strokePath();
            };
            stroke(11, 0x8eb49b, 0.27, -0.06);
            stroke(4, 0xd8cf9b, 0.58, 0);
            stroke(1.2, 0xbadbd0, 0.62, -0.18);
        }
        const revealedRoads = [...this.roads.values()].filter(([from, to]) => known(from) && known(to));
        for (const [from, to] of revealedRoads) {
            graphics.lineStyle(5, 0x403a29, 0.77);
            graphics.lineBetween(from.x, from.y, to.x, to.y);
            graphics.lineStyle(2.7, 0xccbb92, 0.94);
            graphics.lineBetween(from.x, from.y, to.x, to.y);
        }
        const riverDirections = new Map<SceneryTile, SceneryTile>();
        for (const [from, to] of this.rivers) {
            if (!known(from) || !known(to)) continue;
            riverDirections.set(from, to);
            if (!riverDirections.has(to)) riverDirections.set(to, from);
            const width = 3 + from.riverFlow * 5;
            const bend = ((from.col + from.row) % 2 ? 1 : -1) * 0.11;
            const x = (from.x + to.x) / 2 + (to.y - from.y) * bend;
            const y = (from.y + to.y) / 2 - (to.x - from.x) * bend;
            const stroke = (strokeWidth: number, color: number, alpha = 1) => {
                graphics.lineStyle(strokeWidth, color, alpha);
                graphics.beginPath();
                graphics.moveTo(from.x, from.y);
                for (let step = 1; step <= 8; step++) {
                    const fraction = step / 8, rest = 1 - fraction;
                    graphics.lineTo(rest * rest * from.x + 2 * rest * fraction * x + fraction * fraction * to.x,
                        rest * rest * from.y + 2 * rest * fraction * y + fraction * fraction * to.y);
                }
                graphics.strokePath();
            };
            stroke(width + 4, 0x4e5340, 0.7);
            stroke(width, 0x2e777e);
            stroke(1.4, 0xb4d8c6, 0.68);
        }
        // A bridge needs surveyed road approaches on opposite sides of the river.
        const roadNeighbors = new Map<SceneryTile, SceneryTile[]>();
        for (const [from, to] of revealedRoads) {
            roadNeighbors.set(from, [...(roadNeighbors.get(from) ?? []), to]);
            roadNeighbors.set(to, [...(roadNeighbors.get(to) ?? []), from]);
        }
        for (const [tile, river] of riverDirections) {
            const roads = roadNeighbors.get(tile);
            if (!roads) continue;
            const across = (neighbor: SceneryTile) =>
                (river.x - tile.x) * (neighbor.y - tile.y) - (river.y - tile.y) * (neighbor.x - tile.x);
            const from = roads.find(neighbor => across(neighbor) > 10);
            const to = roads.find(neighbor => across(neighbor) < -10);
            if (!from || !to) continue;
            const norm = Math.hypot(to.x - from.x, to.y - from.y);
            const dx = (to.x - from.x) / norm, dy = (to.y - from.y) / norm;
            graphics.lineStyle(8, 0x40392b);
            graphics.lineBetween(tile.x - dx * 7, tile.y - dy * 7, tile.x + dx * 7, tile.y + dy * 7);
            for (let i = -5; i <= 5; i += 2) {
                const x = tile.x + dx * i, y = tile.y + dy * i;
                graphics.lineStyle(1.5, 0xccae7b, 0.94);
                graphics.lineBetween(x - dy * 3, y + dx * 3, x + dy * 3, y - dx * 3);
            }
        }
        this.image.setVisible(graphics.commandBuffer.length > 0);
        if (this.image.visible) {
            this.texture.getContext().clearRect(0, 0, this.texture.width, this.texture.height);
            graphics.generateTexture(this.texture.key, this.texture.width, this.texture.height);
        }
        this.shimmer.lineStyle(0.9, 0xc5e5d5, 0.52);
        let glints = 0;
        for (const tile of this.water) {
            // The static texture contains ripples everywhere. Animate a sparse,
            // stable sample of water so a surveyed coast stays inexpensive.
            if (states.get(tile) !== 'visible' || (tile.col * 17 + tile.row * 11) % 7 !== 0) continue;
            glints++;
            const offset = (tile.col * 17 + tile.row * 11) % 18 - 9;
            this.shimmer.lineBetween(tile.x + offset - 5, tile.y - 6, tile.x + offset + 5, tile.y - 6);
            this.shimmer.lineBetween(tile.x - offset - 3, tile.y + 8, tile.x - offset + 3, tile.y + 8);
        }
        this.shimmer.setVisible(glints > 0);
    }

    getRenderables() { return [this.image, this.shimmer]; }

    destroy() {
        this.animation.stop();
        this.shimmer.destroy();
        this.graphics.destroy();
        this.image.destroy();
        this.texture.manager.remove(this.texture);
    }
}
