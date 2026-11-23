
import { SeededRandom } from './SeededRandom.ts';

export class Noise {
    private readonly permutation: Uint8Array;

    constructor(seed: string | number) {
        const random = new SeededRandom(seed);

        const values = Array.from(
            { length: 256 },
            (_, index) => index
        );

        const shuffled = random.shuffle(values);

        this.permutation = new Uint8Array(512);

        for (let i = 0; i < 512; i++) {
            this.permutation[i] = shuffled[i & 255];
        }
    }

    private fade(t: number): number {
        return t * t * t * (t * (t * 6 - 15) + 10);
    }

    private lerp(a: number, b: number, t: number): number {
        return a + t * (b - a);
    }

    private gradient(hash: number, x: number, y: number): number {
        switch (hash & 7) {
            case 0: return x + y;
            case 1: return -x + y;
            case 2: return x - y;
            case 3: return -x - y;
            case 4: return x;
            case 5: return -x;
            case 6: return y;
            default: return -y;
        }
    }

    /**
     * Samples smooth 2D noise.
     * Coordinates can be fractional or negative.
     * Returns a value approximately between 0 and 1.
     */
    sample(x: number, y: number): number {
        const floorX = Math.floor(x);
        const floorY = Math.floor(y);

        const xi = floorX & 255;
        const yi = floorY & 255;

        const xf = x - floorX;
        const yf = y - floorY;

        const u = this.fade(xf);
        const v = this.fade(yf);

        const aa = this.permutation[
            this.permutation[xi] + yi
        ];

        const ab = this.permutation[
            this.permutation[xi] + yi + 1
        ];

        const ba = this.permutation[
            this.permutation[xi + 1] + yi
        ];

        const bb = this.permutation[
            this.permutation[xi + 1] + yi + 1
        ];

        const top = this.lerp(
            this.gradient(aa, xf, yf),
            this.gradient(ba, xf - 1, yf),
            u
        );

        const bottom = this.lerp(
            this.gradient(ab, xf, yf - 1),
            this.gradient(bb, xf - 1, yf - 1),
            u
        );

        const result = this.lerp(top, bottom, v);

        return Math.max(0, Math.min(1, 0.5 + result * 0.5));
    }

    /**
     * Combines multiple noise layers.
     * Higher octaves introduce finer geographical detail.
     */
    fractal(
        x: number,
        y: number,
        octaves = 4,
        persistence = 0.5,
        lacunarity = 2
    ): number {
        if (octaves < 1 || !Number.isInteger(octaves)) {
            throw new Error('Octaves must be a positive integer.');
        }

        if (persistence <= 0 || persistence > 1) {
            throw new Error('Persistence must be greater than 0 and at most 1.');
        }

        if (lacunarity <= 1) {
            throw new Error('Lacunarity must be greater than 1.');
        }

        let total = 0;
        let amplitude = 1;
        let frequency = 1;
        let maxAmplitude = 0;

        for (let i = 0; i < octaves; i++) {
            total += this.sample(
                x * frequency,
                y * frequency
            ) * amplitude;

            maxAmplitude += amplitude;

            amplitude *= persistence;
            frequency *= lacunarity;
        }

        return total / maxAmplitude;
    }
}
