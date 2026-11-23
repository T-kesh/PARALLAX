export interface HexCoordinate {
    col: number;
    row: number;
}

export type HexDirection = 0 | 1 | 2 | 3 | 4 | 5;

export interface HexNeighbor<T> {
    direction: HexDirection;
    tile: T;
}

const DIRECTIONS: readonly HexDirection[] = [0, 1, 2, 3, 4, 5];

const EVEN_COLUMN_OFFSETS: readonly (readonly [number, number])[] = [
    [0, -1],
    [1, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
    [-1, -1]
];

const ODD_COLUMN_OFFSETS: readonly (readonly [number, number])[] = [
    [0, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0]
];

export class HexGrid<T extends HexCoordinate> {
    readonly width: number;
    readonly height: number;
    private readonly tilesByCoordinate: (T | undefined)[];
    private readonly neighborsByCoordinate: readonly T[][];
    private readonly neighborEntriesByCoordinate: readonly HexNeighbor<T>[][];

    constructor(
        width: number,
        height: number,
        tiles: readonly T[]
    ) {
        if (
            !Number.isInteger(width) ||
            !Number.isInteger(height) ||
            width < 1 ||
            height < 1
        ) {
            throw new Error('Hex grid dimensions must be positive integers.');
        }

        this.width = width;
        this.height = height;
        this.tilesByCoordinate = new Array<T | undefined>(width * height)
            .fill(undefined);

        for (const tile of tiles) {
            if (
                !Number.isInteger(tile.col) ||
                !Number.isInteger(tile.row) ||
                tile.col < 0 ||
                tile.col >= width ||
                tile.row < 0 ||
                tile.row >= height
            ) {
                throw new Error(
                    `Hex coordinate out of bounds: ${tile.col}, ${tile.row}.`
                );
            }

            const index = this.index(tile.col, tile.row);

            if (this.tilesByCoordinate[index]) {
                throw new Error(
                    `Duplicate hex coordinate: ${tile.col}, ${tile.row}.`
                );
            }

            this.tilesByCoordinate[index] = tile;
        }

        const neighborLists: T[][] = [];
        const neighborEntries: HexNeighbor<T>[][] = [];

        for (let col = 0; col < width; col++) {
            for (let row = 0; row < height; row++) {
                const index = this.index(col, row);
                const tile = this.tilesByCoordinate[index];
                const neighbors: T[] = [];
                const entries: HexNeighbor<T>[] = [];

                if (tile) {
                    const offsets = col % 2 === 0
                        ? EVEN_COLUMN_OFFSETS
                        : ODD_COLUMN_OFFSETS;

                    for (const direction of DIRECTIONS) {
                        const [colOffset, rowOffset] = offsets[direction];
                        const neighbor = this.get(
                            col + colOffset,
                            row + rowOffset
                        );

                        if (neighbor) {
                            neighbors.push(neighbor);
                            entries.push({ direction, tile: neighbor });
                        }
                    }
                }

                neighborLists[index] = neighbors;
                neighborEntries[index] = entries;
            }
        }

        this.neighborsByCoordinate = neighborLists;
        this.neighborEntriesByCoordinate = neighborEntries;
    }

    get(col: number, row: number): T | undefined {
        if (
            !Number.isInteger(col) ||
            !Number.isInteger(row) ||
            col < 0 ||
            col >= this.width ||
            row < 0 ||
            row >= this.height
        ) {
            return undefined;
        }

        return this.tilesByCoordinate[this.index(col, row)];
    }

    getNeighbors(tile: HexCoordinate): readonly T[] {
        const index = this.getIndex(tile);

        return index === undefined
            ? []
            : this.neighborsByCoordinate[index];
    }

    getNeighborEntries(tile: HexCoordinate): readonly HexNeighbor<T>[] {
        const index = this.getIndex(tile);

        return index === undefined
            ? []
            : this.neighborEntriesByCoordinate[index];
    }

    private getIndex(tile: HexCoordinate): number | undefined {
        if (
            !Number.isInteger(tile.col) ||
            !Number.isInteger(tile.row) ||
            tile.col < 0 ||
            tile.col >= this.width ||
            tile.row < 0 ||
            tile.row >= this.height
        ) {
            return undefined;
        }

        const index = this.index(tile.col, tile.row);

        return this.tilesByCoordinate[index] ? index : undefined;
    }

    private index(col: number, row: number): number {
        return col * this.height + row;
    }
}
