import * as Phaser from 'phaser';
import type { AtmosphereState } from '../../atmosphere/LocalAtmosphere.ts';
import { BERRIES, BEDS, centre, door, FIXED, occupancy, project, route, size, TREES, walkable, WOOD, type Building, type Point } from '../../founding/Clearing.ts';
import { scheduledStageForResident } from '../../founding/NpcSchedule.ts';
import {
    PROTAGONIST_SPEC,
    resolveProtagonistPose,
    type FacingDirection,
    type ProtagonistAction
} from '../../founding/Protagonist.ts';
import { busy, effort, PEOPLE, routine, type FoundingState } from '../../founding/SettlementSession.ts';

const base = import.meta.env.BASE_URL + 'founding/';
const texture = (id:string) => 'founding-' + id;
export function loadClearing(scene: Phaser.Scene) {
    for(let y=0;y<2;y++)for(let x=0;x<3;x++){
        const key='ground-'+x+'-'+y; scene.load.image(texture(key),base+key+'.jpg');
    }
    scene.load.spritesheet(texture(PROTAGONIST_SPEC.assetKey), base + PROTAGONIST_SPEC.assetKey + '.png', {
        frameWidth: PROTAGONIST_SPEC.frameWidth,
        frameHeight: PROTAGONIST_SPEC.frameHeight
    });
    for(const key of ['structures','woodland','people','neighbours']){
        const actor=key==='people'||key==='neighbours';
        scene.load.spritesheet(texture(key),base+key+'.png',{frameWidth:actor?96:256,frameHeight:actor?112:256});
    }
}
export function unloadClearing(scene: Phaser.Scene) {
    for(const key of scene.textures.getTextureKeys().filter(k=>k.startsWith('founding-')))scene.textures.remove(key);
}
type Actor = {id:string; foot:Point; sprite:Phaser.GameObjects.Image; shade:Phaser.GameObjects.Ellipse; column:number; sheet:string;
    route:Point[]; index:number; stage:number; job:string; goal:string; elapsed:number; back:boolean; left:boolean; frame:number; facing?:FacingDirection};
