import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    facingBetweenPoints,
    facingFromScreenDelta,
    facingFromWorldDelta,
    PROTAGONIST_SPEC,
    resolveProtagonistPose
} from '../src/founding/Protagonist.ts';
import { PEOPLE } from '../src/founding/SettlementSession.ts';

describe('Protagonist character foundation', () => {
    it('matches the protagonist.png spritesheet asset dimensions and frame grid', () => {
        const png = readFileSync(new URL('../public/founding/protagonist.png', import.meta.url));
        assert.equal(png.toString('ascii', 1, 4), 'PNG');
        const width = png.readUInt32BE(16);
        const height = png.readUInt32BE(20);
        assert.equal(width, PROTAGONIST_SPEC.frameWidth * PROTAGONIST_SPEC.columns);
        assert.equal(height, PROTAGONIST_SPEC.frameHeight * PROTAGONIST_SPEC.rows);
    });

    it('resolves all 8 screen-space movement directions cleanly', () => {
        assert.equal(facingFromScreenDelta(0, 1), 'S');
        assert.equal(facingFromScreenDelta(1, 1), 'SE');
        assert.equal(facingFromScreenDelta(1, 0), 'E');
        assert.equal(facingFromScreenDelta(1, -1), 'NE');
        assert.equal(facingFromScreenDelta(0, -1), 'N');
        assert.equal(facingFromScreenDelta(-1, -1), 'NW');
        assert.equal(facingFromScreenDelta(-1, 0), 'W');
        assert.equal(facingFromScreenDelta(-1, 1), 'SW');
        assert.equal(facingFromScreenDelta(0, 0, 'NE'), 'NE');
    });

    it('maps clearing keyboard movement vectors accurately through projection shear', () => {
        // Matches SettlementScene keyboard projection: dy = screenY, dx = screenX * 0.88 + screenY * 12/49
        const move = (sx, sy) => facingFromWorldDelta(sx * 0.88 + sy * 12 / 49, sy);
        assert.equal(move(0, 1), 'S');
        assert.equal(move(1, 1), 'SE');
        assert.equal(move(1, 0), 'E');
        assert.equal(move(1, -1), 'NE');
        assert.equal(move(0, -1), 'N');
        assert.equal(move(-1, -1), 'NW');
        assert.equal(move(-1, 0), 'W');
        assert.equal(move(-1, 1), 'SW');
    });

    it('turns toward interaction targets accurately in clearing coordinates', () => {
        assert.equal(facingBetweenPoints({ x: 10, y: 10 }, { x: 13, y: 10 }), 'E');
        assert.equal(facingBetweenPoints({ x: 10, y: 10 }, { x: 7, y: 10 }), 'W');
        assert.equal(facingBetweenPoints({ x: 10, y: 10 }, { x: 10, y: 13 }), 'S');
        assert.equal(facingBetweenPoints({ x: 10, y: 10 }, { x: 10, y: 7 }), 'N');
    });

    it('maps all 8 directions onto the 5 canonical rows with horizontal mirroring for west-facing directions', () => {
        const expected = [
            ['S', 0, false],
            ['SE', 1, false],
            ['SW', 1, true],
            ['E', 2, false],
            ['W', 2, true],
            ['NE', 3, false],
            ['NW', 3, true],
            ['N', 4, false]
        ];
        for (const [dir, row, flipX] of expected) {
            const pose = resolveProtagonistPose(dir, 'idle', 0);
            assert.equal(pose.row, row, `Direction ${dir} row`);
            assert.equal(pose.col, 0, `Direction ${dir} idle col`);
            assert.equal(pose.frame, row * 4, `Direction ${dir} idle frame`);
            assert.equal(pose.flipX, flipX, `Direction ${dir} flipX`);
        }
    });

    it('runs a 4-beat passing walk cycle and supports interact and work postures', () => {
        const beat = PROTAGONIST_SPEC.walkBeatMs;
        const walkCols = [0, 1, 2, 3].map(i => resolveProtagonistPose('SE', 'walk', i * beat).col);
        assert.deepEqual(walkCols, [1, 0, 2, 0]);

        const interact = resolveProtagonistPose('E', 'interact', 0);
        assert.equal(interact.row, 2);
        assert.equal(interact.col, 3);
        assert.equal(interact.frame, 11);
        assert.equal(interact.flipX, false);

        const workPhases = [0, 1, 2].map(i =>
            resolveProtagonistPose('NW', 'work', i * PROTAGONIST_SPEC.workBeatMs).col
        );
        assert.deepEqual(workPhases, [3, 3, 0]);
        assert.equal(resolveProtagonistPose('NW', 'work', 0).flipX, true);
    });

    it('keeps settler appearance indices completely separate from the dedicated protagonist asset', () => {
        assert.notEqual(PROTAGONIST_SPEC.assetKey, 'people');
        assert.notEqual(PROTAGONIST_SPEC.assetKey, 'neighbours');
        // Settlers continue using their existing look indices (1..4) without colliding with protagonist.png
        for (const person of PEOPLE) {
            assert.ok(person.look >= 1 && person.look <= 4);
        }
    });
});
