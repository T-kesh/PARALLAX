import type { AtmosphereState } from '../atmosphere/LocalAtmosphere.ts';
import { project, size, type Building, type Point } from './Clearing.ts';

// Measurements in the unscaled 256px art frames. The pivot is the point where
// vertical objects meet the ground plane. Roots, stones and steps extend past it.
type Contact = [x: number, y: number, radiusX: number, radiusY: number, tilt?: number];
export interface GroundProfile {
    pivot: number;
    heightFactor: number;
    material: 'leaf' | 'soil' | 'ash' | 'chips' | 'stone';
    contacts: Contact[];
}

export const GROUND = {
    oak: {
        pivot: 218, heightFactor: 1, material: 'leaf',
        contacts: [[127, 226, 106, 29], [127, 217, 55, 23], [126, 241, 64, 14]]
    },
    tents: {
        pivot: 211, heightFactor: 0.85, material: 'soil',
        contacts: [[82, 225, 88, 29, -0.18], [169, 184, 86, 27, -0.2]]
    },
    sign: { pivot: 247, heightFactor: 1, material: 'soil', contacts: [[127, 248, 66, 22]] },
    rock: {
        pivot: 216, heightFactor: 0.55, material: 'stone',
        contacts: [[125, 216, 122, 34, -0.09], [79, 230, 66, 17]]
    },
    log: {
        pivot: 190, heightFactor: 0.32, material: 'leaf',
        contacts: [[127, 188, 134, 26, -0.45], [52, 227, 47, 22, -0.32]]
    },
    fern: { pivot: 222, heightFactor: 0.43, material: 'leaf', contacts: [[127, 224, 126, 29]] },
    stump: {
        pivot: 221, heightFactor: 0.62, material: 'leaf',
        contacts: [[126, 222, 123, 31], [162, 237, 65, 14]]
    },
    wagon: {
        pivot: 228, heightFactor: 0.79, material: 'soil',
        contacts: [[130, 217, 127, 32, -0.17], [137, 249, 35, 11], [220, 214, 34, 10],
            [49, 226, 32, 12], [25, 237, 34, 7, -0.4]]
    },
    fire: { pivot: 209, heightFactor: 0, material: 'ash', contacts: [[124, 224, 131, 42]] },
    scaffold: {
        pivot: 222, heightFactor: 0.83, material: 'chips',
        contacts: [[124, 220, 132, 34], [79, 236, 77, 17, 0.22], [177, 228, 81, 19, -0.4]]
    },
    dwelling: {
        pivot: 228, heightFactor: 0.89, material: 'soil',
        contacts: [[126, 218, 126, 39], [90, 241, 82, 14, 0.2], [183, 237, 73, 16, -0.32]]
    },
    loft: {
        pivot: 236, heightFactor: 1, material: 'soil',
        contacts: [[119, 232, 112, 29], [119, 248, 111, 13, -0.04]]
    },
    garden: {
        pivot: 209, heightFactor: 0.32, material: 'soil',
        contacts: [[123, 194, 136, 52], [88, 232, 96, 19, 0.27], [211, 220, 52, 17, -0.71]]
    },
    yard: {
        pivot: 215, heightFactor: 0.73, material: 'chips',
        contacts: [[128, 187, 137, 38, -0.12], [130, 233, 82, 27], [31, 207, 42, 18]]
    }
} as const satisfies Record<string, GroundProfile>;

export type SceneryKind = keyof typeof GROUND;

/** Keep the front sill inside the blocked cells when a plan is turned. */
export function buildingPlacement(b: Building, scaffold: boolean) {
    const kind = scaffold ? 'scaffold' : b.kind === 'dwelling' && b.level === 2 ? 'loft' : b.kind;
    const dim = size(b);
    const centre = project({ x: b.x + dim.w / 2, y: b.y + dim.h / 2 });
    const front = project({ x: b.x + dim.w / 2, y: b.y + dim.h });
    const width = { wagon: 171, fire: 72, dwelling: 171, garden: 155, yard: 141 }[b.kind];
    const aspect = scaffold ? (b.work ? 1 : 0.79) :
        { wagon: 0.87, fire: 1, dwelling: 1.04, garden: 0.68, yard: 0.85 }[b.kind];
    const w = Math.min(width, dim.w * 49 + dim.h * 12 + 12) * (scaffold ? 0.97 : 1);
    const h = (b.turned ? (width + w) / 2 : w) * aspect;
    const x = (centre.x + front.x) / 2;
    const y = front.y - (1 - GROUND[kind].pivot / 256) * h;
    return { kind, x, y, w, h, depth: front.y - 3 } as const;
}

/** Horizontal and vertical displacement per pixel of height above the soil. */
export interface ShadowLight {
    dx: number;
    dy: number;
    opacity: number;
}

export function skyLight(state: Pick<AtmosphereState, 'shadowAlpha' | 'shadowOffsetX'>): ShadowLight {
    const dx = Math.max(-0.84, Math.min(0.84, state.shadowOffsetX * 0.073));
    return {
        dx,
        dy: 0.33 + Math.abs(dx) * 0.17,
        opacity: Math.min(0.52, state.shadowAlpha * 0.56)
    };
}

/** A torch or hearth casts away from its centre, fading at the edge of the pool. */
export function hearthLight(light: Point, foot: Point, intensity: number): ShadowLight {
    const x = foot.x - light.x;
    const y = (foot.y - light.y) * 1.45;
    const distance = Math.hypot(x, y);
    const reach = Math.max(0, 1 - distance / 164);
    const scale = Math.min(1.1, distance / 69) / Math.max(1, distance);
    return { dx: x * scale, dy: y * scale * 0.61, opacity: intensity * reach * 0.58 };
}

/** Cool the shaded side and bring warm colour back inside the firelight. */
export function actorLight(tint: number, shade: number, warmth: number): number {
    const channel = (value: number, cool: number, warm: number) =>
        Math.min(255, Math.round((value & 255) * (1 - shade * cool) + warmth * warm));
    return channel(tint >> 16, 0.59, 210) << 16 |
        channel(tint >> 8, 0.48, 82) << 8 |
        channel(tint, 0.31, 8);
}

/**
 * Phaser images support rotation and scaling. Factor the shear into a parent
 * rotation/scale and a child rotation so Canvas and WebGL project identically.
 * The horizontal axis stays fixed. A point h above the pivot lands at (dx*h, dy*h).
 */
export function shadowTransform(dx: number, dy: number) {
    const a = Math.atan2(dx, 1 - dy);
    const b = Math.atan2(-dx, 1 + dy);
    const u = Math.hypot(1 - dy, dx) / 2;
    const v = Math.hypot(1 + dy, dx) / 2;
    return { parent: (a + b) / 2, child: (a - b) / 2, scaleX: u + v, scaleY: u - v };
}
