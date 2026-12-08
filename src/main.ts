import './app.css';
import { introLessons, references } from './lessons.ts';
import { holeLesson, holeSnapshot, fairwayStep, firstHoleShots, shotName } from './hole.ts';
import { openProgress, type ProgressStore } from './store.ts';
import { answer, attempt, entry, initial, migrateProgress, setEntry, updateAttempt, validProgress, type Attempt, type Progress } from './progress.ts';
import type { Lesson, LessonId, SceneSpec, Step, View } from './types.ts';
import { armImpact, soundImpact } from './impactAudio.ts';
import { icon } from './icons.ts';
import type { Viewer } from './viewer.ts';
import { motionById, motions, type Motion } from './motions.ts';
import { mountStudio, studioMarkup } from './studio.ts';

const lessons:Lesson[]=[...introLessons,holeLesson];
const app=document.querySelector<HTMLElement>('#app')!;
const asset=(path:string)=> `./assets/${path.replace(/^\/?assets\//,'')}`;
function stillUrl(path:string) {
 let name=path.replace(/^\/?assets\//,'').replace(/^\//,'');
 if(!name.startsWith('PNG/'))name='PNG/'+name;
 return asset(name.replace(/\.png$/i,'.webp'));
}
const h=(v:unknown)=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]!));
const lessonNumber=(l:Lesson)=>l.id.slice(1);
const lessonById=(id:unknown)=>lessons.find(l=>l.id===id);
const $=(sel:string)=>document.querySelector<HTMLElement>(sel);
const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
type Route={lesson?:Lesson;teacher:boolean;practice:boolean;scene?:number;studio?:Motion};
let studio:{dispose():void}|undefined;
let route:Route={teacher:false,practice:false};
let store:ProgressStore<Progress>;
let localAttempt=attempt();
let teacherReveal=false, learnHash='';
let activeView:View='reset', variant='', stageKey='';
let playing=false,time=0,speed=1,frameId=0,lastTime=0;
let viewer:Viewer|undefined, viewerPromise:Promise<typeof import('./viewer.ts')>|undefined;
let sceneToken=0, previewScene='', assetFailed=false, saving=false, notice='', hiddenOptions=false;
let preferences={cards:motionPreference.matches,reduce:motionPreference.matches};
try {const stored=JSON.parse(localStorage.getItem('first-hole-settings')??'null');if(stored)preferences={...preferences,...stored};} catch {}
const motionPoints=['테이크백','백스윙','탑','다운스윙','임팩트','팔로스루','피니시'].map((label,i)=>({label,time:[.4,.933,1.433,1.833,2,2.333,2.867][i]}));

function parse():Route {
 const [path,Q]=location.hash.slice(1).split('?');
 const q=new URLSearchParams(Q);const [,id]=path.split('/');
 // 앱을 열면 첫 화면에서 바로 3D 동작 연습실이 시작됩니다. 기존 홈은 #home 입니다.
 if(path===''||path==='studio'||path.startsWith('studio/'))return {teacher:false,practice:false,studio:motionById(id)??motions[0]};
 const teacher=path==='teacher'||path.startsWith('teacher/');
 const lesson=lessonById(id)??(teacher?holeLesson:undefined);
 return {lesson,teacher,practice:!teacher&&lesson?.id==='L07'&&q.get('practice')==='1',scene:teacher?Math.max(0,Number(q.get('step'))||0):undefined};
}
function nav(path:string) {
 const hash=path?'#'+path:'';
 if(location.hash===hash){void mountRoute(false);return;}
 if(!hash){history.pushState(null,'',location.pathname+location.search);void mountRoute();return;}
 location.hash=hash;
}
function lessonRoute(id:LessonId,teacher=route.teacher) {return (teacher?'teacher/':'lesson/')+id}
function attemptNow(){return route.teacher?localAttempt:route.practice?store.current.practice:route.lesson?store.current.lessons[route.lesson.id]:undefined}
function indexNow(){
 if (!route.lesson)return 0;
 const index=attemptNow()?.step ?? (route.practice ? route.lesson.steps.findIndex(s=>s.id==='first-fairway-order') : 0);
 return Math.max(0,Math.min(index,route.lesson.steps.length-1));
}
function stepNow():Step|undefined {return route.practice?fairwayStep(true):route.lesson?.steps[indexNow()];}
function entryNow(step:Step){return entry(attemptNow(),step)}
function totalTime(step:Step){return step.duration??3;}
function motion(step:Step){return step.kind==='motion'||!!step.motion;}
function questionsDone(step:Step){return entryNow(step).responses.at(-1)?.correct===true}
function feedbackFor(step:Step){return route.teacher&&teacherReveal&&step.kind==='question' ? {choice:step.correct!,correct:true} : entryNow(step).responses.at(-1)}
function showFeedback(step:Step){return !!feedbackFor(step)&&!hiddenOptions}
function sceneFor(step:Step) {
 const latest=showFeedback(step)?feedbackFor(step):undefined;
 const outcome=latest?step.responsesScenes?.[latest.choice]:undefined;
 const scene:SceneSpec={...outcome?.scene??step.scene};
 if(route.lesson?.id==='L07' && step.id.includes('fairway-order'))scene.lines=!!latest;
 if(variant && !outcome)scene.variant=variant;
 return {scene,still:outcome?.still??step.variants?.find(v=>v.id===variant)?.still??step.still};
}

