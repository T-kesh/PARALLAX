import { BlendModes } from 'phaser';
import type Phaser from 'phaser';
import type { AtmosphereState } from '../../atmosphere/LocalAtmosphere.ts';
import { WORLD_HEIGHT, WORLD_WIDTH, type Point } from '../../founding/Clearing.ts';
import {
    actorLight, GROUND, hearthLight, shadowTransform, skyLight, type SceneryKind, type ShadowLight
} from '../../founding/Scenery.ts';
import { blendBase, paintGround, PATCH_HEIGHT, PATCH_WIDTH, softSpot } from './GroundDetail.ts';

type Image = Phaser.GameObjects.Image;
type Scene = Phaser.Scene;

const PAD = 8;
const BOOT_SHADOW = 'founding-contact-boots';
const ATLAS = 'founding-cast-shadows';
const SURFACE = 'founding-surface-';

function maskName(frame: Phaser.Textures.Frame) {
    if (frame.texture.key.startsWith(SURFACE)) return frame.name;
    return frame.texture.key + ':' + frame.name;
}

// Reuse the original frame's mask and dimensions, with the ground-facing
// edge weathered at load time. The source sprite sheet stays untouched.
function groundSurface(image: Image, kind: SceneryKind) {
    const { scene, frame } = image;
    const name = maskName(frame);
    const key = SURFACE + kind + '-' + name;
    if (!scene.textures.exists(key)) {
        const tex = scene.textures.createCanvas(key, 256, 256)!;
        tex.context.drawImage(frame.source.image as HTMLImageElement,
            frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, 256, 256);
        blendBase(tex.context, kind);
        tex.add(name, 0, 0, 0, 256, 256);
        tex.refresh();
    }
    image.setTexture(key, name);
}

// Bake the loaded scenery and animation frames into one shadow pass. A single
// sampler avoids interpolation of texture indices across skewed WebGL quads.
// Frame padding isolates neighbouring silhouettes during the soft blur.
export function prepareShadowAtlas(scene: Scene) {
    if (scene.textures.exists(ATLAS)) return;
    const frames = scene.textures.getTextureKeys()
        .filter(key => key.startsWith('founding-'))
        .flatMap(key => {
            const sheet = scene.textures.get(key);
            return sheet.getFrameNames().map(name => sheet.get(name));
        })
        .sort((a, b) => b.cutHeight - a.cutHeight);
    const width = 1024;
    let left = 0, top = 0, rowHeight = 0;
    const slots = frames.map(frame => {
        const w = Math.ceil(frame.cutWidth / 2) + PAD * 2;
        const h = Math.ceil(frame.cutHeight / 2) + PAD * 2;
        if (left + w > width) {
            left = 0;
            top += rowHeight;
            rowHeight = 0;
        }
        const slot = { frame, x: left, y: top, w, h };
        left += w;
        rowHeight = Math.max(rowHeight, h);
        return slot;
    });
    const canvas = scene.textures.createCanvas(ATLAS, width, top + rowHeight)!;
    const ctx = canvas.context;
    for (const { frame, x, y, w, h } of slots) {
        ctx.filter = frame.cutWidth >= 256 ? 'blur(2.6px)' : 'blur(1.1px)';
        // Leave the painted wisp of chimney smoke out of the cottage's shadow.
        const skip = maskName(frame) === 'founding-structures:2' ? 40 : 0;
        ctx.drawImage(frame.source.image as HTMLImageElement,
            frame.cutX, frame.cutY + skip, frame.cutWidth, frame.cutHeight - skip,
            x + PAD, y + PAD + skip / 2, frame.cutWidth / 2, (frame.cutHeight - skip) / 2);
        canvas.add(maskName(frame), 0, x, y, w, h);
    }
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#243048';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    canvas.refresh();
}

/** Project a sprite around its fixed base. Only transforms change as the sun moves. */
class Cast {
    readonly root: Phaser.GameObjects.Container;
    private readonly mask: Image;
    private source?: Phaser.Textures.Frame;

