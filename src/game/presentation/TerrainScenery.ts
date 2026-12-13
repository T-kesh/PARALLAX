import type { WorldTile } from '../../world/WorldGenerator.ts';
import { Noise } from '../../world/Noise.ts';
import { SeededRandom } from '../../world/SeededRandom.ts';

export interface SceneryTile extends WorldTile { x: number; y: number }
type Point = readonly [number, number];
type Canvas = CanvasRenderingContext2D;

function polygon(ctx: Canvas, points: readonly Point[], color?: string) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.closePath();
    if (color) {
        ctx.fillStyle = color;
        ctx.fill();
    }
}

function ellipse(ctx: Canvas, x: number, y: number, rx: number, ry: number, paint: string, angle = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fillStyle = paint;
    ctx.fill();
}

function line(ctx: Canvas, points: readonly Point[], color: string, width: number) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ground = {
    loam: [115, 131, 77], meadow: [149, 154, 98], wet: [77, 111, 71],
    rock: [117, 110, 97], tide: [71, 130, 127], deep: [22, 62, 81]
};
const SURFACE_SAMPLES = 32;
const NOISE_SPACING = 4;

function sampleSurfaceNoise(width: number, height: number, seed: string) {
    const noise = new Noise(`${seed}-scenery`);
    const cols = Math.ceil(width / NOISE_SPACING) + 2;
    const rows = Math.ceil(height / NOISE_SPACING) + 2;
    const tint = new Float32Array(cols * rows);
    const relief = new Float32Array(cols * rows);
    for (let row = 0; row < rows; row++) {
        const y = row * NOISE_SPACING;
        for (let col = 0; col < cols; col++) {
            const x = col * NOISE_SPACING;
            const i = row * cols + col;
            tint[i] = (noise.sample(x / 46, y / 39) - 0.5) * 32 +
                (noise.sample(x / 5.6, y / 5.6) - 0.5) * 14;
            relief[i] = noise.sample((x - 2.2) / 14, (y - 3.8) / 17) - noise.sample(x / 14, y / 17);
        }
    }
    return { cols, tint, relief };
}

/** A single texture contains the terrain. Each tile owns its silhouettes and shadows. */
export function paintTerrain(
    ctx: Canvas, width: number, height: number, tiles: readonly SceneryTile[], radius: number,
    seed: string, settlementTiles: ReadonlySet<SceneryTile>
) {
    ctx.fillStyle = '#0a1b22';
    ctx.fillRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const field = sampleSurfaceNoise(width, height, seed);
    const halfHeight = Math.sqrt(3) * radius / 2;
    const corners = Array.from({ length: 6 }, (_, i): Point => [
        Math.cos(i * Math.PI / 3) * radius, Math.sin(i * Math.PI / 3) * radius
    ]);
    const surface = document.createElement('canvas');
    surface.width = surface.height = SURFACE_SAMPLES;
    const brush = surface.getContext('2d')!;
    const pixels = brush.createImageData(SURFACE_SAMPLES, SURFACE_SAMPLES);
    for (const tile of tiles) {
        ctx.save();
        ctx.translate(tile.x, tile.y);
        // A narrow underpaint closes antialias seams between adjacent hexes.
        polygon(ctx, corners.map(([x, y]) => [x * 1.024, y * 1.024]), colorFor(tile));
        polygon(ctx, corners);
        ctx.clip();
        groundSurface(brush, pixels, tile, field, radius);
        ctx.drawImage(surface, -radius, -halfHeight, 2 * radius, 2 * halfHeight);
        const rng = new SeededRandom(`${seed}:${tile.col}:${tile.row}:scenery`);
        if (tile.terrain === 'Water') paintWater(ctx, tile, rng);
        else if (tile.terrain === 'Mountain') {
            if (tile.isMountainPass) {
                rockMass(ctx, -14, -5, 14, 12, 0.5, rng);
                rockMass(ctx, 15, 9, 11, 10, 0.4, rng);
            } else {
                paintRidge(ctx, tile, rng);
            }
        } else {
            paintGroundCover(ctx, tile, rng);
            if (tile.terrain === 'Forest') paintWoodland(ctx, tile, rng, settlementTiles.has(tile));
        }
        ctx.restore();
    }
}

function surfaceColor(tile: SceneryTile) {
    if (tile.terrain === 'Water') return ground.deep.map((v, i) => mix(v, ground.tide[i], 0.46 - tile.waterDepth * 0.37));
    if (tile.terrain === 'Mountain') {
        const soil = tile.isMountainPass ? [142, 127, 90] : [88, 88, 77];
        return ground.rock.map((v, i) => mix(v, soil[i], tile.isMountainPass ? 0.76 : 0.43));
    }
    return ground.loam.map((v, i) => {
        const dry = mix(v, ground.meadow[i], clamp((tile.elevation - 0.39) * 1.2 + 0.25));
        return mix(dry, ground.wet[i], clamp((tile.moisture - 0.32) * 1.5 + (tile.terrain === 'Forest' ? 0.18 : 0)));
    });
}

function colorFor(tile: SceneryTile) {
    return `rgb(${surfaceColor(tile).map(Math.round).join(',')})`;
}

