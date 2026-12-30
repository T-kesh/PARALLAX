import { Scene, type GameObjects, type Input } from 'phaser';
import { AtmosphereController } from '../../atmosphere/AtmosphereController.ts';
import type { CampaignRuntime } from '../../campaign/CampaignRuntime.ts';
import {
    centre,
    CLEARING_ARRIVAL_Y,
    DEFINITIONS,
    door,
    ensureClearPosition,
    MEADOWS,
    occupancy,
    placementProblem,
    project,
    TRAIL_CAIRN,
    TRAIL_DISCOVERY_Y,
    unproject,
    walkable,
    WORLD_HEIGHT,
    WORLD_WIDTH,
    type Building,
    type Plan,
    type Point
} from '../../founding/Clearing.ts';
import {
    canPlayerBuild,
    CONSTRUCTION_INTRO_COPY
} from '../../founding/ConstructionIntro.ts';
import {
    AWAKENING_TIMING,
    isOpeningActive,
    OPENING_THOUGHTS,
    residentDisplayName
} from '../../founding/Opening.ts';
import { busy, creating, PEOPLE, SettlementSession } from '../../founding/SettlementSession.ts';
import {
    PROTAGONIST_SPEC,
    type FacingDirection,
    type ProtagonistAction
} from '../../founding/Protagonist.ts';
import {
    assignLocomotionPath,
    clearLocomotionPath,
    faceLocomotionToward,
    PROTAGONIST_MOVEMENT_CONFIG,
    screenDeltaToWorldDelta,
    setLocomotionFacing,
    stepCharacterMotor,
    type MovementIntent
} from '../../movement/CharacterMotor.ts';
import { findPath } from '../../movement/Navigation.ts';
import { ClearingView, loadClearing, unloadClearing } from '../founding/ClearingView.ts';
import { SettlementHud } from '../founding/SettlementHud.ts';

type Target = { point: Point; label: string; panel: 'person' | 'building' | 'fire' | 'wagon' | 'plot' | 'cairn'; id: string };

export class SettlementScene extends Scene {
    private readonly runtime: CampaignRuntime;
    private readonly session: SettlementSession;
    private art!: ClearingView;
    private hud!: SettlementHud;
    private atmosphere?: AtmosphereController;
    private unsubscribeSimulation?: () => void;
    private grid!: Uint8Array;
    private keys!: Record<string, Input.Keyboard.Key>;
    private facing = { x: -0.65, y: -0.76 };
    private playerFacing: FacingDirection = 'S';
    private workPoseRemainingMs = 0;
    private interactPoseRemainingMs = 0;
    private awakeningPhase: 'none' | 'resting' | 'rising' = 'none';
    private awakeningElapsedMs = 0;
    private awakeningLastTickAt = 0;
    private hasMovedSinceWake = false;
    private trailThoughtShown = false;
    private wakeOrigin?: Point;
    private postOpeningDelayMs = 0;
    private orenApproachState: 'idle' | 'approaching' | 'waiting' | 'done' = 'idle';
    private orenApproachElapsedMs = 0;
    private orenApproachSpot?: Point;
    private plan?: Building;
    private target?: Target;
    private nearby: Target[] = [];
    private preferredTarget = '';
    private moving = false;

    get path(): Point[] {
        return this.art?.player?.motor.path ?? [];
    }

    get step(): number {
        return this.art?.player?.motor.waypointIndex ?? 0;
    }
    private hintAt = 0;
    private label?: GameObjects.Text;
    private fixedPreview = false;

    constructor(runtime: CampaignRuntime) {
        super('Settlement');
        this.runtime = runtime;
        this.session = new SettlementSession(runtime);
    }

    preload() {
        if (!this.textures.exists('founding-ground-0-0')) {
            loadClearing(this);
        }
    }

