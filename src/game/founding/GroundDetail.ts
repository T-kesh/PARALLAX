import { GROUND, type GroundProfile, type SceneryKind } from '../../founding/Scenery.ts';
import { SeededRandom } from '../../world/SeededRandom.ts';

// A patch is centred directly below the object's pivot. The apron beyond
// the frame gives the soil, soft shadow and scattered debris room to taper.
export const PATCH_WIDTH = 416;
export const PATCH_HEIGHT = 224;
const palette = {
    leaf: ['#493d20', '#a36324', '#dcaa45', '#949039'],
    soil: ['#744827', '#906134', '#c69b5b', '#b68b4f'],
    ash: ['#291f19', '#5f5041', '#b19a7c', '#413526'],
    chips: ['#674023', '#bc8345', '#edc787', '#b07d43'],
    stone: ['#554c2b', '#7b7050', '#b8a474', '#787339']
};

export function softSpot(
    ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number,
    colour: string, opacity: number, angle = 0
) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(rx, ry);
    const falloff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    falloff.addColorStop(0, colour);
    falloff.addColorStop(0.43, colour + 'be');
    falloff.addColorStop(1, colour + '00');
    ctx.globalAlpha = opacity;
    ctx.fillStyle = falloff;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
}

/** Draw once per material/shape, in the same local coordinates as the painted frame. */
export function paintGround(ctx: CanvasRenderingContext2D, kind: SceneryKind) {
    const profile: GroundProfile = GROUND[kind];
    const rng = new SeededRandom(kind);
    const mat = profile.material;
    const colours = palette[mat];
    const undergrowth = mat === 'leaf' || mat === 'stone';
    const width = kind === 'sign' ? 72 : kind === 'oak' ? 138 : 125;
    const depth = kind === 'sign' ? 22 : kind === 'log' ? 37 : 49;
    const slope = kind === 'log' ? -0.45 : kind === 'tents' ? -0.25 : 0;
    ctx.save();
    ctx.translate(PATCH_WIDTH / 2, PATCH_HEIGHT / 2);
    ctx.rotate(slope);
    // Layer small irregular stains over a broad bed of trampled earth.
    softSpot(ctx, 0, 5, width * 1.49, depth * 1.82, colours[0], 0.5);
    for (let i = 0; i < 65; i++) {
        const angle = rng.range(0, Math.PI * 2);
        const r = Math.sqrt(rng.next());
        softSpot(ctx, Math.cos(angle) * r * width, Math.sin(angle) * r * depth + 7,
            rng.range(14, 51), rng.range(7, 22), rng.pick(colours), rng.range(0.08, 0.26));
    }
    // Area shadow under the object, then narrow contacts at wheel rims, sills and roots.
    ctx.save();
    ctx.rotate(-slope);
    ctx.translate(-128, -profile.pivot);
    for (const [x, y, rx, ry, tilt = 0] of profile.contacts) {
        softSpot(ctx, x, y + 2, rx * 1.18, ry * 1.31, '#211e11', 0.46, tilt);
        softSpot(ctx, x, y + 1, rx, ry * 0.72, '#140f0b', 0.78, tilt);
    }
    ctx.restore();

    // Local edge texture: tiny stones, fallen leaves, wood chips and tufts of grass.
    const chips = mat === 'chips';
    const count = kind === 'sign' ? 38 : chips ? 190 : 123;
    for (let i = 0; i < count; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = rng.range(0.69, 1.34);
        const x = r * width * Math.cos(a);
        const y = r * depth * Math.sin(a) + 4;
        const len = rng.range(0.7, undergrowth || chips ? 4.4 : 3.2);
        ctx.globalAlpha = rng.range(0.22, 0.66);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rng.range(-0.8, 0.8));
        for (let j = 1; j >= 0; j--) {
            ctx.fillStyle = j ? '#342514' : rng.pick(colours);
            ctx.beginPath();
            ctx.ellipse(0, j * 1.2, len, len * (chips ? 0.22 : 0.46), 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        if (mat === 'ash' || i % (undergrowth ? 5 : 11) !== 0) continue;
        for (let blade = 0; blade < 7; blade++) {
            const lean = rng.range(-7, 7);
            ctx.fillStyle = rng.pick(['#454722', '#7b7b2e', '#b3a443', '#c9b65d']);
            ctx.beginPath();
            ctx.moveTo(x - 1, y);
            ctx.quadraticCurveTo(x + lean * 0.5, y - 5, x + lean, y - rng.range(4, 15));
            ctx.lineTo(x + 1, y);
            ctx.fill();
        }
    }
    ctx.restore();
}

/** Let grass cross the lower silhouette instead of outlining the cutout. */
export function blendBase(ctx: CanvasRenderingContext2D, kind: SceneryKind) {
    const rng = new SeededRandom('edge-' + kind);
    const natural = GROUND[kind].material === 'leaf' || kind === 'rock';
    const pixels = ctx.getImageData(0, 0, 256, 256).data;
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const gradient = ctx.createLinearGradient(0, GROUND[kind].pivot - 34, 0, 256);
    gradient.addColorStop(0, '#251d0c00');
    gradient.addColorStop(1, natural ? '#251d0c85' : '#251d0c52');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    ctx.restore();
    if (kind === 'fire' || kind === 'wagon' || kind === 'sign') return;

    ctx.save();
    for (let x = 6; x < 251; x += rng.int(4, natural ? 11 : 19)) {
        let y = 255;
        while (y > 145 && pixels[(y * 256 + x) * 4 + 3] < 118) y--;
        if (y <= 145 || (kind === 'oak' && y < 207)) continue;
        if (!natural && x > 72 && x < 157) continue;
        const height = rng.range(4, natural ? 17 : 10);
        const base = Math.min(255, y + 2);
        for (let i = 0; i < 10; i++) {
            const start = x + rng.range(-4, 4);
            const end = start + rng.range(-height * 0.8, height * 0.8);
            ctx.globalAlpha = rng.range(0.45, 0.92);
            ctx.fillStyle = rng.pick(['#403b15', '#696522', '#868432', '#a79d3f']);
            ctx.beginPath();
            ctx.moveTo(start - 1, base);
            ctx.quadraticCurveTo(start, base - height * 0.47, end, base - height * rng.range(0.48, 1));
            ctx.lineTo(start + 0.8, base);
            ctx.fill();
        }
    }
    ctx.restore();
}
