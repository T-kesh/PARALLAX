import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    canStand,
    ensureClearPosition,
    occupancy,
    placementProblem,
    PLAYER_RADIUS
} from '../src/founding/Clearing.ts';
import { creating, SettlementSession } from '../src/founding/SettlementSession.ts';

function makeSession() {
    const map = new Map();
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
    return new SettlementSession(storage);
}

describe('Settlement character immobilisation regression tests', () => {
    it('rejects building placement that intrudes into the character collision radius', () => {
        const s = makeSession();
        // Original repro: standing at y=8.05 right below a 3x2 building at (14,6) covering y in [6,8).
        // Previously placementProblem only checked strict cell containment (8.05 < 8 === false),
        // allowing placement that immediately trapped the character's 0.13 collision box inside y=7.
        const edgeLeader = { x: 14.5, y: 8.05 };
        const candidate = creating('b1', 'dwelling', { x: 14, y: 6 }, false);
        const problem = placementProblem(s.state.buildings, candidate, [edgeLeader]);
        assert.match(problem, /Leave people/);
    });

    it('recovers a character saved inside the collision margin of an adjacent building', () => {
        const s = makeSession();
        s.place('dwelling', { x: 14, y: 6 }, false);
        const grid = occupancy(s.state.buildings);
        const trappedFoot = { x: 14.5, y: 8.05 };

        // Confirm this coordinate would have been immobilised under canStand
        assert.equal(canStand(grid, trappedFoot.x, trappedFoot.y, PLAYER_RADIUS), false);

        const cleared = ensureClearPosition(grid, trappedFoot, PLAYER_RADIUS);
        assert.equal(canStand(grid, cleared.x, cleared.y, PLAYER_RADIUS), true);
        // Verify the character can step in multiple directions from the cleared position
        const step = 0.065;
        assert.equal(canStand(grid, cleared.x + step, cleared.y, PLAYER_RADIUS), true);
        assert.equal(canStand(grid, cleared.x - step, cleared.y, PLAYER_RADIUS), true);
        assert.equal(canStand(grid, cleared.x, cleared.y + step, PLAYER_RADIUS), true);
    });

    it('keeps character position clear and movable across place, help, complete, and cancel flows', () => {
        const s = makeSession();
        s.place('garden', { x: 14, y: 6 }, false);
        let grid = occupancy(s.state.buildings);
        assert.equal(canStand(grid, s.state.leader.x, s.state.leader.y), true);

        const gardenId = s.state.buildings.at(-1).id;
        s.help(gardenId);
        s.finishShift();
        grid = occupancy(s.state.buildings);
        assert.equal(canStand(grid, s.state.leader.x, s.state.leader.y), true);

        // Place another building and cancel it
        s.place('yard', { x: 17, y: 14 }, false);
        const yardId = s.state.buildings.at(-1).id;
        s.cancel(yardId);
        grid = occupancy(s.state.buildings);
        assert.equal(canStand(grid, s.state.leader.x, s.state.leader.y), true);
    });
});