function groundSurface(
    brush: Canvas, pixels: ImageData, tile: SceneryTile, field: ReturnType<typeof sampleSurfaceNoise>, radius: number
) {
    const rgb = surfaceColor(tile), data = pixels.data;
    const water = tile.terrain === 'Water';
    const rock = tile.terrain === 'Mountain' && !tile.isMountainPass;
    const rise = water ? 0 : tile.slope * 17 + Math.max(0, tile.elevation - 0.5) * 30;
    for (let row = 0; row < SURFACE_SAMPLES; row++) {
        const localY = (row / (SURFACE_SAMPLES - 1) - 0.5) * radius * Math.sqrt(3);
        const y = (localY + tile.y) / NOISE_SPACING;
        const sourceRow = Math.floor(y);
        const fy = y - sourceRow;
        for (let col = 0; col < SURFACE_SAMPLES; col++) {
            const localX = (col / (SURFACE_SAMPLES - 1) - 0.5) * radius * 2;
            const x = (localX + tile.x) / NOISE_SPACING;
            const sourceCol = Math.floor(x);
            const fx = x - sourceCol;
            const i = sourceRow * field.cols + sourceCol;
            const j = i + field.cols;
            const tint = mix(mix(field.tint[i], field.tint[i + 1], fx), mix(field.tint[j], field.tint[j + 1], fx), fy);
            const relief = mix(mix(field.relief[i], field.relief[i + 1], fx), mix(field.relief[j], field.relief[j + 1], fx), fy);
            const fine = ((col * 97 + row * 89 + col * row * 27) % 37 - 18) / 18;
            const light = tint + fine * 4 + relief * (17 + rise) -
                rise * clamp(localY / radius * 0.6 + localX / radius * 0.3);
            // Weathered scree softens the ridge boundary inside the tile's
            // footprint. Its color is independent of unexplored neighbors.
            const edgeRoom = Math.min(radius * Math.sqrt(3) / 2 - Math.abs(localY),
                radius - Math.abs(localX) - Math.abs(localY) / Math.sqrt(3));
            const scree = rock ? clamp((7 - edgeRoom + tint * 0.4) / 7) * 0.55 : 0;
            const offset = (row * SURFACE_SAMPLES + col) * 4;
            data[offset] = mix(rgb[0], 117, scree) + light;
            data[offset + 1] = mix(rgb[1], 122, scree) + light;
            data[offset + 2] = mix(rgb[2], 92, scree) + light;
            data[offset + 3] = 255;
        }
    }
    brush.putImageData(pixels, 0, 0);
}

function paintRidge(ctx: Canvas, tile: SceneryTile, rng: SeededRandom) {
    const crest = 15 + clamp((tile.elevation - 0.55) * 3) * 17 + tile.slope * 7;
    const mass = rng.range(20, 32);
    const x = rng.range(-6, 6);
    const y = rng.range(4, 12);
    const tilt = rng.range(-0.28, 0.28);
    ctx.save();
    ctx.rotate(tilt);
    ellipse(ctx, 4, 4, 22, 16, '#484b3d72', tilt);
    const shoulders = [
        { x: x - rng.range(8, 17), y: y - rng.range(2, 10), width: mass * rng.range(0.53, 0.82) },
        { x: x + rng.range(8, 17), y: y - rng.range(3, 12), width: mass * rng.range(0.5, 0.82) }
    ].sort((a, b) => a.y - b.y);
    for (const shoulder of shoulders) {
        rockMass(ctx, shoulder.x, shoulder.y, shoulder.width, crest * rng.range(0.45, 0.91), tile.elevation - 0.035, rng);
    }
    rockMass(ctx, x, y, mass, crest * rng.range(0.78, 1.15), tile.elevation, rng);
    if (tile.slope > 0.3) {
        for (let stone = 0; stone < 8; stone++) {
            const sx = rng.range(-22, 22), sy = rng.range(11, 23), size = rng.range(0.8, 2.7);
            polygon(ctx, [[sx - size, sy], [sx, sy - size], [sx + size * 1.3, sy + 0.5], [sx, sy + 1.6]], '#ada190');
        }
    }
    ctx.restore();
}

