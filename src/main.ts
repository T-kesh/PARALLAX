import { startGame } from './game/main';

document.addEventListener('DOMContentLoaded', async () => {
    const parent = 'game-container';
    if (new URLSearchParams(location.search).get('replay') === 'sepolia') {
        startGame(parent);
        return;
    }
    const message = (s: string) => { document.getElementById(parent)!.textContent = s; };
    if (!navigator.locks) {
        message('Open the campaign on HTTPS or localhost to enable safe local saves.');
        return;
    }
    await navigator.locks.request('parallax.charter.active', { ifAvailable: true }, async lock => {
        if (!lock) { message('The campaign is open in another tab. Close that tab and refresh to resume.'); return; }
        startGame(parent);
        await new Promise<void>(resolve => window.addEventListener('pagehide', () => resolve(), { once: true }));
    });
});
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
