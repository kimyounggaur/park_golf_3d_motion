import type { View } from './types.ts'

/** 3D 동작 연습실에서 다루는 시범 클립. 모든 클립은 30fps, 3초(90프레임)이며 임팩트는 F60입니다. */
export type MotionId = 'swing' | 'approach' | 'putt-short' | 'putt-long'
export type ClipName = 'swing_basic' | 'approach_short' | 'putt_short' | 'putt_long'

export interface Phase {
  id: string
  /** 단계 이름 (예: 백스윙) */
  label: string
  /** 이 단계가 시작되는 시각(초). 단계는 다음 단계의 시작 직전까지 이어집니다. */
  time: number
  /** 한 줄 핵심 */
  cue: string
  /** 화면에서 확인할 곳 */
  checks: string[]
  /** 처음 배우는 사람이 자주 하는 실수 */
  mistake: string
  /** 이 단계를 보기 좋은 시점 */
  view: View
}

export interface Motion {
  id: MotionId
  clip: ClipName
  title: string
  short: string
  summary: string
  /** 연결된 기초 레슨 */
  lesson: 'L05' | 'L06'
  /** 3D를 쓸 수 없을 때 보여 줄 정지 프레임 번호 */
  stills: number[]
  phases: Phase[]
}

export const FPS = 30
export const DURATION = 3
export const IMPACT_TIME = 60 / FPS

const f = (frame: number) => frame / FPS

const swingPhases: Phase[] = [
  {
    id: 'address', label: '어드레스', time: 0, view: 'front',
    cue: '공은 양발 가운데에 두고, 타구면은 목표를 똑바로 향하게 섭니다.',
    checks: ['양발은 어깨너비, 무릎은 살짝 굽혀요.', '체중은 양발에 고르게 실어요.', '양팔과 어깨가 삼각형을 이뤄요.'],
    mistake: '공에 너무 가까이 서서 팔이 몸에 붙어 버리는 자세',
  },
  {
    id: 'takeaway', label: '테이크백', time: f(12), view: 'line',
    cue: '손목보다 어깨로, 클럽 헤드를 낮고 길게 뒤로 뺍니다.',
    checks: ['클럽 헤드가 목표선을 따라 뒤로 움직여요.', '어드레스의 삼각형이 그대로예요.'],
    mistake: '손목만 꺾어 클럽을 번쩍 들어 올리기',
  },
  {
    id: 'backswing', label: '백스윙', time: f(28), view: 'front',
    cue: '어깨를 돌려 클럽을 허리에서 어깨 높이까지 올립니다.',
    checks: ['오른쪽 허벅지가 버텨 줘요.', '머리는 공 위에 그대로 있어요.'],
    mistake: '몸이 오른쪽으로 밀려나는 스웨이',
  },
  {
    id: 'top', label: '탑', time: f(43), view: 'line',
    cue: '잠깐 멈추듯 여유를 둡니다. 파크골프는 크게 들 필요가 없어요.',
    checks: ['왼팔은 편안하게 펴져 있어요.', '클럽이 방향을 바꾸는 지점이에요.'],
    mistake: '힘이 들어가 클럽을 머리 뒤까지 넘기는 오버스윙',
  },
  {
    id: 'downswing', label: '다운스윙', time: f(55), view: 'front',
    cue: '하체가 먼저 목표 쪽으로 움직이고 팔은 따라 내려옵니다.',
    checks: ['체중이 왼발로 옮겨 가기 시작해요.', '손이 클럽 헤드보다 먼저 내려와요.'],
    mistake: '팔 힘으로만 내려치기',
  },
  {
    id: 'impact', label: '임팩트', time: IMPACT_TIME, view: 'hands',
    cue: '어드레스 자세로 돌아오며 타구면이 공에 닿는 순간입니다.',
    checks: ['타구면이 목표를 정면으로 향해요.', '머리는 공 뒤에 남아 있어요.', '공을 끝까지 봐요.'],
    mistake: '공을 띄우려고 클럽을 퍼 올리기',
  },
  {
    id: 'follow-through', label: '팔로스루', time: f(70), view: 'target',
    cue: '클럽이 목표 방향으로 쭉 뻗어 나가게 둡니다.',
    checks: ['양팔이 목표 쪽으로 펴져요.', '오른발 뒤꿈치가 자연스럽게 들려요.'],
    mistake: '공을 맞힌 순간 스윙을 멈춰 버리기',
  },
  {
    id: 'finish', label: '피니시', time: f(86), view: 'target',
    cue: '체중을 왼발에 싣고 균형 있게 멈춥니다.',
    checks: ['배꼽이 목표를 향해요.', '3초 정도 자세를 유지할 수 있어요.'],
    mistake: '몸이 뒤로 젖혀지며 균형을 잃기',
  },
]