function rockMass(ctx: Canvas, x: number, y: number, width: number, height: number, elevation: number, rng: SeededRandom) {
    const a: Point = [x - width * 0.68, y + 5], b: Point = [x + width * 0.67, y + 4];
    const foot: Point = [x + width * 0.16, y + height * 0.23];
    const peak: Point = [x + width * rng.range(-0.23, 0.06), y - height];
    const shoulder: Point = [x + width * rng.range(0.17, 0.41), y - height * rng.range(0.46, 0.75)];
    const fold: Point = [x - width * 0.38, y - height * 0.49];
    const seam: Point = [x + width * 0.04, y - height * 0.46];
    polygon(ctx, [a, peak, shoulder, b, foot].map(([u, v]) => [u + 7, v + 7]), '#202b2caf');
    polygon(ctx, [a, fold, peak, seam, foot], '#a19a84');
    polygon(ctx, [peak, shoulder, b, foot, seam], '#555c57');
    polygon(ctx, [peak, seam, foot, [x - width * 0.12, y + 5], fold], '#b4a68a');
    polygon(ctx, [seam, shoulder, b, foot], '#68675f');
    polygon(ctx, [a, [x - width * 0.29, y - 4], foot, b, [x + width * 0.11, y + 10]], '#6f715c');
    if (elevation > 0.81 && height > 19) {
        polygon(ctx, [peak, [peak[0] - width * 0.14, peak[1] + height * 0.32],
            [seam[0] - 1, seam[1] - height * 0.11], seam, shoulder], '#ded9c3');
        polygon(ctx, [peak, seam, shoulder], '#a6ada8');
    }
    for (let i = 0; i < 4; i++) {
        const shift = rng.range(0.12, 0.92);
        const start: Point = [mix(peak[0], b[0], shift), mix(peak[1], b[1], shift)];
        line(ctx, [start, [start[0] - width * 0.12, start[1] + height * 0.18],
            [start[0] - width * 0.15, start[1] + height * 0.23]], 'rgba(26,35,33,.22)', 0.65);
    }
}

function paintWoodland(ctx: Canvas, tile: SceneryTile, rng: SeededRandom, clearing: boolean) {
    const trees = Array.from({ length: clearing ? 13 : 26 }, () => ({
        x: rng.range(-23, 23), y: rng.range(-19, 23), r: rng.range(2.4, 6.4),
        conifer: tile.woodland === 'conifer' || (tile.woodland !== 'broadleaf' && rng.next() > 0.54),
        color: rng.int(0, 2)
    })).filter(tree => !clearing || Math.hypot(tree.x, tree.y * 1.25) > 15)
        .sort((a, b) => a.y - b.y);
    for (const { x, y, r } of trees) ellipse(ctx, x + r * 0.7, y + r * 0.9, r * 1.4, r * 0.56, '#192a1d73', 0.43);
    for (const { x, y, r, conifer, color } of trees) {
        line(ctx, [[x, y + 1], [x - 0.3, y - r]], '#473e2c', r * 0.28);
        if (conifer) {
            for (let level = 0; level < 3; level++) {
                const base = y - level * r * 0.49;
                const spread = r * (1 - level * 0.21);
                polygon(ctx, [[x, base - r * 1.6], [x + spread, base], [x, base + r * 0.2], [x - spread, base]], '#203e33');
                polygon(ctx, [[x, base - r * 1.6], [x - spread, base], [x, base + r * 0.1]], ['#406448','#58744b','#537359'][color]);
            }
        } else {
            ellipse(ctx, x, y - r * 0.66, r * 1.06, r * 0.83, '#2c4932');
            ellipse(ctx, x - r * 0.22, y - r, r * 0.83, r * 0.72, ['#638250','#778655','#4f7851'][color], -0.4);
            ellipse(ctx, x - r * 0.5, y - r * 1.2, r * 0.4, r * 0.25, '#a1a16c76', -0.36);
        }
    }
}

function paintGroundCover(ctx: Canvas, tile: SceneryTile, rng: SeededRandom) {
    if (tile.slope > 0.21 && rng.next() < 0.28 + tile.slope) {
        const hills = tile.slope > 0.44 ? 2 : 1;
        for (let i = 0; i < hills; i++) {
            const x = rng.range(-14, 14), y = rng.range(-10, 15), r = rng.range(10, 24);
            const ridge: Point[] = [
                [x - r, y + 4], [x - r * 0.57, y - r * 0.13], [x + r * 0.2, y - r * 0.29],
                [x + r * 0.9, y - r * 0.13], [x + r * 0.5, y + r * 0.23], [x - r * 0.4, y + r * 0.29]
            ];
            polygon(ctx, ridge.map(([u, v]) => [u + 2, v + 2]), '#3b503527');
            polygon(ctx, ridge, '#a9ad703a');
            line(ctx, ridge.slice(0, 4), '#c1bd8253', 0.8);
        }
    }
    for (let i = 0; i < 25; i++) {
        const x = rng.range(-27, 27), y = rng.range(-23, 23), r = rng.range(0.4, 1.5);
        if (i % 7 === 0 && tile.slope > 0.27) {
            polygon(ctx, [[x - r * 2, y], [x - r, y - r * 2], [x + r, y - r], [x + r * 2, y + r]], '#a99e7f');
        } else {
            line(ctx, [[x, y], [x - r, y - r * 1.9], [x - r * 1.6, y - r * 2]], i % 2 ? '#aeb17486' : '#4f653b99', 0.66);
        }
    }
}

function paintWater(ctx: Canvas, tile: SceneryTile, rng: SeededRandom) {
    for (let i = 0; i < 15; i++) {
        const x = rng.range(-29, 29), y = rng.range(-25, 25), length = rng.range(2, 10);
        const color = i % 3 ? 'rgba(140,195,181,.18)' : 'rgba(9,53,65,.23)';
        line(ctx, [[x, y], [x + length * 0.64, y - 0.65], [x + length, y]], color, 0.75 + tile.waterDepth * 0.35);
    }
}
