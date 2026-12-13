import type Phaser from 'phaser';
import type { TileVisibilityState } from '../../world/Visibility.ts';
import { DEPTH } from '../ui/Theme.ts';

export interface FogTile {
    readonly col: number;
    readonly row: number;
    readonly x: number;
    readonly y: number;
}

const FOG_TEXTURE = 'parallax-fog-mask';

/** Rasterize observation changes once, then render a single transparent quad. */
export class FogOfWarRenderer {
    private readonly texture: Phaser.Textures.CanvasTexture;
    private readonly image: Phaser.GameObjects.Image;
    private readonly footprints: Path2D[];
    private readonly outlines: Path2D[];
    private visibilityKey = '';

    constructor(
        scene: Phaser.Scene,
        tiles: readonly FogTile[],
        radius: number,
        width: number,
        height: number,
        textureKey = FOG_TEXTURE
    ) {
        if (scene.textures.exists(textureKey)) {
            scene.textures.remove(textureKey);
        }
        const texture = scene.textures.createCanvas(textureKey, width, height);
        if (!texture) throw Error('Could not allocate the campaign fog texture.');
        this.texture = texture;
        this.image = scene.add.image(0, 0, textureKey).setOrigin(0).setDepth(DEPTH.fog);
        // The opaque footprint extends past the antialiased edge of each hidden tile.
        this.footprints = tiles.map(tile => hexPath(tile, radius + 1.2));
        this.outlines = tiles.map(tile => hexPath(tile, radius));
    }

    render(tiles: readonly FogTile[], getState: (tile: FogTile) => TileVisibilityState): void {
        const states = tiles.map(getState);
        const key = states.map(state => state[0]).join('');
        if (key === this.visibilityKey) return;
        this.visibilityKey = key;
        this.image.setVisible(states.some(state => state !== 'visible'));
        if (!this.image.visible) return;
        const ctx = this.texture.getContext();
        ctx.clearRect(0, 0, this.texture.width, this.texture.height);
        const unknown = new Path2D();
        const discovered = new Path2D();
        const grid = new Path2D();

        for (const [index, state] of states.entries()) {
            if (state === 'visible') continue;
            (state === 'unknown' ? unknown : discovered).addPath(this.footprints[index]);
            grid.addPath(this.outlines[index]);
        }

        ctx.fillStyle = 'rgba(13, 27, 30, 0.68)';
        ctx.fill(discovered);
        ctx.fillStyle = '#0b1719';
        ctx.fill(unknown);
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = 'rgba(32, 56, 54, 0.22)';
        ctx.stroke(grid);
        this.texture.refresh();
    }

    getRenderables(): Phaser.GameObjects.GameObject[] { return [this.image]; }

    destroy(): void {
        this.image.destroy();
        this.texture.manager.remove(this.texture);
    }
}

function hexPath(tile: FogTile, radius: number) {
    const path = new Path2D();
    path.moveTo(tile.x + radius, tile.y);
    for (let index = 1; index < 6; index++) {
        const angle = index * Math.PI / 3;
        path.lineTo(tile.x + Math.cos(angle) * radius, tile.y + Math.sin(angle) * radius);
    }
    path.closePath();
    return path;
}
