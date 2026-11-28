import type { TileVisibilityState } from '../../world/Visibility.ts';

export interface VisibilityPresentation {
    readonly showTerrain: boolean;
    readonly showRememberedSettlement: boolean;
    readonly showLiveInformation: boolean;
    readonly showRouteInformation: boolean;
}

const PRESENTATION: Readonly<Record<
    TileVisibilityState,
    VisibilityPresentation
>> = Object.freeze({
    unknown: Object.freeze({
        showTerrain: false,
        showRememberedSettlement: false,
        showLiveInformation: false,
        showRouteInformation: false
    }),
    discovered: Object.freeze({
        showTerrain: true,
        showRememberedSettlement: true,
        showLiveInformation: false,
        showRouteInformation: false
    }),
    visible: Object.freeze({
        showTerrain: true,
        showRememberedSettlement: true,
        showLiveInformation: true,
        showRouteInformation: true
    })
});

/** Single policy for map art and every information-bearing interaction. */
export function visibilityPresentation(
    state: TileVisibilityState
): VisibilityPresentation {
    return PRESENTATION[state];
}

