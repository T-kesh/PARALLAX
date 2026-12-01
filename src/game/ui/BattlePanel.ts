import type * as Phaser from 'phaser';
import { BATTLE_STANCES, type BattleStance } from '../../world/Battle.ts';
import { charterFactionName } from '../../world/CharterChapter.ts';
import type { CharterSession } from '../../world/CharterSession.ts';
import { COLORS, DEPTH, MAP_VIEWPORT, TEXT, UI_LAYOUT } from './Theme.ts';
import { UiButton } from './UiButton.ts';
import { createUiText } from './UiText.ts';

import type { LiveAction, LiveView } from '../replay/LiveBattle.ts';

export type BattleHudState =
    | ({phase:'live'; encounterId:number} & LiveView)
    | { phase: 'march' | 'secure-objective'; message: string }
    | { phase: 'encounter'; message: string; encounterId: number }
    | { phase: 'replay' | 'blocked'; message: string; canRetry: boolean }
    | { phase: 'victory' | 'defeat'; message: string };

export interface ChapterHudState {
    briefing: ReturnType<CharterSession['briefing']>;
    reports: ReturnType<CharterSession['reports']>;
}

const BRIEFING = {
    x: MAP_VIEWPORT.x + 12,
    y: MAP_VIEWPORT.y + 12,
    width: MAP_VIEWPORT.width - 80,
    height: 58
};

export class BattlePanel {
    readonly root: Phaser.GameObjects.Container;
    private readonly briefing: Phaser.GameObjects.Text;
    private readonly chapterTitle: Phaser.GameObjects.Text;
    private readonly dispatches: UiButton;
    private readonly modal: Phaser.GameObjects.Container;
    private readonly title: Phaser.GameObjects.Text;
    private readonly detail: Phaser.GameObjects.Text;
    private readonly stanceHelp: Phaser.GameObjects.Text;
    private readonly stanceButtons: UiButton[];
    private readonly rematch: UiButton;
    private readonly openReplay: UiButton;
    private readonly retryReplay: UiButton;
    private readonly liveButtons: UiButton[];
    private readonly liveChoice: UiButton;
    private readonly closeDossier: UiButton;
    private review: 'briefing' | 'dispatches' | null = 'briefing';
    private latest: { battle: BattleHudState; chapter: ChapterHudState } | null = null;
    private encounterId: number | null = null;
    private modalOpen = false;

