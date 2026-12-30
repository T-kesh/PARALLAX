import type { StoredWorldSummary } from '../../campaign/CampaignStore.ts';

export type WorldEntryChoice = 'continue' | 'new-world';

const base = import.meta.env.BASE_URL + 'founding/';

/**
 * Atmospheric, story-driven World Entry screen shown only when an existing
 * saved world is detected in local storage. Genuinely empty storage skips this
 * screen completely and opens straight into the Act I awakening.
 */
export function promptWorldEntry(
    summary: StoredWorldSummary,
    container: HTMLElement = document.getElementById('app') ?? document.body
): Promise<WorldEntryChoice> {
    return new Promise(resolve => {
        const backdrop = document.createElement('section');
        backdrop.className = 'fd-entry-screen';
        backdrop.setAttribute('aria-label', 'World entry');

        const artLayer = document.createElement('div');
        artLayer.className = 'fd-entry-art';
        artLayer.style.backgroundImage = `url("${base}ground-0-0.jpg")`;

        const veil = document.createElement('div');
        veil.className = 'fd-entry-veil';

        const content = document.createElement('div');
        content.className = 'fd-entry';

        const mark = document.createElement('i');
        mark.className = 'fd-entry-mark';
        mark.setAttribute('aria-hidden', 'true');

        const brand = document.createElement('h1');
        brand.className = 'fd-entry-title';
        brand.textContent = 'PARALLAX';

        const rule = document.createElement('div');
        rule.className = 'fd-entry-rule';

        const subtitle = document.createElement('p');
        subtitle.className = 'fd-entry-subtitle';
        subtitle.textContent = 'A Living Frontier';

        const status = document.createElement('p');
        status.className = 'fd-entry-meta';
        const place = summary.clearingName ?? 'Alder Clearing';
        if (summary.source === 'legacy-v1') {
            status.textContent = `${place}  ·  Earlier saved world ready to resume`;
        } else if (summary.day !== null && summary.residentCount !== null) {
            status.textContent = `${place}  ·  Day ${summary.day}  ·  ${summary.residentCount} residents`;
        } else {
            status.textContent = `${place}  ·  Saved world ready to resume`;
        }

        const actions = document.createElement('div');
        actions.className = 'fd-entry-actions';

        const continueBtn = document.createElement('button');
        continueBtn.type = 'button';
        continueBtn.className = 'fd-entry-btn is-primary';
        continueBtn.textContent = 'Continue World';

        const newBtn = document.createElement('button');
        newBtn.type = 'button';
        newBtn.className = 'fd-entry-btn';
        newBtn.textContent = 'Begin New World';

        const confirmBox = document.createElement('div');
        confirmBox.className = 'fd-entry-confirm';
        confirmBox.hidden = true;

        const confirmCopy = document.createElement('p');
        confirmCopy.textContent = 'Begin a new world from the start? Your current saved world will be replaced.';

        const confirmActions = document.createElement('div');
        confirmActions.className = 'fd-entry-actions';

        const confirmYes = document.createElement('button');
        confirmYes.type = 'button';
        confirmYes.className = 'fd-entry-btn is-danger';
        confirmYes.textContent = 'Start New World';

        const confirmCancel = document.createElement('button');
        confirmCancel.type = 'button';
        confirmCancel.className = 'fd-entry-btn';
        confirmCancel.textContent = 'Cancel';

        const finish = (choice: WorldEntryChoice) => {
            backdrop.classList.add('is-leaving');
            window.setTimeout(() => {
                backdrop.remove();
                resolve(choice);
            }, 220);
        };

        continueBtn.onclick = () => finish('continue');
        newBtn.onclick = () => {
            confirmBox.hidden = false;
            confirmYes.focus();
        };
        confirmYes.onclick = () => finish('new-world');
        confirmCancel.onclick = () => {
            confirmBox.hidden = true;
            newBtn.focus();
        };

        actions.append(continueBtn, newBtn);
        confirmActions.append(confirmYes, confirmCancel);
        confirmBox.append(confirmCopy, confirmActions);
        content.append(mark, brand, rule, subtitle, status, actions, confirmBox);
        backdrop.append(artLayer, veil, content);
        container.append(backdrop);
        continueBtn.focus();
    });
}