type Prop = {image:Phaser.GameObjects.Image; baseY:number; width:number; height:number; top?:Phaser.GameObjects.Image};
type ShadowSprite = {image:Phaser.GameObjects.Image; baseX:number};
type GlowEmitter = {
    sprite: Phaser.GameObjects.Image;
    baseAlpha: number;
    baseScaleX: number;
    baseScaleY: number;
    phase: number;
    speed: number;
};
type Firefly = {
    sprite: Phaser.GameObjects.Image;
    anchorX: number;
    anchorY: number;
    radiusX: number;
    radiusY: number;
    speedX: number;
    speedY: number;
    phase: number;
    blinkSpeed: number;
};
export class ClearingView {
    player: Actor;
    workers: Actor[]=[];
    private groundTiles: Phaser.GameObjects.Image[]=[];
    private props: Prop[]=[];
    private structures: Phaser.GameObjects.GameObject[]=[];
    private structureShadows: ShadowSprite[]=[];
    private staticProps: Prop[]=[];
    private staticShadows: ShadowSprite[]=[];
    private hearthLights: GlowEmitter[]=[];
    private windowLights: GlowEmitter[]=[];
    private mossGlows: GlowEmitter[]=[];
    private moonlightGlows: Phaser.GameObjects.Image[]=[];
    private fireflies: Firefly[]=[];
    private layout='';
    private selected: Phaser.GameObjects.Graphics;
    private shadowTexture: string;
    private glowTexture: string;
    private atmosphere?: AtmosphereState;
    constructor(private scene: Phaser.Scene, s:FoundingState) {
        for(let y=0;y<2;y++)for(let x=0;x<3;x++)
            this.groundTiles.push(
                scene.add.image(Math.max(0,x*512-3),Math.max(0,y*512-3),texture('ground-'+x+'-'+y)).setOrigin(0).setDepth(-100)
            );
        this.shadowTexture=texture('shadow');
        if (!scene.textures.exists(this.shadowTexture)) {
            const shade=scene.textures.createCanvas(this.shadowTexture,128,64)!;
            const ctx=shade.context;
            ctx.scale(1,.5);
            const gradient=ctx.createRadialGradient(64,64,2,64,64,64);
            gradient.addColorStop(0,'rgba(36,29,12,.64)');gradient.addColorStop(1,'rgba(40,31,15,0)');
            ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);shade.refresh();
        }
        this.glowTexture=texture('glow');
        if (!scene.textures.exists(this.glowTexture)) {
            const glow=scene.textures.createCanvas(this.glowTexture,64,64)!;
            const gctx=glow.context;
            const rad=gctx.createRadialGradient(32,32,0,32,32,32);
            rad.addColorStop(0,'rgba(255,255,255,1)');
            rad.addColorStop(0.35,'rgba(255,255,255,0.52)');
            rad.addColorStop(0.7,'rgba(255,255,255,0.14)');
            rad.addColorStop(1,'rgba(255,255,255,0)');
            gctx.fillStyle=rad;gctx.fillRect(0,0,64,64);glow.refresh();
        }
        this.staticProp('woodland',1,{x:7,y:14},204,160);
        this.staticProp('woodland',3,centre(FIXED[0]),59,79);
        for (const [x,y,w] of TREES)
            this.staticProp('woodland',0,{x,y},w,w*1.14);
        this.createNaturalNocturnalLights();
        this.player=this.protagonist(s.leader);
        this.selected=scene.add.graphics().setDepth(5);
        this.sync(s);
    }
    private staticProp(key:string,frame:number,foot:Point,w:number,h:number) {
        const p=project(foot);
        const shadow=this.scene.add.image(p.x+8,p.y-2,this.shadowTexture).setDisplaySize(w*.95,w*.31).setDepth(1);
        this.staticShadows.push({image:shadow,baseX:p.x+4});
        const image=this.scene.add.image(p.x,p.y,texture(key),frame).setOrigin(.5,1).setDisplaySize(w,h).setDepth(p.y);
        this.staticProps.push({image,baseY:p.y,width:w,height:h});
    }
    private createNaturalNocturnalLights() {
        // Subtle moonlight washes filtering broadly through the upper woodland canopy at night.
        const moonSpots: readonly [number, number, number, number][] = [
            [490, 260, 1080, 680],
            [1110, 350, 1120, 720]
        ];
        for (const [x, y, w, h] of moonSpots) {
            const moon = this.scene.add.image(x, y, this.glowTexture)
                .setDisplaySize(w, h)
                .setTint(0x9bc0f5)
                .setBlendMode(Phaser.BlendModes.SCREEN)
                .setDepth(1600)
                .setAlpha(0)
                .setVisible(false);
            this.moonlightGlows.push(moon);
        }

        // Luminous woodland moss and fungi clusters near tree roots and damp border groves.
        const mossAnchors: readonly [Point, number, number][] = [
            [{ x: TREES[0][0] + 0.65, y: TREES[0][1] + 0.45 }, 38, 0x7ef2c8],
            [{ x: TREES[1][0] + 0.5, y: TREES[1][1] + 0.6 }, 30, 0x8ef5b8],
            [{ x: TREES[2][0] - 0.6, y: TREES[2][1] + 0.5 }, 36, 0x76e8cf],
            [{ x: TREES[3][0] - 0.7, y: TREES[3][1] + 0.35 }, 40, 0x8ef5b8],
            [{ x: TREES[4][0] - 0.65, y: TREES[4][1] - 0.25 }, 34, 0x7ef2c8],
            [{ x: TREES[5][0] + 0.7, y: TREES[5][1] - 0.35 }, 38, 0x82f0be],
            [{ x: TREES[6][0] - 0.65, y: TREES[6][1] - 0.4 }, 34, 0x76e8cf],
            [{ x: WOOD.x - 0.6, y: WOOD.y - 0.5 }, 32, 0x8ef5b8],
            [{ x: BERRIES.x + 0.8, y: BERRIES.y - 0.4 }, 32, 0x7ef2c8]
        ];
        mossAnchors.forEach(([pt, sizePx, tint], idx) => {
            const p = project(pt);
            const sprite = this.scene.add.image(p.x, p.y - 2, this.glowTexture)
                .setDisplaySize(sizePx, sizePx * 0.52)
                .setTint(tint)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setDepth(4)
                .setAlpha(0)
                .setVisible(false);
            this.mossGlows.push({
                sprite,
                baseAlpha: 0.38,
                baseScaleX: sprite.scaleX,
                baseScaleY: sprite.scaleY,
                phase: idx * 1.13,
                speed: 0.0012 + (idx % 3) * 0.00025
            });
        });

        // Forest fireflies drifting gently around woodland margins and meadow edges.
        const fireflySeeds: readonly Point[] = [
            { x: 4.2, y: 6.2 }, { x: 5.8, y: 5.5 }, { x: 3.8, y: 9.2 },
            { x: 6.4, y: 15.8 }, { x: 4.5, y: 17.2 }, { x: 10.5, y: 17.4 },
            { x: 16.4, y: 16.8 }, { x: 20.6, y: 16.5 }, { x: 22.1, y: 13.8 },
            { x: 21.8, y: 10.2 }, { x: 20.4, y: 7.4 }, { x: 18.2, y: 4.8 },
            { x: 14.5, y: 4.6 }, { x: 9.6, y: 4.9 }, { x: 17.6, y: 11.4 },
            { x: 8.6, y: 11.2 }
        ];
        fireflySeeds.forEach((pt, idx) => {
            const p = project(pt);
            const sizePx = 10 + (idx % 3) * 3;
            const sprite = this.scene.add.image(p.x, p.y - 22, this.glowTexture)
                .setDisplaySize(sizePx, sizePx)
                .setTint(idx % 2 === 0 ? 0xe4fa9c : 0xbdf5a8)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setDepth(p.y + 40)
                .setAlpha(0)
                .setVisible(false);
            this.fireflies.push({
                sprite,
                anchorX: p.x,
                anchorY: p.y - 20 - (idx % 4) * 7,
                radiusX: 16 + (idx % 5) * 6,
                radiusY: 9 + (idx % 4) * 4,
                speedX: 0.00042 + (idx % 4) * 0.00011,
                speedY: 0.00058 + (idx % 3) * 0.00014,
                phase: idx * 1.47,
                blinkSpeed: 0.0017 + (idx % 5) * 0.00028
            });
        });
    }
    private protagonist(foot: Point): Actor {
        const p = project(foot);
        const sprite = this.scene.add.image(p.x, p.y, texture(PROTAGONIST_SPEC.assetKey), 0)
            .setOrigin(PROTAGONIST_SPEC.originX, PROTAGONIST_SPEC.originY)
            .setDisplaySize(PROTAGONIST_SPEC.displayWidth, PROTAGONIST_SPEC.displayHeight)
            .setDepth(p.y + 1);
        const shade = this.scene.add.ellipse(p.x, p.y - 2, 22, 7, 0x302712, 0.32).setDepth(3);
        return {
            id: 'leader',
            foot: { ...foot },
            sprite,
            shade,
            sheet: PROTAGONIST_SPEC.assetKey,
            column: 0,
            route: [],
            index: 0,
            stage: 1,
            job: '',
            goal: '',
            elapsed: 0,
            back: false,
            left: false,
            frame: 0,
            facing: 'S'
        };
    }
    private actor(id:string,look:number,foot:Point,phase:number):Actor {
        const sheet=look>=4?'neighbours':'people', column=look>=4?look-4:look;
        const p=project(foot);
        const sprite=this.scene.add.image(p.x,p.y,texture(sheet),column).setOrigin(.5,.99).setDisplaySize(id==='leader'?61:57,id==='leader'?71:66).setDepth(p.y+1);
        const shade=this.scene.add.ellipse(p.x,p.y-2,22,7,0x302712,.32).setDepth(3);
        return {id,foot:{...foot},sprite,shade,sheet,column,route:[],index:0,stage:1,job:'',goal:'',elapsed:phase,back:false,left:false,frame:column};
    }
    sync(s:FoundingState) {
        const key=s.buildings.map(b=>[b.id,b.work,b.level,b.reserved,b.turned,Number(b.helped)].join(':')).join(',');
        const changed=key!==this.layout;
        if(changed){
            this.layout=key;
            this.structures.forEach(o=>o.destroy());
            this.structures=[];
            this.props=[];
            this.structureShadows=[];
            this.hearthLights=[];
            this.windowLights=[];
            s.buildings.forEach(b=>this.building(b));
        }
        const restoring=this.workers.length===0;
        for(const [i,r] of s.residents.entries()){
            let a=this.workers[i];
            if(!a){
                const starts=[door(s.buildings[0]),{x:11,y:12},{x:15,y:12},{x:13,y:8}];
                const origin=i<4?starts[i]:restoring?routine(s,i,0):{x:2.5,y:11.5};
                const grid=occupancy(s.buildings);
                a=this.actor(r.id,i>=4?i+1:PEOPLE[i].look,centre(walkable(grid,origin.x,origin.y)?origin:BEDS),i*.27);this.workers.push(a);
            }
            if(changed || a.job!==r.job) a.goal='';
            if(a.job!==r.job){a.stage=1;a.elapsed=i*.27;}
            a.job=r.job;
        }
        if (this.atmosphere) {
            this.applyAtmosphere(this.atmosphere);
        }
    }
    private building(b:Building){
        const dim=size(b), foot=project({x:b.x+dim.w*.5,y:b.y+dim.h-.12});
        const scaffold=busy(b);
        const frame=scaffold?1:({wagon:0,fire:5,dwelling:2,garden:3,yard:4})[b.kind];
        const key=b.kind==='dwelling' && b.level===2?'woodland':'structures';
        let w=({wagon:171,fire:72,dwelling:171,garden:155,yard:141})[b.kind],h=w*({wagon:.87,fire:1,dwelling:1.04,garden:.68,yard:.85})[b.kind];
        if(scaffold){w*=.97;h=w*(b.work?1:.79);}
        const shadow=this.scene.add.image(foot.x+9,foot.y-5,this.shadowTexture).setDepth(2).setDisplaySize(w*1.13,w*.41);
        this.structureShadows.push({image:shadow,baseX:foot.x+5});
        const image=this.scene.add.image(foot.x,foot.y,texture(key),frame).setOrigin(.5,.985).setDisplaySize(w,h).setFlipX(b.turned).setDepth(foot.y);
        const prop:Prop={image,baseY:foot.y,width:w,height:h};
        if(b.kind==='fire'){
            const hearth=this.scene.add.image(foot.x,foot.y-14,this.glowTexture)
                .setDisplaySize(230,150)
                .setTint(0xffa94d)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setDepth(4.5)
                .setAlpha(0.2);
            const core=this.scene.add.image(foot.x,foot.y-22,this.glowTexture)
                .setDisplaySize(76,66)
                .setTint(0xffd27d)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setDepth(foot.y+1.5)
                .setAlpha(0.25);
            this.hearthLights.push(
                {sprite:hearth,baseAlpha:0.62,baseScaleX:hearth.scaleX,baseScaleY:hearth.scaleY,phase:0,speed:0.0065},
                {sprite:core,baseAlpha:0.7,baseScaleX:core.scaleX,baseScaleY:core.scaleY,phase:1.7,speed:0.011}
            );
            this.structures.push(hearth,core);
        }
        if(b.kind==='dwelling'&&!scaffold){
            image.setCrop(0,125,256,131);
            prop.top=this.scene.add.image(foot.x,foot.y,texture(key),frame).setOrigin(.5,.985).setDisplaySize(w,h).setFlipX(b.turned).setDepth(foot.y+.1).setCrop(0,0,256,125);
            this.structures.push(prop.top);
            // Warm interior hearth/lantern glow aligned with the dwelling's windows and doorway.
            const dir = b.turned ? -1 : 1;
            const lightSpecs: readonly [number, number, number, number, number, number, number][] = [
                // [offsetX, offsetY, width, height, tint, baseAlpha, depthOffset]
                [-36 * dir, -52, 42, 36, 0xffcc73, 0.72, 1.2], // left window
                [40 * dir, -50, 40, 34, 0xffcc73, 0.68, 1.2],  // right window
                [-12 * dir, -34, 52, 46, 0xffb85c, 0.56, 1.2], // open doorway warmth
                [-14 * dir, -6, 108, 52, 0xffa84c, 0.34, -foot.y + 4.4] // soft ground spill outside door
            ];
            lightSpecs.forEach(([ox, oy, lw, lh, tint, baseAlpha, depthOff], idx) => {
                const glow = this.scene.add.image(foot.x + ox, foot.y + oy, this.glowTexture)
                    .setDisplaySize(lw, lh)
                    .setTint(tint)
                    .setBlendMode(Phaser.BlendModes.ADD)
                    .setDepth(foot.y + depthOff)
                    .setAlpha(0)
                    .setVisible(false);
                this.windowLights.push({
                    sprite: glow,
                    baseAlpha,
                    baseScaleX: glow.scaleX,
                    baseScaleY: glow.scaleY,
                    phase: foot.x * 0.01 + idx * 0.85,
                    speed: 0.0032 + idx * 0.0005
                });
                this.structures.push(glow);
            });
        }
        if(scaffold){
            const total=effort(b);
            const barW=48, barH=6, bx=foot.x-barW/2, by=foot.y-h*0.86;
            const g=this.scene.add.graphics().setDepth(foot.y+2);
            g.fillStyle(0x142923,0.92).fillRoundedRect(bx-3,by-3,barW+6,barH+6,3);
            g.lineStyle(1,0x978253,0.9).strokeRoundedRect(bx-3,by-3,barW+6,barH+6,3);
            const gap=2, segW=(barW-gap*(total-1))/total;
            for(let i=0;i<total;i++){
                const sx=bx+i*(segW+gap);
                const filled=i<b.work;
                const helpedPip=!filled && b.helped && i===b.work;
                g.fillStyle(filled?0xd0b479:helpedPip?0x78b7a4:0x2a4442,filled||helpedPip?0.95:0.75);
                g.fillRect(sx,by,segW,barH);
            }
            this.structures.push(g);
        }
        this.props.push(prop);this.structures.push(image,shadow);
    }
    posePlayer(facing: FacingDirection, action: ProtagonistAction, time: number) {
        const a = this.player;
        const p = project(a.foot);
        if (a.sprite.x !== p.x || a.sprite.y !== p.y) {
            a.sprite.setPosition(p.x, p.y).setDepth(p.y + 1);
            a.shade.setPosition(p.x, p.y - 2);
        }
        const resolved = resolveProtagonistPose(facing, action, time);
        a.facing = resolved.facing;
        a.back = facing === 'N' || facing === 'NE' || facing === 'NW';
        a.left = resolved.flipX;
        if (resolved.frame !== a.frame) {
            a.frame = resolved.frame;
            a.sprite.setFrame(resolved.frame);
        }
        a.sprite.setFlipX(resolved.flipX);
    }
    pose(a:Actor,moving:boolean,work:boolean,time:number) {
        const p=project(a.foot);
        if(a.sprite.x!==p.x || a.sprite.y!==p.y){
            a.sprite.setPosition(p.x,p.y).setDepth(p.y+1);a.shade.setPosition(p.x,p.y-2);
        }
        const stride=Math.floor(time/235)%2;
        const row=work?(moving || Math.floor(time/830)%3!==0?3:0):a.back?2:moving?stride:0;
        const frame=row*(a.sheet==='people'?4:3)+a.column;
        if(frame!==a.frame){a.frame=frame;a.sprite.setFrame(frame);}
        a.sprite.setFlipX(a.back && moving && !work ? Boolean(stride) : a.left);
    }
    reconcileSchedule(s: FoundingState, grid: Uint8Array, dayProgress: number) {
        for (const [i, a] of this.workers.entries()) {
            const targetStage = scheduledStageForResident(dayProgress, i);
            if (a.stage !== targetStage) {
                const target = routine(s, i, targetStage);
                const offset = {
                    x: target.x + (i % 3 - 1) * 0.25,
                    y: target.y + (i % 2 - 0.5) * 0.35
                };
                const dest = walkable(grid, offset.x, offset.y) ? offset : target;
                if (walkable(grid, dest.x, dest.y)) {
                    a.foot = { ...dest };
                }
                a.stage = targetStage;
                a.route = [];
                a.index = 0;
                a.goal = 'routed';
                this.pose(a, false, targetStage === 2 && a.job !== 'stores', 0);
            }
        }
    }
    tick(
        s: FoundingState,
        grid: Uint8Array,
        ms: number,
        time: number,
        dayProgress: number,
        pausedActorId: string | null = null
    ) {
        for (const [i, a] of this.workers.entries()) {
            let moving = false;
            if (a.id === pausedActorId) {
                // Individual conversation pause: only this resident stops and faces the player.
                const dx = this.player.foot.x - a.foot.x;
                const dy = this.player.foot.y - a.foot.y;
                if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
                    a.back = dy < -0.3;
                    a.left = dx < -0.12;
                }
                this.pose(a, false, false, time + i * 170);
                continue;
            }

            const scheduledStage = scheduledStageForResident(dayProgress, i);
            if (a.stage !== scheduledStage) {
                a.stage = scheduledStage;
                a.goal = '';
            }

            if (!a.goal) {
                const target = routine(s, i, a.stage);
                const path = route(grid, a.foot, target);
                a.route = path ?? [];
                a.index = 0;
                a.goal = 'routed';
                if (a.route.length) a.route.unshift(centre(a.foot));
                if (path) a.route.push({ x: target.x + (i % 3 - 1) * 0.29, y: target.y + (i % 2 - 0.5) * 0.48 });
            }
            const next = a.route[a.index];
            if (next) {
                const dx = next.x - a.foot.x, dy = next.y - a.foot.y, dist = Math.hypot(dx, dy);
                const step = ms * 0.00165;
                if (dist <= step) { a.foot = { ...next }; a.index++; }
                else { a.foot.x += dx / dist * step; a.foot.y += dy / dist * step; }
                if (dist > 0.04) { a.back = dy < -0.3; a.left = dx < -0.12; }
                moving = true;
            }
            const working = a.stage === 2 && !moving && (a.job.startsWith('build/') || a.job.startsWith('staff/') || a.job !== 'stores');
            this.pose(a, moving, working, time + i * 170);
        }
        const px = this.player.sprite.x, py = this.player.sprite.y;
        const fade = (p: Prop) => {
            const overlap = py < p.baseY && py > p.baseY - p.height - 12 && Math.abs(px - p.image.x) < p.width * 0.35;
            p.image.setAlpha(overlap ? (p.top ? 0.75 : 0.55) : 1); p.top?.setAlpha(overlap ? 0.28 : 1);
        };
        this.props.forEach(fade); this.staticProps.forEach(fade);
        this.animateAtmosphere(time);
    }
    applyAtmosphere(state: AtmosphereState) {
        this.atmosphere = state;
        for (const tile of this.groundTiles) {
            tile.setTint(state.groundTint);
        }
        for (const prop of this.staticProps) {
            prop.image.setTint(state.foliageTint);
        }
        for (const prop of this.props) {
            prop.image.setTint(state.structureTint);
            prop.top?.setTint(state.structureTint);
        }
        const actorShadowAlpha = Math.max(0.16, Math.min(0.42, 0.32 * (state.shadowAlpha / 0.8)));
        this.player.sprite.setTint(state.actorTint);
        this.player.shade.setAlpha(actorShadowAlpha);
        for (const worker of this.workers) {
            worker.sprite.setTint(state.actorTint);
            worker.shade.setAlpha(actorShadowAlpha);
        }
        for (const s of this.staticShadows) {
            s.image.setAlpha(state.shadowAlpha).setX(s.baseX + state.shadowOffsetX);
        }
        for (const s of this.structureShadows) {
            s.image.setAlpha(state.shadowAlpha).setX(s.baseX + state.shadowOffsetX);
        }
        const showMoon = state.moonlightAlpha > 0.005;
        for (const moon of this.moonlightGlows) {
            moon.setVisible(showMoon).setAlpha(state.moonlightAlpha);
        }
        const showWindows = state.windowGlow > 0.01;
        for (const win of this.windowLights) {
            win.sprite.setVisible(showWindows);
            if (showWindows) {
                win.sprite.setAlpha(win.baseAlpha * state.windowGlow);
            }
        }
        const showBio = state.bioluminescence > 0.01;
        for (const moss of this.mossGlows) {
            moss.sprite.setVisible(showBio);
        }
        for (const fly of this.fireflies) {
            fly.sprite.setVisible(showBio);
        }
    }
    private animateAtmosphere(time: number) {
        const state = this.atmosphere;
        if (!state) return;

        // Warm cookfire hearthlight flicker
        for (const h of this.hearthLights) {
            const flicker = 0.88 + 0.12 * Math.sin(time * h.speed + h.phase) * Math.cos(time * (h.speed * 0.57) + h.phase);
            h.sprite
                .setAlpha(h.baseAlpha * state.hearthGlow * flicker)
                .setScale(h.baseScaleX * (0.96 + 0.06 * flicker), h.baseScaleY * (0.96 + 0.06 * flicker));
        }

        // Gentle interior warmth on completed dwellings at dusk/night
        if (state.windowGlow > 0.01) {
            for (const w of this.windowLights) {
                const pulse = 0.94 + 0.06 * Math.sin(time * w.speed + w.phase);
                w.sprite.setAlpha(w.baseAlpha * state.windowGlow * pulse);
            }
        }

        // Bioluminescent woodland moss/fungi & drifting fireflies at evening/night
        if (state.bioluminescence > 0.01) {
            const bio = state.bioluminescence;
            for (const moss of this.mossGlows) {
                const breathe = 0.78 + 0.22 * Math.sin(time * moss.speed + moss.phase);
                moss.sprite
                    .setAlpha(moss.baseAlpha * bio * breathe)
                    .setScale(moss.baseScaleX * (0.95 + 0.08 * breathe), moss.baseScaleY * (0.95 + 0.08 * breathe));
            }
            for (const fly of this.fireflies) {
                const x = fly.anchorX + Math.sin(time * fly.speedX + fly.phase) * fly.radiusX;
                const y = fly.anchorY + Math.cos(time * fly.speedY + fly.phase * 1.3) * fly.radiusY;
                const blink = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(time * fly.blinkSpeed + fly.phase), 2);
                fly.sprite
                    .setPosition(x, y)
                    .setAlpha(0.85 * bio * blink);
            }
        }
    }
    mark(point?:Point) {
        this.selected.clear();
        if(point){const p=project(point);this.selected.lineStyle(1.5,0xe5d8a4,.95);this.selected.strokeEllipse(p.x,p.y,30,13);}
    }
    footprint(b:Building,valid:boolean){
        this.selected.clear();const {w,h}=size(b),color=valid?0xadd8a2:0xf68b75;
        const pts=[project(b),project({x:b.x+w,y:b.y}),project({x:b.x+w,y:b.y+h}),project({x:b.x,y:b.y+h})];
        const polygon=pts.map(p=>new Phaser.Math.Vector2(p.x,p.y));
        this.selected.fillStyle(color,.34).fillPoints(polygon,true).lineStyle(2,color,1).strokePoints(polygon,true);
        const d=project(centre(door(b)));this.selected.fillStyle(0xffe2a1).fillEllipse(d.x,d.y,17,9);
    }
}
