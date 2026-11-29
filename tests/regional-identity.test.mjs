import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    REGIONAL_CHARACTERS,
    generateRegionalIdentities,
    scoreRegionalCharacters
} from '../src/world/RegionalIdentity.ts';
import { SettlementControlRegistry } from
    '../src/world/SettlementControl.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

describe('Regional identity generation', () => {
    it('reproduces complete identities for the same world', () => {
        const first = new WorldGenerator('identity-repeat').generate(30, 24);
        const second = new WorldGenerator('identity-repeat').generate(30, 24);

        assert.deepEqual(first.regionalIdentities, second.regionalIdentities);
    });

    it('creates exactly one valid identity per geographical region', () => {
        const world = new WorldGenerator('identity-completeness')
            .generate(30, 24);
        const ids = world.regionalIdentities.map(identity => identity.regionId);

        assert.equal(new Set(ids).size, world.geographicRegions.length);
        assert.deepEqual(
            [...ids].sort(),
            world.geographicRegions.map(region => region.id).sort()
        );
        for (const identity of world.regionalIdentities) {
            assert.ok(REGIONAL_CHARACTERS.includes(identity.primaryCharacter));
            assert.ok(Object.values(identity.characterScores)
                .every(score => score >= 0 && score <= 1));
            assert.ok(identity.confidence >= 0 && identity.confidence <= 1);
            assert.ok(identity.displayName.length > 0);
            assert.ok(identity.description.endsWith('.'));
        }
    });

    it('scores mountain concentration separately from highland relief', () => {
        const mountain = measurements({
            mountainShare: 0.35,
            mountainRangeCount: 3,
            averageElevation: 0.54,
            elevationRelief: 0.2,
            averageSlope: 0.22
        });
        const highland = measurements({
            mountainShare: 0.02,
            mountainRangeCount: 0,
            averageElevation: 0.65,
            elevationRelief: 0.41,
            averageSlope: 0.33
        });

        assert.ok(scoreRegionalCharacters(mountain)['mountain-country'] >
            scoreRegionalCharacters(mountain).highlands);
        assert.ok(scoreRegionalCharacters(highland).highlands >
            scoreRegionalCharacters(highland)['mountain-country']);
    });

    it('requires meaningful exposure before coastlands scores strongly', () => {
        const slight = scoreRegionalCharacters(measurements({
            coastalExposure: 0.14
        }));
        const exposed = scoreRegionalCharacters(measurements({
            coastalExposure: 0.28
        }));

        assert.ok(slight.coastlands < 0.1);
        assert.ok(exposed.coastlands > 0.8);
    });

    it('keeps the two strongest physical traits for mixed country', () => {
        const fixture = identityFixture([
            ...Array(6).fill('Forest'),
            ...Array(6).fill('Grassland'),
            ...Array(2).fill('Mountain')
        ]);
        const identity = generateRegionalIdentities(
            'mixed-fixture', fixture.regions, fixture.tiles
        )[0];

        assert.equal(identity.primaryCharacter, 'mixed');
        assert.ok(identity.secondaryTraits.length >= 2);
        const ranked = Object.entries(identity.characterScores)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([character]) => character);
        assert.ok(ranked.every(character =>
            identity.secondaryTraits.includes(character)
        ));
    });

    it('resolves duplicate descriptive names deterministically', () => {
        const fixture = duplicateRegionFixture();
        const first = generateRegionalIdentities(
            'duplicate-names', fixture.regions, fixture.tiles
        );
        const second = generateRegionalIdentities(
            'duplicate-names', fixture.regions, fixture.tiles
        );

        assert.deepEqual(first, second);
        assert.equal(new Set(first.map(identity => identity.displayName)).size, 2);
    });

    it('gives a tiny separate island a valid coastal identity', () => {
        const fixture = identityFixture(['Grassland'], true);
        const identity = generateRegionalIdentities(
            'tiny-island', fixture.regions, fixture.tiles
        )[0];

        assert.equal(identity.primaryCharacter, 'coastlands');
        assert.ok(identity.secondaryTraits.includes('island'));
    });

    it('does not mutate world tiles, partitions, settlements, or ownership', () => {
        const world = new WorldGenerator('identity-non-mutation')
            .generate(30, 24);
        const beforeTiles = structuredClone(world.tiles);
        const beforeLocations = structuredClone(world.locations);
        const registry = new SettlementControlRegistry(world.locations);
        const beforeControllers = registry.getControllers();

        generateRegionalIdentities(
            world.seed,
            world.geographicRegions,
            world.tiles
        );

        assert.deepEqual(world.tiles, beforeTiles);
        assert.deepEqual(world.locations, beforeLocations);
        assert.deepEqual(registry.getControllers(), beforeControllers);
        assert.ok(world.tiles.every(tile => tile.region === tile.campaignZone));
    });
});

