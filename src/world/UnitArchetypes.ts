/**
 * Small, setting-neutral unit roster. These definitions are the single source
 * of truth for recruitment costs and display names. Tactical statistics are
 * deliberately absent until the combat milestone.
 */
export const UNIT_TYPE_IDS = [
    'spear-infantry',
    'archer',
    'cavalry'
] as const;

export type UnitTypeId = typeof UNIT_TYPE_IDS[number];

export interface UnitArchetype {
    readonly id: UnitTypeId;
    readonly name: string;
    readonly cost: number;
    readonly role: string;
}

const DEFINITIONS: Record<UnitTypeId, UnitArchetype> = {
    'spear-infantry': Object.freeze({
        id: 'spear-infantry',
        name: 'Spear Infantry',
        cost: 2,
        role: 'Line infantry that holds ground and anchors a formation.'
    }),
    archer: Object.freeze({
        id: 'archer',
        name: 'Archer',
        cost: 3,
        role: 'Ranged troops that support the line from a distance.'
    }),
    cavalry: Object.freeze({
        id: 'cavalry',
        name: 'Cavalry',
        cost: 5,
        role: 'Mobile troops that exploit openings and open ground.'
    })
};

/** Definitions are frozen so army state can never rewrite shared balance data. */
export const UNIT_ARCHETYPES: Readonly<Record<UnitTypeId, UnitArchetype>> =
    Object.freeze(DEFINITIONS);

/** Canonical display/iteration order, independent of object key ordering. */
export const UNIT_ARCHETYPE_ORDER: readonly UnitArchetype[] = Object.freeze(
    UNIT_TYPE_IDS.map(id => UNIT_ARCHETYPES[id])
);

export function getUnitArchetype(value: unknown): UnitArchetype | null {
    if (typeof value !== 'string' || !value) {
        return null;
    }

    return Object.prototype.hasOwnProperty.call(UNIT_ARCHETYPES, value)
        ? UNIT_ARCHETYPES[value as UnitTypeId]
        : null;
}

export function isUnitTypeId(value: unknown): value is UnitTypeId {
    return getUnitArchetype(value) !== null;
}
