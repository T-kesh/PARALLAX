import * as Phaser from 'phaser';
import { AUTO, Game as PhaserGame } from 'phaser';
import { CampaignRuntime } from '../campaign/CampaignRuntime.ts';
import type { Perspective } from '../campaign/WorldState.ts';
import { SettlementScene } from './scenes/SettlementScene.ts';
import { RegionScene } from './scenes/RegionScene.ts';
import { Game as WarfareScene } from './scenes/Game.ts';

export async function startGame(
    parent: string,
    runtime: CampaignRuntime,
    initialPerspective: Perspective = runtime.state.campaign.activePerspective
): Promise<Phaser.Game> {
    document.getElementById(parent)?.classList.add('founding-world');

    const settlement = new SettlementScene(runtime);
    const region = new RegionScene(runtime);
    const warfare = new WarfareScene(runtime);

    // Phaser automatically starts only the first scene in the array.
    const scenes = initialPerspective === 'region'
        ? [region, settlement, warfare]
        : initialPerspective === 'warfare'
            ? [warfare, region, settlement]
            : [settlement, region, warfare];

    return new PhaserGame({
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
}

export default startGame;