function measurements(overrides = {}) {
    return {
        tileCount: 100,
        forestShare: 0.4,
        grasslandShare: 0.4,
        mountainShare: 0.05,
        riverDensity: 0.05,
        coastalExposure: 0.05,
        averageElevation: 0.54,
        elevationRelief: 0.25,
        averageSlope: 0.22,
        averageMoisture: 0.57,
        averageTemperature: 0.65,
        mountainRangeCount: 1,
        mountainPassCount: 0,
        ...overrides
    };
}

function identityFixture(terrains, island = false) {
    const id = 'geographic-region-0-0';
    const tiles = terrains.map((terrain, index) => makeTile({
        col: index,
        row: 0,
        terrain,
        geographicRegionId: id,
        mountainRangeId: terrain === 'Mountain' ? 0 : null,
        elevation: terrain === 'Mountain' ? 0.75 : 0.56,
        slope: terrain === 'Mountain' ? 0.34 : 0.22
    }));
    if (island) {
        tiles.push(makeTile({ col: 1, row: 0, terrain: 'Water' }));
    }
    return {
        tiles,
        regions: [{
            id,
            anchor: { col: 0, row: 0 },
            landmassId: 0,
            tileCount: terrains.length,
            terrainComposition: {
                Grassland: terrains.filter(x => x === 'Grassland').length,
                Forest: terrains.filter(x => x === 'Forest').length,
                Mountain: terrains.filter(x => x === 'Mountain').length,
                Water: 0
            },
            averageElevation: 0.56,
            averageMoisture: 0.57,
            mountainTileCount: terrains.filter(x => x === 'Mountain').length,
            riverTileCount: 0,
            coastalTileCount: island ? 1 : 0
        }]
    };
}

function duplicateRegionFixture() {
    const first = 'geographic-region-0-0';
    const second = 'geographic-region-10-0';
    const tiles = [
        ...Array.from({ length: 8 }, (_, index) => makeTile({
            col: index,
            row: 0,
            terrain: 'Forest',
            geographicRegionId: first
        })),
        ...Array.from({ length: 8 }, (_, index) => makeTile({
            col: index + 10,
            row: 0,
            terrain: 'Forest',
            geographicRegionId: second
        }))
    ];
    const region = (id, col, landmassId) => ({
        id,
        anchor: { col, row: 0 },
        landmassId,
        tileCount: 8,
        terrainComposition: { Grassland: 0, Forest: 8, Mountain: 0, Water: 0 },
        averageElevation: 0.56,
        averageMoisture: 0.59,
        mountainTileCount: 0,
        riverTileCount: 0,
        coastalTileCount: 0
    });
    return { tiles, regions: [region(first, 0, 0), region(second, 10, 1)] };
}

function makeTile(overrides = {}) {
    const terrain = overrides.terrain ?? 'Grassland';
    return {
        col: 0,
        row: 0,
        terrain,
        campaignZone: 'Neutral frontier',
        region: 'Neutral frontier',
        geographicRegionId: null,
        continentalness: 0.7,
        elevation: 0.56,
        moisture: 0.57,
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
