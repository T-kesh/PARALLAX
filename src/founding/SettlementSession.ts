import { BEDS, BERRIES, centre, DEFINITIONS, door, GATHER, occupancy, placementProblem, START, walkable, WOOD, type Building, type Plan, type Point } from './Clearing.ts';

export const PROFILE = 'parallax.founding.clearing.v1';
export const SITE = 'charter-v2:13,14';
export const SURVEY = ['13,14', '13,13', '12,13', '12,14', '12,15', '13,15', '14,14'];
export const PEOPLE = [
    { id: 'mara', name: 'Mara Vale', role: 'Quartermaster', story: 'I counted grain through two failed harvests. I can tell you exactly how long this wagon will last.', look: 1 },
    { id: 'oren', name: 'Oren Ash', role: 'Carpenter', story: 'My mother framed the old tollhouse. Pick a dry sill and I can raise a roof here.', look: 2 },
    { id: 'nell', name: 'Nell Reed', role: 'Grower', story: 'I brought bean seed sewn into my coat. Give me a patch of light and I’ll keep it growing.', look: 3 },
    { id: 'ives', name: 'Ives Moss', role: 'Woodlander', story: 'I know the old escort road. Tallywood kept its watch fires lit all winter.', look: 4 },
    { id: 'eda', name: 'Eda Fen', role: 'Herbalist', story: 'There is good sorrel by these trees. I can help with the harvest.', look: 3 },
    { id: 'kit', name: 'Kit Fen', role: 'Sawyer', story: 'A spare bed and a sharp saw. That’s enough for me to start again.', look: 2 }
] as const;
type Resident = { id: string; job: string };
export interface FoundingState {
    version: 1; layout: 1; site: typeof SITE; shift: number; timber: number; meals: number;
    nextId: number; buildings: Building[]; residents: Resident[]; leader: Point;
    known: string[]; welcomed: boolean; invite: boolean; agreement: boolean; delivered: number;
    perspective: 'settlement' | 'region'; completedShift: number | null;
}
export const DELIVERY = 4;
export function creating(id: string, kind: Building['kind'], p: Point, turned = false): Building {
    return { id, kind, ...p, turned, level: kind === 'fire' || kind === 'wagon' ? 1 : 0,
        work: 0, reserved: DEFINITIONS[kind].cost, helped: false };
}
function initial(): FoundingState {
    return { version: 1, layout: 1, site: SITE, shift: 1, timber: 9, meals: 15, nextId: 1,
        buildings: [creating('wagon', 'wagon', { x: 9, y: 8 }), creating('fire', 'fire', { x: 14, y: 10 })],
        residents: PEOPLE.slice(0, 4).map((p, i) => ({ id: p.id, job: ['stores', 'deadwood', 'forage', 'forage'][i] })),
        leader: { ...START }, known: [SURVEY[0]], welcomed: false, invite: false, agreement: false, delivered: 0, perspective: 'settlement', completedShift: null };
}
export const population = (s: FoundingState) => s.residents.length + 1;
export const beds = (s: FoundingState) => 5 + s.buildings.reduce((n, b) => n + (b.kind === 'dwelling' ? b.level * 2 : 0), 0);
export const effort = (b: Building) => b.level === 1 && b.kind === 'dwelling' ? 2 : DEFINITIONS[b.kind].effort;
export const busy = (b: Building) => b.level === 0 || b.reserved > 0;
export function jobs(s: FoundingState) {
    const options = new Map([['stores','Keep stores'], ['forage','Gather wild food'], ['deadwood','Gather fallen timber']]);
    for (const b of s.buildings) {
        const title = DEFINITIONS[b.kind].name + ' ' + b.id.slice(1);
        if (busy(b)) options.set('build/' + b.id, 'Build ' + title);
        else if (b.kind === 'garden' || b.kind === 'yard') options.set('staff/' + b.id, 'Work ' + title);
    }
    return options;
}
export function jobPoint(s: FoundingState, job: string): Point {
    if (job === 'forage') return BERRIES;
    if (job === 'deadwood') return WOOD;
    const b = s.buildings.find(b => b.id === (job === 'stores' ? 'wagon' : job.split('/')[1]));
    return b ? door(b) : GATHER;
}
export function forecast(s: FoundingState) {
    let food = 0, timber = 0;
    for (const r of s.residents) {
        if (r.job === 'forage') food += 2;
        if (r.job === 'deadwood') timber++;
        if (r.job.startsWith('staff/')) {
            const b = s.buildings.find(b => b.id === r.job.slice(6));
            if (b && !busy(b)) {
                if (b.kind === 'garden') food += 5;
                if (b.kind === 'yard') timber += 3;
            }
        }
    }
    const consumed = population(s);
    const spoilage = Number(s.meals > 0 && !s.residents.some(r => r.job === 'stores'));
    return { food, timber, consumed, spoilage, nextMeals: Math.max(0, s.meals + food - consumed - spoilage), nextTimber: s.timber + timber,
        shortage: Math.max(0, consumed + spoilage - s.meals - food) };
}
export function welcomeProblem(s: FoundingState) {
    if (s.welcomed) return 'The Fen household has settled here.';
    if (beds(s) < population(s) + 2) return 'Two spare beds are needed.';
    if (s.meals < 2 * (population(s) + 2)) return 'Set aside 14 meals for the enlarged household.';
    return '';
}
const established = (s: FoundingState) => s.agreement && s.welcomed && beds(s) >= population(s) &&
    s.meals >= population(s) && forecast(s).food >= population(s) + forecast(s).spoilage;
