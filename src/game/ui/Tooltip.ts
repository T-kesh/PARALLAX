import * as Phaser from 'phaser';
import { COLORS, DEPTH, TEXT, UI_LAYOUT } from './Theme.ts';
import { createUiText } from './UiText.ts';
import type { TooltipRoutePreview } from './HudTypes.ts';

/** Single shared pointer tooltip, kept out of the dossier panel. */
export class Tooltip {
    private readonly container: Phaser.GameObjects.Container;
    private readonly background: Phaser.GameObjects.Graphics;
    private readonly title: Phaser.GameObjects.Text;
    private readonly detail: Phaser.GameObjects.Text;
    private readonly routeLabel: Phaser.GameObjects.Text;
    private readonly routeHeadline: Phaser.GameObjects.Text;
    private readonly routeStatus: Phaser.GameObjects.Text;
    private key = '';
    private contentBottom = 0;
    private dividerY = 0;

    constructor(scene: Phaser.Scene) {
        this.container = scene.add
            .container(0, 0)
            .setScrollFactor(0)
            .setDepth(DEPTH.tooltip)
            .setVisible(false);
        this.background = scene.add.graphics();
        this.title = createUiText(scene, 13, 9, '', {
            size: 10,
            font: 'display',
            color: TEXT.primary,
            letterSpacing: 0.7,
            wordWrapWidth: 238
        });
        this.detail = createUiText(scene, 13, 25, '', {
            size: 9,
            font: 'body',
            color: TEXT.secondary,
            lineSpacing: 3,
            wordWrapWidth: 238
        });
        this.routeLabel = createUiText(scene, 13, 0, 'ROUTE PREVIEW', {
            size: 7,
            font: 'body',
            color: TEXT.accent,
            letterSpacing: 1.5
        });
        this.routeHeadline = createUiText(scene, 13, 0, '', {
            size: 9.5,
            font: 'body',
            color: TEXT.primary,
            letterSpacing: 0.3
        });
        this.routeStatus = createUiText(scene, 13, 0, '', {
            size: 8,
            font: 'body',
            color: TEXT.muted,
            letterSpacing: 0.8,
            wordWrapWidth: 238
        });
        this.routeLabel.setVisible(false);
        this.routeHeadline.setVisible(false);
        this.routeStatus.setVisible(false);

        this.container.add([
            this.background,
            this.title,
            this.detail,
            this.routeLabel,
            this.routeHeadline,
            this.routeStatus
        ]);
    }

    show(
        title: string,
        detail: string,
        x: number,
        y: number,
        route?: TooltipRoutePreview
    ): void {
        const routeKey = route
            ? `${route.headline}|${route.status}|${route.tone}`
            : '';
        const key = `${title}|${detail}|${routeKey}`;

        if (key !== this.key) {
            this.key = key;
            this.title.setText(title);
            this.detail.setText(detail);
            this.title.setY(9);
            this.detail.setY(9 + this.title.height + 3);
            this.layoutRoute(route);
            this.draw();
        }

        const width = this.width();
        const height = this.height();
        const screenX = Phaser.Math.Clamp(
            x + 18,
            12,
            UI_LAYOUT.width - width - 12
        );
        const screenY = Phaser.Math.Clamp(
            y + 20,
            UI_LAYOUT.topBarHeight + 8,
            UI_LAYOUT.height - height - 12
        );

        this.container
            .setPosition(screenX, screenY)
            .setVisible(true)
            .setAlpha(1);
    }

    hide(): void {
        this.container.setVisible(false);
        this.key = '';
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.container];
    }

    destroy(): void {
        this.container.destroy(true);
    }

    private layoutRoute(route: TooltipRoutePreview | undefined): void {
        const detailBottom = this.detail.y + this.detail.height;

        this.routeLabel.setVisible(route !== undefined);
        this.routeHeadline.setVisible(route !== undefined);
        this.routeStatus.setVisible(route !== undefined);

        if (!route) {
            this.contentBottom = detailBottom + 9;
            return;
        }

        this.dividerY = detailBottom + 7;
        this.routeLabel.setPosition(13, this.dividerY + 6);
        this.routeHeadline
            .setPosition(13, this.dividerY + 18)
            .setText(route.headline);
        this.routeStatus
            .setPosition(13, this.dividerY + 32)
            .setText(route.status)
            .setColor(routeToneColor(route.tone));
        this.contentBottom = this.routeStatus.y + this.routeStatus.height + 9;
    }

    private width(): number {
        const routeWidth = this.routeStatus.visible
            ? Math.max(
                this.routeLabel.width,
                this.routeHeadline.width,
                this.routeStatus.width
            )
            : 0;

        return Math.max(
            132,
            Math.min(
                280,
                Math.max(
                    this.title.width,
                    this.detail.width,
                    routeWidth
                ) + 26
            )
        );
    }

    private height(): number {
        return Math.max(
            9 + this.title.height + 3 + this.detail.height + 9,
            this.contentBottom
        );
    }

    private draw(): void {
        const width = this.width();
        const height = this.height();

        this.background.clear();
        this.background.fillStyle(COLORS.shadow, 0.35);
        this.background.fillRoundedRect(3, 4, width, height, 4);
        this.background.fillStyle(COLORS.panelDeep, 0.97);
        this.background.fillRoundedRect(0, 0, width, height, 4);
        this.background.lineStyle(1, COLORS.line, 0.95);
        this.background.strokeRoundedRect(0, 0, width, height, 4);
        this.background.fillStyle(COLORS.brass, 0.8);
        this.background.fillRect(0, 4, 2, height - 8);

        if (this.routeStatus.visible) {
            this.background.lineStyle(1, COLORS.lineSoft, 0.85);
            this.background.lineBetween(13, this.dividerY, width - 13, this.dividerY);
        }
    }
}

function routeToneColor(tone: TooltipRoutePreview['tone']): string {
    switch (tone) {
        case 'complete':
            return TEXT.verdigris;
        case 'partial':
            return TEXT.accent;
        case 'blocked':
        case 'unreachable':
            return TEXT.danger;
    }
}
