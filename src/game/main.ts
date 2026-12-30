import * as Phaser from 'phaser';
import { AUTO, Game as PhaserGame } from 'phaser';
import { CampaignRuntime } from '../campaign/CampaignRuntime.ts';
import type { Perspective } from '../campaign/WorldState.ts';
import { SettlementScene } from './scenes/SettlementScene.ts';
import { RegionScene } from './scenes/RegionScene.ts';

/**
 * Starts the active frontier campaign (Settlement + Frontier Region).
 * Warfare (`src/game/scenes/Game.ts`) is intentionally dormant and not mounted
 * into the active scene graph; see docs/warfare-dormancy.md for reactivation.
 */
export async function startGame(
    parent: string,
    runtime: CampaignRuntime,
    initialPerspective: Perspective = runtime.state.campaign.activePerspective
): Promise<Phaser.Game> {
    document.getElementById(parent)?.classList.add('founding-world');

    const settlement = new SettlementScene(runtime);
    const region = new RegionScene(runtime);

    // Phaser automatically starts only the first scene in the array.
    // Any legacy save with activePerspective === 'warfare' opens safely in Region.
    const scenes = initialPerspective === 'region' || initialPerspective === 'warfare'
        ? [region, settlement]
        : [settlement, region];

    const game = new PhaserGame({
        type: AUTO,
        parent,
        backgroundColor: '#0b1719',
        scale: {
            mode: Phaser.Scale.RESIZE,
            width: '100%',
            height: '100%'
        },
        scene: scenes
    });

    // Single authoritative simulation tick at the game level — continues
    // regardless of whether SettlementScene or RegionScene is active/sleeping.
    const onStep = (_time: number, delta: number) => {
        runtime.simulation.step(delta);
    };
    const onPageHide = () => {
        if (runtime.state.homeSettlement.opening.stage !== 'awakening') {
            runtime.simulation.checkpointClock();
        }
    };
    const onVisibilityChange = () => {
        if (
            document.visibilityState === 'hidden' &&
            runtime.state.homeSettlement.opening.stage !== 'awakening'
        ) {
            runtime.simulation.checkpointClock();
        }
    };
    game.events.on('step', onStep);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    game.events.once('destroy', () => {
        game.events.off('step', onStep);
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        runtime.simulation.checkpointClock();
    });

    return game;
}

export default startGame;
