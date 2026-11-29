import type { CampaignZone, Terrain } from '../../world/WorldGenerator.ts';
import type { SettlementType } from '../../world/StrategicLocations.ts';
import type { FactionId } from '../../world/SettlementControl.ts';

export const UI_LAYOUT = {
    width: 1024,
    height: 768,
    topBarHeight: 60,
    bottomBarHeight: 64,
    bottomBarY: 704,
    panelX: 16,
    panelY: 72,
    panelWidth: 300,
    panelHeight: 616,
    panelPadding: 18,
    gutter: 16
} as const;

/**
 * The world is rendered through the main camera into this rectangle only.
 * Keeping the map out from under the shell makes the inspector readable and
 * guarantees the terrain is never obscured by fixed UI.
 */
export const MAP_VIEWPORT = {
    x: UI_LAYOUT.panelX + UI_LAYOUT.panelWidth + UI_LAYOUT.gutter,
    y: UI_LAYOUT.topBarHeight,
    width: UI_LAYOUT.width -
        (UI_LAYOUT.panelX + UI_LAYOUT.panelWidth + UI_LAYOUT.gutter) -
        UI_LAYOUT.gutter,
    height: UI_LAYOUT.bottomBarY - UI_LAYOUT.topBarHeight
} as const;

/**
 * Compact navigation rail pinned inside the top-right corner of the map.
 * `Hud.isPointerOverUi` blocks the whole rail so its gutter cannot pan the map.
 */
export const MAP_CONTROLS_LAYOUT = {
    x: MAP_VIEWPORT.x + MAP_VIEWPORT.width - 42,
    y: MAP_VIEWPORT.y + 12,
    size: 30,
    gap: 6,
    width: 30,
    height: 102
} as const;

export const DEPTH = {
    terrain: 0,
    regionDebug: 21,
    hoverTile: 6.5,
    settlements: 7,
    hoverPath: 8.5,
    armyOrder: 9,
    selection: 10,
    settlementState: 10.5,
    settlementControl: 10.7,
    army: 12,
    fog: 20,
    hud: 2000,
    tooltip: 2100,
    notice: 2200
} as const;

export const COLORS = {
    ink: 0x0b1719,
    inkSoft: 0x102124,
    panel: 0x122528,
    panelRaised: 0x183034,
    panelDeep: 0x0d1b1e,
    panelGlass: 0x152a2c,
    line: 0x2a4442,
    lineSoft: 0x203836,
    lineBright: 0x4b6b61,
    parchment: 0xe9e2cd,
    parchmentDim: 0xbfb8a5,
    sage: 0x9fb4a6,
    sageDim: 0x72897d,
    brass: 0xd0ad68,
    brassBright: 0xe4cb92,
    brassDim: 0x9a7c46,
    verdigris: 0x78b7a4,
    verdigrisDim: 0x4f8c7d,
    oxblood: 0x8e3f45,
    oxbloodBright: 0xb65a5e,
    terracotta: 0xc57462,
    ochre: 0xc8a06a,
    shadow: 0x000000
} as const;

export const TEXT = {
    primary: '#e9e2cd',
    secondary: '#a9b8aa',
    muted: '#72897d',
    accent: '#d0ad68',
    accentBright: '#e4cb92',
    verdigris: '#78b7a4',
    danger: '#c57462',
    dark: '#0b1719',
    cream: '#f1e7cd'
} as const;

export const FONTS = {
    display: "Georgia, 'Palatino Linotype', 'Book Antiqua', serif",
    body: "'Segoe UI', 'Trebuchet MS', sans-serif",
    mono: "Consolas, 'Courier New', monospace"
} as const;

export const TERRAIN_META: Record<
    Terrain,
    { color: number; movement: string; defence: string }
> = {
    Grassland: {
        color: 0x879a62,
        movement: '1.00 MP',
        defence: 'None'
    },
    Forest: {
        color: 0x4d7358,
        movement: '1.35 MP',
        defence: '+25%'
    },
    Mountain: {
        color: 0x8d8a7c,
        movement: 'Pass only',
        defence: '+55–70%'
    },
    Water: {
        color: 0x3f7d8c,
        movement: 'Impassable',
        defence: 'None'
    }
};

export const SETTLEMENT_META: Record<
    SettlementType,
    { color: number; description: string }
> = {
    Hamlet: {
        color: 0xb68a4e,
        description: 'A small holding'
    },
    Village: {
        color: 0x6fa38f,
        description: 'A settled community'
    },
    Town: {
        color: 0x9a4a4f,
        description: 'A strategic centre'
    }
};

export const FACTION_COLORS: Record<FactionId, number> = {
    player: COLORS.verdigris,
    eastern: COLORS.terracotta
};

export const REGION_COLORS: Record<CampaignZone, number> = {
    'Western homeland': 0xc2a36b,
    'Neutral frontier': 0x8fa58c,
    'Eastern homeland': 0x9b7470
};

export function formatIndex(value: number): string {
    return `${Math.round(value * 100)}`;
}

export function formatPercent(value: number): string {
    return `${Math.round(value * 100)}%`;
}

export function formatMovement(value: number | null): string {
    return value === null ? 'Impassable' : `${value.toFixed(2)} MP`;
}

export function formatDefence(value: number): string {
    return value <= 0 ? 'None' : `+${Math.round(value * 100)}%`;
}

export function formatCoordinates(col: number, row: number): string {
    return `${String(col).padStart(2, '0')} · ${String(row).padStart(2, '0')}`;
}
