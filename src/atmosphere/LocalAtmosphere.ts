export type AtmospherePeriod = 'morning' | 'afternoon' | 'evening' | 'night';

export interface AtmosphereWindow {
    readonly startHour: number;
    readonly endHour: number;
}

/**
 * Configurable local-time atmosphere windows and sampling parameters.
 *
 * NOTE: This configuration governs visual atmosphere ONLY, driven by the
 * player's real local device clock and timezone. It is completely independent
 * of `WORLD_TIME_CONFIG` / `WorldClock` and never advances game simulation,
 * production, or NPC schedules.
 */
export const LOCAL_ATMOSPHERE_CONFIG = Object.freeze({
    windows: Object.freeze({
        morning: Object.freeze({ startHour: 5, endHour: 11 }),
        afternoon: Object.freeze({ startHour: 11, endHour: 17 }),
        evening: Object.freeze({ startHour: 17, endHour: 20 }),
        night: Object.freeze({ startHour: 20, endHour: 5 })
    }),
    /** How often the runtime re-samples the local system clock during active play. */
    sampleIntervalMs: 15_000,
    /** Smooth visual catch-up duration when returning after a large local-time jump. */
    catchUpDurationMs: 1_800
});

export type LocalAtmosphereConfig = typeof LOCAL_ATMOSPHERE_CONFIG;

export interface AtmosphereState {
    readonly period: AtmospherePeriod;
    readonly localMinutes: number;
    readonly groundTint: number;
    readonly foliageTint: number;
    readonly structureTint: number;
    readonly actorTint: number;
    readonly backgroundColor: string;
    readonly shadowAlpha: number;
    readonly shadowOffsetX: number;
    readonly moonlightAlpha: number;
    readonly hearthGlow: number;
    readonly windowGlow: number;
    readonly bioluminescence: number;
}

interface AtmosphereKeyframe {
    readonly minutes: number;
    readonly groundTint: number;
    readonly foliageTint: number;
    readonly structureTint: number;
    readonly actorTint: number;
    readonly backgroundColor: number;
    readonly shadowAlpha: number;
    readonly shadowOffsetX: number;
    readonly moonlightAlpha: number;
    readonly hearthGlow: number;
    readonly windowGlow: number;
    readonly bioluminescence: number;
}

const MINUTES_PER_DAY = 24 * 60;

function normalizeMinutes(minutes: number): number {
    if (!Number.isFinite(minutes)) return 0;
    const mod = minutes % MINUTES_PER_DAY;
    return mod < 0 ? mod + MINUTES_PER_DAY : mod;
}

