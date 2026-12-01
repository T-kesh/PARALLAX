import type { ArmyUnitCount } from './ArmyComposition.ts';
import type { HexCoordinate } from './HexGrid.ts';
import type { UnitTypeId } from './UnitArchetypes.ts';

export const BATTLE_STANCES = ['assault', 'guard', 'maneuver'] as const;
export type BattleStance = typeof BATTLE_STANCES[number];

export interface BattleInput {
    readonly encounterId: number;
    readonly contestedHex: Readonly<HexCoordinate>;
    readonly player: BattleForce;
    readonly rival: BattleForce;
    readonly attacker: 'player' | 'rival';
}

interface BattleForce {
    readonly stance: BattleStance;
    readonly units: readonly ArmyUnitCount[];
}

export interface BattleResult {
    readonly encounterId: number;
    readonly winner: 'player' | 'rival';
    readonly playerLosses: readonly ArmyUnitCount[];
    readonly rivalLosses: readonly ArmyUnitCount[];
}

export type BattleResolver = (input: BattleInput) => BattleResult;

/** Decode the two result bits defined by CharterBattle rules version 1. */
export function decodeBattleOutcome(
    encounterId: number, outcome: number,
    player: readonly ArmyUnitCount[], rival: readonly ArmyUnitCount[]
): BattleResult {
    if (!Number.isInteger(outcome) || outcome < 0 || outcome > 3) {
        throw new Error('Invalid battle outcome.');
    }
    const playerWon = (outcome & 1) !== 0;
    const suffersCasualty = (outcome & 2) !== 0;
    const losses = suffersCasualty ? winningLosses(playerWon ? player : rival, 0n) : [];
    if (suffersCasualty && !losses.length) throw new Error('Invalid winner casualty.');
    return {
        encounterId, winner: playerWon ? 'player' : 'rival',
        playerLosses: playerWon ? losses : player,
        rivalLosses: playerWon ? rival : losses
    };
}

export function sameUnitCounts(first: readonly ArmyUnitCount[], second: readonly ArmyUnitCount[]): boolean {
    return Array.isArray(second) && first.length === second.length && first.every((entry, index) =>
        entry.unitType === second[index]?.unitType && entry.quantity === second[index]?.quantity
    );
}

const POWER: Record<UnitTypeId, number> = {
    'spear-infantry': 3, archer: 2, cavalry: 4
};

const SPECIALTY = {
    assault: { unit: 'archer', bonus: 1 },
    guard: { unit: 'spear-infantry', bonus: 1 },
    maneuver: { unit: 'cavalry', bonus: 2 }
} as const;

const COUNTERS: Record<BattleStance, BattleStance> = {
    assault: 'maneuver', guard: 'assault', maneuver: 'guard'
};

function strength(force: BattleForce, opposingStance: BattleStance): bigint {
    const specialty = SPECIALTY[force.stance];
    const counterBonus = COUNTERS[force.stance] === opposingStance ? 4n : 0n;

    return force.units.reduce((power, { unitType, quantity }) => {
        const perUnit = POWER[unitType] +
            (unitType === specialty.unit ? specialty.bonus : 0);
        return power + BigInt(perUnit) * BigInt(quantity);
    }, counterBonus);
}

/** One decisive exchange. The defender holds on a tie. */
export const resolveBattle: BattleResolver = input => {
    const playerPower = strength(input.player, input.rival.stance);
    const rivalPower = strength(input.rival, input.player.stance);
    const winner = playerPower === rivalPower
        ? input.attacker === 'player' ? 'rival' : 'player'
        : playerPower > rivalPower ? 'player' : 'rival';
    const margin = playerPower > rivalPower
        ? playerPower - rivalPower : rivalPower - playerPower;

    return {
        encounterId: input.encounterId,
        winner,
        playerLosses: winner === 'rival'
            ? input.player.units : winningLosses(input.player.units, margin),
        rivalLosses: winner === 'player'
            ? input.rival.units : winningLosses(input.rival.units, margin)
    };
};

function winningLosses(
    units: readonly ArmyUnitCount[],
    margin: bigint
): readonly ArmyUnitCount[] {
    const firstUnit = units[0];
    const canLoseOne = units.length > 1 || (firstUnit?.quantity ?? 0) > 1;
    return firstUnit && canLoseOne && margin <= 3n
        ? [{ unitType: firstUnit.unitType, quantity: 1 }] : [];
}
