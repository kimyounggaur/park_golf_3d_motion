import { advance, DURATION, FPS, IMPACT_TIME, motions, phaseIndexAt, phaseRange, stillFor, type LoopMode, type Motion } from './motions.ts'
import { armImpact, soundImpact } from './impactAudio.ts'
import { icon } from './icons.ts'
import type { View } from './types.ts'
import type { Viewer } from './viewer.ts'

/**
 * 3D 동작 연습실: 한 동작을 단계별로 나눠 보고, 느리게·반복해서·원하는 시점에서 살펴보는 화면.
 * 레슨 흐름(문제 풀이)과 분리되어 있어 언제든 원하는 동작을 바로 연습할 수 있습니다.
 */

type Settings = { speed: number; loop: LoopMode; trail: boolean; view: View; spin: boolean }
const SETTINGS_KEY = 'first-hole-studio'
const SPEEDS = [0.1, 0.25, 0.5, 1]
export const studioViews: { id: View; label: string; key: string }[] = [
  { id: 'front', label: '정면', key: '1' },
  { id: 'line', label: '뒤에서', key: '2' },
  { id: 'target', label: '목표 쪽', key: '3' },
  { id: 'top', label: '위에서', key: '4' },
  { id: 'hands', label: '손 확대', key: '5' },
]
const viewLabel = (v: View) => studioViews.find(x => x.id === v)?.label ?? '정면'
const h = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]!))
const speedLabel = (s: number) => (s === 1 ? '1' : String(s)) + '배'

function loadSettings(): Settings {
  const base: Settings = { speed: 0.5, loop: 'off', trail: true, view: 'front', spin: false }
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')
    if (saved && typeof saved === 'object') {
      if (SPEEDS.includes(saved.speed)) base.speed = saved.speed
      if (['off', 'all', 'phase'].includes(saved.loop)) base.loop = saved.loop
      if (typeof saved.trail === 'boolean') base.trail = saved.trail
      if (studioViews.some(v => v.id === saved.view)) base.view = saved.view
    }
  } catch {}
  return base
}

export interface StudioOptions {
  /** 정지 이미지로 보기(설정) */
  cards: boolean
  /** 움직임 줄이기(설정) */
  reduce: boolean
  /** 다른 동작으로 이동 */
  open(id: string): void
  /** 연결된 레슨 열기 */
  lesson(id: string): void
}

