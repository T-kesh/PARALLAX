import * as Phaser from 'phaser';
import { FONTS, TEXT } from './Theme.ts';

export interface UiTextOptions {
    size?: number;
    color?: string;
    font?: keyof typeof FONTS;
    letterSpacing?: number;
    lineSpacing?: number;
    align?: 'left' | 'center' | 'right';
    wordWrapWidth?: number;
    originX?: number;
    originY?: number;
    alpha?: number;
}

export function createUiText(
    scene: Phaser.Scene,
    x: number,
    y: number,
    content: string,
    options: UiTextOptions = {}
): Phaser.GameObjects.Text {
    const style: Phaser.Types.GameObjects.Text.TextStyle = {
        fontFamily: FONTS[options.font ?? 'body'],
        fontSize: `${options.size ?? 12}px`,
        color: options.color ?? TEXT.primary,
        align: options.align ?? 'left',
        lineSpacing: options.lineSpacing ?? 0
    };

    if (options.wordWrapWidth !== undefined) {
        style.wordWrap = {
            width: options.wordWrapWidth,
            useAdvancedWrap: true
        };
    }

    const text = scene.add.text(x, y, content, style);

    if (options.letterSpacing !== undefined) {
        text.setLetterSpacing(options.letterSpacing);
    }

    if (options.originX !== undefined || options.originY !== undefined) {
        text.setOrigin(options.originX ?? 0, options.originY ?? 0);
    }

    if (options.alpha !== undefined) {
        text.setAlpha(options.alpha);
    }

    return text;
}
