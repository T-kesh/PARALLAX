import * as Phaser from 'phaser';
import { UNIT_ARCHETYPE_ORDER, type UnitTypeId } from '../../world/UnitArchetypes.ts';
import type { HudRecruitmentOption, HudRecruitmentState } from './HudTypes.ts';
import { UiButton } from './UiButton.ts';

const OPTION_HEIGHT = 22;
const OPTION_GAP = 4;

/**
 * Persistent recruitment selectors. Buttons are created once and only updated,
 * so HUD refreshes cannot leave duplicate controls or stale hit zones behind.
 */
export class RecruitmentPanel {
    readonly container: Phaser.GameObjects.Container;
    readonly height: number;
    private readonly buttons = new Map<UnitTypeId, UiButton>();

    constructor(
        scene: Phaser.Scene,
        x: number,
        width: number,
        onSelect: (unitType: UnitTypeId) => void
    ) {
        this.container = scene.add.container(x, 0).setScrollFactor(0);
        this.container.setVisible(false);

        UNIT_ARCHETYPE_ORDER.forEach((archetype, index) => {
            const button = new UiButton(
                scene,
                0,
                index * (OPTION_HEIGHT + OPTION_GAP),
                width,
                OPTION_HEIGHT,
                archetype.name,
                () => onSelect(archetype.id)
            );

            this.buttons.set(archetype.id, button);
            this.container.add(button.container);
        });

        this.height = UNIT_ARCHETYPE_ORDER.length *
            (OPTION_HEIGHT + OPTION_GAP) - OPTION_GAP;
    }

    show(y: number, state: HudRecruitmentState): void {
        this.container.setPosition(this.container.x, y);
        this.container.setVisible(true);

        for (const [unitType, button] of this.buttons) {
            const option = state.options.find(entry =>
                entry.unitType === unitType
            );

            if (!option) {
                button.setVisible(false);
                continue;
            }

            this.applyOption(button, option);
        }
    }

    hide(): void {
        this.container.setVisible(false);
    }

    destroy(): void {
        this.container.destroy(true);
    }

    private applyOption(button: UiButton, option: HudRecruitmentOption): void {
        button.setVisible(true);
        button.setLabel(`${option.name} · ${option.cost} Supplies`);
        button.setTone(option.selected ? 'accent' : 'default');
        button.setEnabled(option.affordable);
    }
}
