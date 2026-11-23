
export class SeededRandom {
    private state: number;
    public readonly seed: string | number;

    constructor(seed: string | number) {
        this.seed = seed;
        this.state = this.hashSeed(seed);
    }

    /**
     * Converts a string or number seed into a 32-bit integer.
     * This ensures that the same seed always produces the same
     * initial random state.
     */
    private hashSeed(seed: string | number): number {
        const input = String(seed);

        let hash = 2166136261;

        for (let i = 0; i < input.length; i++) {
            hash ^= input.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }

        return hash >>> 0;
    }

    /**
     * Generates a deterministic random number between 0 (inclusive)
     * and 1 (exclusive).
     */
    next(): number {
        let t = this.state += 0x6D2B79F5;

        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /**
     * Generates a random number between min and max.
     */
    range(min: number, max: number): number {
        if (min > max) {
            throw new Error("Minimum cannot be greater than maximum.");
        }

        return min + this.next() * (max - min);
    }

    /**
     * Generates a random integer between min and max,
     * including both endpoints.
     */
    int(min: number, max: number): number {
        if (!Number.isInteger(min) || !Number.isInteger(max)) {
            throw new Error("Minimum and maximum must be integers.");
        }

        if (min > max) {
            throw new Error("Minimum cannot be greater than maximum.");
        }

        return Math.floor(this.next() * (max - min + 1)) + min;
    }

    /**
     * Returns true with the specified probability.
     * Example: chance(0.25) gives a 25% probability.
     */
    chance(probability: number): boolean {
        if (probability < 0 || probability > 1) {
            throw new Error("Probability must be between 0 and 1.");
        }

        return this.next() < probability;
    }

    /**
     * Selects a random element from an array.
     */
    pick<T>(items: T[]): T {
        if (items.length === 0) {
            throw new Error("Cannot pick from an empty array.");
        }

        return items[this.int(0, items.length - 1)];
    }

    /**
     * Returns a shuffled copy of an array.
     * The original array is not modified.
     */
    shuffle<T>(items: T[]): T[] {
        const result = [...items];

        for (let i = result.length - 1; i > 0; i--) {
            const j = this.int(0, i);

            [result[i], result[j]] = [result[j], result[i]];
        }

        return result;
    }
}
