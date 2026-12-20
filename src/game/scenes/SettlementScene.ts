import { Scene, type GameObjects, type Input } from 'phaser';
import { AtmosphereController } from '../../atmosphere/AtmosphereController.ts';
import type { CampaignRuntime } from '../../campaign/CampaignRuntime.ts';
import {
    canStand,
    centre,
    DEFINITIONS,
    door,
    ensureClearPosition,
    MEADOWS,
    occupancy,
    placementProblem,
    project,
    route,
    unproject,
    walkable,
    type Building,
    type Plan,
    type Point
} from '../../founding/Clearing.ts';
import { busy, creating, PEOPLE, SettlementSession } from '../../founding/SettlementSession.ts';
import {
    facingBetweenPoints,
    facingFromWorldDelta,
    PROTAGONIST_SPEC,
    type FacingDirection,
    type ProtagonistAction
} from '../../founding/Protagonist.ts';
import { ClearingView, loadClearing, unloadClearing } from '../founding/ClearingView.ts';
import { SettlementHud } from '../founding/SettlementHud.ts';

type Target = { point: Point; label: string; panel: 'person' | 'building' | 'fire' | 'wagon' | 'plot'; id: string };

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
    private plan?: Building;
    private target?: Target;
    private nearby: Target[] = [];
    private preferredTarget = '';
    private path: Point[] = [];
    private step = 0;
    private moving = false;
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
        this.art = new ClearingView(this, this.session.state);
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
            workAction: () => {
                this.workPoseRemainingMs = 1_100;
            }
        });
        const camera = this.cameras.main;
        camera.setBackgroundColor('#304839').setBounds(0, 0, 1536, 1024);
        this.atmosphere = new AtmosphereController();
        this.applyAtmosphere();
        this.resize();
        camera.startFollow(this.art.player.sprite, false, 0.14, 0.14);
        camera.centerOn(this.art.player.sprite.x, this.art.player.sprite.y);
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

        const sim = this.runtime.simulation;
        this.art.reconcileSchedule(this.session.state, this.grid, sim.clock.progress);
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
        this.path = [];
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

    private resize() {
        if (!this.cameras?.main) return;
        this.cameras.main.setZoom(Math.max(0.78, Math.min(1.48, this.scale.width / 1050, this.scale.height / 600)));
    }

    private pagehide = () => {
        if (!this.sys.isActive()) return;
        this.input.keyboard?.resetKeys();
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
        this.art.sync(this.session.state);
        this.hintAt = 0;
    }

    private key(e: KeyboardEvent) {
        if (!this.sys.isActive() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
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
        if (e.code === 'KeyB') this.hud.open('build');
        if (e.code === 'KeyP') this.hud.open('people');
        if (e.code === 'KeyR') this.openRegion();
    }

    private beginPlan(k: Plan) {
        this.pagehide();
        this.path = [];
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
            this.session.place(b.kind as Plan, { x: b.x, y: b.y }, b.turned, this.art.workers.map(a => a.foot));
            this.playerFacing = facingBetweenPoints(this.art.player.foot, centre(door(b)), this.playerFacing);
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
        const p = this.point(pointer);
        if (this.plan) {
            this.moveFootprint(p);
            this.fixedPreview = true;
            return;
        }
        if (this.hud.focused) return;
        const path = route(this.grid, this.art.player.foot, p);
        if (path) {
            this.path = path.length ? [centre(this.art.player.foot), ...path] : [centre(p)];
            this.step = 0;
        }
    }

    private interact() {
        if (this.target && !this.hud.focused) {
            const dx = this.target.point.x - this.art.player.foot.x;
            const dy = this.target.point.y - this.art.player.foot.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 0.01) {
                this.facing.x = dx / dist;
                this.facing.y = dy / dist;
                this.playerFacing = facingFromWorldDelta(dx, dy, this.playerFacing);
            }
            this.interactPoseRemainingMs = PROTAGONIST_SPEC.interactHoldMs;
            this.hud.open(this.target.panel, this.target.id);
            this.path = [];
            this.pagehide();
            this.label?.setVisible(false);
        }
    }

    private inspect() {
        const a = this.art.player.foot;
        const candidates: { target: Target; rank: number }[] = [];
        const consider = (point: Point, panel: Target['panel'], id: string, label: string) => {
            const dx = point.x - a.x;
            const dy = point.y - a.y;
            const dist = Math.hypot(dx, dy);
            const facing = (dx * this.facing.x + dy * this.facing.y) / (dist || 1);
            if (dist > 2.05 || (dist > 0.72 && facing < 0.12)) return;
            const rank = dist - 0.42 * facing;
            candidates.push({ target: { point, panel, id, label }, rank });
        };
        for (const [i, r] of this.art.workers.entries()) {
            consider(r.foot, 'person', r.id, 'Talk to ' + PEOPLE[i].name);
        }
        for (const b of this.session.state.buildings) {
            const panel = b.kind === 'fire' ? 'fire' : b.kind === 'wagon' ? 'wagon' : 'building';
            consider(centre(door(b)), panel, b.id, (busy(b) ? 'Help build · ' : 'Inspect · ') + DEFINITIONS[b.kind].name);
        }
        for (const p of MEADOWS) {
            if (walkable(this.grid, p.x, p.y)) consider(centre(p), 'plot', '', 'Inspect building ground');
        }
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
        const a = this.art.player;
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
        let dx = 0;
        let dy = 0;
        if (!nowFocused) {
            if (screenX || screenY) {
                this.path = [];
                dy = screenY;
                dx = screenX * 0.88 + screenY * 12 / 49;
            } else if (this.path[this.step]) {
                const p = this.path[this.step];
                dx = p.x - a.foot.x;
                dy = p.y - a.foot.y;
                if (Math.hypot(dx, dy) < 0.12) {
                    this.step++;
                    dx = 0;
                    dy = 0;
                }
            }
        }
        const dist = Math.hypot(dx, dy);
        const moving = dist > 0.01;
        if (moving) {
            dx /= dist;
            dy /= dist;
            this.facing.x = dx;
            this.facing.y = dy;
            if (!canStand(this.grid, a.foot.x, a.foot.y)) {
                this.ensurePlayerClearance();
            }
            const x = a.foot.x + dx * ms * 0.0041;
            const y = a.foot.y + dy * ms * 0.0041;
            if (canStand(this.grid, x, a.foot.y)) a.foot.x = x;
            if (canStand(this.grid, a.foot.x, y)) a.foot.y = y;
            this.playerFacing = facingFromWorldDelta(dx, dy, this.playerFacing);
            this.workPoseRemainingMs = 0;
            this.interactPoseRemainingMs = 0;
        }
        if (this.workPoseRemainingMs > 0) {
            this.workPoseRemainingMs = Math.max(0, this.workPoseRemainingMs - ms);
        }
        if (this.interactPoseRemainingMs > 0) {
            this.interactPoseRemainingMs = Math.max(0, this.interactPoseRemainingMs - ms);
        }
        if (!moving && this.moving) this.pagehide();
        this.moving = moving;
        if (this.atmosphere?.tick(delta)) {
            this.applyAtmosphere();
        }
        const playerAction: ProtagonistAction = moving
            ? 'walk'
            : this.workPoseRemainingMs > 0
                ? 'work'
                : (this.hud.interacting || this.interactPoseRemainingMs > 0)
                    ? 'interact'
                    : 'idle';
        this.art.posePlayer(this.playerFacing, playerAction, time);
        this.runtime.simulation.setEngagedNpc(this.hud.conversingNpcId);
        this.art.tick(
            this.session.state,
            this.grid,
            ms,
            time,
            this.runtime.simulation.clock.progress,
            this.runtime.simulation.engagedNpc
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