    create() {
        this.grid = occupancy(this.session.state.buildings);
        const sim = this.runtime.simulation;
        this.art = new ClearingView(this, this.session.state, sim.clock.progress);
        this.ensurePlayerClearance();
        this.hud = new SettlementHud(this.session, {
            plan: k => this.beginPlan(k),
            rotate: () => this.rotate(),
            place: () => this.confirmPlan(),
            cancelPlan: () => this.cancelPlan(),
            interact: () => this.interact(),
            checkpoint: () => this.checkpoint(),
            changed: () => this.sync(),
            region: () => this.openRegion(),
            workerPositions: () => this.art.workers.map(a => a.foot),
            workAction: () => {
                this.workPoseRemainingMs = 1_300;
            }
        });
        const camera = this.cameras.main;
        camera.setBackgroundColor('#304839').setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        this.atmosphere = new AtmosphereController();
        this.applyAtmosphere();
        this.resize();
        camera.startFollow(this.art.playerAnchor, false, 0.13, 0.13);
        camera.centerOn(this.art.playerAnchor.x, this.art.playerAnchor.y);

        if (this.session.state.opening.stage === 'awakening') {
            this.awakeningPhase = 'resting';
            this.awakeningElapsedMs = 0;
            this.awakeningLastTickAt = performance.now();
            this.hasMovedSinceWake = false;
            this.trailThoughtShown = false;
            this.wakeOrigin = { ...this.art.player.foot };
            this.playerFacing = 'N';
            this.art.posePlayerAwakening('resting', 0, 0);
            camera.setZoom(this.targetZoom() * 1.28);
            this.hud.showAwakeningPrompt(OPENING_THOUGHTS.wakeFirst);
        } else {
            this.awakeningPhase = 'none';
            this.hasMovedSinceWake = true;
            this.trailThoughtShown = this.session.state.opening.arrivedAtClearing;
        }
        this.scale.on('resize', this.resize, this);
        this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as typeof this.keys;
        this.input.keyboard!.on('keydown', this.key, this);
        this.input.on('pointerdown', this.pointerDown, this);
        this.input.on('pointermove', this.pointerMove, this);
        window.addEventListener('pagehide', this.pagehide);
        window.addEventListener('blur', this.pagehide);
        window.addEventListener('focus', this.handleAtmosphereResume);
        document.addEventListener('visibilitychange', this.handleAtmosphereResume);
        this.events.on('sleep', this.handleSleep, this);
        this.events.on('wake', this.handleWake, this);
        this.events.once('shutdown', this.shutdown, this);
        this.events.once('destroy', this.shutdown, this);
        this.label = this.add.text(0, 0, '', {
            fontFamily: 'Georgia',
            fontSize: '12px',
            color: '#faf2d8',
            backgroundColor: '#233830',
            padding: { x: 6, y: 3 }
        }).setDepth(2100).setOrigin(0.5, 1).setVisible(false);

        this.hud.setTimeOfDay(sim.clock.phase, sim.clock.progress);
        this.unsubscribeSimulation?.();
        this.unsubscribeSimulation = sim.subscribe(event => {
            if (!this.sys?.isActive()) return;
            if (event.kind === 'time-changed') {
                this.hud.setTimeOfDay(event.phase, event.progress);
                return;
            }
            if (event.kind === 'day-settled') {
                this.sync();
                this.hud.refresh();
                this.hud.setTimeOfDay(sim.clock.phase, sim.clock.progress);
                this.hud.toast(event.summary);
            }
        });
        this.game.events.once('postrender', () => performance.mark('founding-controllable'));
    }

    private handleSleep() {
        if (this.art?.player) {
            clearLocomotionPath(this.art.player.motor);
            this.art.player.motor.velX = 0;
            this.art.player.motor.velY = 0;
            this.art.player.motor.speedPx = 0;
            this.art.player.motor.moving = false;
        }
        this.moving = false;
        this.cancelPlan();
        this.runtime.simulation.setEngagedNpc(null);
        this.runtime.simulation.checkpointClock();
        this.input.keyboard?.resetKeys();
        this.label?.setVisible(false);
        this.hud?.hide();
    }

    private handleWake() {
        this.input.keyboard?.resetKeys();
        this.resize();
        this.sync();
        this.atmosphere?.refreshNow(true);
        this.applyAtmosphere();
        const sim = this.runtime.simulation;
        this.art.reconcileSchedule(this.session.state, this.grid, sim.clock.progress);
        this.hud?.show();
        this.hud?.setTimeOfDay(sim.clock.phase, sim.clock.progress);
    }

