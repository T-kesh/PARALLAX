import { startGame } from './game/main';
import './game/founding/founding.css';

document.addEventListener('DOMContentLoaded', async () => {
    const parent = 'game-container';
    const url = new URL(location.href);
    const search = url.searchParams;
    const message = (s: string) => { document.getElementById(parent)!.textContent = s; };
    if (!navigator.locks) {
        message('Open the campaign on HTTPS or localhost to enable safe local saves.');
        return;
    }
    await navigator.locks.request('parallax.charter.active', { ifAvailable: true }, async lock => {
        if (!lock) { message('Your campaign is open in another tab. Return to that tab to continue, or close it and refresh here.'); return; }
        try {
            const charter = search.get('mode') === 'charter' || search.get('campaign') === 'charter';
            if (!search.has('mode') && !charter && localStorage.getItem('parallax.charter.campaign.v1') !== null) {
                const menu = document.createElement('section');
                menu.className = 'fd-entry';
                const heading = document.createElement('h1'); heading.textContent = 'The frontier';
                const brand = document.createElement('small'); brand.textContent = 'PARALLAX';
                menu.append(brand,heading);
                for (const [mode,label] of [['charter','Resume Broken Road Charter'],['founding','Enter Alder Clearing']]) {
                    const a = document.createElement('a'); a.href = '?mode='+mode; a.textContent = label; menu.append(a);
                }
                document.getElementById(parent)!.replaceChildren(menu);
            } else await startGame(parent, charter ? 'charter' : 'founding');
        } catch (error) {
            message(error instanceof Error ? error.message : 'Unable to open the saved game.');
        }
        await new Promise<void>(resolve => window.addEventListener('pagehide', () => resolve(), { once: true }));
    });
});
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