    constructor(scene: Scene, image: Image) {
        this.mask = scene.add.image(0, 0, ATLAS, maskName(image.frame)).setBlendMode(BlendModes.MULTIPLY);
        this.root = scene.add.container(image.x, image.y, [this.mask])
            .setDepth(1).setBlendMode(BlendModes.MULTIPLY).setVisible(false);
    }

    project(image: Image, foot: Point, light: ShadowLight, height = 1) {
        const visible = light.opacity > 0.008 && Math.abs(light.dy * height) > 0.012;
        this.root.setVisible(visible);
        if (!visible) return;
        const mask = this.mask;
        if (this.source !== image.frame) {
            this.source = image.frame;
            mask.setFrame(maskName(image.frame));
            mask.setDisplayOrigin(mask.width / 2, PAD + image.displayOriginY / 2);
        }
        const t = shadowTransform(light.dx * height, light.dy * height);
        this.root.setPosition(foot.x, foot.y).setAlpha(light.opacity)
            .setRotation(t.parent).setScale(t.scaleX, t.scaleY);
        mask.setFlipX(image.flipX).setScale(image.scaleX * 2, image.scaleY * 2).setRotation(t.child);
    }
}

/** An actor's boots stay on the ground independently of sprite bob and stride. */
export class ActorShadow {
    private readonly contact: Image;
    private readonly sky: Cast;
    private readonly fire: Cast;
    private shade = 0;
    private warmth = 0;

    constructor(private readonly image: Image) {
        const scene = image.scene;
        if (!scene.textures.exists(BOOT_SHADOW)) {
            const tex = scene.textures.createCanvas(BOOT_SHADOW, 80, 36)!;
            softSpot(tex.context, 40, 18, 40, 18, '#181407', 0.62);
            softSpot(tex.context, 40, 18, 25, 9, '#0f100d', 0.8);
            tex.refresh();
        }
        this.contact = scene.add.image(image.x, image.y, BOOT_SHADOW).setDepth(4.8).setVisible(false);
        this.sky = new Cast(scene, image);
        this.fire = new Cast(scene, image);
    }

    update(foot: Point, w: number, h: number, sunlight: ShadowLight, fire: Point | undefined,
           glow: number, standing = 1) {
        this.contact.setVisible(true).setPosition(foot.x, foot.y - 2 - (1 - standing) * 6)
            .setDisplaySize(w * 1.55, h * 1.85).setRotation(-0.28 * (1 - standing));
        this.sky.project(this.image, foot, sunlight, standing);
        if (fire) {
            const local = hearthLight(fire, foot, glow);
            this.fire.project(this.image, foot, local, standing);
            this.warmth = local.opacity;
        } else {
            this.fire.root.setVisible(false);
            this.warmth = 0;
        }
    }

    receiveLight(tint: number, shade: number, ms: number) {
        this.shade += (shade - this.shade) * (1 - Math.exp(-ms / 85));
        this.image.setTint(actorLight(tint, this.shade, this.warmth));
    }
}

// Phaser's Canvas renderer ignores sprite tints. Apply the sky colour once
// over the landscape, preserving warm pools around fires and windows.
export class CanvasLightMap {
    private readonly texture: Phaser.Textures.CanvasTexture;

    constructor(scene: Scene) {
        const key = 'founding-canvas-light';
        const scale = 4;
        this.texture = scene.textures.exists(key)
            ? scene.textures.get(key) as Phaser.Textures.CanvasTexture
            : scene.textures.createCanvas(key, Math.ceil(WORLD_WIDTH / scale), Math.ceil(WORLD_HEIGHT / scale))!;
        this.texture.context.setTransform(1 / scale, 0, 0, 1 / scale, 0, 0);
        scene.add.image(0, 0, key).setOrigin(0).setScale(scale).setDepth(1950).setBlendMode(BlendModes.MULTIPLY);
    }

    apply(state: AtmosphereState, lamps: readonly { sprite: Image }[], fire?: Point) {
        const ctx = this.texture.context;
        ctx.fillStyle = '#' + state.groundTint.toString(16).padStart(6, '0');
        ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        if (fire) softSpot(ctx, fire.x, fire.y, 145, 98, '#ffb768', state.hearthGlow * 0.91);
        for (const { sprite } of lamps) {
            softSpot(ctx, sprite.x, sprite.y, sprite.displayWidth, sprite.displayHeight,
                '#ffc881', state.windowGlow * 0.84);
        }
        this.texture.refresh();
    }
}

