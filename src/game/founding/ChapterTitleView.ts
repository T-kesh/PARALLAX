import { ACT_ONE_TITLE } from '../../founding/Opening.ts';

/**
 * Full-screen cinematic chapter announcement overlay.
 * Choreographs a two-stage entrance and exit over the live clearing:
 *   1. Background softens into an airy optical blur while remaining luminous and recognizable.
 *   2. Centered three-tier display typography (`ACT I` / `A New Beginning` / flanking hairlines
 *      around `PARALLAX`) fades in cleanly and holds for comfortable reading.
 *   3. On exit, the typography dissolves first, then the blur racks back into sharp focus
 *      before ordinary gameplay HUD returns.
 */
export class ChapterTitleView {
    readonly root: HTMLElement;
    private readonly eyebrowEl: HTMLElement;
    private readonly titleEl: HTMLElement;
    private readonly subcaptionEl: HTMLElement;
    private active = false;
    private startedAt = 0;
    private holdTimer = 0;
    private fadeTimer = 0;
    private onComplete?: () => void;

    constructor(parent: HTMLElement) {
        this.root = document.createElement('section');
        this.root.className = 'fd-chapter-overlay';
        this.root.setAttribute('role', 'status');
        this.root.setAttribute('aria-live', 'polite');
        this.root.hidden = true;

        const backdrop = document.createElement('div');
        backdrop.className = 'fd-chapter-backdrop';
        backdrop.setAttribute('aria-hidden', 'true');

        const inner = document.createElement('div');
        inner.className = 'fd-chapter-card';

        this.eyebrowEl = document.createElement('span');
        this.eyebrowEl.className = 'fd-chapter-eyebrow';

        this.titleEl = document.createElement('h1');
        this.titleEl.className = 'fd-chapter-title';

        const ornament = document.createElement('div');
        ornament.className = 'fd-chapter-ornament';

        const leftLine = document.createElement('i');
        leftLine.className = 'fd-chapter-line is-left';
        leftLine.setAttribute('aria-hidden', 'true');

        this.subcaptionEl = document.createElement('span');
        this.subcaptionEl.className = 'fd-chapter-world';

        const rightLine = document.createElement('i');
        rightLine.className = 'fd-chapter-line is-right';
        rightLine.setAttribute('aria-hidden', 'true');

        ornament.append(leftLine, this.subcaptionEl, rightLine);
        inner.append(this.eyebrowEl, this.titleEl, ornament);
        this.root.append(backdrop, inner);
        parent.append(this.root);

        this.root.addEventListener('click', this.handleEarlyDismiss);
    }

    get isActive(): boolean {
        return this.active;
    }

    play(
        eyebrow = ACT_ONE_TITLE.eyebrow,
        title = ACT_ONE_TITLE.title,
        onComplete?: () => void,
        subcaption = ACT_ONE_TITLE.subcaption
    ): void {
        this.cancelTimers();
        this.active = true;
        this.startedAt = performance.now();
        this.onComplete = onComplete;

        this.eyebrowEl.textContent = eyebrow;
        this.titleEl.textContent = title;
        this.subcaptionEl.textContent = subcaption;
        this.root.hidden = false;
        this.root.classList.remove('is-fading');
        this.root.classList.remove('is-visible');
        void this.root.offsetWidth;
        this.root.classList.add('is-visible');

        window.addEventListener('keydown', this.handleEarlyDismiss);
        this.holdTimer = window.setTimeout(() => {
            this.beginFadeOut();
        }, ACT_ONE_TITLE.holdMs);
    }

    private handleEarlyDismiss = (): void => {
        if (!this.active) return;
        if (performance.now() - this.startedAt < ACT_ONE_TITLE.minDismissMs) return;
        this.beginFadeOut();
    };

    private beginFadeOut(): void {
        if (!this.active || this.root.classList.contains('is-fading')) return;
        clearTimeout(this.holdTimer);
        window.removeEventListener('keydown', this.handleEarlyDismiss);
        this.root.classList.add('is-fading');
        this.fadeTimer = window.setTimeout(() => {
            this.finish();
        }, ACT_ONE_TITLE.fadeOutMs);
    }

    private finish(): void {
        this.cancelTimers();
        this.active = false;
        this.root.hidden = true;
        this.root.classList.remove('is-visible', 'is-fading');
        const cb = this.onComplete;
        this.onComplete = undefined;
        cb?.();
    }

    private cancelTimers(): void {
        clearTimeout(this.holdTimer);
        clearTimeout(this.fadeTimer);
        window.removeEventListener('keydown', this.handleEarlyDismiss);
    }

    destroy(): void {
        this.cancelTimers();
        this.active = false;
        this.onComplete = undefined;
        this.root.removeEventListener('click', this.handleEarlyDismiss);
        this.root.remove();
    }
}