const approachPhases: Phase[] = [
  {
    id: 'address', label: '어드레스', time: 0, view: 'front',
    cue: '보낼 구역을 먼저 정하고, 스탠스는 기본 스윙보다 조금 좁게 섭니다.',
    checks: ['공은 양발 가운데예요.', '손은 공보다 약간 목표 쪽에 있어요.'],
    mistake: '목표 구역을 정하지 않고 바로 치기',
  },
  {
    id: 'takeaway', label: '테이크백', time: f(12), view: 'line',
    cue: '어깨와 팔을 한 덩어리로 낮게 뒤로 뺍니다.',
    checks: ['손목을 거의 쓰지 않아요.', '클럽 헤드가 목표선을 따라가요.'],
    mistake: '손목으로 클럽을 툭 들어 올리기',
  },
  {
    id: 'backswing', label: '백스윙', time: f(28), view: 'front',
    cue: '거리만큼만 올립니다. 짧은 거리는 작은 스윙이면 충분해요.',
    checks: ['손은 허리 높이 안쪽에서 움직여요.', '머리는 그대로예요.'],
    mistake: '크게 들어 올린 뒤 내려오며 힘을 빼기',
  },
  {
    id: 'top', label: '탑', time: f(43), view: 'line',
    cue: '백스윙 크기가 곧 거리입니다. 여기서 방향을 바꿉니다.',
    checks: ['기본 스윙보다 탑이 낮아요.'],
    mistake: '탑에서 멈칫하며 리듬이 끊기기',
  },
  {
    id: 'downswing', label: '다운스윙', time: f(55), view: 'front',
    cue: '백스윙과 같은 리듬으로 부드럽게 내려옵니다.',
    checks: ['속도를 갑자기 올리지 않아요.'],
    mistake: '공 앞에서 갑자기 세게 치기',
  },
  {
    id: 'impact', label: '임팩트', time: IMPACT_TIME, view: 'hands',
    cue: '손이 공보다 앞서며 공을 낮게 굴려 보냅니다.',
    checks: ['타구면이 목표 구역을 향해요.', '머리는 공 뒤에 있어요.'],
    mistake: '공을 띄우려고 손목을 쓰기',
  },
  {
    id: 'follow-through', label: '팔로스루', time: f(70), view: 'target',
    cue: '백스윙과 비슷한 크기로 목표 쪽으로 보내 줍니다.',
    checks: ['팔로스루 크기가 백스윙과 비슷해요.'],
    mistake: '임팩트에서 클럽을 멈추기',
  },
  {
    id: 'finish', label: '피니시', time: f(86), view: 'target',
    cue: '자세를 유지한 채 공이 멈출 때까지 지켜봅니다.',
    checks: ['상체가 목표 쪽을 향해요.'],
    mistake: '공이 구르는 동안 고개를 먼저 들기',
  },
]

function puttPhases(long: boolean): Phase[] {
  return [
    {
      id: 'address', label: '어드레스', time: 0, view: 'front',
      cue: '눈은 공 바로 위, 퍼팅 선과 타구면을 직각으로 맞춥니다.',
      checks: ['양발과 어깨가 퍼팅 선과 나란해요.', '팔꿈치는 가볍게 굽혀요.'],
      mistake: '공을 보지 않고 홀컵만 보며 서기',
    },
    {
      id: 'backstroke', label: '백스트로크', time: f(12), view: 'line',
      cue: '어깨를 시계추처럼 흔들어 퍼터를 곧게 뒤로 뺍니다.',
      checks: ['손목 각도가 그대로예요.', '퍼터 헤드가 퍼팅 선 위로 움직여요.'],
      mistake: '손목으로 퍼터를 끌어당기기',
    },
    {
      id: 'stroke-size', label: '스트로크 크기', time: f(28), view: 'top',
      cue: long ? '먼 거리는 시계추를 더 크게 흔듭니다. 힘이 아니라 크기로 거리를 맞춰요.'
        : '가까운 거리는 작게 흔듭니다. 힘이 아니라 크기로 거리를 맞춰요.',
      checks: ['머리와 하체는 움직이지 않아요.'],
      mistake: '거리를 힘으로 맞추려 하기',
    },
    {
      id: 'transition', label: '전환', time: f(43), view: 'line',
      cue: '백스트로크 끝에서 같은 리듬으로 방향을 바꿉니다.',
      checks: ['멈칫하지 않고 부드럽게 바뀌어요.'],
      mistake: '전환에서 손으로 퍼터를 끌기',
    },
    {
      id: 'forward', label: '포워드 스트로크', time: f(55), view: 'front',
      cue: '백스트로크와 같은 속도로 공을 향해 흔듭니다.',
      checks: ['어깨가 시계추처럼 움직여요.'],
      mistake: '공 앞에서 속도를 줄이거나 갑자기 올리기',
    },
    {
      id: 'impact', label: '임팩트', time: IMPACT_TIME, view: 'hands',
      cue: '타구면이 퍼팅 선과 직각인 채 공을 밀어 줍니다.',
      checks: ['타구면이 홀컵 쪽을 향해요.', '머리는 그대로예요.'],
      mistake: '맞히는 순간 고개를 들어 홀컵을 보기',
    },
    {
      id: 'follow-through', label: '팔로스루', time: f(70), view: 'target',
      cue: '백스트로크와 같은 크기만큼 목표 쪽으로 보내 줍니다.',
      checks: ['퍼터가 퍼팅 선을 따라 나가요.'],
      mistake: '공을 툭 치고 퍼터를 멈추기',
    },
    {
      id: 'finish', label: '마무리', time: f(86), view: 'top',
      cue: '공이 굴러가는 소리를 듣고 난 뒤 고개를 듭니다.',
      checks: ['자세를 잠시 유지해요.'],
      mistake: '공이 굴러가기 전에 몸을 일으키기',
    },
  ]
}