function header() {
 return `<header class="site-header"><div class="header-inner"><a class="brand" href="#home" data-action="home" aria-label="첫 홀 파크골프 홈"><span class="brand-mark">${icon('flag')}</span><span class="brand-text">첫 홀 파크골프</span></a><nav class="header-actions" aria-label="주 메뉴">
 <button type="button" class="${route.studio?'active':''}" data-action="studio" ${route.studio?'aria-current="page"':''}>${icon('cube')}<span><span class="nav-studio-prefix">동작 </span>연습실</span></button>
 <button type="button" data-action="list">${icon('list')}<span>레슨 목록</span></button>
 <button type="button" class="${route.teacher?'active':''}" data-action="teacher">${icon('screen')}<span>${route.teacher?'수업 보기 종료':'수업 보기'}</span></button>
 <button type="button" data-action="settings" aria-label="설정">${icon('settings')}<span class="nav-settings-label">설정</span></button>
 </nav></div></header>`;
}
function renderHome(focusList=false) {
 const state=store.current;const count=state.completed.length;const last=lessonById(state.last);
 app.innerHTML=header()+`<main id="main" class="home-shell">
 <section class="hero"><div class="hero-copy"><div class="eyebrow"><span class="hero-kicker-mark"></span> 3D 파크골프 기초 레슨</div>
 <h1>첫 홀 <em>파크골프</em></h1><p class="hero-description">클럽을 잡는 순간부터 첫 홀의 마지막 퍼팅까지. 3D 시범을 돌려 보고 직접 판단하며, 한 단계씩 배워보세요.</p>
 <div class="hero-actions"><button class="primary" data-action="${last?'resume':'start'}">${icon('play')} ${last?'이어서 배우기':'처음부터 배우기'}</button><button class="secondary" data-action="${last?'start':'list'}">${last?'처음부터 배우기':'레슨 목록'}</button></div>
 <div class="hero-meta"><span>${icon('cube')} 자유 시점 3D</span><span>${icon('flag')} 50m 파3 연습 홀</span></div>
 </div><div class="hero-art"><img src="${asset('web/hero.webp')}" alt="티잉 구역부터 깃대까지 이어지는 50m 파3 연습 코스" fetchpriority="high" width="1216" height="810"></div></section>
 <section class="studio-promo" aria-labelledby="studio-title"><div class="section-lead"><div><div class="eyebrow">3D 동작 연습실</div><h2 id="studio-title">동작을 단계별로 천천히</h2><p>스윙·어프로치·퍼팅을 단계마다 멈춰 보고, 느리게 반복하며 원하는 시점에서 살펴보세요.</p></div></div>
 <div class="studio-cards">${motions.map(m=>`<button class="studio-card" data-action="studio" data-value="${m.id}"><span class="studio-card-icon">${icon('cube')}</span><strong>${h(m.title)}</strong><small>${h(m.summary)}</small><span class="studio-card-meta">${m.phases.length}단계 · 0.1배속까지</span></button>`).join('')}</div></section>
 <section class="curriculum" id="curriculum" tabindex="-1"><div class="section-lead"><div><div class="eyebrow">학습 순서</div><h2>기초부터 첫 홀까지</h2><p>배우고 싶은 레슨부터 바로 열 수 있어요.</p></div><div class="progress-chip" aria-label="레슨 ${count}개 완료">${icon('check')} ${count} / 7 완료</div></div>
 <div class="lesson-list">${lessons.map(l=>{const d=state.completed.includes(l.id),doing=!!state.lessons[l.id];return `<button class="lesson-row" data-action="open" data-value="${l.id}"><span class="lesson-index">${lessonNumber(l)}</span><span class="lesson-label"><strong>${h(l.title)}</strong><small>${h(l.goal)}</small></span><span class="lesson-state ${d?'complete':doing?'in-progress':''}">${d?'완료':doing?'진행 중':'시작 전'}</span><span class="lesson-arrow" aria-hidden="true">${icon('right')}</span></button>`}).join('')}</div></section>
 <footer class="home-footer"><span>첫 홀 파크골프</span><button data-action="sources">${icon('book')} 근거 자료</button></footer>
 </main>`;
 if(focusList)requestAnimationFrame(()=>{const c=$('#curriculum');c?.focus({preventScroll:true});c?.scrollIntoView({behavior:preferences.reduce?'instant':'smooth'});});
}
function renderLesson() {
 const lesson=route.lesson!;
 app.innerHTML=header()+`<main id="main" class="lesson-shell">
 <div class="lesson-heading">
 <div class="breadcrumbs"><button data-action="${route.practice?'back-review':'list'}">${icon('back')} ${route.practice?'첫 홀 결과':'레슨 목록'}</button>
 ${route.teacher?`<label>시연 레슨<select aria-label="시연 레슨" data-field="teacher-lesson">${lessons.map(l=>`<option value="${l.id}" ${l===lesson?'selected':''}>${h(l.title)}</option>`).join('')}</select></label>`:''}</div>
 <div class="lesson-kicker">${route.teacher?'수업 보기':route.practice?'첫 홀 복습':`레슨 ${lessonNumber(lesson)} / 07`}</div>
 <h1>${h(route.practice?'다른 배치로 풀기':lesson.title)}</h1><p>${h(lesson.description)}</p><progress aria-label="현재 레슨 단계" value="1" max="${lesson.steps.length}"></progress>
 </div>
 <p id="save-status" class="save-status" role="status" hidden></p>
 <div class="lesson-layout">
 <section class="scene-panel" aria-label="시범">
 <div class="stage"><div class="stage-live"></div><img class="stage-still" alt=""><div id="plan-overlay"></div><span class="stage-tag">${icon('cube')} <span id="stage-label">정지 이미지</span></span></div>
 <div class="scene-tools" id="scene-tools"></div>
 </section>
 <section class="task-panel" id="task-panel" aria-label="학습 활동"></section>
 </div>
 <section class="lesson-steps" id="lesson-steps" aria-label="레슨 단계"></section>
 <footer class="source-links" id="lesson-sources"></footer>
 </main>`;
 updateStep(true);
}

