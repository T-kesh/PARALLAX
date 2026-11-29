import type * as Phaser from 'phaser';
import { BATTLE_STANCES, type BattleStance } from '../../world/Battle.ts';
import { COLORS, DEPTH, MAP_VIEWPORT, TEXT, UI_LAYOUT } from './Theme.ts';
import { UiButton } from './UiButton.ts';
import { createUiText } from './UiText.ts';

export type BattleHudState =
    | { phase: 'march' | 'secure-objective'; message: string }
    | { phase: 'encounter'; message: string; encounterId: number }
    | { phase: 'victory' | 'defeat'; message: string };

const BRIEFING = {
    x: MAP_VIEWPORT.x + 12,
    y: MAP_VIEWPORT.y + 12,
    width: MAP_VIEWPORT.width - 80,
    height: 44
};

export class BattlePanel {
    readonly root: Phaser.GameObjects.Container;
    private readonly briefing: Phaser.GameObjects.Text;
    private readonly modal: Phaser.GameObjects.Container;
    private readonly title: Phaser.GameObjects.Text;
    private readonly detail: Phaser.GameObjects.Text;
    private readonly stanceHelp: Phaser.GameObjects.Text;
    private readonly stanceButtons: UiButton[];
    private readonly rematch: UiButton;
    private encounterId: number | null = null;
    private modalOpen = false;

    constructor(
        scene: Phaser.Scene,
        choose: (id: number, stance: BattleStance) => void,
        restart: () => void
    ) {
        this.root = scene.add.container(0, 0).setDepth(DEPTH.notice + 1);
        const banner = scene.add.graphics();
        banner.fillStyle(COLORS.panelDeep, 0.96);
        banner.fillRoundedRect(BRIEFING.x, BRIEFING.y, BRIEFING.width, BRIEFING.height, 5);
        this.briefing = createUiText(scene, BRIEFING.x + 12, BRIEFING.y + 8, '', {
            size: 12, color: TEXT.accent, wordWrapWidth: BRIEFING.width - 24
        });

        this.modal = scene.add.container(0, 0);
        const backdrop = scene.add.graphics();
        backdrop.fillStyle(COLORS.ink, 0.8);
        backdrop.fillRect(0, 0, UI_LAYOUT.width, UI_LAYOUT.height);
        backdrop.fillStyle(COLORS.panel, 1);
        backdrop.fillRoundedRect(252, 220, 520, 328, 8);
        backdrop.lineStyle(1, COLORS.brassDim);
        backdrop.strokeRoundedRect(252, 220, 520, 328, 8);
        const modalHitArea = scene.add.zone(
            UI_LAYOUT.width / 2, UI_LAYOUT.height / 2, UI_LAYOUT.width, UI_LAYOUT.height
        ).setInteractive();
        this.title = createUiText(scene, 284, 250, '', {
            size: 29, font: 'display', color: TEXT.accent
        });
        this.detail = createUiText(scene, 284, 302, '', {
            size: 15, wordWrapWidth: 455, lineSpacing: 4
        });
        this.stanceHelp = createUiText(scene, 284, 374,
            'Assault beats Maneuver and favors Archers.\n' +
            'Guard beats Assault and favors Spear Infantry.\n' +
            'Maneuver beats Guard and favors Cavalry. Defenders win ties.',
            { size: 13, lineSpacing: 5, color: TEXT.secondary });
        this.stanceButtons = BATTLE_STANCES.map((stance, index) =>
            new UiButton(scene, 284 + index * 155, 475, 138, 42, stance, () => {
                if (this.encounterId !== null) choose(this.encounterId, stance);
            }, 'accent')
        );
        this.rematch = new UiButton(scene, 284, 475, 152, 42, 'Rematch', restart, 'accent');
        this.modal.add([
            backdrop, modalHitArea, this.title, this.detail, this.stanceHelp,
            ...this.stanceButtons.map(button => button.container), this.rematch.container
        ]);
        this.root.add([banner, this.briefing, this.modal]);
    }

    render(state: BattleHudState): void {
        const choosing = state.phase === 'encounter';
        const ended = state.phase === 'victory' || state.phase === 'defeat';
        this.modalOpen = choosing || ended;
        this.encounterId = choosing ? state.encounterId : null;
        this.briefing.setText(this.modalOpen ? '' : state.message);
        this.modal.setVisible(this.modalOpen);
        this.stanceHelp.setVisible(choosing);
        for (const button of this.stanceButtons) {
            button.setVisible(choosing);
            button.setEnabled(choosing);
        }
        this.rematch.setVisible(ended);
        this.rematch.setEnabled(ended);
        if (this.modalOpen) {
            this.title.setText(choosing ? 'Battle encounter' :
                state.phase === 'victory' ? 'Victory' : 'Defeat');
            this.detail.setText(state.message);
        }
    }

    blocksMap(x: number, y: number): boolean {
        return this.modalOpen || (
            x >= BRIEFING.x && x <= BRIEFING.x + BRIEFING.width &&
            y >= BRIEFING.y && y <= BRIEFING.y + BRIEFING.height
        );
    }
}