export const motions: readonly Motion[] = [
  {
    id: 'swing', clip: 'swing_basic', lesson: 'L05',
    title: '기본 스윙', short: '스윙',
    summary: '티샷에 쓰는 기본 스윙입니다. 어드레스부터 피니시까지 여덟 단계로 나눠 봅니다.',
    stills: [0, 12, 28, 43, 55, 60, 70, 86],
    phases: swingPhases,
  },
  {
    id: 'approach', clip: 'approach_short', lesson: 'L06',
    title: '짧은 어프로치', short: '어프로치',
    summary: '그린 가까이에서 공을 낮게 굴려 보내는 작은 스윙입니다.',
    stills: [43, 60, 86],
    phases: approachPhases,
  },
  {
    id: 'putt-short', clip: 'putt_short', lesson: 'L06',
    title: '짧은 퍼팅', short: '짧은 퍼팅',
    summary: '어깨를 시계추처럼 작게 흔들어 가까운 홀컵으로 굴립니다.',
    stills: [43, 60, 86],
    phases: puttPhases(false),
  },
  {
    id: 'putt-long', clip: 'putt_long', lesson: 'L06',
    title: '긴 퍼팅', short: '긴 퍼팅',
    summary: '같은 리듬에서 스트로크 크기만 키워 먼 거리를 맞춥니다.',
    stills: [43, 60, 86],
    phases: puttPhases(true),
  },
]

export const motionById = (id: unknown): Motion | undefined => motions.find(m => m.id === id)

/** 주어진 시각이 속한 단계의 번호. */
export function phaseIndexAt(motion: Motion, time: number): number {
  let index = 0
  motion.phases.forEach((phase, i) => { if (time + 1e-4 >= phase.time) index = i })
  return index
}

/** 단계의 [시작, 끝) 구간. 마지막 단계는 클립 끝까지입니다. */
export function phaseRange(motion: Motion, index: number): [number, number] {
  const i = Math.max(0, Math.min(index, motion.phases.length - 1))
  return [motion.phases[i].time, motion.phases[i + 1]?.time ?? DURATION]
}

export type LoopMode = 'off' | 'all' | 'phase'

/**
 * 재생 중 다음 시각을 계산합니다. 반복 구간의 끝을 넘으면 시작으로 되돌아가고,
 * 반복하지 않을 때 클립 끝에 닿으면 멈춥니다.
 */
export function advance(time: number, delta: number, loop: LoopMode, range: [number, number]):
  { time: number; ended: boolean; wrapped: boolean } {
  const next = time + delta
  if (loop === 'phase') {
    const [start, end] = range
    if (time < start - 1e-4 || time > end + 1e-4) return { time: start, ended: false, wrapped: true }
    if (next >= end) return { time: start, ended: false, wrapped: true }
    return { time: next, ended: false, wrapped: false }
  }
  if (next >= DURATION) {
    if (loop === 'all') return { time: 0, ended: false, wrapped: true }
    return { time: DURATION, ended: true, wrapped: false }
  }
  return { time: next, ended: false, wrapped: false }
}

/** 정지 이미지 모드에서 가장 가까운 프레임 그림. */
export function stillFor(motion: Motion, time: number): string {
  const at = time * FPS
  const frame = motion.stills.reduce((best, n) => Math.abs(n - at) < Math.abs(best - at) ? n : best)
  return `Motion/coach_${motion.clip}_${String(frame).padStart(2, '0')}.webp`
}
