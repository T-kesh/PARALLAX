import type { CampaignRuntime } from '../campaign/CampaignRuntime.ts';
import {
    isValidActionJournal,
    type CampaignAction
} from '../campaign/WorldState.ts';
import type { GeographyVersion } from '../world/WorldGenerator.ts';

export type { CampaignAction };

export interface CampaignData {
    version: 1;
    geographyVersion: GeographyVersion;
    actions: CampaignAction[];
    previousExpeditions: CampaignAction[][];
}

const KEY = 'parallax.charter.campaign.v1';

export class SaveConflict extends Error { }

/**
 * Compatibility adapter for Charter warfare persistence.
 * When backed by a CampaignRuntime, reads and writes directly to
 * WorldState.warfare inside parallax.campaign.v2 (single authoritative store).
 * When constructed directly with a Storage object (legacy unit tests),
 * maintains standalone storage compatibility.
 */
export class CampaignSave {
    private runtime?: CampaignRuntime;
    private raw: string | null = null;
    private _data: CampaignData;
    private storage?: Pick<Storage, 'getItem' | 'setItem'>;
    private readonly key: string;

    constructor(
        source: CampaignRuntime | Pick<Storage, 'getItem' | 'setItem'>,
        key = KEY,
        newGeographyVersion: GeographyVersion = 2
    ) {
        this.key = key;

        if ('store' in source && 'world' in source) {
            this.runtime = source;
            this._data = this.projectFromRuntime();
            return;
        }

        this.storage = source;
        this.raw = source.getItem(key);
        try {
            const data = this.raw === null
                ? { version: 1, actions: [], geographyVersion: newGeographyVersion }
                : JSON.parse(this.raw);
            const geographyVersion = data?.geographyVersion === undefined
                ? 1
                : data.geographyVersion;
            const previousExpeditions = data?.previousExpeditions === undefined
                ? []
                : data.previousExpeditions;
            if (
                data?.version !== 1 ||
                (geographyVersion !== 1 && geographyVersion !== 2) ||
                !isValidActionJournal(data.actions) ||
                !Array.isArray(previousExpeditions) ||
                previousExpeditions.some((j: unknown) => !isValidActionJournal(j))
            ) {
                throw Error();
            }
            this._data = {
                version: 1,
                geographyVersion,
                actions: data.actions,
                previousExpeditions
            };
        } catch {
            throw new SaveConflict('Incompatible campaign save. The original data has been preserved.');
        }
    }

    private projectFromRuntime(): CampaignData {
        const w = this.runtime!.state.warfare;
        return {
            version: 1,
            geographyVersion: w.geographyVersion,
            actions: w.actions,
            previousExpeditions: w.previousExpeditions
        };
    }

    get data(): CampaignData {
        return this.runtime ? this.projectFromRuntime() : this._data;
    }

    write(next: CampaignData) {
        if (this.runtime) {
            try {
                this.runtime.store.commit(s => {
                    s.warfare = {
                        geographyVersion: next.geographyVersion,
                        actions: structuredClone(next.actions),
                        previousExpeditions: structuredClone(next.previousExpeditions)
                    };
                });
            } catch (error) {
                throw new SaveConflict(error instanceof Error ? error.message : 'Campaign save failed.');
            }
            this._data = this.projectFromRuntime();
            return;
        }

        if (this.storage!.getItem(this.key) !== this.raw) {
            throw new SaveConflict('Another tab changed the campaign. Reload to resume.');
        }
        const raw = JSON.stringify({
            version: next.version,
            geographyVersion: next.geographyVersion,
            actions: next.actions,
            previousExpeditions: next.previousExpeditions
        });
        this.storage!.setItem(this.key, raw);
        this.raw = raw;
        this._data = next;
    }

    get expedition(): number {
        return this.data.previousExpeditions.length + 1;
    }

    startNextExpedition() {
        const { actions, previousExpeditions } = this.data;
        const battle = actions.find(a => a.kind === 'battle');
        if (!battle) {
            throw new SaveConflict('The current encounter is unresolved.');
        }
        this.write({
            version: 1,
            geographyVersion: 2,
            actions: [],
            previousExpeditions: [...previousExpeditions, actions]
        });
    }

    append(...actions: CampaignAction[]) {
        this.write({ ...this.data, actions: [...this.data.actions, ...actions] });
    }
}
