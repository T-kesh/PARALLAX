import { CampaignRuntime } from './campaign/CampaignRuntime.ts';
import { inspectStoredWorld } from './campaign/CampaignStore.ts';
import { resolveStartupPerspective } from './founding/Opening.ts';
import { promptWorldEntry } from './game/founding/WorldEntryOverlay.ts';
import { startGame } from './game/main.ts';
import './game/founding/founding.css';

function parseDevPerspectiveOverride(search: URLSearchParams): 'settlement' | 'region' | null {
    const mode = search.get('mode');
    if (mode === 'settlement' || mode === 'founding') return 'settlement';
    if (mode === 'region') return 'region';
    return null;
}

document.addEventListener('DOMContentLoaded', async () => {
    const parent = 'game-container';
    const message = (s: string) => {
        const host = document.getElementById(parent);
        if (host) host.textContent = s;
    };

    if (!navigator.locks) {
        message('Open the world on HTTPS or localhost to enable safe local saves.');
        return;
    }

    await navigator.locks.request('parallax.campaign.active', { ifAvailable: true }, async lock => {
        if (!lock) {
            message('Your world is open in another tab. Return to that tab to continue, or close it and refresh here.');
            return;
        }
        try {
            const search = new URLSearchParams(location.search);
            const devOverride = parseDevPerspectiveOverride(search);
            const stored = inspectStoredWorld(window.localStorage);

            let runtime: CampaignRuntime;
            // Show the restrained Continue / Begin New World choice only when an
            // existing world save is present (and is not still at initial awakening).
            const shouldOfferEntryChoice =
                devOverride === null &&
                stored.exists &&
                stored.openingStage !== 'awakening';

            if (shouldOfferEntryChoice) {
                const choice = await promptWorldEntry(stored);
                runtime = choice === 'new-world'
                    ? CampaignRuntime.startFreshWorld(window.localStorage)
                    : CampaignRuntime.fromStorage(window.localStorage);
            } else {
                runtime = CampaignRuntime.fromStorage(window.localStorage);
            }

            // Developer query override opens the requested perspective for testing
            // without overwriting or corrupting the persisted world perspective.
            const initialPerspective =
                devOverride ??
                resolveStartupPerspective(
                    runtime.state.homeSettlement.opening,
                    runtime.state.campaign.activePerspective
                );
            await startGame(parent, runtime, initialPerspective);
        } catch (error) {
            message(error instanceof Error ? error.message : 'Unable to open the saved world.');
        }
        await new Promise<void>(resolve =>
            window.addEventListener('pagehide', () => resolve(), { once: true })
        );
    });
});

window.addEventListener('pageshow', e => {
    if (e.persisted) location.reload();
});
