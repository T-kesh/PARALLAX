import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateAtmosphereAtMinutes } from '../src/atmosphere/LocalAtmosphere.ts';
import {
    canStand, centre, door, ensureClearPosition, HEIGHT, occupancy, project, size, walkable, WIDTH, WOODLAND_PROPS
} from '../src/founding/Clearing.ts';
import {
    actorLight, buildingPlacement, GROUND, hearthLight, shadowTransform, skyLight
} from '../src/founding/Scenery.ts';

function near(actual, expected) {
    assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);
}

describe('Ground contact and lighting', () => {
    it('keeps the sill on the footprint edge across rotation, construction and upgrades', () => {
        for (const kind of ['wagon', 'fire', 'garden', 'yard', 'dwelling']) {
            for (const turned of [true, false]) {
                for (const level of [0, 1, 2]) {
                    const b = { x: 12, y: 6, kind, turned, level, work: 0 };
                    const base = buildingPlacement(b, level === 0);
                    const front = project({x: b.x, y: b.y + size(b).h}).y;
                    near(base.y + base.h * (1 - GROUND[base.kind].pivot / 256), front);
                    assert.ok(base.depth < front);
                    assert.ok(base.depth > project(b).y);
                    if (!turned) assert.ok(base.depth < project(centre(door(b))).y);
                    if (level === 0) assert.equal(base.kind, 'scaffold');
                    if (level === 2 && kind === 'dwelling') assert.equal(base.kind, 'loft');
                }
            }
        }
    });

    it('pins the entire base line while projecting height toward or away from the camera', () => {
        for (const [dx, dy] of [[0, 0.33], [-0.71, 0.47], [0.9, -0.4], [0.6, 0], [0, -0.5]]) {
            const t = shadowTransform(dx, dy);
            for (const [x, y] of [[-85, 0], [0, 0], [85, 0], [-18, -190], [20, -70]]) {
                const u = (x * Math.cos(t.child) - y * Math.sin(t.child)) * t.scaleX;
                const v = (x * Math.sin(t.child) + y * Math.cos(t.child)) * t.scaleY;
                near(u * Math.cos(t.parent) - v * Math.sin(t.parent), x - y * dx);
                near(u * Math.sin(t.parent) + v * Math.cos(t.parent), -y * dy);
            }
        }
    });

    it('moves the cast across the day and weakens it at night', () => {
        const light = hour => skyLight(evaluateAtmosphereAtMinutes(hour * 60));
        assert.ok(light(8).dx < 0 && light(16).dx > 0);
        assert.ok(light(22).opacity < light(12).opacity);
        for (let hour = 0; hour < 24; hour++) {
            const sun = light(hour);
            assert.ok(sun.dy > 0 && sun.opacity >= 0 && sun.opacity < 1);
        }
    });

    it('casts away from a hearth, falling off at a distance without blowing out actor colours', () => {
        const fire = {x: 42, y: 90};
        assert.ok(hearthLight(fire, {x: 5, y: 50}, 1).dx < 0);
        assert.ok(hearthLight(fire, {x: 60, y: 110}, 1).dy > 0);
        assert.equal(hearthLight(fire, {x: 300, y: 90}, 1).opacity, 0);
        assert.equal(hearthLight(fire, fire, 1).dx, 0);
        assert.equal(actorLight(0xffffff, 0, 0.6), 0xffffff);
        assert.ok(actorLight(0x8794ad, 0, 0.4) > 0x8794ad);
        assert.ok(actorLight(0xffffff, 0.5, 0) < 0xffffff);
    });
});

describe('Scenery collision', () => {
    const grid = occupancy([]);
    it('protects tent edges, roots, stone and the diagonal log beyond their central cells', () => {
        for (const [x, y] of [
            [5.75, 13.65], [8.25, 13.06], [4.2, 18.5],
            ...(WOODLAND_PROPS.length ? [[9.2, 25.9], [15.4, 47.5], [17.8, 40.2]] : [])
        ]) {
            assert.ok(walkable(grid, x, y));
            assert.equal(canStand(grid, x, y), false);
            const safe = ensureClearPosition(grid, { x, y });
            assert.ok(canStand(grid, safe.x, safe.y));
            assert.deepEqual(centre(safe), centre({x, y}));
        }
    });

    it('preserves walkable cell centres used by the navigator and older saves', () => {
        for (let y = 0; y < HEIGHT; y++) {
            for (let x = 0; x < WIDTH; x++) {
                if (walkable(grid, x, y)) assert.ok(canStand(grid, x + 0.5, y + 0.5), `${x},${y}`);
            }
        }
    });
});