    constructor(
        scene: Phaser.Scene,
        choose: (id: number, stance: BattleStance) => void,
        restart: () => void,
        openReplay: () => void,
        verifyReplay: () => void,
        onLive: (action: LiveAction | 'begin') => void
    ) {
        this.root = scene.add.container(0, 0).setDepth(DEPTH.notice + 1);
        const banner = scene.add.graphics();
        banner.fillStyle(COLORS.panelDeep, 0.96);
        banner.fillRoundedRect(BRIEFING.x, BRIEFING.y, BRIEFING.width, BRIEFING.height, 5);
        this.chapterTitle = createUiText(scene, BRIEFING.x + 12, BRIEFING.y + 7, '', {
            size: 12, color: TEXT.accent, font: 'display'
        });
        this.briefing = createUiText(scene, BRIEFING.x + 12, BRIEFING.y + 24, '', {
            size: 11, color: TEXT.primary, wordWrapWidth: BRIEFING.width - 146
        });
        this.dispatches = new UiButton(scene, BRIEFING.x + BRIEFING.width - 120,
            BRIEFING.y + 13, 108, 30, 'Dispatches', () => this.setReview('dispatches'));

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
            size: 13, wordWrapWidth: 455, lineSpacing: 3
        });
        this.stanceHelp = createUiText(scene, 284, 357,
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
        this.openReplay = new UiButton(scene, 450, 475, 178, 42, 'Sepolia replay', openReplay);
        this.retryReplay = new UiButton(scene, 284, 475, 192, 42, 'Retry verification', verifyReplay, 'accent');
        this.closeDossier = new UiButton(scene, 284, 475, 152, 42, 'Begin campaign',
            () => this.setReview(null), 'accent');
        this.liveChoice=new UiButton(scene,284,426,230,36,'Live confidential battle',()=>onLive('begin'));
        this.liveButtons=Array.from({length:3},(_,i)=>new UiButton(scene,284+i*155,422,147,38,'',()=>{
            const state=this.latest?.battle;
            if(state?.phase==='live' && state.actions[i]) onLive(state.actions[i]);
        }));
        this.modal.add([
            backdrop, modalHitArea, this.title, this.detail, this.stanceHelp,
            ...this.stanceButtons.map(button => button.container),
            this.liveChoice.container,...this.liveButtons.map(b=>b.container),
            this.rematch.container, this.openReplay.container, this.retryReplay.container, this.closeDossier.container
        ]);
        this.root.add([banner, this.chapterTitle, this.briefing, this.dispatches.container, this.modal]);
    }

    render(state: BattleHudState, chapter: ChapterHudState): void {
        this.latest = { battle: state, chapter };
        const live = state.phase === 'live';
        const choosing = state.phase === 'encounter' || (live && state.choose);
        const replay = state.phase === 'replay' || state.phase === 'blocked';
        const ended = state.phase === 'victory' || state.phase === 'defeat';
        const review = live || choosing || replay || ended ? null : this.review;
        if (replay || live) this.review = null;
        this.modalOpen = live || choosing || replay || ended || review !== null;
        this.encounterId = choosing ? state.encounterId : null;
        this.chapterTitle.setText(chapter.briefing.title.toUpperCase());
        this.briefing.setText(this.modalOpen ? '' : state.message);
        this.dispatches.setEnabled(!this.modalOpen);
        this.dispatches.setVisible(!this.modalOpen);
        this.dispatches.setLabel(`Dispatches ${chapter.reports.length}`);
        this.modal.setVisible(this.modalOpen);
        this.stanceHelp.setVisible(state.phase==='encounter');
        this.liveChoice.setVisible(state.phase==='encounter');
        this.liveChoice.setEnabled(state.phase==='encounter');
        const labels:Record<LiveAction,string>={connect:'Connect wallet',switch:'Switch network',refresh:'Check status',export:'Export run',receipt:'Load receipt',offline:'Back to local'};
        this.liveButtons.forEach((button,i)=>{
            const action=live?state.actions[i]:undefined;
            button.setVisible(!!action);button.setEnabled(!!action);
            if(action) button.setLabel(labels[action]);
        });
        for (const button of this.stanceButtons) {
            button.setVisible(choosing);
            button.setEnabled(choosing);
        }
        this.rematch.setVisible(ended);
        this.rematch.setEnabled(ended);
        this.openReplay.setVisible(review === 'briefing');
        this.openReplay.setEnabled(review === 'briefing');
        this.retryReplay.setVisible(replay && state.canRetry);
        this.retryReplay.setEnabled(replay && state.canRetry);
        this.closeDossier.setVisible(review !== null);
        this.closeDossier.setEnabled(review !== null);
        this.closeDossier.setLabel(review === 'briefing' ? 'Begin campaign' : 'Return to map');
        if (review === 'briefing') {
            const { title, premise, playerRole, sponsor, rival, orders } = chapter.briefing;
            this.title.setText(title);
            this.detail.setText(
                `You are the ${playerRole}.\n\n${premise}\n\n` +
                `${sponsor.name} wants the road reopened. ${rival.name} wants a permanent garrison.\n\n${orders}`
            );
            return;
        }
        if (review === 'dispatches') {
            this.title.setText('Field dispatches');
            this.detail.setText(chapter.reports.length
                ? chapter.reports.map(report =>
                    `${charterFactionName(report.source)} · ${report.title}\n${report.account}`
                ).join('\n\n')
                : 'No reports collected. Scout Tallywood and Charter Post to hear the two accounts.');
            return;
        }
        if (this.modalOpen) {
            this.title.setText(state.phase==='blocked' ? 'Campaign paused' : live ? 'Confidential battle' : replay ? 'Sepolia battle replay' : choosing ? 'Battle encounter' :
                state.phase === 'victory' ? 'Victory' : 'Defeat');
            this.detail.setText(state.message);
        }
    }

    get blocksCampaign(): boolean { return this.modalOpen; }

    private setReview(review: typeof this.review): void {
        this.review = review;
        if (this.latest) this.render(this.latest.battle, this.latest.chapter);
    }

    blocksMap(x: number, y: number): boolean {
        return this.modalOpen || (
            x >= BRIEFING.x && x <= BRIEFING.x + BRIEFING.width &&
            y >= BRIEFING.y && y <= BRIEFING.y + BRIEFING.height
        );
    }
}