    private applyAtmosphere() {
        if (!this.atmosphere || !this.art) return;
        const state = this.atmosphere.state;
        this.cameras?.main?.setBackgroundColor(state.backgroundColor);
        this.art.applyAtmosphere(state);
    }

    private handleAtmosphereResume = () => {
        if (!this.sys?.isActive() || document.visibilityState === 'hidden') return;
        if (this.atmosphere?.refreshNow(false)) {
            this.applyAtmosphere();
        }
    };

    private openRegion() {
        try {
            this.checkpoint();
            this.runtime.setPerspective('region');
            this.scene.sleep('Settlement');
            if (this.scene.isSleeping('Region')) {
                this.scene.wake('Region');
            } else {
                this.scene.launch('Region');
            }
        } catch (e) {
            this.hud.toast((e as Error).message);
        }
    }

    private targetZoom() {
        return Math.max(0.78, Math.min(1.48, this.scale.width / 1050, this.scale.height / 600));
    }

    private resize() {
        if (!this.cameras?.main) return;
        if (this.awakeningPhase === 'none') {
            this.cameras.main.setZoom(this.targetZoom());
        }
    }

    private pagehide = () => {
        if (!this.sys.isActive()) return;
        this.input.keyboard?.resetKeys();
        if (this.awakeningPhase !== 'none') return;
        try {
            this.checkpoint();
        } catch (e) {
            this.hud?.toast((e as Error).message);
        }
    };

    private ensurePlayerClearance() {
        if (!this.art?.player || !this.grid) return;
        const current = this.art.player.foot;
        const safe = ensureClearPosition(this.grid, current);
        if (safe.x !== current.x || safe.y !== current.y) {
            this.art.player.foot = safe;
            this.session.position(safe);
        }
    }

    private checkpoint() {
        if (this.art?.player) {
            this.ensurePlayerClearance();
            this.session.position(this.art.player.foot);
        }
    }

    private sync() {
        this.grid = occupancy(this.session.state.buildings);
        this.ensurePlayerClearance();
        this.art.sync(this.session.state, this.runtime.simulation.clock.progress);
        this.hintAt = 0;
    }

    private stirFromAwakening() {
        if (this.awakeningPhase !== 'resting') return;
        this.awakeningPhase = 'rising';
        this.awakeningElapsedMs = 0;
        this.awakeningLastTickAt = performance.now();
        this.hud.showAwakeningCue(false);
    }

