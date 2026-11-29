import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateRegionalIdentities } from
    '../src/world/RegionalIdentity.ts';
import { projectRegionalKnowledge } from
    '../src/world/RegionalKnowledge.ts';
import { PlayerVisibility } from '../src/world/Visibility.ts';

describe('Regional knowledge security boundary', () => {
    it('exposes nothing for an unknown region', () => {
        const fixture = knowledgeFixture();
        const knowledge = project(fixture, []);

        assert.deepEqual(knowledge, {
            regionId: fixture.region.id,
            tier: 'unknown',
            observedTileCount: 0,
            displayName: null,
            primaryCharacter: null,
            observedTraits: [],
            description: null
        });
    });

    it('encountered regions reveal no name, character, or hidden feature', () => {
        const fixture = knowledgeFixture();
        const knowledge = project(fixture, fixture.land.slice(0, 1));

        assert.equal(knowledge.tier, 'encountered');
        assert.equal(knowledge.displayName, 'Uncharted region');
        assert.equal(knowledge.primaryCharacter, null);
        assert.deepEqual(knowledge.observedTraits, []);
        assert.equal(knowledge.description, null);
    });

    it('surveyed character comes only from discovered terrain', () => {
        const fixture = knowledgeFixture();
        const knowledge = project(fixture, fixture.land.slice(0, 6));

        assert.equal(knowledge.tier, 'surveyed');
        assert.equal(knowledge.primaryCharacter, 'woodland');
        assert.ok(knowledge.observedTraits.includes('woodland'));
        assert.ok(!knowledge.observedTraits.includes('mountain-country'));
        assert.ok(!knowledge.observedTraits.includes('riverlands'));
        assert.ok(!knowledge.observedTraits.includes('coastlands'));
        assert.ok(!knowledge.observedTraits.includes('pass-country'));
    });

    it('charted knowledge still excludes undiscovered features', () => {
        const fixture = knowledgeFixture();
        const knowledge = project(fixture, fixture.land.slice(0, 24));

        assert.equal(knowledge.tier, 'charted');
        assert.ok(!knowledge.observedTraits.includes('mountain-country'));
        assert.ok(!knowledge.observedTraits.includes('riverlands'));
        assert.ok(!knowledge.observedTraits.includes('coastlands'));
        assert.ok(!knowledge.observedTraits.includes('pass-country'));
        assert.doesNotMatch(knowledge.description, /mountain|river|coast|pass/i);
    });

    it('fully explored regions may reveal the complete identity', () => {
        const fixture = knowledgeFixture();
        const knowledge = project(fixture, fixture.land);

        assert.equal(knowledge.tier, 'fully-explored');
        assert.equal(knowledge.displayName, fixture.identity.displayName);
        assert.equal(knowledge.primaryCharacter, fixture.identity.primaryCharacter);
        assert.equal(knowledge.description, fixture.identity.description);
    });

    it('never exposes a hidden total, denominator, score, or measurement', () => {
        const fixture = knowledgeFixture();

        for (const observed of [1, 6, 24]) {
            const knowledge = project(fixture, fixture.land.slice(0, observed));
            assert.equal('tileCount' in knowledge, false);
            assert.equal('totalTileCount' in knowledge, false);
            assert.equal('progress' in knowledge, false);
            assert.equal('characterScores' in knowledge, false);
            assert.equal('measurements' in knowledge, false);
            assert.equal('settlementCount' in knowledge, false);
        }
    });

    it('has no path for hidden settlement totals', () => {
        const fixture = knowledgeFixture();
        fixture.hiddenSettlements = Array.from({ length: 20 }, (_, index) => ({
            id: `hidden-${index}`
        }));
        const knowledge = project(fixture, fixture.land.slice(0, 24));

        assert.equal(JSON.stringify(knowledge).includes('settlement'), false);
        assert.equal(JSON.stringify(knowledge).includes('20'), false);
    });

    it('is independent of discovery order for the same tile set', () => {
        const fixture = knowledgeFixture();
        const observed = fixture.land.slice(0, 24);
        const forward = projectSequentially(fixture, observed);
        const reverse = projectSequentially(fixture, [...observed].reverse());

        assert.deepEqual(forward, reverse);
    });

    it('enriches knowledge monotonically as observations expand', () => {
        const fixture = knowledgeFixture();
        const surveyed = project(fixture, fixture.land.slice(0, 6));
        const charted = project(fixture, fixture.land.slice(0, 24));
        const expanded = project(fixture, fixture.land.slice(0, 27));

        assert.deepEqual(
            surveyed.observedTraits.filter(trait =>
                charted.observedTraits.includes(trait)
            ),
            surveyed.observedTraits
        );
        assert.deepEqual(
            charted.observedTraits.filter(trait =>
                expanded.observedTraits.includes(trait)
            ),
            charted.observedTraits
        );
        assert.ok(surveyed.observedTileCount < charted.observedTileCount);
        assert.ok(charted.observedTileCount < expanded.observedTileCount);
    });

    it('requires the relevant feature and supporting water to be discovered', () => {
        const fixture = knowledgeFixture();
        const base = fixture.land.slice(0, 24);
        const hidden = project(fixture, base);
        const features = project(fixture, [
            ...base,
            ...fixture.land.slice(18),
            ...fixture.water
        ]);

        assert.ok(!hidden.observedTraits.includes('mountain-country'));
        assert.ok(!hidden.observedTraits.includes('riverlands'));
        assert.ok(!hidden.observedTraits.includes('coastlands'));
        assert.ok(!hidden.observedTraits.includes('pass-country'));
        assert.equal(features.tier, 'fully-explored');
    });
});