export function studioMarkup(motion: Motion) {
  const phases = motion.phases
  return `<main id="main" class="studio-shell">
  <div class="studio-heading">
   <div><div class="lesson-kicker">${icon('cube')} 3D 동작 연습실</div><h1>${h(motion.title)}</h1><p>${h(motion.summary)}</p></div>
   <nav class="motion-tabs" aria-label="동작 선택">${motions.map(m => `<button type="button" data-studio="motion" data-value="${m.id}" ${m.id === motion.id ? 'aria-current="page"' : ''}>${h(m.short)}</button>`).join('')}</nav>
  </div>
  <div class="studio-layout">
   <section class="studio-stage-panel" aria-label="3D 시범">
    <div class="stage studio-stage">
     <div class="stage-live"></div><img class="stage-still" alt="" hidden>
     <div class="studio-phase-badge" aria-hidden="true"><span id="badge-count"></span><strong id="badge-label"></strong></div>
     <div class="studio-view-bar" role="group" aria-label="카메라 시점">${studioViews.map(v => `<button type="button" data-studio="view" data-value="${v.id}" title="${v.label} (${v.key})">${v.label}</button>`).join('')}</div>
     <div class="studio-overlay-tools">
      <button type="button" data-studio="trail" title="클럽 궤적 (T)">${icon('trail')}<span>궤적</span></button>
      <button type="button" data-studio="spin" title="자동 회전">${icon('reset')}<span>회전</span></button>
     </div>
     <p class="studio-stage-note" id="stage-note" hidden></p>
    </div>
    <div class="studio-transport">
     <div class="phase-track" role="group" aria-label="동작 단계로 이동">${phases.map((p, i) => {
      return `<button type="button" class="phase-seg" data-studio="phase" data-value="${i}" title="${h(p.label)}"><span class="phase-fill"></span><span class="phase-name">${h(p.label)}</span></button>`
     }).join('')}</div>
     <input id="studio-timeline" type="range" min="0" max="${DURATION}" step="${(1 / FPS).toFixed(6)}" value="0" aria-label="재생 위치">
     <div class="transport-row">
      <div class="transport-main">
       <button type="button" data-studio="prev-phase" aria-label="이전 단계 (←)" title="이전 단계 (←)">${icon('first')}</button>
       <button type="button" data-studio="frame" data-value="-1" aria-label="한 프레임 뒤로 (,)" title="한 프레임 뒤로 (,)">${icon('back')}</button>
       <button type="button" class="play-big" data-studio="play" aria-label="재생 (스페이스바)"></button>
       <button type="button" data-studio="frame" data-value="1" aria-label="한 프레임 앞으로 (.)" title="한 프레임 앞으로 (.)">${icon('right')}</button>
       <button type="button" data-studio="next-phase" aria-label="다음 단계 (→)" title="다음 단계 (→)">${icon('last')}</button>
      </div>
      <span class="transport-time" id="studio-time"></span>
     </div>
     <div class="transport-row transport-options">
      <div class="seg" role="group" aria-label="재생 속도">${SPEEDS.map(s => `<button type="button" data-studio="speed" data-value="${s}">${speedLabel(s)}</button>`).join('')}</div>
      <div class="seg" role="group" aria-label="반복">
       <button type="button" data-studio="loop" data-value="off">한 번</button>
       <button type="button" data-studio="loop" data-value="all">전체 반복</button>
       <button type="button" data-studio="loop" data-value="phase">이 단계 반복</button>
      </div>
     </div>
    </div>
   </section>
   <aside class="studio-coach" aria-label="단계별 설명">
    <div class="coach-card" id="coach-card" aria-live="polite"></div>
    <ol class="phase-list">${phases.map((p, i) => `<li><button type="button" data-studio="phase" data-value="${i}"><span class="phase-no">${i + 1}</span><span><strong>${h(p.label)}</strong><small>${h(p.cue)}</small></span></button></li>`).join('')}</ol>
    <div class="coach-links">
     <button type="button" class="secondary" data-studio="lesson" data-value="${motion.lesson}">${icon('book')} 관련 레슨에서 문제로 확인하기</button>
    </div>
    <p class="shortcut-help"><b>단축키</b> 스페이스 재생·정지 · ←/→ 단계 이동 · ,/. 한 프레임 · 1–5 시점 · L 반복 · T 궤적</p>
   </aside>
  </div>
 </main>`
}

