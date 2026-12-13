import * as Phaser from 'phaser';
import { AUTO, Game } from 'phaser';

const config: Phaser.Types.Core.GameConfig = {
    type: AUTO,
    width: 1024,
    height: 768,
    parent: 'game-container',
    backgroundColor: '#0b1719',
    scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH
    },
};

export async function startGame(parent: string, mode: 'charter'|'founding' = 'charter'): Promise<Phaser.Game> {
    if (mode === 'charter') {
        const { Game: Charter } = await import('./scenes/Game');
        return new Game({ ...config, parent, scene: [Charter] });
    }
    const [{ SettlementScene }, { SettlementSession }] = await Promise.all([
        import('./scenes/SettlementScene'), import('../founding/SettlementSession')
    ]);
    const session = new SettlementSession(window.localStorage);
    document.getElementById(parent)?.classList.add('founding-world');
    return new Game({ ...config, parent, scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
        scene: [new SettlementScene(session)] });
}

export default startGame;