function knowledgeFixture() {
    const regionId = 'geographic-region-0-0';
    const land = Array.from({ length: 30 }, (_, index) => {
        const hiddenFeature = index >= 24;
        return makeTile({
            col: index % 6,
            row: Math.floor(index / 6),
            terrain: hiddenFeature ? 'Mountain' : 'Forest',
            geographicRegionId: regionId,
            elevation: hiddenFeature ? 0.75 : 0.56 + index * 0.001,
            slope: hiddenFeature ? 0.34 : 0.22,
            mountainRangeId: hiddenFeature ? 0 : null,
            mountainPassId: hiddenFeature ? 0 : null,
            isMountainPass: hiddenFeature,
            riverFlow: hiddenFeature ? 0.8 : 0,
            riverTo: hiddenFeature ? { col: 6, row: index % 4 } : null
        });
    });
    const water = Array.from({ length: 5 }, (_, row) => makeTile({
        col: 6,
        row,
        terrain: 'Water'
    }));
    const allTiles = [...land, ...water];
    const region = {
        id: regionId,
        anchor: { col: 0, row: 0 },
        landmassId: 0,
        tileCount: land.length,
        terrainComposition: { Grassland: 0, Forest: 24, Mountain: 6, Water: 0 },
        averageElevation: 0.61,
        averageMoisture: 0.59,
        mountainTileCount: 6,
        riverTileCount: 6,
        coastalTileCount: 4
    };
    const identity = generateRegionalIdentities(
        'knowledge-fixture', [region], allTiles
    )[0];

    return { region, identity, land, water, allTiles, hiddenSettlements: [] };
}

function project(fixture, observed) {
    const visibility = new PlayerVisibility('player', { width: 7, height: 5 });
    visibility.applyObservation(observed);
    return projectRegionalKnowledge({
        regionId: fixture.region.id,
        regionTiles: fixture.land,
        allTiles: fixture.allTiles,
        visibility,
        completeIdentity: fixture.identity
    });
}

function projectSequentially(fixture, observed) {
    const visibility = new PlayerVisibility('player', { width: 7, height: 5 });
    const accumulated = [];
    for (const tile of observed) {
        accumulated.push(tile);
        visibility.applyObservation(accumulated);
    }
    return projectRegionalKnowledge({
        regionId: fixture.region.id,
        regionTiles: fixture.land,
        allTiles: fixture.allTiles,
        visibility,
        completeIdentity: fixture.identity
    });
}

function makeTile(overrides = {}) {
    const terrain = overrides.terrain ?? 'Forest';
    return {
        col: 0,
        row: 0,
        terrain,
        campaignZone: 'Neutral frontier',
        region: 'Neutral frontier',
        geographicRegionId: null,
        continentalness: 0.7,
        elevation: 0.56,
        moisture: 0.59,
        temperature: 0.65,
        mountainFactor: 0.5,
        mountainRangeId: null,
        mountainPassId: null,
        isMountainPass: false,
        traversable: terrain !== 'Water' && terrain !== 'Mountain',
        movementCost: terrain === 'Water' || terrain === 'Mountain' ? null : 1,
        defenceModifier: 0,
        waterDepth: terrain === 'Water' ? 0.5 : 0,
        slope: 0.22,
        riverFlow: 0,
        riverTo: null,
        ...overrides
    };
}
