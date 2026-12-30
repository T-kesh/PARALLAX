export type DialoguePerspective = 'npc' | 'protagonist';

export interface PortraitSpec {
    readonly sheet: 'protagonist' | 'people' | 'neighbours';
    readonly col: number;
    readonly row: number;
}

export interface DialogueChoice {
    readonly label: string;
    readonly kind?: 'primary' | 'secondary' | 'contribution';
    readonly onSelect: () => void;
}

export interface DialogueWorkControls {
    readonly currentLabel: string;
    readonly options: ReadonlyMap<string, string>;
    readonly currentValue: string;
    readonly onAssign: (job: string) => void;
}

export interface DialogueRenderModel {
    readonly perspective: DialoguePerspective;
    readonly speakerName: string;
    readonly speakerRole: string;
    readonly portrait: PortraitSpec;
    readonly lines: readonly string[];
    readonly detail?: string;
    readonly choices?: readonly DialogueChoice[];
    readonly work?: DialogueWorkControls;
    readonly onClose: () => void;
}

const SHEET_COLS: Readonly<Record<PortraitSpec['sheet'], number>> = {
    protagonist: 4,
    people: 4,
    neighbours: 3
};

const SHEET_ROWS: Readonly<Record<PortraitSpec['sheet'], number>> = {
    protagonist: 5,
    people: 4,
    neighbours: 4
};

const base = import.meta.env.BASE_URL + 'founding/';

/**
 * Resolves a portrait crop for an existing resident using their look index
 * (`people.png` cols 1..3 for Mara/Oren/Nell, `neighbours.png` cols 0..2 for Ives/Eda/Kit).
 */
export function residentPortrait(residentIndex: number, look: number, warm = false): PortraitSpec {
    const resolvedLook = residentIndex >= 4 ? residentIndex + 1 : look;
    if (resolvedLook >= 4) {
        return { sheet: 'neighbours', col: resolvedLook - 4, row: warm ? 1 : 0 };
    }
    return { sheet: 'people', col: resolvedLook, row: warm ? 1 : 0 };
}

export function protagonistPortrait(expressive = false): PortraitSpec {
    return { sheet: 'protagonist', col: expressive ? 3 : 0, row: 1 };
}

/**
 * Bottom-anchored, translucent story-driven dialogue interface.
 * Visually distinguishes NPC turns (left portrait, warm brass accent) from
 * protagonist turns (right portrait, cool verdigris-slate accent) while keeping
 * the living clearing visible behind the panel.
 */
export class DialogueView {
    readonly root: HTMLElement;
    private readonly card: HTMLElement;
    private readonly portraitEl: HTMLElement;
    private readonly bodyEl: HTMLElement;
    private readonly speakerRow: HTMLElement;
    private readonly nameEl: HTMLElement;
    private readonly roleEl: HTMLElement;
    private readonly textEl: HTMLElement;
    private readonly actionsEl: HTMLElement;
    private readonly closeBtn: HTMLButtonElement;
    private lastSpeakerKey = '';
    private onCloseHandler?: () => void;

    constructor(parent: HTMLElement) {
        this.root = document.createElement('section');
        this.root.className = 'fd-dialogue-wrap';
        this.root.setAttribute('aria-live', 'polite');
        this.root.hidden = true;

        this.card = document.createElement('article');
        this.card.className = 'fd-dialogue';

        this.portraitEl = document.createElement('div');
        this.portraitEl.className = 'fd-dialogue-portrait';
        this.portraitEl.setAttribute('aria-hidden', 'true');

        this.bodyEl = document.createElement('div');
        this.bodyEl.className = 'fd-dialogue-body';

        this.speakerRow = document.createElement('header');
        this.speakerRow.className = 'fd-dialogue-speaker';

        this.nameEl = document.createElement('h2');
        this.roleEl = document.createElement('small');

        this.textEl = document.createElement('div');
        this.textEl.className = 'fd-dialogue-text';

        this.actionsEl = document.createElement('div');
        this.actionsEl.className = 'fd-dialogue-actions';

        this.closeBtn = document.createElement('button');
        this.closeBtn.type = 'button';
        this.closeBtn.className = 'fd-dialogue-close';
        this.closeBtn.textContent = '×';
        this.closeBtn.setAttribute('aria-label', 'Close conversation');
        this.closeBtn.onclick = () => this.onCloseHandler?.();

        this.speakerRow.append(this.nameEl, this.roleEl, this.closeBtn);
        this.bodyEl.append(this.speakerRow, this.textEl, this.actionsEl);
        this.card.append(this.portraitEl, this.bodyEl);
        this.root.append(this.card);
        parent.append(this.root);
    }