function clamp01(value: number): number {
    return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function smoothstep(t: number): number {
    const x = clamp01(t);
    return x * x * (3 - 2 * x);
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

export function lerpColor(colorA: number, colorB: number, t: number): number {
    const k = clamp01(t);
    const rA = (colorA >> 16) & 0xff;
    const gA = (colorA >> 8) & 0xff;
    const bA = colorA & 0xff;

    const rB = (colorB >> 16) & 0xff;
    const gB = (colorB >> 8) & 0xff;
    const bB = colorB & 0xff;

    const r = Math.round(rA + (rB - rA) * k);
    const g = Math.round(gA + (gB - gA) * k);
    const b = Math.round(bA + (bB - bA) * k);
    return (r << 16) | (g << 8) | b;
}

export function colorToCssHex(color: number): string {
    return '#' + (color & 0xffffff).toString(16).padStart(6, '0');
}

function cssHexToColor(hex: string): number {
    return Number.parseInt(hex.replace('#', ''), 16) & 0xffffff;
}

/**
 * Extracts fractional local minutes since midnight `[0, 1440)` from a `Date`.
 * Uses JavaScript's local wall-clock accessors (`getHours`, `getMinutes`,
 * `getSeconds`) so the player's actual OS/browser timezone and daylight-saving
 * rules are always respected automatically.
 */
export function getLocalMinutesOfDay(date: Date = new Date()): number {
    return normalizeMinutes(
        date.getHours() * 60 +
        date.getMinutes() +
        date.getSeconds() / 60
    );
}

function isHourInWindow(hour: number, window: AtmosphereWindow): boolean {
    if (window.startHour < window.endHour) {
        return hour >= window.startHour && hour < window.endHour;
    }
    // Overnight wrap (e.g. 20:00 -> 04:59)
    return hour >= window.startHour || hour < window.endHour;
}

/**
 * Classifies a local time (in minutes since midnight) into one of the four
 * configurable atmosphere periods.
 */
export function getAtmospherePeriod(
    localMinutes: number,
    config: LocalAtmosphereConfig = LOCAL_ATMOSPHERE_CONFIG
): AtmospherePeriod {
    const hour = normalizeMinutes(localMinutes) / 60;
    const { windows } = config;
    if (isHourInWindow(hour, windows.morning)) return 'morning';
    if (isHourInWindow(hour, windows.afternoon)) return 'afternoon';
    if (isHourInWindow(hour, windows.evening)) return 'evening';
    return 'night';
}

function buildKeyframes(config: LocalAtmosphereConfig): readonly AtmosphereKeyframe[] {
    const mStart = config.windows.morning.startHour * 60;
    const aStart = config.windows.afternoon.startHour * 60;
    const eStart = config.windows.evening.startHour * 60;
    const nStart = config.windows.night.startHour * 60;

    const morningEarly = mStart + (aStart - mStart) * 0.25;
    const morningMid = mStart + (aStart - mStart) * 0.55;
    const afternoonMid = aStart + (eStart - aStart) * 0.45;
    const eveningMid = eStart + (nStart - eStart) * 0.45;
    const eveningLate = eStart + (nStart - eStart) * 0.85;
    const nightDeep = normalizeMinutes(nStart + 90);
    const preDawn = normalizeMinutes(mStart - 45);

    const frames: AtmosphereKeyframe[] = [
        // Pre-dawn: cool indigo stillness just before first light
        {
            minutes: preDawn,
            groundTint: 0x5c6e8f,
            foliageTint: 0x4f6482,
            structureTint: 0x677996,
            actorTint: 0x8699b5,
            backgroundColor: 0x162230,
            shadowAlpha: 0.34,
            shadowOffsetX: -7,
            moonlightAlpha: 0.24,
            hearthGlow: 0.92,
            windowGlow: 0.82,
            bioluminescence: 0.88
        },
        // Morning start (05:00): soft cool dawn lifting out of night
        {
            minutes: mStart,
            groundTint: 0x99b1c9,
            foliageTint: 0x8da8be,
            structureTint: 0xa4b7c9,
            actorTint: 0xbfd0de,
            backgroundColor: 0x263b45,
            shadowAlpha: 0.46,
            shadowOffsetX: -8,
            moonlightAlpha: 0.06,
            hearthGlow: 0.5,
            windowGlow: 0.28,
            bioluminescence: 0.22
        },
        // Early morning (~06:30): dawn clears into crisp morning light; nocturnal glows fade out
        {
            minutes: morningEarly,
            groundTint: 0xc8dce6,
            foliageTint: 0xbed6d9,
            structureTint: 0xd4e0e6,
            actorTint: 0xe6eff4,
            backgroundColor: 0x2c4443,
            shadowAlpha: 0.56,
            shadowOffsetX: -6,
            moonlightAlpha: 0,
            hearthGlow: 0.3,
            windowGlow: 0,
            bioluminescence: 0
        },
        // Mid-morning (~08:15): fresh, crisp, brightening cool daylight
        {
            minutes: morningMid,
            groundTint: 0xe3eef2,
            foliageTint: 0xdcebe8,
            structureTint: 0xebeef0,
            actorTint: 0xf4f7f8,
            backgroundColor: 0x2f4940,
            shadowAlpha: 0.64,
            shadowOffsetX: -4,
            moonlightAlpha: 0,
            hearthGlow: 0.26,
            windowGlow: 0,
            bioluminescence: 0
        },
        // Afternoon start (11:00): strong, clear natural daylight
        {
            minutes: aStart,
            groundTint: 0xfaf6ea,
            foliageTint: 0xf3f5e6,
            structureTint: 0xfdf9ef,
            actorTint: 0xffffff,
            backgroundColor: 0x334d3a,
            shadowAlpha: 0.82,
            shadowOffsetX: 2,
            moonlightAlpha: 0,
            hearthGlow: 0.2,
            windowGlow: 0,
            bioluminescence: 0
        },
        // Peak afternoon (~13:45): warm sunlit contrast
        {
            minutes: afternoonMid,
            groundTint: 0xfff5de,
            foliageTint: 0xf5f0d8,
            structureTint: 0xfff6e3,
            actorTint: 0xfffaf0,
            backgroundColor: 0x354d38,
            shadowAlpha: 0.9,
            shadowOffsetX: 5,
            moonlightAlpha: 0,
            hearthGlow: 0.2,
            windowGlow: 0,
            bioluminescence: 0
        },
        // Evening start (17:00): warm golden-amber late sun
        {
            minutes: eStart,
            groundTint: 0xf2c99b,
            foliageTint: 0xdcb88f,
            structureTint: 0xf5cfa4,
            actorTint: 0xfae0c0,
            backgroundColor: 0x3a3b34,
            shadowAlpha: 0.72,
            shadowOffsetX: 10,
            moonlightAlpha: 0,
            hearthGlow: 0.54,
            windowGlow: 0.34,
            bioluminescence: 0.16
        },
        // Mid-evening (~18:20): rich amber warming into dusk
        {
            minutes: eveningMid,
            groundTint: 0xd49c82,
            foliageTint: 0xb6847c,
            structureTint: 0xdca78d,
            actorTint: 0xe6beaa,
            backgroundColor: 0x322b38,
            shadowAlpha: 0.56,
            shadowOffsetX: 13,
            moonlightAlpha: 0.04,
            hearthGlow: 0.78,
            windowGlow: 0.64,
            bioluminescence: 0.48
        },
        // Late twilight (~19:30): violet dusk fading toward night
        {
            minutes: eveningLate,
            groundTint: 0x89789e,
            foliageTint: 0x73688f,
            structureTint: 0x9484a6,
            actorTint: 0xb0a4bf,
            backgroundColor: 0x222338,
            shadowAlpha: 0.42,
            shadowOffsetX: 11,
            moonlightAlpha: 0.14,
            hearthGlow: 0.92,
            windowGlow: 0.84,
            bioluminescence: 0.8
        },
        // Night start (20:00): cool moonlit darkness with natural illumination
        {
            minutes: nStart,
            groundTint: 0x56688a,
            foliageTint: 0x485d7e,
            structureTint: 0x647594,
            actorTint: 0x8c9fba,
            backgroundColor: 0x152030,
            shadowAlpha: 0.36,
            shadowOffsetX: 7,
            moonlightAlpha: 0.16,
            hearthGlow: 1,
            windowGlow: 0.94,
            bioluminescence: 0.96
        },
        // Deep night (~21:30 onward): calm silvery-blue moonlit clearing
        {
            minutes: nightDeep,
            groundTint: 0x475a7a,
            foliageTint: 0x3c5273,
            structureTint: 0x566887,
            actorTint: 0x889cb8,
            backgroundColor: 0x101a28,
            shadowAlpha: 0.32,
            shadowOffsetX: 5,
            moonlightAlpha: 0.18,
            hearthGlow: 1,
            windowGlow: 0.96,
            bioluminescence: 1
        }
    ];

    return frames.sort((a, b) => a.minutes - b.minutes);
}

const DEFAULT_KEYFRAMES = buildKeyframes(LOCAL_ATMOSPHERE_CONFIG);

/**
 * Evaluates the smooth visual atmosphere state for a given local time
 * (in fractional minutes since midnight). Wraps seamlessly across midnight.
 */
export function evaluateAtmosphereAtMinutes(
    localMinutes: number,
    config: LocalAtmosphereConfig = LOCAL_ATMOSPHERE_CONFIG
): AtmosphereState {
    const minutes = normalizeMinutes(localMinutes);
    const keyframes = config === LOCAL_ATMOSPHERE_CONFIG
        ? DEFAULT_KEYFRAMES
        : buildKeyframes(config);

    let prev = keyframes[keyframes.length - 1];
    let next = keyframes[0];

    for (let i = 0; i < keyframes.length; i++) {
        const candidate = keyframes[i];
        if (candidate.minutes <= minutes) {
            prev = candidate;
            next = keyframes[(i + 1) % keyframes.length];
        } else {
            break;
        }
    }

    const span = next.minutes > prev.minutes
        ? next.minutes - prev.minutes
        : (MINUTES_PER_DAY - prev.minutes) + next.minutes;
    const elapsed = minutes >= prev.minutes
        ? minutes - prev.minutes
        : (MINUTES_PER_DAY - prev.minutes) + minutes;
    const t = span > 0 ? smoothstep(elapsed / span) : 0;

    return {
        period: getAtmospherePeriod(minutes, config),
        localMinutes: minutes,
        groundTint: lerpColor(prev.groundTint, next.groundTint, t),
        foliageTint: lerpColor(prev.foliageTint, next.foliageTint, t),
        structureTint: lerpColor(prev.structureTint, next.structureTint, t),
        actorTint: lerpColor(prev.actorTint, next.actorTint, t),
        backgroundColor: colorToCssHex(lerpColor(prev.backgroundColor, next.backgroundColor, t)),
        shadowAlpha: lerp(prev.shadowAlpha, next.shadowAlpha, t),
        shadowOffsetX: lerp(prev.shadowOffsetX, next.shadowOffsetX, t),
        moonlightAlpha: lerp(prev.moonlightAlpha, next.moonlightAlpha, t),
        hearthGlow: lerp(prev.hearthGlow, next.hearthGlow, t),
        windowGlow: lerp(prev.windowGlow, next.windowGlow, t),
        bioluminescence: lerp(prev.bioluminescence, next.bioluminescence, t)
    };
}

/**
 * Evaluates the visual atmosphere for a `Date` using the player's local time.
 */
export function evaluateLocalAtmosphere(
    date: Date = new Date(),
    config: LocalAtmosphereConfig = LOCAL_ATMOSPHERE_CONFIG
): AtmosphereState {
    return evaluateAtmosphereAtMinutes(getLocalMinutesOfDay(date), config);
}

/**
 * Smoothly blends between two atmosphere states (used for gentle visual
 * catch-up when returning to an inactive browser tab after a long pause).
 */
export function blendAtmosphereStates(
    from: AtmosphereState,
    to: AtmosphereState,
    factor: number
): AtmosphereState {
    const t = clamp01(factor);
    if (t <= 0) return from;
    if (t >= 1) return to;
    return {
        period: t >= 0.5 ? to.period : from.period,
        localMinutes: to.localMinutes,
        groundTint: lerpColor(from.groundTint, to.groundTint, t),
        foliageTint: lerpColor(from.foliageTint, to.foliageTint, t),
        structureTint: lerpColor(from.structureTint, to.structureTint, t),
        actorTint: lerpColor(from.actorTint, to.actorTint, t),
        backgroundColor: colorToCssHex(
            lerpColor(cssHexToColor(from.backgroundColor), cssHexToColor(to.backgroundColor), t)
        ),
        shadowAlpha: lerp(from.shadowAlpha, to.shadowAlpha, t),
        shadowOffsetX: lerp(from.shadowOffsetX, to.shadowOffsetX, t),
        moonlightAlpha: lerp(from.moonlightAlpha, to.moonlightAlpha, t),
        hearthGlow: lerp(from.hearthGlow, to.hearthGlow, t),
        windowGlow: lerp(from.windowGlow, to.windowGlow, t),
        bioluminescence: lerp(from.bioluminescence, to.bioluminescence, t)
    };
}
