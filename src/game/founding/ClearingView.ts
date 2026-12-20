import * as Phaser from 'phaser';
import { BEDS, centre, door, FIXED, occupancy, project, route, size, TREES, walkable, type Building, type Point } from '../../founding/Clearing.ts';
import { scheduledStageForResident } from '../../founding/NpcSchedule.ts';
import { busy, effort, PEOPLE, routine, type FoundingState } from '../../founding/SettlementSession.ts';

const base = import.meta.env.BASE_URL + 'founding/';
const texture = (id:string) => 'founding-' + id;
export function loadClearing(scene: Phaser.Scene) {
    for(let y=0;y<2;y++)for(let x=0;x<3;x++){
        const key='ground-'+x+'-'+y; scene.load.image(texture(key),base+key+'.jpg');
    }
    for(const key of ['structures','woodland','people','neighbours']){
        const actor=key==='people'||key==='neighbours';
        scene.load.spritesheet(texture(key),base+key+'.png',{frameWidth:actor?96:256,frameHeight:actor?112:256});
    }
}
export function unloadClearing(scene: Phaser.Scene) {
    for(const key of scene.textures.getTextureKeys().filter(k=>k.startsWith('founding-')))scene.textures.remove(key);
}
type Actor = {id:string; foot:Point; sprite:Phaser.GameObjects.Image; shade:Phaser.GameObjects.Ellipse; column:number; sheet:string;
    route:Point[]; index:number; stage:number; job:string; goal:string; elapsed:number; back:boolean; left:boolean; frame:number};
type Prop = {image:Phaser.GameObjects.Image; baseY:number; width:number; height:number; top?:Phaser.GameObjects.Image};
export class ClearingView {
    player: Actor;
    workers: Actor[]=[];
    private props: Prop[]=[];
    private structures: Phaser.GameObjects.GameObject[]=[];
    private staticProps: Prop[]=[];
    private layout='';
    private selected: Phaser.GameObjects.Graphics;
    private shadowTexture: string;
    constructor(private scene: Phaser.Scene, s:FoundingState) {
        for(let y=0;y<2;y++)for(let x=0;x<3;x++)
            scene.add.image(Math.max(0,x*512-3),Math.max(0,y*512-3),texture('ground-'+x+'-'+y)).setOrigin(0).setDepth(-100);
        this.shadowTexture=texture('shadow');
        const shade=scene.textures.createCanvas(this.shadowTexture,128,64)!;
        const ctx=shade.context;
        ctx.scale(1,.5);
        const gradient=ctx.createRadialGradient(64,64,2,64,64,64);
        gradient.addColorStop(0,'rgba(36,29,12,.64)');gradient.addColorStop(1,'rgba(40,31,15,0)');
        ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);shade.refresh();
        this.staticProp('woodland',1,{x:7,y:14},204,160);
        this.staticProp('woodland',3,centre(FIXED[0]),59,79);
        for (const [x,y,w] of TREES)
            this.staticProp('woodland',0,{x,y},w,w*1.14);
        this.player=this.actor('leader',0,s.leader,0);
        this.selected=scene.add.graphics().setDepth(5);
        this.sync(s);
    }
    private staticProp(key:string,frame:number,foot:Point,w:number,h:number) {
        const p=project(foot);
        this.scene.add.image(p.x+8,p.y-2,this.shadowTexture).setDisplaySize(w*.95,w*.31).setDepth(1);
        const image=this.scene.add.image(p.x,p.y,texture(key),frame).setOrigin(.5,1).setDisplaySize(w,h).setDepth(p.y);
        this.staticProps.push({image,baseY:p.y,width:w,height:h});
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
            this.layout=key;this.structures.forEach(o=>o.destroy());this.structures=[];this.props=[];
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
    }
    private building(b:Building){
        const dim=size(b), foot=project({x:b.x+dim.w*.5,y:b.y+dim.h-.12});
        const scaffold=busy(b);
        const frame=scaffold?1:({wagon:0,fire:5,dwelling:2,garden:3,yard:4})[b.kind];
        const key=b.kind==='dwelling' && b.level===2?'woodland':'structures';
        let w=({wagon:171,fire:72,dwelling:171,garden:155,yard:141})[b.kind],h=w*({wagon:.87,fire:1,dwelling:1.04,garden:.68,yard:.85})[b.kind];
        if(scaffold){w*=.97;h=w*(b.work?1:.79);}
        const shadow=this.scene.add.image(foot.x+9,foot.y-5,this.shadowTexture).setDepth(2).setDisplaySize(w*1.13,w*.41);
        const image=this.scene.add.image(foot.x,foot.y,texture(key),frame).setOrigin(.5,.985).setDisplaySize(w,h).setFlipX(b.turned).setDepth(foot.y);
        const prop:Prop={image,baseY:foot.y,width:w,height:h};
        if(b.kind==='dwelling'&&!scaffold){
            image.setCrop(0,125,256,131);
            prop.top=this.scene.add.image(foot.x,foot.y,texture(key),frame).setOrigin(.5,.985).setDisplaySize(w,h).setFlipX(b.turned).setDepth(foot.y+.1).setCrop(0,0,256,125);
            this.structures.push(prop.top);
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
