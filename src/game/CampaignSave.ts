import type { UnitTypeId } from '../world/UnitArchetypes.ts';
import type { GeographyVersion } from '../world/WorldGenerator.ts';

export type CampaignAction =
    | { kind: 'step' | 'contact'; col: number; row: number }
    | { kind: 'round' | 'claim' }
    | { kind: 'recruit'; unit: UnitTypeId }
    | { kind: 'battle'; outcome: number };

export interface CampaignData {
    version: 1;
    geographyVersion: GeographyVersion;
    actions: CampaignAction[];
    previousExpeditions: CampaignAction[][];
}

const KEY = 'parallax.charter.campaign.v1';

export class SaveConflict extends Error { }

export class CampaignSave {
    private raw: string | null;
    data: CampaignData;
    private storage: Pick<Storage, 'getItem' | 'setItem'>;
    private readonly key: string;

    constructor(
        storage: Pick<Storage, 'getItem' | 'setItem'>,
        key = KEY,
        newGeographyVersion: GeographyVersion = 2
    ) {
        this.storage = storage;
        this.key = key;
        this.raw = storage.getItem(key);
        try {
            const data = this.raw === null
                ? { version: 1, actions: [], geographyVersion: newGeographyVersion }
                : JSON.parse(this.raw);
            const geographyVersion = data?.geographyVersion === undefined
                ? 1
                : data.geographyVersion;
            const invalidJournal = (actions: CampaignAction[]) =>
                !Array.isArray(actions) ||
                actions.some((a: CampaignAction) => {
                    if (!a || typeof a !== 'object') return true;
                    switch (a.kind) {
                        case 'round':
                        case 'claim':
                            return false;
                        case 'step':
                        case 'contact':
                            return !Number.isInteger(a.col) || a.col < 0 || a.col >= 30 ||
                                !Number.isInteger(a.row) || a.row < 0 || a.row >= 24;
                        case 'recruit':
                            return !['spear-infantry', 'archer', 'cavalry'].includes(a.unit);
                        case 'battle':
                            return !Number.isInteger(a.outcome) || a.outcome < 0 || a.outcome > 3;
                        default:
                            return true;
                    }
                }) ||
                actions.filter(a => a.kind === 'battle').length > 1;
            const previousExpeditions = data?.previousExpeditions === undefined
                ? []
                : data.previousExpeditions;
            if (
                data?.version !== 1 ||
                (geographyVersion !== 1 && geographyVersion !== 2) ||
                invalidJournal(data.actions) ||
                !Array.isArray(previousExpeditions) ||
                previousExpeditions.some(invalidJournal)
            ) {
                throw Error();
            }
            this.data = {
                version: 1,
                geographyVersion,
                actions: data.actions,
                previousExpeditions
            };
        } catch {
            throw new SaveConflict('Incompatible campaign save. The original data has been preserved.');
        }
    }

    write(next: CampaignData) {
        if (this.storage.getItem(this.key) !== this.raw) {
            throw new SaveConflict('Another tab changed the campaign. Reload to resume.');
        }
        const raw = JSON.stringify({
            version: next.version,
            geographyVersion: next.geographyVersion,
            actions: next.actions,
            previousExpeditions: next.previousExpeditions
        });
        this.storage.setItem(this.key, raw);
        this.raw = raw;
        this.data = next;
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
