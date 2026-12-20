export type ResidentScheduleStage = 0 | 1 | 2 | 3;

/**
 * Derives a resident's current daily schedule stage from authoritative
 * WorldClock progress (`[0, 1)`), scaling automatically to any configured
 * day duration.
 *
 * Stages align with `SettlementSession.routine(state, index, stage)`:
 * - 0: Waking near beds / home dwelling (early Morning)
 * - 1: Gathering tools / preparing for work (late Morning)
 * - 2: Active work at assigned workstation (Midday & Evening)
 * - 3: Gathering around the cookfire (Hearth)
 *
 * A small deterministic per-resident stagger keeps residents from moving in
 * unnatural lockstep while keeping every schedule transition bound to the day.
 */
export function scheduledStageForResident(
    dayProgress: number,
    residentIndex: number
): ResidentScheduleStage {
    const clamped = Number.isFinite(dayProgress)
        ? Math.max(0, Math.min(0.9999, dayProgress))
        : 0;
    const stagger = ((residentIndex % 4) - 1.5) * 0.018;
    const p = Math.max(0, Math.min(0.9999, clamped + stagger));

    if (p < 0.08) return 0;
    if (p < 0.22) return 1;
    if (p < 0.85) return 2;
    return 3;
}
