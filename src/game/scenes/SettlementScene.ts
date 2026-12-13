import { Scene, type GameObjects, type Input } from 'phaser';
import { centre, DEFINITIONS, door, MEADOWS, occupancy, placementProblem, project, route, unproject, walkable, type Building, type Plan, type Point } from '../../founding/Clearing.ts';
import { busy, creating, PEOPLE, SettlementSession } from '../../founding/SettlementSession.ts';
import { ClearingView, loadClearing, unloadClearing } from '../founding/ClearingView.ts';
import { SettlementHud } from '../founding/SettlementHud.ts';
import type { RegionalSurvey } from '../../founding/RegionalSurvey.ts';

type Target = {point:Point; label:string; panel:'person'|'building'|'fire'|'wagon'|'plot'; id:string};
export class SettlementScene extends Scene {
    private session: SettlementSession;
    private art: ClearingView;
    private hud: SettlementHud;
    private grid: Uint8Array;
    private keys: Record<string,Input.Keyboard.Key>;
    private facing = {x:-.65,y:-.76};
    private plan?:Building;
    private target?:Target;
    private nearby:Target[]=[];
    private preferredTarget='';
    private path:Point[]=[];
    private step=0;
    private moving=false;
    private region=false;
    private survey?:RegionalSurvey;
    private epoch=0;
    private hintAt=0;
    private label?:GameObjects.Text;
    constructor(session:SettlementSession){ super('Settlement');this.session=session; }
    preload(){loadClearing(this);}
    create(){
        this.grid=occupancy(this.session.state.buildings);
        this.art=new ClearingView(this,this.session.state);
        this.hud=new SettlementHud(this.session,{
            plan:k=>this.beginPlan(k),rotate:()=>this.rotate(),place:()=>this.confirmPlan(),cancelPlan:()=>this.cancelPlan(),
            interact:()=>this.interact(),checkpoint:()=>this.checkpoint(),changed:()=>this.sync(),region:b=>void this.switchRegion(b)
        });
        const camera=this.cameras.main;
        camera.setBackgroundColor('#304839').setBounds(0,0,1536,1024);
        this.resize();camera.startFollow(this.art.player.sprite,false,.14,.14);
        camera.centerOn(this.art.player.sprite.x,this.art.player.sprite.y);
        this.scale.on('resize',this.resize,this);
        this.keys=this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as typeof this.keys;
        this.input.keyboard!.on('keydown',this.key,this);
        this.input.on('pointerdown',this.pointerDown,this);
        this.input.on('pointermove',this.pointerMove,this);
        window.addEventListener('pagehide',this.pagehide);
        window.addEventListener('blur',this.pagehide);
        this.events.once('shutdown',this.shutdown,this);
        this.events.once('destroy',this.shutdown,this);
        this.label=this.add.text(0,0,'',{fontFamily:'Georgia',fontSize:'12px',color:'#faf2d8',backgroundColor:'#233830',padding:{x:6,y:3}})
            .setDepth(2100).setOrigin(.5,1).setVisible(false);
        if(this.session.state.perspective==='region')void this.switchRegion(true);
        this.game.events.once('postrender',()=>performance.mark('founding-controllable'));
    }
    private resize(){this.cameras.main.setZoom(Math.max(.78,Math.min(1.48,this.scale.width/1050,this.scale.height/600)));}
    private pagehide=()=>{try{this.checkpoint();}catch(e){this.hud.toast((e as Error).message);}};
    private checkpoint(){this.session.position(this.art.player.foot);}
    private sync(){this.grid=occupancy(this.session.state.buildings);this.art.sync(this.session.state);this.hintAt=0;}
    private key(e:KeyboardEvent){
        if(e.repeat || e.ctrlKey || e.metaKey || e.altKey)return;
        if(e.key==='Escape'){this.hud.close();return;}
        if(e.target instanceof HTMLSelectElement || this.region)return;
        if(this.plan){if(e.code==='KeyQ')this.rotate();if(e.code==='Enter')this.confirmPlan();return;}
        if(this.hud.focused)return;
        if(e.code==='Tab' && this.nearby.length>1){
            e.preventDefault();
            const index=this.nearby.findIndex(t=>t.id===this.target?.id && t.panel===this.target?.panel);
            const next=this.nearby[(index+1)%this.nearby.length];
            this.preferredTarget=next.panel+next.id;this.inspect();return;
        }
        if(e.code==='KeyE')this.interact();
        if(e.code==='KeyB')this.hud.open('build');
        if(e.code==='KeyP')this.hud.open('people');
        if(e.code==='KeyR')void this.switchRegion(true);
    }
    private async switchRegion(open:boolean){
        const token=++this.epoch;
        try{
            this.checkpoint();this.path=[];
            if(open&&!this.survey){
                const {RegionalSurvey}=await import('../../founding/RegionalSurvey.ts');
                if(token!==this.epoch || !this.sys.isActive())return;
                this.survey=new RegionalSurvey();
            }
            if(this.session.state.perspective!==(open?'region':'settlement'))this.session.view(open?'region':'settlement');
            this.region=open;this.cameras.main.setVisible(!open);
            if(open)this.hud.regional(this.survey!);else this.hud.open('none');
        }catch(e){this.hud.toast((e as Error).message);}
    }
    private beginPlan(k:Plan){
        this.pagehide();this.path=[];
        const s=this.session.state,positions=this.art.workers.map(a=>a.foot);
        const location=MEADOWS.find(p=>!placementProblem(s.buildings,creating('preview',k,p),[this.art.player.foot,...positions])) ?? MEADOWS[0];
        this.plan=creating('preview',k,location);
        this.hud.planning(DEFINITIONS[k].name+' · '+DEFINITIONS[k].cost+' timber');
        this.hud.toast('Point at open ground to preview. Click to set the footprint, then choose Place.');
        this.preview();this.label?.setVisible(false);
    }
    private preview(){
        if(!this.plan)return;
        const issue=this.problem();this.art.footprint(this.plan,!issue);
        this.hud.placement(issue || 'Open approach · '+(this.plan.turned?'west':'south')+' entrance',!issue);
    }
    private problem(){
        const b=this.plan!;
        return placementProblem(this.session.state.buildings,b,[this.art.player.foot,...this.art.workers.map(a=>a.foot)]) ||
            (this.session.state.timber<b.reserved?'More timber needed.':'');
    }
    private rotate(){if(this.plan){this.plan.turned=!this.plan.turned;this.preview();}}
    private cancelPlan(){this.plan=undefined;this.hud.planning();this.hud.open('none');this.art.mark();this.hintAt=0;}
    private confirmPlan(){
        if(!this.plan)return;
        try{
            this.checkpoint();const b=this.plan;
            this.session.place(b.kind as Plan,{x:b.x,y:b.y},b.turned,this.art.workers.map(a=>a.foot));
            this.sync();this.cancelPlan();this.hud.toast('Foundation marked. Review the shift or help at the entrance.');
        }catch(e){this.hud.toast((e as Error).message);}
    }
    private point(pointer:Input.Pointer){return unproject(this.cameras.main.getWorldPoint(pointer.x,pointer.y));}
    private fixedPreview=false;
    private pointerMove(pointer:Input.Pointer){
        if(!this.plan || this.fixedPreview)return;
        this.moveFootprint(this.point(pointer));
    }
    private moveFootprint(p:Point){
        if(!this.plan)return;
        const x=Math.floor(p.x),y=Math.floor(p.y);
        if(x!==this.plan.x || y!==this.plan.y){this.plan.x=x;this.plan.y=y;this.preview();}
    }
    private pointerDown(pointer:Input.Pointer){
        if(this.region)return;
        const p=this.point(pointer);
        if(this.plan){this.moveFootprint(p);this.fixedPreview=true;return;}
        if(this.hud.focused)return;
        const path=route(this.grid,this.art.player.foot,p);
        if(path){this.path=path.length?[centre(this.art.player.foot),...path]:[centre(p)];this.step=0;}
    }
    private interact(){if(this.target&&!this.hud.focused){
        this.hud.open(this.target.panel,this.target.id);this.path=[];this.pagehide();this.label?.setVisible(false);
    }}
    private inspect(){
        const a=this.art.player.foot;
        const candidates:{target:Target;rank:number}[]=[];
        const consider=(point:Point,panel:Target['panel'],id:string,label:string)=>{
            const dx=point.x-a.x,dy=point.y-a.y,dist=Math.hypot(dx,dy);
            const facing=(dx*this.facing.x+dy*this.facing.y)/(dist||1);
            if(dist>2.05 || (dist>.72 && facing<.12))return;
            const rank=dist-.42*facing;
            candidates.push({target:{point,panel,id,label},rank});
        };
        for(const [i,r] of this.art.workers.entries())consider(r.foot,'person',r.id,'Talk to '+PEOPLE[i].name);
        for(const b of this.session.state.buildings){
            const panel=b.kind==='fire'?'fire':b.kind==='wagon'?'wagon':'building';
            consider(centre(door(b)),panel,b.id,(busy(b)?'Help build · ':'Inspect · ')+DEFINITIONS[b.kind].name);
        }
        for(const p of MEADOWS)if(walkable(this.grid,p.x,p.y))consider(centre(p),'plot','','Inspect building ground');
        this.nearby=candidates.sort((a,b)=>a.rank-b.rank).map(c=>c.target);
        const preferred=this.nearby.find(t=>t.panel+t.id===this.preferredTarget);
        if(!preferred)this.preferredTarget='';
        const best=preferred ?? this.nearby[0];
        this.target=best;this.hud.target(best?'E   '+best.label+(this.nearby.length>1?'   ·   Tab to cycle':''):'');
        this.art.mark(best?.point);
        if(best && this.label){
            const p=project(best.point);
            this.label.setText(best.panel==='person'?best.label.slice(8):best.label.split(' · ').pop()!).setPosition(p.x,p.y-(best.panel==='person'?70:16)).setVisible(true);
        }else this.label?.setVisible(false);
    }
    update(time:number,delta:number){
        if(!this.art || this.region)return;
        const ms=Math.min(50,delta), a=this.art.player;
        const focused=this.hud.focused;
        let dx=0,dy=0;
        if(!focused){
            const screenX=Number(this.keys.D.isDown||this.keys.RIGHT.isDown)-Number(this.keys.A.isDown||this.keys.LEFT.isDown);
            const screenY=Number(this.keys.S.isDown||this.keys.DOWN.isDown)-Number(this.keys.W.isDown||this.keys.UP.isDown);
            if(screenX||screenY){this.path=[];dy=screenY;dx=screenX*.88+screenY*12/49;}
            else if(this.path[this.step]){
                const p=this.path[this.step];dx=p.x-a.foot.x;dy=p.y-a.foot.y;
                if(Math.hypot(dx,dy)<.12){this.step++;dx=0;dy=0;}
            }
        }
        const dist=Math.hypot(dx,dy), moving=dist>.01;
        if(moving){
            dx/=dist;dy/=dist;this.facing.x=dx;this.facing.y=dy;
            const pass=(x:number,y:number)=>walkable(this.grid,x-.13,y-.13)&&walkable(this.grid,x+.13,y-.13)&&walkable(this.grid,x-.13,y+.13)&&walkable(this.grid,x+.13,y+.13);
            const x=a.foot.x+dx*ms*.0041,y=a.foot.y+dy*ms*.0041;
            if(pass(x,a.foot.y))a.foot.x=x;
            if(pass(a.foot.x,y))a.foot.y=y;
            a.back=dy<-.36;a.left=dx<-.18;
        }
        if(!moving && this.moving)this.pagehide();
        this.moving=moving;
        this.art.pose(a,moving,false,time);
        this.art.tick(this.session.state,this.grid,ms,time,focused);
        if(!this.plan)this.fixedPreview=false;
        if(!focused && time>=this.hintAt){this.hintAt=time+100;this.inspect();}
        if(focused){this.label?.setVisible(false);this.hud.target('');}
    }
    private shutdown(){
        this.events.off('destroy',this.shutdown,this);this.epoch++;
        window.removeEventListener('pagehide',this.pagehide);window.removeEventListener('blur',this.pagehide);
        this.scale.off('resize',this.resize,this);this.input.keyboard?.off('keydown',this.key,this);
        this.input.off('pointerdown',this.pointerDown,this);this.input.off('pointermove',this.pointerMove,this);
        this.hud?.destroy();unloadClearing(this);
    }
}
