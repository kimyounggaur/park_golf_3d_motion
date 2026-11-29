import type { Lesson, LessonId, Step } from './types.ts';
export type Response = {choice:string; correct:boolean};
export type Entry = {responses:Response[]; seen:boolean; help:boolean};
export type Attempt = {id:string; step:number; entries:Record<string,Entry>; finished:boolean; events:string[]};
export type ArchivedProgress = {
 contentVersion:string;
 rulesetVersion:string;
 revision:number;
 last:LessonId|null;
 completed:LessonId[];
 lessons:Partial<Record<LessonId,Attempt>>;
 practice?:Attempt;
};
export type Progress = ArchivedProgress & {schemaVersion:1;history?:ArchivedProgress[]};
export const ids: LessonId[] = ['L01','L02','L03','L04','L05','L06','L07'];
const contentVersion = '1.0.0';
const rulesetVersion = 'KPGA-2024-02-05';
export function initial():Progress {
 return {schemaVersion:1,contentVersion,rulesetVersion,revision:0,last:null,completed:[],lessons:{}};
}
export function attempt():Attempt {
 return {id:globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,step:0,entries:{},finished:false,events:[]};
}
function validAttempt(a:Attempt):boolean {
 return !!a && typeof a.id==='string' && Number.isInteger(a.step) && a.step>=0 &&
  !!a.entries && typeof a.entries==='object' && !Array.isArray(a.entries) && typeof a.finished==='boolean' &&
  Array.isArray(a.events) && a.events.every(event=>typeof event==='string') &&
  new Set(a.events).size===a.events.length &&
  Object.values(a.entries).every(e=>e && typeof e.seen==='boolean' && typeof e.help==='boolean' &&
    Array.isArray(e.responses) && e.responses.every(result=>result && typeof result.choice==='string' &&
      typeof result.correct==='boolean'));
}
function validRecord(p:ArchivedProgress):boolean {
 if(!p || typeof p!=='object' || !Number.isInteger(p.revision) || p.revision<0 ||
    typeof p.contentVersion!=='string' || typeof p.rulesetVersion!=='string' ||
    !Array.isArray(p.completed) || !p.lessons || typeof p.lessons!=='object' || Array.isArray(p.lessons)) return false;
 if(!p.completed.every(id=>ids.includes(id)) || (p.last!==null&&!ids.includes(p.last))) return false;
 return Object.entries(p.lessons).every(([id,result])=>ids.includes(id as LessonId) && validAttempt(result)) &&
  (!p.practice || validAttempt(p.practice));
}
export function validProgress(input:unknown):input is Progress {
 if(!input || typeof input!=='object') return false;
 const p=input as Progress;
 return p.schemaVersion===1 && validRecord(p) &&
  (p.history===undefined || Array.isArray(p.history) && p.history.every(validRecord));
}
export function migrateProgress(p:Progress):Progress|null {
 if(p.contentVersion===contentVersion && p.rulesetVersion===rulesetVersion) return null;
 const archive:ArchivedProgress={
  contentVersion:p.contentVersion,rulesetVersion:p.rulesetVersion,revision:p.revision,
  last:p.last,completed:p.completed,lessons:p.lessons,practice:p.practice,
 };
 return {...initial(),revision:p.revision,last:p.last,history:[...p.history??[],archive]};
}
export function entry(a:Attempt|undefined, step:Step):Entry {return a?.entries[step.id] ?? {responses:[],seen:false,help:false}}
export function updateAttempt(p:Progress,lesson:Lesson,reverse:boolean,fn:(a:Attempt,n:Progress)=>boolean):Progress|null {
 const n=structuredClone(p);
 const a=reverse ? (n.practice ??= {...attempt(),step:lesson.steps.findIndex(s=>s.id==='first-fairway-order')}) : (n.lessons[lesson.id] ??= attempt());
 if(!fn(a,n))return null;
 if(!reverse)n.last=lesson.id;
 return n;
}
export function setEntry(a:Attempt,step:Step): Entry {return a.entries[step.id] ??= {responses:[],seen:false,help:false}}
export function answer(a:Attempt,step:Step,choice:string,correct:string,sequence:number):boolean {
 const validChoice = step.id==='score' ? /^[1-9]\d?$/.test(choice) : step.options?.some(x=>x.id===choice);
 if(!validChoice)return false;
 const e=setEntry(a,step), key=`${a.id}/${step.id}/${sequence}`;
 if(a.events.includes(key) || sequence!==e.responses.length || e.responses.at(-1)?.correct)return false;
 const result={choice,correct:choice===correct};
 e.responses.push(result);a.events.push(key);
 if(e.responses.length===1)a.events.push(`${a.id}/${step.id}/first`);
 if(result.correct)a.events.push(`${a.id}/${step.id}/completed`);
 return true;
}