export const complete = (s: FoundingState) => s.completedShift !== null;
export function deliveryProblem(s: FoundingState) {
    if (s.agreement) return 'The council has accepted the first delivery.';
    if (!s.known.includes('12,14')) return 'Survey the escort road first.';
    if (s.meals < population(s) + DELIVERY) return 'Keep one meal per resident after loading four for the escorts.';
    return '';
}
function demand(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }
const count = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
function validate(s: FoundingState) {
    const bad = 'Incompatible founding record. Your original save is preserved.';
    demand(s?.version === 1 && s.layout === 1 && s.site === SITE && ['region','settlement'].includes(s.perspective) &&
        [s.shift,s.timber,s.meals,s.nextId,s.delivered].every(count) && s.shift > 0 && s.nextId > 0 &&
        [s.agreement,s.welcomed,s.invite].every(v => typeof v === 'boolean') && s.delivered === (s.agreement ? DELIVERY : 0), bad);
    demand(Array.isArray(s.known) && [SURVEY.slice(0,1),SURVEY].some(list => JSON.stringify(s.known) === JSON.stringify(list)) &&
        (!s.agreement || s.known.length === SURVEY.length), bad);
    demand(s.completedShift === null || (count(s.completedShift) && s.completedShift > 0 && s.completedShift <= s.shift && s.agreement && s.welcomed),bad);
    demand(Array.isArray(s.buildings) && s.buildings.length >= 2 && Array.isArray(s.residents) &&
        s.residents.length === (s.welcomed ? 6 : 4) && !(s.welcomed && s.invite), bad);
    const seen = new Set<string>();
    for (const [i,b] of s.buildings.entries()) {
        demand(b && Object.prototype.hasOwnProperty.call(DEFINITIONS,b.kind) && !seen.has(b.id) && [b.x,b.y,b.level,b.work,b.reserved].every(count) &&
            typeof b.turned === 'boolean' && typeof b.helped === 'boolean', bad);
        if (i < 2) {
            const original = initial().buildings[i];
            demand(b.kind === original.kind && b.id === original.id && b.x === original.x && b.y === original.y && b.level === 1 && !b.turned && !b.reserved && !b.work && !b.helped, bad);
        } else {
            demand(['yard','garden','dwelling'].includes(b.kind) && /^b[1-9]\d*$/.test(b.id) && Number(b.id.slice(1)) < s.nextId &&
                b.level <= (b.kind === 'dwelling' ? 2 : 1) && b.work < effort(b) &&
                (busy(b) ? b.reserved === Math.ceil((effort(b)-b.work) * (b.level ? 3 : DEFINITIONS[b.kind].cost) / effort(b)) :
                    b.work === 0 && !b.helped), bad);
            demand(!placementProblem(s.buildings.slice(0,i),b,[]),bad);
        }
        seen.add(b.id);
    }
    const choices = jobs(s);
    demand(s.residents.every((r,i) => r.id === PEOPLE[i].id && choices.has(r.job)),bad);
    demand(s.residents.filter(r=>r.job==='stores').length<=1 && (!s.welcomed || beds(s)>=population(s)),bad);
    for (const b of s.buildings) for (const mode of ['build/','staff/']) {
        demand(s.residents.filter(r=>r.job===mode+b.id).length <= (mode==='build/' ? 1 : DEFINITIONS[b.kind].capacity),bad);
    }
    demand(s.leader && Number.isFinite(s.leader.x) && Number.isFinite(s.leader.y) && walkable(occupancy(s.buildings),s.leader.x,s.leader.y),bad);
}
export class SettlementSession {
    private storage: Pick<Storage,'getItem'|'setItem'>;
    private raw: string | null;
    state: FoundingState;
    constructor(storage: Pick<Storage,'getItem'|'setItem'>) {
        this.storage = storage;
        this.raw = storage.getItem(PROFILE);
        this.state = this.raw === null ? initial() : JSON.parse(this.raw);
        validate(this.state);
    }
    private commit(change: (s: FoundingState) => void) {
        const next = structuredClone(this.state);
        change(next);
        if (next.completedShift === null && established(next)) next.completedShift = next.shift;
        const raw = JSON.stringify(next);
        demand(this.storage.getItem(PROFILE) === this.raw, 'The founding record changed. Reload to resume.');
        this.storage.setItem(PROFILE,raw);
        this.raw = raw; this.state = next;
    }
    position(p: Point) {
        if (p.x === this.state.leader.x && p.y === this.state.leader.y) return;
        demand(walkable(occupancy(this.state.buildings),p.x,p.y),'Choose reachable ground.');
        this.commit(s => { s.leader = { ...p }; });
    }
    view(p: FoundingState['perspective']) { this.commit(s => {s.perspective = p;}); }
    place(kind: Plan, p: Point, turned: boolean, people: readonly Point[] = []) {
        this.commit(s => {
            const b = creating('b' + s.nextId,kind,p,turned);
            const problem = placementProblem(s.buildings,b,[s.leader,...people]);
            demand(!problem,problem); demand(s.timber >= b.reserved,'More available timber is needed.');
            s.timber -= b.reserved; s.nextId++; s.buildings.push(b);
            const carpenter = s.residents.find(r => r.id === 'oren')!;
            if (!carpenter.job.startsWith('build/')) carpenter.job = 'build/' + b.id;
        });
    }
    help(id: string) {
        this.commit(s => { const b = s.buildings.find(b => b.id === id);
            demand(b && busy(b) && !b.helped,'Work is already prepared for this shift.'); b.helped = true; });
    }
    upgrade(id: string) {
        this.commit(s => { const b = s.buildings.find(b => b.id === id);
            demand(b?.kind === 'dwelling' && b.level === 1 && !busy(b) && s.timber >= 3,'The loft needs a finished dwelling and 3 timber.');
            b.reserved = 3; s.timber -= 3;
            const carpenter = s.residents.find(r => r.id === 'oren')!;
            if (!carpenter.job.startsWith('build/')) carpenter.job = 'build/' + id;
        });
    }
    cancel(id: string) {
        this.commit(s => { const b = s.buildings.find(b => b.id === id);
            demand(b && busy(b),'Only unfinished work can be cancelled.');
            s.timber += b.reserved; b.reserved = 0; b.work = 0; b.helped = false;
            if (!b.level) s.buildings = s.buildings.filter(other => other !== b);
            for (const r of s.residents) if (r.job === 'build/' + id) r.job = 'deadwood';
        });
    }
    assign(id: string, job: string) {
        this.commit(s => {
            const person = s.residents.find(r => r.id === id);
            demand(person && jobs(s).has(job),'That job is unavailable.');
            const b = s.buildings.find(b => b.id === job.split('/')[1]);
            const limit = job.startsWith('build/') || job === 'stores' ? 1 : b ? DEFINITIONS[b.kind].capacity : Infinity;
            demand(s.residents.filter(r => r !== person && r.job === job).length < limit,'All places on that job are filled.');
            person.job = job;
        });
    }
    welcome() { this.commit(s => { const problem = welcomeProblem(s); demand(!problem,problem); s.invite = true; }); }
    finishShift() {
        this.commit(s => {
            const f = forecast(s); s.meals = f.nextMeals; s.timber = f.nextTimber;
            for (const b of s.buildings.filter(busy)) {
                const total = effort(b), cost = b.level ? 3 : DEFINITIONS[b.kind].cost;
                b.work += Number(b.helped) + s.residents.filter(r => r.job === 'build/' + b.id).length;
                b.helped = false;
                b.reserved = Math.ceil(Math.max(0,total-b.work)*cost/total);
                if (b.work >= total) {
                    b.level++; b.work = 0;
                    for (const r of s.residents) if (r.job === 'build/' + b.id) r.job = b.kind === 'dwelling' ? 'deadwood' : 'staff/' + b.id;
                }
            }
            if (s.invite && !welcomeProblem(s)) {
                s.residents.push(...PEOPLE.slice(4).map(p => ({ id: p.id, job: 'forage' })));
                s.welcomed = true; s.invite = false;
            }
            s.shift++;
        });
    }
    survey() { this.commit(s => { s.known = [...SURVEY]; }); }
    deliver() { this.commit(s => { const issue = deliveryProblem(s); demand(!issue,issue); s.meals -= DELIVERY; s.delivered = DELIVERY; s.agreement = true; }); }
}
export function routine(s: FoundingState, index: number, stage: number) {
    const r = s.residents[index];
    if (stage === 0) {
        if (index < 4) return centre(BEDS);
        const home = s.buildings.find(b => b.kind === 'dwelling' && b.level > 0);
        return centre(home ? door(home) : BEDS);
    }
    if (stage === 3) return centre(GATHER);
    if (stage === 1 && r.job.startsWith('build/')) return centre(door(s.buildings[0]));
    return centre(jobPoint(s,r.job));
}