// A small coverage map allows the player to walk behind transparent parts of
// a sprite without the entire object fading. No pixel reads in the update loop.
const coverage = new WeakMap<Phaser.Textures.Frame, Uint8ClampedArray>();
const SAMPLES = 32;
function coverageMap(frame: Phaser.Textures.Frame) {
    const existing = coverage.get(frame);
    if (existing) return existing;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SAMPLES;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(frame.source.image as HTMLImageElement, frame.cutX, frame.cutY,
        frame.cutWidth, frame.cutHeight, 0, 0, SAMPLES, SAMPLES);
    const pixels = ctx.getImageData(0, 0, SAMPLES, SAMPLES).data;
    coverage.set(frame, pixels);
    return pixels;
}

/** Owns the artwork, ground contact and projected shade as a single prop. */
export class GroundedProp {
    private readonly patch: Image;
    private readonly cast?: Cast;
    private readonly pixels: Uint8ClampedArray;
    private readonly phase: number;

    constructor(readonly image: Image, readonly kind: SceneryKind) {
        const scene = image.scene;
        const profile = GROUND[kind];
        groundSurface(image, kind);
        const key = 'founding-contact-' + kind;
        if (!scene.textures.exists(key)) {
            const canvas = scene.textures.createCanvas(key, PATCH_WIDTH, PATCH_HEIGHT)!;
            paintGround(canvas.context, kind);
            canvas.refresh();
        }
        image.setOrigin(0.5, profile.pivot / 256);
        this.patch = scene.add.image(image.x, image.y, key)
            .setScale(image.scaleX, image.scaleY).setFlipX(image.flipX).setDepth(0);
        this.pixels = coverageMap(image.frame);
        this.phase = image.x * 0.034 + image.y * 0.015;
        if (profile.heightFactor) this.cast = new Cast(scene, image);
    }

    light(state: AtmosphereState, tint: number) {
        this.image.setTint(tint);
        this.patch.setTint(state.groundTint);
        this.cast?.project(this.image, this.image, skyLight(state), GROUND[this.kind].heightFactor);
    }

    private covers(x: number, y: number) {
        const image = this.image;
        const u = Math.floor((0.5 + (x - image.x) / image.displayWidth * (image.flipX ? -1 : 1)) * SAMPLES);
        const v = Math.floor((image.originY + (y - image.y) / image.displayHeight) * SAMPLES);
        if (u < 0 || v < 0 || u >= SAMPLES || v >= SAMPLES) return false;
        return this.pixels[(v * SAMPLES + u) * 4 + 3] > 100;
    }

    /** Invert the light projection to sample shade at a passing actor's feet. */
    shades(x: number, y: number, sun: ShadowLight) {
        const dy = y - this.image.y;
        if (dy <= 0 || !this.cast) return false;
        const height = dy / (sun.dy * GROUND[this.kind].heightFactor);
        if (height > this.image.displayHeight) return false;
        return this.covers(x - dy * sun.dx / sun.dy, this.image.y - height);
    }

    update(player: Image, ms: number, time: number) {
        const image = this.image;
        // Rotate from the root, never from the middle of the crown.
        if (this.kind === 'oak' || this.kind === 'fern') {
            const breeze = Math.sin(time * 0.0014 + this.phase) + 0.4 * Math.sin(time * 0.0023 + this.phase);
            image.setRotation(breeze * (this.kind === 'oak' ? 0.005 : 0.018));
        }
        const behind = player.depth < image.depth;
        const obscured = behind && (this.covers(player.x, player.y - 52) || this.covers(player.x, player.y - 31));
        const goal = obscured ? 0.39 : 1;
        if (image.alpha !== goal) {
            const alpha = goal + (image.alpha - goal) * Math.exp(-ms / 76);
            image.setAlpha(Math.abs(alpha - goal) < 0.004 ? goal : alpha);
        }
    }

    destroy() {
        this.cast?.root.destroy();
        this.patch.destroy();
        this.image.destroy();
    }
}
