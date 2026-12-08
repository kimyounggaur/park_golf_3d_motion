export type LessonId = 'L01'|'L02'|'L03'|'L04'|'L05'|'L06'|'L07';
export type Vec = [number, number, number];
export type Player = 'me'|'partner';
export type Shot = { player: Player; from: Vec; to: Vec; type: 'tee'|'approach'|'putt' };
export type Ball = {player: Player; position: Vec; holed?: boolean};
export type View = 'front'|'side'|'top'|'hands'|'palm'|'back'|'line'|'target'|'reset';
export type SceneKind = 'course'|'safety'|'equipment'|'club'|'tee'|'grip'|'address'|'swing'|'approach'|'putt'|'hole'|'studio';
export type SceneSpec = {kind: SceneKind; variant?: string; shot?: Shot; balls?: Ball[]; lines?: boolean; showPin?: boolean; marks?: number[]};
export type Option = {id: string; label: string; feedback?: string};
export type Step = {
 id: string; title: string; prompt: string; scene: SceneSpec; still: string;
 kind: 'observe'|'question'|'motion'; options?: Option[]; correct?: string;
 success?: string; hint?: string; refs?: string[]; views?: View[];
 motion?: boolean; duration?: number; points?: {label:string;time:number}[];
 variants?: {id:string;label:string;still?:string}[];
 responsesScenes?: Record<string,{scene:SceneSpec;still?:string}>;
};
export type Lesson = {id:LessonId;title:string;goal:string;description:string;steps:Step[];references:string[]};
