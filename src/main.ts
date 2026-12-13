import { CampaignRuntime } from './campaign/CampaignRuntime.ts';
import type { Perspective } from './campaign/WorldState.ts';
import { startGame } from './game/main.ts';
import './game/founding/founding.css';

function parseDevPerspectiveOverride(search: URLSearchParams): Perspective | null {
    const mode = search.get('mode');
    if (mode === 'settlement' || mode === 'founding') return 'settlement';
    if (mode === 'region') return 'region';
    if (mode === 'warfare' || mode === 'charter') return 'warfare';
    return null;
}

document.addEventListener('DOMContentLoaded', async () => {
    const parent = 'game-container';
    const message = (s: string) => {
        const host = document.getElementById(parent);
        if (host) host.textContent = s;
    };

    if (!navigator.locks) {
        message('Open the campaign on HTTPS or localhost to enable safe local saves.');
        return;
    }

    await navigator.locks.request('parallax.campaign.active', { ifAvailable: true }, async lock => {
        if (!lock) {
            message('Your campaign is open in another tab. Return to that tab to continue, or close it and refresh here.');
            return;
        }
        try {
            const runtime = CampaignRuntime.fromStorage(window.localStorage);
            const search = new URLSearchParams(location.search);
            const devOverride = parseDevPerspectiveOverride(search);
            // Developer query override opens the requested perspective for testing
            // without overwriting or corrupting the persisted campaign perspective.
            const initialPerspective = devOverride ?? runtime.state.campaign.activePerspective;
            await startGame(parent, runtime, initialPerspective);
        } catch (error) {
            message(error instanceof Error ? error.message : 'Unable to open the saved game.');
        }
        await new Promise<void>(resolve =>
            window.addEventListener('pagehide', () => resolve(), { once: true })
        );
    });
});

window.addEventListener('pageshow', e => {
    if (e.persisted) location.reload();
});
