import * as Phaser from 'phaser';
import { COLORS, FONTS, TEXT } from './Theme.ts';
import { createUiText, type UiTextOptions } from './UiText.ts';

export interface PanelChip {
    label: string;
    color: number;
}

export interface PanelBadge {
    color: number;
    glyph: (
        graphics: Phaser.GameObjects.Graphics,
        x: number,
        y: number,
        size: number
    ) => void;
}

/**
 * Small drawing kit for the dossier panel. It owns no state beyond the
 * container it draws into, so panels stay declarative and cheap to re-render.
 */
export class PanelKit {
    constructor(
        private readonly scene: Phaser.Scene,
        private readonly container: Phaser.GameObjects.Container,
        private readonly rules: Phaser.GameObjects.Graphics,
        private readonly x: number,
        private readonly width: number
    ) {}

    get right(): number {
        return this.x + this.width;
    }

    header(
        y: number,
        eyebrow: string,
        title: string,
        subtitle: string,
        badge?: PanelBadge
    ): number {
        this.text(
            this.x,
            y,
            eyebrow.toUpperCase(),
            8,
            TEXT.accent,
            'body',
            { letterSpacing: 1.8 }
        );

        if (badge) {
            const centerX = this.right - 17;
            const centerY = y + 27;

            this.rules.fillStyle(COLORS.panelDeep, 0.95);
            this.rules.fillCircle(centerX, centerY, 17);
            this.rules.lineStyle(1, badge.color, 0.5);
            this.rules.strokeCircle(centerX, centerY, 17);
            this.rules.lineStyle(1, COLORS.parchment, 0.08);
            this.rules.strokeCircle(centerX, centerY, 20);
            badge.glyph(this.rules, centerX, centerY, 8);
        }

        const titleText = this.text(
            this.x,
            y + 14,
            title,
            20,
            TEXT.primary,
            'display',
            {
                wordWrapWidth: badge ? this.width - 44 : this.width,
                lineSpacing: 1
            }
        );
        const subtitleY = y + 14 + titleText.height + 4;
        const subtitleText = this.text(
            this.x,
            subtitleY,
            subtitle,
            9,
            TEXT.secondary,
            'body',
            { wordWrapWidth: this.width, lineSpacing: 2 }
        );
        const dividerY = subtitleY + subtitleText.height + 12;

        this.rules.lineStyle(1, COLORS.line, 0.85);
        this.rules.lineBetween(this.x, dividerY, this.right, dividerY);
        this.rules.lineStyle(1, COLORS.brass, 0.32);
        this.rules.lineBetween(this.x, dividerY + 1, this.x + 30, dividerY + 1);

        return dividerY + 14;
    }

    section(y: number, label: string): number {
        this.text(
            this.x,
            y,
            label.toUpperCase(),
            8,
            TEXT.accent,
            'body',
            { letterSpacing: 1.6 }
        );
        this.rules.lineStyle(1, COLORS.lineSoft, 0.65);
        this.rules.lineBetween(this.x, y + 12, this.right, y + 12);

        return y + 21;
    }

    row(
        y: number,
        label: string,
        value: string,
        valueColor: string = TEXT.primary
    ): number {
        this.text(this.x, y, label, 9, TEXT.secondary, 'body');
        this.text(
            this.right,
            y,
            value,
            9.5,
            valueColor,
            'body',
            { originX: 1, originY: 0, align: 'right' }
        );

        return y + 19;
    }

    meter(
        y: number,
        label: string,
        value: string,
        ratio: number,
        color: number
    ): number {
        this.row(y, label, value);

        const trackY = y + 12;
        const fillWidth = this.width * Phaser.Math.Clamp(ratio, 0, 1);

        this.rules.fillStyle(COLORS.panelDeep, 0.9);
        this.rules.fillRoundedRect(this.x, trackY, this.width, 4, 2);
        this.rules.lineStyle(1, COLORS.lineSoft, 0.8);
        this.rules.strokeRoundedRect(this.x, trackY, this.width, 4, 2);

        if (fillWidth > 0) {
            this.rules.fillStyle(color, 0.88);
            this.rules.fillRoundedRect(
                this.x,
                trackY,
                Math.max(2, fillWidth),
                4,
                2
            );
        }

        return y + 24;
    }

    chipRow(y: number, chips: readonly PanelChip[]): number {
        let x = this.x;
        let rowY = y;

        for (const chip of chips) {
            const text = this.text(
                x + 8,
                rowY + 3,
                chip.label.toUpperCase(),
                7.5,
                TEXT.primary,
                'body',
                { letterSpacing: 0.9 }
            );
            const width = text.width + 16;

            if (x + width > this.right) {
                x = this.x;
                rowY += 21;
                text.setPosition(x + 8, rowY + 3);
            }

            this.rules.fillStyle(chip.color, 0.12);
            this.rules.fillRoundedRect(x, rowY, width, 17, 3);
            this.rules.lineStyle(1, chip.color, 0.5);
            this.rules.strokeRoundedRect(x, rowY, width, 17, 3);
            x += width + 6;
        }

        return rowY + 23;
    }

    paragraph(y: number, content: string, color: string = TEXT.secondary): number {
        const text = this.text(
            this.x,
            y,
            content,
            9,
            color,
            'body',
            { wordWrapWidth: this.width, lineSpacing: 3 }
        );

        return y + text.height + 10;
    }

    note(y: number, content: string): number {
        const text = createUiText(
            this.scene,
            this.x + 10,
            y + 8,
            content,
            {
                size: 9,
                color: TEXT.secondary,
                font: 'body',
                lineSpacing: 3,
                wordWrapWidth: this.width - 20
            }
        );
        const height = text.height + 16;

        this.rules.fillStyle(COLORS.panelDeep, 0.55);
        this.rules.fillRoundedRect(this.x, y, this.width, height, 4);
        this.rules.lineStyle(1, COLORS.lineSoft, 0.8);
        this.rules.strokeRoundedRect(this.x, y, this.width, height, 4);
        this.rules.fillStyle(COLORS.brass, 0.42);
        this.rules.fillRect(this.x + 1, y + 5, 2, height - 10);
        this.container.add(text);

        return y + height + 8;
    }

    text(
        x: number,
        y: number,
        content: string,
        size: number,
        color: string,
        font: keyof typeof FONTS = 'body',
        options: Omit<UiTextOptions, 'size' | 'color' | 'font'> = {}
    ): Phaser.GameObjects.Text {
        const text = createUiText(this.scene, x, y, content, {
            size,
            color,
            font,
            ...options
        });

        this.container.add(text);

        return text;
    }
}