    get visible(): boolean {
        return !this.root.hidden;
    }

    render(model: DialogueRenderModel): void {
        this.onCloseHandler = model.onClose;
        this.root.hidden = false;
        this.card.dataset.perspective = model.perspective;

        const speakerKey = `${model.perspective}:${model.speakerName}:${model.lines[0] ?? ''}`;
        if (speakerKey !== this.lastSpeakerKey) {
            this.lastSpeakerKey = speakerKey;
            this.card.classList.remove('is-switching');
            void this.card.offsetWidth;
            this.card.classList.add('is-switching');
        }

        this.applyPortrait(model.portrait);
        this.nameEl.textContent = model.speakerName;
        this.roleEl.textContent = model.speakerRole;

        this.textEl.replaceChildren();
        for (const line of model.lines) {
            const p = document.createElement('p');
            p.textContent = line;
            this.textEl.append(p);
        }
        if (model.detail) {
            const note = document.createElement('p');
            note.className = 'fd-dialogue-note';
            note.textContent = model.detail;
            this.textEl.append(note);
        }

        this.actionsEl.replaceChildren();
        if (model.choices && model.choices.length > 0) {
            const choiceList = document.createElement('div');
            choiceList.className = 'fd-dialogue-choices';
            for (const choice of model.choices) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className =
                    choice.kind === 'contribution'
                        ? 'fd-dlg-btn is-contribution'
                        : choice.kind === 'primary'
                            ? 'fd-dlg-btn is-primary'
                            : 'fd-dlg-btn';
                btn.textContent = choice.label;
                btn.onclick = () => choice.onSelect();
                choiceList.append(btn);
            }
            this.actionsEl.append(choiceList);
        }

        if (model.work) {
            const workBar = document.createElement('div');
            workBar.className = 'fd-dialogue-work';

            const label = document.createElement('span');
            label.className = 'fd-dialogue-work-label';
            label.textContent = 'Current work · ' + model.work.currentLabel;

            const controls = document.createElement('div');
            controls.className = 'fd-dialogue-work-controls';

            const select = document.createElement('select');
            select.setAttribute('aria-label', 'Work assignment');
            for (const [id, text] of model.work.options) {
                const opt = document.createElement('option');
                opt.value = id;
                opt.textContent = text;
                select.append(opt);
            }
            select.value = model.work.currentValue;

            const assignBtn = document.createElement('button');
            assignBtn.type = 'button';
            assignBtn.className = 'fd-dlg-btn is-primary';
            assignBtn.textContent = 'Assign work';
            const onAssign = model.work.onAssign;
            assignBtn.onclick = () => onAssign(select.value);

            controls.append(select, assignBtn);
            workBar.append(label, controls);
            this.actionsEl.append(workBar);
        }
    }

    hide(): void {
        this.root.hidden = true;
        this.lastSpeakerKey = '';
    }

    destroy(): void {
        this.root.remove();
    }

    private applyPortrait(spec: PortraitSpec): void {
        const cols = SHEET_COLS[spec.sheet];
        const rows = SHEET_ROWS[spec.sheet];
        // Scale each 96x112 frame to 124x145 so head & upper shoulders frame cleanly in 80x88 portrait box.
        const cellW = 124;
        const cellH = 145;
        const bgW = cols * cellW;
        const bgH = rows * cellH;
        const offsetX = spec.col * cellW + 22;
        const offsetY = spec.row * cellH + 1;

        this.portraitEl.style.backgroundImage = `url("${base}${spec.sheet}.png")`;
        this.portraitEl.style.backgroundSize = `${bgW}px ${bgH}px`;
        this.portraitEl.style.backgroundPosition = `-${offsetX}px -${offsetY}px`;
    }
}
