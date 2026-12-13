import { bindCharterChapter, generateCharterWorld } from '../world/CharterChapter.ts';
import { PlayerVisibility } from '../world/Visibility.ts';
import { projectRegionalKnowledge } from '../world/RegionalKnowledge.ts';
import type { FoundingState } from './SettlementSession.ts';

export class RegionalSurvey {
    private readonly world = generateCharterWorld(2);
    private readonly chapter = bindCharterChapter(this.world);
    read(s: FoundingState) {
        const observed = new PlayerVisibility('founder', this.world);
        const coordinates = s.known.map(key => { const [col,row] = key.split(',').map(Number); return {col,row}; });
        observed.applyObservation(coordinates);
        const tiles = this.world.tiles.filter(t => observed.isDiscovered(t));
        const home = tiles.find(t => t.col === 13 && t.row === 14)!;
        const identity = this.world.regionalIdentities.find(r => r.regionId === home.geographicRegionId)!;
        const knowledge = projectRegionalKnowledge({ regionId: identity.regionId, regionTiles: this.world.tiles,
            allTiles: this.world.tiles, visibility: observed, completeIdentity: identity });
        const site = this.chapter.preparation;
        return { tiles: tiles.map(t=>({col:t.col,row:t.row,terrain:t.terrain})), knowledge,
            neighbour: observed.isDiscovered(site) ? this.chapter.identities.get(site.id)! : null };
    }
}