export function mountStudio(root: HTMLElement, motion: Motion, options: StudioOptions) {
  const settings = loadSettings()
  let time = 0, playing = false, frameId = 0, lastNow = 0, phaseLock = 0
  let viewer: Viewer | undefined
  let failed = false, destroyed = false
  const useStills = () => options.cards || failed
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)
  const host = q<HTMLElement>('.stage-live')!
  const still = q<HTMLImageElement>('.stage-still')!
  const range = q<HTMLInputElement>('#studio-timeline')!

  const save = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, spin: false })) } catch {} }
  const phaseIndex = () => phaseIndexAt(motion, time)

  function renderCoach() {
    const i = phaseIndex()
    const p = motion.phases[i]
    const card = q<HTMLElement>('#coach-card')
    if (!card || card.dataset.phase === String(i)) return
    card.dataset.phase = String(i)
    card.innerHTML = `<div class="coach-step">단계 ${i + 1} / ${motion.phases.length}</div>
     <h2>${h(p.label)}</h2>
     <p class="coach-cue">${h(p.cue)}</p>
     <h3>${icon('check')} 이렇게 확인해요</h3>
     <ul class="coach-checks">${p.checks.map(c => `<li>${h(c)}</li>`).join('')}</ul>
     <div class="coach-mistake"><h3>${icon('help')} 자주 하는 실수</h3><p>${h(p.mistake)}</p></div>
     ${p.view !== settings.view ? `<button type="button" class="coach-view" data-studio="view" data-value="${p.view}">${icon('cube')} ${h(viewLabel(p.view))} 시점으로 보기</button>` : `<p class="coach-view-ok">${icon('cube')} 지금 이 단계를 보기 좋은 시점이에요.</p>`}`
  }

  function update() {
    const i = phaseIndex()
    const p = motion.phases[i]
    range.value = String(time)
    range.setAttribute('aria-valuetext', `${p.label}, ${time.toFixed(2)}초`)
    const t = q<HTMLElement>('#studio-time')
    if (t) t.textContent = `${time.toFixed(2)}초 / ${DURATION.toFixed(1)}초 · ${Math.round(time * FPS)}프레임`
    const count = q<HTMLElement>('#badge-count'), label = q<HTMLElement>('#badge-label')
    if (count) count.textContent = `${i + 1}/${motion.phases.length}`
    if (label) label.textContent = p.label
    root.querySelectorAll<HTMLElement>('.phase-seg').forEach((seg, n) => {
      const [start, end] = phaseRange(motion, n)
      const fill = Math.max(0, Math.min(1, (time - start) / (end - start)))
      seg.querySelector<HTMLElement>('.phase-fill')!.style.transform = `scaleX(${time >= end ? 1 : fill})`
      seg.toggleAttribute('data-current', n === i)
      seg.toggleAttribute('data-loop', settings.loop === 'phase' && n === phaseLock)
    })
    root.querySelectorAll<HTMLElement>('.phase-list button').forEach((b, n) => {
      if (n === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current')
    })
    renderCoach()
    if (useStills()) {
      const pic = './assets/PNG/' + stillFor(motion, time)
      if (still.getAttribute('src') !== pic) still.src = pic
    } else {
      viewer?.setHeadLabel(p.label)
      viewer?.frame(time)
    }
  }

  function renderControls() {
    const play = q<HTMLElement>('[data-studio="play"]')
    if (play) {
      play.innerHTML = icon(playing ? 'pause' : 'play') + `<span>${playing ? '일시정지' : time >= DURATION - 1e-3 ? '다시 보기' : '재생'}</span>`
      play.setAttribute('aria-label', (playing ? '일시정지' : '재생') + ' (스페이스바)')
    }
    root.querySelectorAll<HTMLElement>('[data-studio="speed"]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.value) === settings.speed)))
    root.querySelectorAll<HTMLElement>('[data-studio="loop"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === settings.loop)))
    root.querySelectorAll<HTMLElement>('.studio-view-bar [data-studio="view"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === settings.view)))
    q<HTMLElement>('[data-studio="trail"]')?.setAttribute('aria-pressed', String(settings.trail))
    q<HTMLElement>('[data-studio="spin"]')?.setAttribute('aria-pressed', String(settings.spin))
    const stills = useStills()
    root.querySelectorAll<HTMLButtonElement>('.studio-view-bar button, .studio-overlay-tools button').forEach(b => { b.disabled = stills })
    const note = q<HTMLElement>('#stage-note')
    if (note) {
      note.hidden = !stills
      note.textContent = failed ? '3D를 열지 못해 정지 이미지로 보여 드려요.' : '정지 이미지 모드예요. 설정에서 3D로 바꿀 수 있어요.'
    }
  }

  function seek(t: number) {
    time = Math.max(0, Math.min(DURATION, t))
    update()
  }

  function pause() {
    playing = false
    cancelAnimationFrame(frameId)
    frameId = 0
    lastNow = 0
    renderControls()
  }

  function tick(now: number) {
    if (!playing || destroyed) return
    if (lastNow) {
      const before = time
      const step = advance(time, Math.min(.08, (now - lastNow) / 1000) * settings.speed, settings.loop, phaseRange(motion, phaseLock))
      time = step.time
      if (!step.wrapped && before < IMPACT_TIME && time >= IMPACT_TIME) soundImpact()
      update()
      if (step.ended) { pause(); return }
    }
    lastNow = now
    frameId = requestAnimationFrame(tick)
  }

  function play() {
    if (playing) { pause(); return }
    if (useStills() || options.reduce) {
      // 움직임을 줄인 환경에서는 단계 단위로 넘깁니다.
      const next = motion.phases[phaseIndex() + 1]
      seek(next ? next.time : 0)
      renderControls()
      return
    }
    if (settings.loop !== 'phase' && time >= DURATION - 1e-3) time = 0
    armImpact()
    playing = true
    renderControls()
    frameId = requestAnimationFrame(tick)
  }

  function goPhase(i: number, keepPlaying = false) {
    const n = Math.max(0, Math.min(motion.phases.length - 1, i))
    phaseLock = n
    if (!keepPlaying) pause()
    seek(motion.phases[n].time)
    renderControls()
  }

  function setView(v: View) {
    settings.view = v
    save()
    viewer?.view(v)
    viewer?.frame(time)
    const card = q<HTMLElement>('#coach-card')
    if (card) delete card.dataset.phase
    renderCoach()
    renderControls()
  }

  async function startViewer() {
    if (useStills()) {
      still.hidden = false
      host.hidden = true
      update(); renderControls()
      return
    }
    host.hidden = false
    still.hidden = true
    try {
      const { Viewer } = await import('./viewer.ts')
      if (destroyed) return
      viewer = new Viewer(host, { onError: fail })
      await viewer.show({ kind: 'studio', variant: motion.clip, marks: motion.phases.map(p => p.time) })
      if (destroyed || failed) return
      viewer.view(settings.view)
      viewer.setTrail(settings.trail)
      update()
      host.classList.add('ready')
    } catch (error) {
      fail(error)
    }
  }

  function fail(_error?: unknown) {
    if (destroyed || failed) return
    failed = true
    pause()
    viewer?.dispose()
    viewer = undefined
    host.hidden = true
    still.hidden = false
    update(); renderControls()
  }

  const onClick = (event: MouseEvent) => {
    const b = (event.target as HTMLElement).closest<HTMLElement>('[data-studio]')
    if (!b || !root.contains(b)) return
    const v = b.dataset.value ?? ''
    switch (b.dataset.studio) {
      case 'motion': if (v !== motion.id) options.open(v); break
      case 'lesson': options.lesson(v); break
      case 'play': play(); break
      case 'phase': goPhase(Number(v), playing && settings.loop === 'phase'); break
      case 'prev-phase': {
        const i = phaseIndex()
        // 단계 중간이면 그 단계의 처음으로, 처음이면 이전 단계로 갑니다.
        goPhase(time - motion.phases[i].time > .05 ? i : i - 1)
        break
      }
      case 'next-phase': goPhase(phaseIndex() + 1); break
      case 'frame': pause(); seek(Math.round(time * FPS + Number(v)) / FPS); phaseLock = phaseIndex(); renderControls(); break
      case 'speed': settings.speed = Number(v); save(); renderControls(); break
      case 'loop':
        settings.loop = v as LoopMode
        phaseLock = phaseIndex()
        save(); update(); renderControls()
        break
      case 'view': setView(v as View); break
      case 'trail': settings.trail = !settings.trail; save(); viewer?.setTrail(settings.trail); renderControls(); break
      case 'spin': settings.spin = !settings.spin; viewer?.setAutoRotate(settings.spin); renderControls(); break
    }
  }

  const onInput = (event: Event) => {
    if (event.target !== range) return
    pause()
    seek(Number(range.value))
    phaseLock = phaseIndex()
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement
    if (target.closest('input:not([type="range"]), select, textarea, dialog')) return
    const key = event.key
    const handled = () => event.preventDefault()
    if (key === ' ' || key === 'k' || key === 'K') {
      if (target.tagName === 'BUTTON' && key === ' ') return
      handled(); play()
    } else if (key === 'ArrowRight' && target !== range) { handled(); goPhase(phaseIndex() + 1) }
    else if (key === 'ArrowLeft' && target !== range) {
      handled()
      const i = phaseIndex()
      goPhase(time - motion.phases[i].time > .05 ? i : i - 1)
    } else if (key === ',' || key === '.') { handled(); pause(); seek(Math.round(time * FPS + (key === '.' ? 1 : -1)) / FPS); phaseLock = phaseIndex() }
    else if (key === 'l' || key === 'L') {
      handled()
      const order: LoopMode[] = ['off', 'all', 'phase']
      settings.loop = order[(order.indexOf(settings.loop) + 1) % order.length]
      phaseLock = phaseIndex(); save(); update(); renderControls()
    } else if (key === 't' || key === 'T') { handled(); settings.trail = !settings.trail; save(); viewer?.setTrail(settings.trail); renderControls() }
    else {
      const view = studioViews.find(v => v.key === key)
      if (view && !useStills()) { handled(); setView(view.id) }
    }
  }
  const onVisibility = () => { if (document.hidden) pause() }

  root.addEventListener('click', onClick)
  root.addEventListener('input', onInput)
  document.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onVisibility)
  update()
  renderControls()
  void startViewer()

  return {
    dispose() {
      destroyed = true
      cancelAnimationFrame(frameId)
      root.removeEventListener('click', onClick)
      root.removeEventListener('input', onInput)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onVisibility)
      viewer?.dispose()
      viewer = undefined
    },
  }
}