function compareFace(step:Step){
 if(step.id!=='square-face')return '';
 const correct=step.correct, opts=step.options??[];
 const scene=(o:string)=>`<svg viewBox="0 0 180 94" aria-hidden="true"><path d="M90 11v72" stroke="#789168" stroke-dasharray="4 3"/><path d="M90 14l18 5-18 6" fill="#bb624b"/><circle cx="90" cy="48" r="7" fill="#eaca62" stroke="#846f2d"/><g transform="rotate(${o===correct?0:27},90,67)"><rect x="73" y="58" width="34" height="15" rx="5" fill="#af774d"/><path d="M74 59h32" stroke="#173f33" stroke-width="5"/></g></svg>`;
 return `<div class="face-comparison">${opts.map(o=>`<div>${scene(o.id)}<strong>${h(o.label)}</strong></div>`).join('')}</div>`;
}
function sceneDisplay(step:Step,force=false) {
 const host=$('.stage-live');const img=document.querySelector<HTMLImageElement>('.stage-still');const overlay=$('#plan-overlay');
 if(!host||!img||!overlay)return;
 const {scene,still}=sceneFor(step);
 const fail=preferences.cards||assetFailed;
 host.hidden=fail;img.hidden=!fail&&host.classList.contains('ready');overlay.innerHTML='';
 const stillPath=step.id==='square-face'&&fail?'':stillUrl(still);
 img.alt=stillPath?`${step.title} 시범 이미지`:'';
 if(stillPath&&img.getAttribute('src')!==stillPath)img.src=stillPath;
 if(!stillPath) {img.hidden=true;if(step.id==='square-face')overlay.innerHTML=compareFace(step);}
 const stageLabel=$('#stage-label');
 if(stageLabel)stageLabel.textContent=fail?'정지 이미지':host.classList.contains('ready')?'3D 시범':'3D 준비 중';
 if(fail){sceneToken++;previewScene='';dispose();host.classList.remove('ready');img.hidden=!stillPath;return;}
 const sceneId=JSON.stringify(scene);
 if(!force&&sceneId===previewScene)return;
 previewScene=sceneId;
 if(!viewer)host.classList.remove('ready');
 const claim=++sceneToken;
 void (async()=>{
  try{
   const {Viewer}=await (viewerPromise??=import('./viewer.ts'));
   if(claim!==sceneToken || !host.isConnected)return;
   if(!viewer) viewer=new Viewer(host,{
     onReady:()=>{},
     onError:()=>{if(!host.isConnected)return;assetFailed=true;sceneDisplay(stepNow()!,true);renderTools();renderTask();},
     onSelect:(id:string)=>void choose(id)
   });
   await viewer.show(scene);
   if(claim!==sceneToken || assetFailed || !host.isConnected)return;
   viewer.view(activeView);viewer.frame(time);
   host.classList.add('ready');img.hidden=true;if(stageLabel)stageLabel.textContent='3D 시범';
  }catch{if(claim===sceneToken){assetFailed=true;sceneDisplay(step,true);renderTools();renderTask();}}
 })();
}
const names:Record<View,string>={front:'앞에서',side:'옆에서',top:'위에서',hands:'손 확대',palm:'손바닥',back:'뒤에서',line:'뒤에서',target:'목표 쪽',reset:'처음 시점'};
/** 레슨의 동작 장면에서 연습실로 이어지는 동작 */
function studioFor(step:Step){const k=step.scene.kind;return k==='swing'?'swing':k==='approach'?'approach':k==='putt'&&step.scene.variant!=='compare'?(sceneFor(step).scene.variant==='long'?'putt-long':'putt-short'):'';}
function renderTools(){
 const tools=$('#scene-tools');const step=stepNow();if(!tools||!step)return;
 const cards=preferences.cards||assetFailed;const canMove=motion(step);
 const available:View[]=[...(step.views??['front','side','top']),'reset'];
 tools.innerHTML=`<div class="view-tools"><div class="view-pills" aria-label="시점">${available.map(v=>`<button data-action="view" data-value="${v}" aria-pressed="${activeView===v}">${names[v]}</button>`).join('')}</div>
 <button class="display-toggle" data-action="display" ${assetFailed?'title="3D 다시 불러오기"':''}>${icon(cards?'cube':'image')}${cards?'3D로 보기':'이미지로 보기'}</button></div>
 ${step.variants?.length?`<div class="variants view-pills" aria-label="시범 선택">${step.variants.map(v=>`<button data-action="variant" data-value="${v.id}" aria-pressed="${v.id===variant||(!variant&&v.id===step.scene.variant)}">${h(v.label)}</button>`).join('')}</div>`:''}
 ${canMove?`<div class="motion-panel"><div class="motion-controls"><button class="play-control" data-action="play">${icon(playing?'pause':'play')} <span>${playing?'일시정지':time>0&&time<totalTime(step)?'이어서 재생':'시범 보기'}</span></button>
 <label>속도 <select data-field="speed" aria-label="재생 속도"><option value="1" ${speed===1?'selected':''}>1배</option><option value="0.5" ${speed===.5?'selected':''}>0.5배</option><option value="0.25" ${speed===.25?'selected':''}>0.25배</option></select></label><span id="time-text"></span></div>
 <input id="timeline" type="range" min="0" max="${totalTime(step)}" step="0.03333333" value="${time}" aria-label="시범 재생 위치"><div class="frame-controls"><button data-action="frame" data-value="-1">${icon('back')} 이전</button><span id="frame-info"></span><button data-action="frame" data-value="1">다음 ${icon('right')}</button></div></div>`:''}
 ${canMove&&studioFor(step)?`<button class="studio-link" data-action="studio" data-value="${studioFor(step)}">${icon('cube')} 연습실에서 단계별 설명과 함께 보기</button>`:''}
 ${assetFailed?'<p class="scene-note" role="status">3D를 열지 못했습니다. 이미지와 설명으로 계속할 수 있어요.</p>':''}`;
 updateTimeline();
}
function framePoints(step:Step){return step.points??(step.scene.kind==='swing'?motionPoints:[{label:'준비',time:0},{label:'임팩트',time:2},{label:'마무리',time:totalTime(step)}]);}
function currentPoint(step:Step) {
 const points=framePoints(step);
 const i=points.reduce((best,p,idx)=>Math.abs(p.time-time)<Math.abs(points[best].time-time)?idx:best,0);
 return {p:points[i],i,points};
}
function updateTimeline() {
 const step=stepNow();if(!step||!motion(step))return;
 const label=currentPoint(step).p.label;
 const range=document.querySelector<HTMLInputElement>('#timeline');
 if(range){range.value=String(time);range.setAttribute('aria-valuetext',`${label}, ${time.toFixed(2)}초`);}
 const tt=$('#time-text');if(tt)tt.textContent=`${time.toFixed(2)} / ${totalTime(step).toFixed(2)}초`;
 const fi=$('#frame-info');if(fi)fi.textContent=label;
 if(preferences.cards||assetFailed){
  const img=document.querySelector<HTMLImageElement>('.stage-still');
  if(img&&['swing','approach','putt'].includes(step.scene.kind)) {
   const scene=sceneFor(step).scene;
   const kind=scene.kind==='swing'?'swing_basic':scene.kind==='approach'?'approach_short':scene.variant==='long'?'putt_long':'putt_short';
   const frames=kind==='swing_basic'?[0,12,28,43,55,60,70,86]:[43,60,86];
   const at=time*30;
   const frame=frames.reduce((nearest,n)=>Math.abs(n-at)<Math.abs(nearest-at)?n:nearest);
   const pic=stillUrl(`Motion/coach_${kind}_${String(frame).padStart(2,'0')}.png`);
   if(img.getAttribute('src')!==pic)img.src=pic;
  }
  if(img&&step.scene.kind==='hole'&&step.scene.shot){
   const type=step.scene.shot.type;
   const f=time>=totalTime(step)-.01?(type==='tee'?'Course/plan.webp':'Course/green.webp'):`Motion/coach_${type==='tee'?'swing_basic':type==='approach'?'approach_short':'putt_short'}_${time<.1&&type==='tee'?'00':time<2?'43':time<2.3?'60':'86'}.png`;
   const pic=stillUrl(f);if(img.getAttribute('src')!==pic)img.src=pic;
  }
 }
 viewer?.frame(time);
}
function pause(render=false){
 playing=false;cancelAnimationFrame(frameId);frameId=0;lastTime=0;if(render)renderTools();
}
function seek(t:number) {
 const step=stepNow();if(!step)return;
 time=Math.min(totalTime(step),Math.max(0,t));updateTimeline();
 if(time>=totalTime(step)-.01 && !entryNow(step).seen)void markSeen(step);
}
function tick(now:number) {
 if(!playing)return;
 if(lastTime){
  const before=time;
  seek(time+Math.min(.08,(now-lastTime)/1000)*speed);
  if(before<2&&time>=2)soundImpact();
 }
 lastTime=now;
 if(time>=totalTime(stepNow()!)-.001){pause(true);return;}
 frameId=requestAnimationFrame(tick);
}
async function write(fn:(p:Progress)=>Progress|null) {
 if(saving)return false;
 saving=true;
 try{
  const result=await store.update(store.current.revision,fn);
  if(result.status==='conflict'){
   notice='다른 탭에서 새로 기록했어요. 최신 학습 위치를 불러왔습니다.';
   if(route.lesson&&!route.teacher)updateStep(true);
   return false;
  }
  return true;
 } finally {saving=false;saveStatus();}
}
function saveStatus(){
 const el=$('#save-status');if(!el)return;
 el.textContent=notice|| (store.temporary&&!route.teacher?'이 환경에서는 이번 이용 중에만 기록을 유지합니다.':'');el.hidden=!el.textContent;
}
async function mutate(fn:(a:Attempt,p:Progress)=>boolean){
 const l=route.lesson;
 if(!l)return false;
 if(route.teacher)return fn(localAttempt,store.current);
 return write(p=>updateAttempt(p,l,route.practice,fn));
}
async function markSeen(step:Step){
 const was=entryNow(step).seen;if(was)return;
 const ok=await mutate(a=>{if(setEntry(a,step).seen)return false;setEntry(a,step).seen=true;return true;});
 if(ok && stepNow()?.id===step.id)renderTask(false);
}
function actionButton(label:string,action:string,value='',klass='primary') {return `<button class="${klass}" data-action="${action}"${value?` data-value="${h(value)}"`:''}>${h(label)}</button>`;}
function summary(lesson:Lesson) {
 if(route.practice)return `<div class="task-heading"><span>복습 완료</span><h2>새 배치에서도 찾았어요</h2></div><p class="prompt">이번에는 내 공이 더 멀어서 내가 먼저 칩니다.</p><div class="task-actions">${actionButton('첫 홀 결과 보기','back-review')}</div>`;
 if(lesson.id!=='L07'){
  const next=lessons[lessons.indexOf(lesson)+1];
  return `<div class="task-heading"><span>레슨 완료</span><h2>${h(lesson.title)} 완료</h2></div><p class="prompt">${h(lesson.goal)}</p><div class="task-actions">${next?actionButton('다음 레슨','open',next.id):''}${actionButton('레슨 목록','list','','secondary')}${actionButton('다시 시작','restart','','quiet')}</div>`;
 }
 const a=attemptNow();
 const strokes=holeSnapshot('score').strokes;
 const review=['wait-at-tee','first-fairway-order','score'];
 const labels=['대기 판단','다음 타자','타수 기록'];
 return `<div class="task-heading"><span>첫 홀 결과</span><h2>내 기록 <strong>${strokes.me}타</strong></h2></div>
 <div class="score-summary"><span>파3 연습 홀</span><span>동반자 ${strokes.partner}타</span></div>
 <ol class="shot-list">${firstHoleShots.filter(p=>p.player==='me').map((s,i)=>`<li><b>${i+1}</b> ${shotName(s.type)}</li>`).join('')}</ol>
 <div class="review-results">${review.map((id,i)=>{const row=a?.entries[id]?.responses??[];return `<button data-action="review-at" data-value="${id}"><span>${labels[i]}</span><small>${row[0]?.correct?'첫 시도 정답':row.length?'다시 풀어 해결':'확인하기'}</small></button>`}).join('')}</div>
 <div class="task-actions">${actionButton('다른 배치로 풀기','practice')}${actionButton('처음부터 다시 풀기','restart','','secondary')}</div>`;
}
let reviewing=false;
function renderTask(focus=false) {
 const area=$('#task-panel');const step=stepNow();const lesson=route.lesson;
 if(!area||!step||!lesson)return;
 const a=attemptNow();
 if(a?.finished&&!route.teacher&&!reviewing){area.innerHTML=summary(lesson);if(focus)focusTask();return;}
 const e=entryNow(step),response=feedbackFor(step);const feedback=showFeedback(step);
 const kind=step.kind==='question'?'확인 문제':step.kind==='motion'?'동작 관찰':'관찰 과제';
 const teacherAnswer=route.teacher&&step.kind==='question';
 const showSolutions=feedback&&(teacherAnswer||response?.correct);
 const note=response?.correct?step.success:step.options?.find(o=>o.id===response?.choice)?.feedback??step.hint;
 const cards=preferences.cards||assetFailed;
 const sideNote=step.id.includes('fairway-order') || (cards&&['wait-for-space','clear-to-prepare'].includes(step.id)) ? step.hint:'';
 area.innerHTML=`<div class="task-heading"><span>${route.teacher?'시연 단계':kind} · ${indexNow()+1} / ${lesson.steps.length}</span><h2 tabindex="-1">${h(step.title)}</h2></div>
 <p class="prompt">${h(step.prompt)}</p>
 ${sideNote?`<p class="position-description">${h(sideNote)}</p>`:''}
 ${step.id==='square-face'?compareFace(step):''}
 ${step.id==='score'&&!route.teacher&&!feedback?`<form class="score-form" id="score-form"><label for="score-input">내 타수</label><div><input id="score-input" inputmode="numeric" type="number" min="1" max="99" step="1" required><button class="primary" type="submit">기록 확인</button></div></form>`:step.id==='score'&&feedback?`<p class="position-description">입력한 타수 ${h(response?.choice)}타</p>`:step.kind==='question'?`<div class="choices" role="group" aria-label="선택지">${(step.options??[]).map((o,i)=>{
   const match=response?.choice===o.id;
   return `<button class="choice ${feedback&&match?(response?.correct?'correct':'incorrect'):''}" data-action="answer" data-value="${h(o.id)}" ${feedback||teacherAnswer?'disabled':''}><span class="choice-order">${String.fromCharCode(65+i)}</span><span>${h(o.label)}</span>${showSolutions&&match?icon('check'):''}</button>`;
 }).join('')}</div>`:''}
 ${feedback?`<div class="feedback ${response?.correct?'good':'try'}" role="status">${icon(response?.correct?'check':'help')}<div><strong>${response?.correct?'맞았어요':'다시 살펴보세요'}</strong><p>${h(note??'장면을 한 번 더 살펴보고 다시 답해 보세요.')}</p></div></div>`:e.help&&!sideNote&& !route.teacher ?`<p class="feedback" role="status">${h(step.hint)}</p>`:step.kind!=='question'&&e.seen&&step.success?`<p class="feedback good" role="status">${h(step.success)}</p>`:''}
 ${step.id==='score'&&feedback?`<ul class="shot-list">${firstHoleShots.filter(s=>response?.choice==='6'||s.player==='me').map(s=>`<li><span>${s.player==='me'?'내 공':'동반자 공'}</span> ${shotName(s.type)}</li>`).join('')}</ul>`:''}
 <div class="task-actions">
 ${reviewing?actionButton('결과로 돌아가기','review-end'):teacherAnswer&&!feedback?actionButton('정답 공개','reveal'):step.kind==='question'&&!feedback?'':feedback&&!response?.correct?actionButton('다시 선택하기','retry'):step.kind==='motion'&&!e.seen?actionButton(preferences.cards||assetFailed?'장면 확인':'시범 보기',preferences.cards||assetFailed?'seen':'play'):actionButton(route.practice?'복습 마치기':indexNow()===lesson.steps.length-1?'레슨 마치기':step.kind==='observe'?'확인하고 다음으로':'다음 단계','next')}
 ${route.teacher?actionButton('단계 선택','scene-select','','secondary'):step.hint&&!feedback&&!sideNote?actionButton('힌트','hint','','quiet'):''}
 </div>`;
 if(focus)focusTask();
}
function focusTask(){const node=$('#task-panel h2');if(node){node.setAttribute('tabindex','-1');node.focus({preventScroll:true});}}
function updateStep(force=false,focus=false) {
 const s=stepNow();if(!s||!route.lesson)return;
 const newKey=`${route.teacher}/${route.practice}/${route.lesson.id}/${s.id}`;
 if(newKey!==stageKey||force){
  stageKey=newKey;pause();time=0;variant='';activeView='reset';teacherReveal=false;hiddenOptions=false;previewScene='';assetFailed=false;
 }
 const prog=document.querySelector<HTMLProgressElement>('.lesson-heading progress');
 if(prog)prog.value=attemptNow()?.finished?route.lesson.steps.length:indexNow()+1;
 sceneDisplay(s,force);
 renderTools();renderTask(focus);saveStatus();
 const stages=$('#lesson-steps');
 if(stages)stages.innerHTML=route.practice?'':`<h2>레슨 단계</h2><div class="step-strip">${route.lesson.steps.map((t,i)=>`<button data-action="jump" data-value="${i}" ${i===indexNow()?'aria-current="step"':''} ${i>indexNow()&&!route.teacher&& !attemptNow()?.finished?'disabled':''}><span>${i+1}</span>${h(t.title)}</button>`).join('')}</div>`;
 const sources=$('#lesson-sources');
 if(sources)sources.innerHTML=`<button data-action="sources">${icon('book')} 근거 자료</button><span>${h(s.refs?.join(' · ')??'')}</span>`;
}
function dispose(){if(viewer){viewer.dispose();viewer=undefined;}}
async function mountRoute(scroll=true,showList=false) {
 pause(); sceneToken++;dispose();studio?.dispose();studio=undefined; previewScene='';stageKey='';notice='';reviewing=false;route=parse();
 if(route.studio){
  const m=route.studio;
  app.innerHTML=header()+studioMarkup(m);
  studio=mountStudio(app.querySelector<HTMLElement>('.studio-shell')!,m,{cards:preferences.cards,reduce:preferences.reduce,open:id=>nav('studio/'+id),lesson:id=>nav(lessonRoute(id as LessonId,false))});
  if(scroll)window.scrollTo(0,0);
  return;
 }
 if(route.teacher)localAttempt={...attempt(),step:Math.min(route.scene??0,(route.lesson?.steps.length??1)-1)};
 if(!route.teacher&& route.lesson){
  await mutate((a,p)=>route.practice?!p.practice||!a.finished:(p.last!==route.lesson!.id||!p.lessons[route.lesson!.id]));
 }
 if(route.lesson)renderLesson();else renderHome(showList);
 if(scroll&&!showList)window.scrollTo(0,0);
}
async function choose(id:string) {
 const s=stepNow();if(!s||s.kind!=='question'||route.teacher||showFeedback(s)||reviewing)return;
 const seq=entryNow(s).responses.length;
 if(await mutate(a=>answer(a,s,id,s.correct!,seq))){
  if(s.id==='find-impact'){pause();const i=s.options?.findIndex(o=>o.id===id)??-1;const p=framePoints(s)[i];if(p)seek(p.time);}
  hiddenOptions=false;if(stepNow()?.id!==s.id)return;sceneDisplay(s);renderTools();renderTask(true);
 }
}
function setMode(v:boolean){if(route.studio){preferences.cards=v;try{localStorage.setItem('first-hole-settings',JSON.stringify(preferences));}catch{}void mountRoute(false);return;}preferences.cards=v;assetFailed=false;previewScene='';sceneToken++;pause();try{localStorage.setItem('first-hole-settings',JSON.stringify(preferences));}catch{}const s=stepNow();if(s){sceneDisplay(s,true);renderTools();renderTask();}}
function handlePlay(){
 const s=stepNow();if(!s)return;
 if(playing){pause(true);return;}
 if(preferences.reduce||preferences.cards||assetFailed){
  const p=framePoints(s).find(p=>p.time>time+.01);
  seek(p?.time??totalTime(s));renderTools();return;
 }
 if(time>=totalTime(s)-.001)time=0;
 armImpact();
 playing=true;renderTools();frameId=requestAnimationFrame(tick);
}
async function next() {
 const l=route.lesson,s=stepNow();if(!l||!s||reviewing)return;
 if(!route.teacher && (s.kind==='question'&&!questionsDone(s)||s.kind==='motion'&&!entryNow(s).seen))return;
 let refresh=false;
 if(await mutate((a,p)=>{
   const e=setEntry(a,s);e.seen=true;
   const key=`${a.id}/${s.id}/scene-completed`;
   if(!a.events.includes(key))a.events.push(key);
   if(route.practice || a.step>=l.steps.length-1) {a.finished=true;if(!route.teacher&&!route.practice&&!p.completed.includes(l.id))p.completed.push(l.id);refresh=true;}
   else a.step++;
   return true;
 })){updateStep(!refresh,true);}
}
function displayDialog(type:string){
 const d=document.createElement('dialog');d.className='drawer';
 const l=route.lesson;
 const map={settings:'설정',sources:'근거 자료',scene:'단계 선택'};
 d.innerHTML=`<form method="dialog" class="drawer-header"><h2>${map[type as keyof typeof map]}</h2><button aria-label="닫기">${icon('close')}</button></form><div class="drawer-content">
 ${type==='settings'?`<label><input type="checkbox" data-field="cards" ${preferences.cards?'checked':''}> 정지 이미지로 시작하기</label><label><input type="checkbox" data-field="reduce" ${preferences.reduce?'checked':''}> 움직임 줄이기</label><button data-action="sources">${icon('book')} 근거 자료</button>`:type==='scene'?l?.steps.map((s,i)=>actionButton(`${i+1}. ${s.title}`,'jump',String(i),'secondary')).join(''):`<ul>${references.map(r=>`<li><a href="${h(r.url)}" target="_blank" rel="noopener">${h(r.title)}</a><small>${h(r.edition)} · ${h(r.scope??'')}</small></li>`).join('')}</ul>`}
 </div>`;
 document.body.append(d);d.addEventListener('close',()=>d.remove());d.showModal();
}
let reviewIndex=-1;
function backList(){if(route.lesson||route.studio){history.pushState(null,'',location.pathname+location.search+'#home');void mountRoute(false,true);}else renderHome(true)}
document.addEventListener('click',async evt=>{
 const target=evt.target as HTMLElement;
 if(target.closest('.skip-link')){
  evt.preventDefault();const main=$('#main');main?.setAttribute('tabindex','-1');main?.focus({preventScroll:true});main?.scrollIntoView();return;
 }
 const b=target.closest<HTMLElement>('[data-action]');if(!b)return;
 const a=b.dataset.action!,v=b.dataset.value??'',s=stepNow();
 if(b.tagName==='A')evt.preventDefault();
 if(a!=='settings'&&a!=='sources'&&a!=='scene-select')b.closest<HTMLDialogElement>('dialog')?.close();
 switch(a){
  case 'home':nav('home');break;
  case 'list':backList();break;
  case 'studio':nav('studio/'+(v||motions[0].id));break;
  case 'start':nav('lesson/L01');break;
  case 'resume':if(store.current.last)nav('lesson/'+store.current.last);break;
  case 'open':nav(lessonRoute(v as LessonId));break;
  case 'teacher':if(!route.teacher)learnHash=location.hash.slice(1);nav(route.teacher?learnHash:`teacher/${route.lesson?.id??'L07'}?step=${indexNow()}`);break;
  case 'settings':displayDialog('settings');break;
  case 'sources':b.closest<HTMLDialogElement>('dialog')?.close();displayDialog('sources');break;
  case 'scene-select':displayDialog('scene');break;
  case 'display':setMode(assetFailed?false:!preferences.cards);break;
  case 'view':
   activeView=v as View;
   if(s&& (preferences.cards||assetFailed)){
    const p=s.still;
    const stillVariants:Partial<Record<View,string>>={};
    if(p.includes('Course/')&&!s.id.includes('fairway-order')){stillVariants.top='Course/plan.webp';stillVariants.front='Course/hero.webp';}
    if(s.scene.kind==='grip'&&p.includes('Grips/')){const base=sceneFor(s).still.replace(/_reverse/,'');stillVariants.palm=base.replace(/\.(png|webp)$/,'_reverse.$1');stillVariants.back=stillVariants.palm;}
    if(s.scene.kind==='address')stillVariants.hands='Characters/Coach/address_grip.webp';
    const img=document.querySelector<HTMLImageElement>('.stage-still');
    if(img)img.src=stillUrl(stillVariants[activeView]??sceneFor(s).still);
   }
   viewer?.view(activeView);renderTools();break;
  case 'variant':if(s){variant=v;time=0;pause();sceneDisplay(s);renderTools();}break;
  case 'play':handlePlay();break;
  case 'seen':if(s){seek(totalTime(s));await markSeen(s);}break;
  case 'frame':if(s){pause();const {i,points}=currentPoint(s);const n=Math.min(points.length-1,Math.max(0,i+Number(v)));seek(points[n].time);renderTools();if(n===points.length-1)await markSeen(s);}break;
  case 'answer':await choose(v);break;
  case 'retry':if(s){hiddenOptions=true;sceneDisplay(s);renderTask(true);}break;
  case 'hint':if(s && await mutate(a=>{setEntry(a,s).help=true;return true;}))renderTask();break;
  case 'reveal':if(s&&route.teacher){teacherReveal=true;hiddenOptions=false;sceneDisplay(s);renderTask(true);}break;
  case 'next':await next();break;
  case 'jump':
   if(route.teacher||attemptNow()?.finished||Number(v)<=indexNow()){
    if(await mutate(x=>{x.step=Number(v);return true;})){if(attemptNow()?.finished&&!route.teacher){reviewing=true;reviewIndex=Number(v);}updateStep(true,true);}
   }break;
  case 'review-at':
   reviewIndex=route.lesson!.steps.findIndex(t=>t.id===v);reviewing=true;
   if(await mutate(x=>{x.step=reviewIndex;return true;}))updateStep(true,true);
   break;
  case 'review-end':
   reviewing=false;if(await mutate(x=>{x.step=route.lesson!.steps.length-1;return true;}))updateStep(true,true);break;
  case 'restart':if(await mutate(x=>{Object.assign(x,attempt());return true;})){reviewing=false;updateStep(true,true);}break;
  case 'practice':
   await write(p=>({...p,practice:{...attempt(),step:holeLesson.steps.findIndex(s=>s.id==='first-fairway-order')}}));nav('lesson/L07?practice=1');break;
  case 'back-review':nav('lesson/L07');break;
 }
});
document.addEventListener('submit',evt=>{
 const form=evt.target as HTMLFormElement;
 if(form.id==='score-form'){
  evt.preventDefault();
  const input=form.querySelector<HTMLInputElement>('input');
  if(input?.checkValidity())void choose(String(input.valueAsNumber));
 }
});
document.addEventListener('input',evt=>{const e=evt.target as HTMLInputElement;if(e.id==='timeline'){pause();seek(Number(e.value));}});
document.addEventListener('change',evt=>{
 const e=evt.target as HTMLInputElement;
 if(e.dataset.field==='speed')speed=Number(e.value);
 if(e.dataset.field==='teacher-lesson')nav('teacher/'+e.value);
 if(e.dataset.field==='cards')setMode(e.checked);
 if(e.dataset.field==='reduce'){preferences.reduce=e.checked;if(e.checked)setMode(true);else setMode(preferences.cards);}
});
window.addEventListener('hashchange',()=>{if(location.hash!=='#main')void mountRoute()});
window.addEventListener('orientationchange',()=>{pause(true);viewer?.resize();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause(true);});
motionPreference.addEventListener('change',e=>{if(e.matches){preferences.reduce=true;setMode(true);}});
function validContent(){
 if(lessons.length!==7 || new Set(lessons.map(l=>l.id)).size!==7)throw new Error('레슨 목록을 확인해 주세요.');
 const referenceIds=new Set(references.map(r=>r.id));
 for(const l of lessons){
  if(!l.steps.length||new Set(l.steps.map(s=>s.id)).size!==l.steps.length)throw new Error(l.title+'의 단계를 확인해 주세요.');
  if(!l.references.every(r=>referenceIds.has(r)))throw new Error(l.title+'의 출처를 확인해 주세요.');
  for(const s of l.steps)if(s.kind==='question'&&(!s.correct||!s.options?.some(o=>o.id===s.correct)))throw new Error(s.title+'의 답안을 확인해 주세요.');
 }
}
void (async()=>{try{validContent();store=await openProgress(initial,validProgress);await store.update(store.current.revision,migrateProgress);await mountRoute(false);}catch(err){
 app.innerHTML=`<main class="lesson-shell"><h1>첫 홀 파크골프</h1><p>수업 자료를 불러오지 못했습니다.</p><p>${h(err instanceof Error?err.message:'잠시 후 다시 열어 주세요.')}</p><button id="retry-app">다시 불러오기</button></main>`;
 $('#retry-app')?.addEventListener('click',()=>location.reload());
}})();