    private key(e: KeyboardEvent) {
        if (!this.sys.isActive() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        if (this.awakeningPhase === 'resting') {
            if (this.awakeningElapsedMs >= AWAKENING_TIMING.minInputDelayMs) {
                this.stirFromAwakening();
            }
            return;
        }
        if (this.awakeningPhase === 'rising') return;
        if (e.key === 'Escape') {
            this.hud.close();
            return;
        }
        if (e.target instanceof HTMLSelectElement) return;
        if (this.plan) {
            if (e.code === 'KeyQ') this.rotate();
            if (e.code === 'Enter') this.confirmPlan();
            return;
        }
        if (this.hud.focused) return;
        if (e.code === 'Tab' && this.nearby.length > 1) {
            e.preventDefault();
            const index = this.nearby.findIndex(t => t.id === this.target?.id && t.panel === this.target?.panel);
            const next = this.nearby[(index + 1) % this.nearby.length];
            this.preferredTarget = next.panel + next.id;
            this.inspect();
            return;
        }
        if (e.code === 'KeyE') this.interact();
        if (!isOpeningActive(this.session.state.opening)) {
            if (e.code === 'KeyB' && canPlayerBuild(this.session.state.construction)) {
                this.hud.open('build');
            }
            if (e.code === 'KeyP') this.hud.open('people');
            if (e.code === 'KeyR') this.openRegion();
        }
    }

    private beginPlan(k: Plan) {
        if (!canPlayerBuild(this.session.state.construction)) {
            this.hud.toast('Help set Alder Clearing’s first shelter frame before marking foundations.');
            return;
        }
        this.pagehide();
        clearLocomotionPath(this.art.player.motor);
        const s = this.session.state;
        const positions = this.art.workers.map(a => a.foot);
        const location = MEADOWS.find(p => !placementProblem(s.buildings, creating('preview', k, p), [this.art.player.foot, ...positions])) ?? MEADOWS[0];
        this.plan = creating('preview', k, location);
        this.hud.planning(DEFINITIONS[k].name + ' · ' + DEFINITIONS[k].cost + ' timber');
        this.hud.toast('Point at open ground to preview. Click to set the footprint, then choose Place.');
        this.preview();
        this.label?.setVisible(false);
    }

    private preview() {
        if (!this.plan) return;
        const issue = this.problem();
        this.art.footprint(this.plan, !issue);
        this.hud.placement(issue || 'Open approach · ' + (this.plan.turned ? 'west' : 'south') + ' entrance', !issue);
    }

    private problem() {
        const b = this.plan!;
        return placementProblem(this.session.state.buildings, b, [this.art.player.foot, ...this.art.workers.map(a => a.foot)]) ||
            (this.session.state.timber < b.reserved ? 'More timber needed.' : '');
    }

    private rotate() {
        if (this.plan) {
            this.plan.turned = !this.plan.turned;
            this.preview();
        }
    }

    private cancelPlan() {
        this.plan = undefined;
        this.fixedPreview = false;
        this.hud?.planning();
        this.hud?.open('none');
        this.art?.mark();
        this.hintAt = 0;
        this.input.keyboard?.resetKeys();
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
    }

    private confirmPlan() {
        if (!this.plan) return;
        try {
            this.checkpoint();
            const b = this.plan;
            this.session.place(b.kind as Plan, { x: b.x, y: b.y }, b.turned, this.art.workers.map(a => a.foot), {
                requireUnlocked: true
            });
            faceLocomotionToward(this.art.player.motor, centre(door(b)));
            this.syncFacingFromMotor();
            this.workPoseRemainingMs = 1_100;
            this.sync();
            this.cancelPlan();
            this.hud.toast('Foundation marked. Builders will work as the day passes, or help at the entrance.');
        } catch (e) {
            this.hud.toast((e as Error).message);
        }
    }

    private point(pointer: Input.Pointer) {
        return unproject(this.cameras.main.getWorldPoint(pointer.x, pointer.y));
    }

    private pointerMove(pointer: Input.Pointer) {
        if (!this.sys.isActive() || !this.plan || this.fixedPreview) return;
        this.moveFootprint(this.point(pointer));
    }

    private moveFootprint(p: Point) {
        if (!this.plan) return;
        const x = Math.floor(p.x);
        const y = Math.floor(p.y);
        if (x !== this.plan.x || y !== this.plan.y) {
            this.plan.x = x;
            this.plan.y = y;
            this.preview();
        }
    }

    private pointerDown(pointer: Input.Pointer) {
        if (!this.sys.isActive()) return;
        if (pointer.event.target !== this.game.canvas) return;
        if (this.awakeningPhase === 'resting') {
            if (this.awakeningElapsedMs >= AWAKENING_TIMING.minInputDelayMs) {
                this.stirFromAwakening();
            }
            return;
        }
        if (this.awakeningPhase === 'rising') return;
        const p = this.point(pointer);
        if (this.plan) {
            this.moveFootprint(p);
            this.fixedPreview = true;
            return;
        }
        if (this.hud.focused) return;
        const path = findPath(this.grid, this.art.player.foot, p, {
            radius: PROTAGONIST_MOVEMENT_CONFIG.collisionRadius
        });
        if (path && path.length > 0) {
            assignLocomotionPath(this.art.player.motor, path);
        }
    }

    private syncFacingFromMotor() {
        const motor = this.art.player.motor;
        this.playerFacing = motor.facing;
        const worldFacing = screenDeltaToWorldDelta(motor.facingX, motor.facingY);
        const len = Math.hypot(worldFacing.x, worldFacing.y);
        if (len > 0.001) {
            this.facing.x = worldFacing.x / len;
            this.facing.y = worldFacing.y / len;
        }
    }

    private interact() {
        if (this.target && !this.hud.focused) {
            faceLocomotionToward(this.art.player.motor, this.target.point);
            this.syncFacingFromMotor();
            clearLocomotionPath(this.art.player.motor);
            if (this.target.panel === 'cairn') {
                this.interactPoseRemainingMs = PROTAGONIST_SPEC.interactHoldMs;
                this.hud.showAmbientThought(OPENING_THOUGHTS.cairnInspect, 4_400);
                this.label?.setVisible(false);
                return;
            }
            if (this.target.panel === 'person' && this.target.id) {
                this.session.meetResident(this.target.id);
                if (this.target.id === 'oren' && this.session.state.construction.stage === 'invited') {
                    this.orenApproachState = 'done';
                }
            } else if (this.target.panel === 'wagon') {
                this.session.inspectWagon();
            }
            this.interactPoseRemainingMs = PROTAGONIST_SPEC.interactHoldMs;
            // During the physical construction stages, interacting with the wagon or staked worksite
            // opens the grounded resident scene directly rather than a generic inventory sheet.
            const c = this.session.state.construction;
            if (c.stage === 'gather-timber' && this.target.panel === 'wagon') {
                this.hud.open('person', 'mara');
            } else if (c.stage === 'inspect-site' && this.target.panel === 'building' && this.target.id === c.siteId) {
                this.hud.open('person', 'oren');
            } else {
                this.hud.open(this.target.panel, this.target.id);
            }
            this.pagehide();
            this.label?.setVisible(false);
        }
    }

    private inspect() {
        const a = this.art.player.foot;
        const opening = this.session.state.opening;
        const construction = this.session.state.construction;
        const openingActive = isOpeningActive(opening);
        const buildUnlocked = canPlayerBuild(construction);
        const candidates: { target: Target; rank: number }[] = [];
        const consider = (point: Point, panel: Target['panel'], id: string, label: string, ignoreFacing = false) => {
            const dx = point.x - a.x;
            const dy = point.y - a.y;
            const dist = Math.hypot(dx, dy);
            const facing = (dx * this.facing.x + dy * this.facing.y) / (dist || 1);
            const maxDist = ignoreFacing ? 2.25 : 2.05;
            if (dist > maxDist || (!ignoreFacing && dist > 0.72 && facing < 0.12)) return;
            const rank = dist - 0.42 * facing;
            candidates.push({ target: { point, panel, id, label }, rank });
        };
        for (const [i, r] of this.art.workers.entries()) {
            const name = residentDisplayName(opening, r.id, PEOPLE[i].name);
            let label = 'Talk to ' + name;
            let ignoreFacing = false;
            if (!openingActive) {
                if (r.id === 'oren' && construction.stage === 'invited') {
                    label = 'Talk to ' + name + ' · Shelter framing';
                    ignoreFacing = this.orenApproachState === 'waiting';
                } else if (r.id === 'mara' && construction.stage === 'gather-timber') {
                    label = 'Talk to ' + name + ' · Seasoned timbers';
                } else if (r.id === 'oren' && construction.stage === 'inspect-site') {
                    label = 'Talk to ' + name + ' · Set the sills';
                } else if (r.id === 'mara' && construction.stage === 'recognition') {
                    label = 'Talk to ' + name + ' · Shelter frame set';
                }
            }
            consider(r.foot, 'person', r.id, label, ignoreFacing);
        }
        for (const b of this.session.state.buildings) {
            const panel = b.kind === 'fire' ? 'fire' : b.kind === 'wagon' ? 'wagon' : 'building';
            let label = (busy(b) ? 'Help build · ' : 'Inspect · ') + DEFINITIONS[b.kind].name;
            if (!openingActive) {
                if (b.kind === 'wagon' && construction.stage === 'gather-timber') {
                    label = 'Fetch seasoned timbers · Supply wagon';
                } else if (b.id === construction.siteId && construction.stage === 'gather-timber') {
                    label = 'Inspect staked pegs · Timber dwelling';
                } else if (b.id === construction.siteId && construction.stage === 'inspect-site') {
                    label = 'Set the sills · Timber dwelling';
                }
            }
            consider(centre(door(b)), panel, b.id, label);
        }
        for (const p of MEADOWS) {
            if (walkable(this.grid, p.x, p.y)) {
                consider(centre(p), 'plot', '', buildUnlocked ? 'Inspect building ground' : 'Look over the clearing');
            }
        }
        consider(TRAIL_CAIRN, 'cairn', 'trail-cairn', 'Inspect · Stacked trail stones');
        this.nearby = candidates.sort((a, b) => a.rank - b.rank).map(c => c.target);
        const preferred = this.nearby.find(t => t.panel + t.id === this.preferredTarget);
        if (!preferred) this.preferredTarget = '';
        const best = preferred ?? this.nearby[0];
        this.target = best;
        this.hud.target(best ? 'E   ' + best.label + (this.nearby.length > 1 ? '   ·   Tab to cycle' : '') : '');
        this.art.mark(best?.point);
        if (best && this.label) {
            const p = project(best.point);
            this.label
                .setText(best.panel === 'person' ? best.label.slice(8) : best.label.split(' · ').pop()!)
                .setPosition(p.x, p.y - (best.panel === 'person' ? 70 : 16))
                .setVisible(true);
        } else {
            this.label?.setVisible(false);
        }
    }

    update(time: number, delta: number) {
        if (!this.art || !this.sys.isActive()) return;
        const ms = Math.min(50, delta);
        if (this.atmosphere?.tick(delta)) {
            this.applyAtmosphere();
        }
        if (this.awakeningPhase !== 'none') {
            const nowMs = performance.now();
            const wallStep = this.awakeningLastTickAt > 0
                ? Math.max(0, Math.min(400, nowMs - this.awakeningLastTickAt))
                : ms;
            this.awakeningLastTickAt = nowMs;
            this.awakeningElapsedMs += Math.max(ms, wallStep);
            const baseZoom = this.targetZoom();
            if (this.awakeningPhase === 'resting') {
                this.art.posePlayerAwakening('resting', 0, this.awakeningElapsedMs);
                if (this.awakeningElapsedMs >= AWAKENING_TIMING.cueDelayMs) {
                    this.hud.showAwakeningCue(true);
                }
                if (this.awakeningElapsedMs >= AWAKENING_TIMING.secondThoughtMs) {
                    this.hud.setAwakeningThought(OPENING_THOUGHTS.wakeSecond);
                }
            } else {
                const t = Math.min(1, this.awakeningElapsedMs / AWAKENING_TIMING.riseDurationMs);
                const ease = t * t * (3 - 2 * t);
                this.art.posePlayerAwakening('rising', t, time);
                this.cameras.main.setZoom(baseZoom * (1.28 - 0.28 * ease));
                if (t >= 1) {
                    this.awakeningPhase = 'none';
                    this.cameras.main.setZoom(baseZoom);
                    setLocomotionFacing(this.art.player.motor, this.playerFacing);
                    this.syncFacingFromMotor();
                    this.art.posePlayerFromMotor('idle', time);
                    this.session.finishAwakening();
                    this.hud.clearAwakeningPrompt();
                    this.hud.showMovementCue(true);
                    this.hud.refresh();
                }
            }
            this.art.tick(
                this.session.state,
                this.grid,
                ms,
                time,
                this.runtime.simulation.clock.progress,
                null
            );
            this.label?.setVisible(false);
            this.hud.target('');
            return;
        }
        if (this.hud.chapterTitleActive) {
            stepCharacterMotor(
                this.art.player.motor,
                { kind: 'stop' },
                PROTAGONIST_MOVEMENT_CONFIG,
                this.grid,
                ms
            );
            this.art.posePlayerFromMotor('idle', time);
            this.art.tick(
                this.session.state,
                this.grid,
                ms,
                time,
                this.runtime.simulation.clock.progress,
                null
            );
            this.label?.setVisible(false);
            this.hud.target('');
            return;
        }
        const a = this.art.player;
        const motor = a.motor;
        const focused = this.hud.focused;
        const screenX = Number(this.keys.D.isDown || this.keys.RIGHT.isDown) - Number(this.keys.A.isDown || this.keys.LEFT.isDown);
        const screenY = Number(this.keys.S.isDown || this.keys.DOWN.isDown) - Number(this.keys.W.isDown || this.keys.UP.isDown);

        // Moving with keyboard while an info sheet is open (not in placement mode or a select dropdown)
        // dismisses the sheet immediately so the player never feels locked in a modal.
        if (
            focused &&
            !this.plan &&
            (screenX !== 0 || screenY !== 0) &&
            !(document.activeElement instanceof HTMLSelectElement)
        ) {
            this.hud.close();
            if (document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
            }
        }

        const nowFocused = this.hud.focused;
        let intent: MovementIntent;
        if (!nowFocused && (screenX !== 0 || screenY !== 0)) {
            if (motor.path.length > 0) {
                clearLocomotionPath(motor);
            }
            intent = { kind: 'directional', screenX, screenY };
        } else if (!nowFocused && motor.waypointIndex < motor.path.length) {
            intent = { kind: 'follow-path' };
        } else {
            const partnerId = this.hud.conversingNpcId;
            const partner = partnerId ? this.art.workers.find(w => w.id === partnerId) : undefined;
            intent = { kind: 'stop', faceToward: partner?.foot };
        }

        stepCharacterMotor(
            motor,
            intent,
            PROTAGONIST_MOVEMENT_CONFIG,
            this.grid,
            ms
        );
        const moving = motor.moving;
        if (moving) {
            this.workPoseRemainingMs = 0;
            this.interactPoseRemainingMs = 0;
        }
        this.syncFacingFromMotor();
        if (this.workPoseRemainingMs > 0) {
            this.workPoseRemainingMs = Math.max(0, this.workPoseRemainingMs - ms);
        }
        if (this.interactPoseRemainingMs > 0) {
            this.interactPoseRemainingMs = Math.max(0, this.interactPoseRemainingMs - ms);
        }
        if (!moving && this.moving) this.pagehide();
        this.moving = moving;
        if (!this.hasMovedSinceWake && this.wakeOrigin) {
            if (Math.hypot(a.foot.x - this.wakeOrigin.x, a.foot.y - this.wakeOrigin.y) >= 0.75) {
                this.hasMovedSinceWake = true;
                this.hud.showMovementCue(false);
            }
        }
        if (
            !this.trailThoughtShown &&
            this.session.state.opening.stage === 'exploring' &&
            !this.session.state.opening.arrivedAtClearing &&
            a.foot.y <= TRAIL_DISCOVERY_Y &&
            a.foot.y > CLEARING_ARRIVAL_Y
        ) {
            this.trailThoughtShown = true;
            this.hud.showAmbientThought(OPENING_THOUGHTS.trailHint, 4_200);
        }
        if (
            this.session.state.opening.stage === 'exploring' &&
            !this.session.state.opening.arrivedAtClearing &&
            a.foot.y <= CLEARING_ARRIVAL_Y
        ) {
            this.session.markClearingArrived();
            this.hud.showAmbientThought(OPENING_THOUGHTS.clearingSight, 4_500);
        }
        const actionOverride: Exclude<ProtagonistAction, 'walk'> | null =
            this.workPoseRemainingMs > 0
                ? 'work'
                : (this.hud.interacting || this.interactPoseRemainingMs > 0)
                    ? 'interact'
                    : 'idle';
        this.art.posePlayerFromMotor(actionOverride, time);
        this.runtime.simulation.setEngagedNpc(this.hud.conversingNpcId);

        // Organic construction introduction: shortly after Act I settles, Oren physically walks
        // over to invite the protagonist to help frame Alder Clearing's first timber shelter,
        // while Mara, Nell, and Ives continue their independent daily schedules undisturbed.
        let approachOverride: { readonly actorId: string; readonly target: Point; readonly focus: Point; readonly workOnArrive?: boolean } | null = null;
        const curState = this.session.state;
        const playerInClearing = a.foot.y <= CLEARING_ARRIVAL_Y + 0.5;
        if (!nowFocused && curState.opening.stage === 'settled' && playerInClearing) {
            if (curState.construction.stage === 'locked') {
                this.postOpeningDelayMs += ms;
                if (this.postOpeningDelayMs >= 2_000) {
                    this.session.unlockConstructionInvitation();
                    this.hud.refresh();
                    this.orenApproachState = 'approaching';
                    this.orenApproachElapsedMs = 0;
                    this.orenApproachSpot = undefined;
                }
            } else if (curState.construction.stage === 'invited') {
                if (this.orenApproachState === 'idle') {
                    this.postOpeningDelayMs += ms;
                    if (this.postOpeningDelayMs >= 1_100) {
                        this.orenApproachState = 'approaching';
                        this.orenApproachElapsedMs = 0;
                        this.orenApproachSpot = undefined;
                    }
                }
                const oren = this.art.workers.find(w => w.id === 'oren');
                if (oren && this.orenApproachState === 'approaching') {
                    this.orenApproachElapsedMs += ms;
                    const dist = Math.hypot(oren.foot.x - a.foot.x, oren.foot.y - a.foot.y);
                    if (dist <= 1.65 || this.orenApproachElapsedMs >= 8_000) {
                        this.orenApproachState = 'waiting';
                        this.orenApproachElapsedMs = 0;
                        this.orenApproachSpot = { ...oren.foot };
                        this.hud.showAmbientThought(CONSTRUCTION_INTRO_COPY.orenCallout, 5_500, false);
                    } else {
                        const dx = oren.foot.x - a.foot.x;
                        const dy = oren.foot.y - a.foot.y;
                        const d = Math.hypot(dx, dy) || 1;
                        const desired = ensureClearPosition(this.grid, {
                            x: a.foot.x + (dx / d) * 1.15,
                            y: a.foot.y + (dy / d) * 1.15
                        });
                        if (
                            !this.orenApproachSpot ||
                            Math.hypot(desired.x - this.orenApproachSpot.x, desired.y - this.orenApproachSpot.y) > 0.9
                        ) {
                            this.orenApproachSpot = desired;
                        }
                        approachOverride = { actorId: 'oren', target: this.orenApproachSpot, focus: a.foot };
                    }
                } else if (oren && this.orenApproachState === 'waiting') {
                    this.orenApproachElapsedMs += ms;
                    const dist = Math.hypot(oren.foot.x - a.foot.x, oren.foot.y - a.foot.y);
                    if (dist > 4.6 || this.orenApproachElapsedMs >= 9_000) {
                        this.orenApproachState = 'done';
                    } else {
                        approachOverride = { actorId: 'oren', target: oren.foot, focus: a.foot };
                    }
                }
            } else {
                this.orenApproachState = 'done';
            }
        }
        // Keep Oren physically present at the staked shelter pegs while the player fetches timbers
        // and joins him to set the corner sill (even during early morning schedule stage 0).
        if (
            (curState.construction.stage === 'gather-timber' || curState.construction.stage === 'inspect-site') &&
            curState.construction.siteId
        ) {
            const site = curState.buildings.find(b => b.id === curState.construction.siteId);
            if (site) {
                const entry = centre(door(site));
                const orenStand = ensureClearPosition(this.grid, { x: entry.x - 0.95, y: entry.y + 0.1 });
                approachOverride = {
                    actorId: 'oren',
                    target: orenStand,
                    focus: { x: site.x + 1.5, y: site.y + 1.0 },
                    workOnArrive: true
                };
            }
        }

        this.art.tick(
            this.session.state,
            this.grid,
            ms,
            time,
            this.runtime.simulation.clock.progress,
            this.runtime.simulation.engagedNpc,
            approachOverride
        );
        if (!this.plan) this.fixedPreview = false;
        if (!nowFocused && time >= this.hintAt) {
            this.hintAt = time + 100;
            this.inspect();
        }
        if (nowFocused) {
            this.label?.setVisible(false);
            this.hud.target('');
        }
    }

    private shutdown() {
        this.unsubscribeSimulation?.();
        this.unsubscribeSimulation = undefined;
        this.runtime.simulation.setEngagedNpc(null);
        this.runtime.simulation.checkpointClock();
        this.events.off('sleep', this.handleSleep, this);
        this.events.off('wake', this.handleWake, this);
        this.events.off('destroy', this.shutdown, this);
        window.removeEventListener('pagehide', this.pagehide);
        window.removeEventListener('blur', this.pagehide);
        window.removeEventListener('focus', this.handleAtmosphereResume);
        document.removeEventListener('visibilitychange', this.handleAtmosphereResume);
        this.atmosphere = undefined;
        this.scale.off('resize', this.resize, this);
        this.input.keyboard?.off('keydown', this.key, this);
        this.input.off('pointerdown', this.pointerDown, this);
        this.input.off('pointermove', this.pointerMove, this);
        this.hud?.destroy();
        unloadClearing(this);
    }
}
