import type { Ball, Lesson, Player, SceneSpec, Shot, Step, Vec } from './types.ts';
export type { Ball, Player, Shot } from './types.ts';
export type Position = Vec;
export type ScoredShot = Shot & { id: string };

export interface PlayerState {
  id: Player;
  ball: Position;
  strokes: number;
  holedOut: boolean;
}

export const teePosition: Position = [0, 0, 0];
export const cupPosition: Position = [0, 0, -50];
export const waitingPosition: Position = [-4.6, 0, 1.8];
export const firstHolePar = 3;

const myFirst: Position = [0, 0, -38];
const partnerFirst: Position = [0, 0, -26];
const mySecond: Position = [-0.6, 0, -49.2];
const partnerSecond: Position = [1.8, 0, -47.6];

export const firstHoleShots: readonly ScoredShot[] = [
  { id: 'my-tee', player: 'me', type: 'tee', from: teePosition, to: myFirst },
  { id: 'partner-tee', player: 'partner', type: 'tee', from: teePosition, to: partnerFirst },
  { id: 'partner-approach', player: 'partner', type: 'approach', from: partnerFirst, to: partnerSecond },
  { id: 'my-approach', player: 'me', type: 'approach', from: myFirst, to: mySecond },
  { id: 'partner-putt', player: 'partner', type: 'putt', from: partnerSecond, to: cupPosition },
  { id: 'my-putt', player: 'me', type: 'putt', from: mySecond, to: cupPosition },
];

export function remainingDistance(ball: Position, cup = cupPosition): number {
  return Math.hypot(ball[0] - cup[0], ball[2] - cup[2]);
}

export function nextPlayer(players: readonly PlayerState[]): Player | null {
  const active = players.filter(player => !player.holedOut);
  if (active.length === 0) return null;
  if (active.length === 1) return active[0].id;
  const [first, second] = [...active].sort((a, b) => remainingDistance(b.ball) - remainingDistance(a.ball));
  return Math.abs(remainingDistance(first.ball) - remainingDistance(second.ball)) < 1e-8 ? null : first.id;
}

export function playersAfter(shots: readonly ScoredShot[]): [PlayerState, PlayerState] {
  const unique = [...new Map(shots.map(shot => [shot.id, shot])).values()];
  function state(id: Player): PlayerState {
    const played = unique.filter(shot => shot.player === id);
    const last = played.at(-1);
    return { id, ball: last?.to ?? teePosition, strokes: played.length, holedOut: last?.type === 'putt' };
  }
  return [state('me'), state('partner')];
}

const reverseShots = [
  { ...firstHoleShots[0], to: partnerFirst },
  { ...firstHoleShots[1], to: myFirst },
];

const checkpoints: Record<string, number> = {
  'my-tee': 1,
  'wait-at-tee': 1,
  'partner-tee': 2,
  'first-fairway-order': 2,
  'reverse-fairway-order': 2,
  'partner-approach': 3,
  'my-approach': 4,
  'partner-putt': 5,
  'my-putt': 6,
  score: 6,
  review: 6,
};

export function holeSnapshot(stage: string, reverse = false) {
  const shots = (reverse ? reverseShots : firstHoleShots).slice(0, checkpoints[stage] ?? 0);
  const players = playersAfter(shots);
  const [me, partner] = players;
  const balls: Ball[] = players.filter(player => player.strokes > 0).map(player => ({
    player: player.id, position: player.ball, holed: player.holedOut,
  }));
  const shot = firstHoleShots.find(item => item.id === stage);
  const scene: SceneSpec = {
    kind: 'hole', variant: (stage === 'wait-at-tee' ? 'waiting' : stage === 'tee-address' ? 'address' : stage),
    shot, balls, showPin: true,
  };
  return {
    scenarioId: reverse ? 'par3-50m-reverse' : 'par3-50m',
    scenarioStepId: stage,
    waitingZoneId: 'WaitArea_Tee',
    shots,
    players,
    strokes: { me: me.strokes, partner: partner.strokes },
    scene,
  };
}

export function shotName(kind: Shot['type']): string {
  return kind === 'tee' ? '티샷' : kind === 'approach' ? '두 번째 샷' : '퍼팅';
}

const teeStill = 'PNG/Scene/first_tee.webp';
const courseStill = 'PNG/Course/plan.webp';
const greenStill = 'PNG/Course/green.webp';
const shotCopy: Record<string, [string, string, string]> = {
  'my-tee': ['내 티샷', '내가 먼저 칩니다. 클럽이 공에 닿는 순간을 살펴보세요.', '내 공이 깃대에서 12m 남은 곳에 멈췄습니다. 동반자는 아직 치지 않았습니다.'],
  'partner-tee': ['동반자 티샷', '티에서 기다렸다가 동반자의 티샷을 봅니다.', '동반자 공은 깃대에서 24m 남았습니다. 두 사람의 샷이 끝나 함께 이동합니다.'],
  'partner-approach': ['동반자의 두 번째 샷', '더 먼 공의 동반자가 두 번째 샷을 하는 모습을 보세요.', '동반자 공이 홀컵에서 3m 남은 곳에 멈췄습니다.'],
  'my-approach': ['내 두 번째 샷', '내 공을 그린 쪽으로 보냅니다.', '내 공이 홀컵에서 1m 남은 곳에 멈췄습니다.'],
  'partner-putt': ['동반자 퍼팅', '이번 장면에서는 내 공을 그대로 두고 동반자부터 마무리합니다. 꽂힌 깃대를 살펴보세요.', '동반자가 세 번째 샷으로 컵인했습니다.'],
  'my-putt': ['내 퍼팅', '내 공을 홀컵에 넣는 마지막 샷을 봅니다.', '내 공도 컵인했습니다. 내 공이 움직인 샷만 세어 보세요.'],
};

function shotStep(id: string): Step {
  const [title, prompt, success] = shotCopy[id];
  const shot = firstHoleShots.find(item => item.id === id)!;
  return {
    id, title, prompt, success, scene: holeSnapshot(id).scene,
    still: shot.type === 'tee' ? teeStill : greenStill,
    kind: 'motion', motion: true, duration: shot.type === 'tee' ? 3 : 2.8,
    views: ['front', 'side', 'top'], refs: shot.type === 'putt' ? ['R1 제19조·제19-1조'] : ['R1 제14조'],
  };
}

export function fairwayStep(reverse = false): Step {
  const id = reverse ? 'reverse-fairway-order' : 'first-fairway-order';
  const snapshot = holeSnapshot(id, reverse);
  const answer = nextPlayer(snapshot.players)!;
  const nearer = snapshot.players.find(player => player.id !== answer)!;
  const farther = snapshot.players.find(player => player.id === answer)!;
  const subject = (player: Player) => player === 'me' ? '내 공' : '동반자 공';
  const distance = (player: PlayerState) => remainingDistance(player.ball);
  const stillName = reverse ? 'fairway_reverse' : 'fairway_original';
  const afterAnswer = { scene: { ...snapshot.scene, lines: true }, still: `PNG/Course/${stillName}_answer.webp` };
  return {
    id, title: reverse ? '다른 배치로 풀기' : '다음 타자 선택',
    prompt: '두 공이 페어웨이에 멈췄습니다. 다음 샷은 누구 차례일까요?',
    kind: 'question', scene: snapshot.scene, still: `PNG/Course/${stillName}.webp`,
    responsesScenes: { me: afterAnswer, partner: afterAnswer },
    options: [
      { id: 'me', label: '나', feedback: '지금은 깃대에서 더 먼 공을 찾으세요.' },
      { id: 'partner', label: '동반자', feedback: '공의 주인보다 깃대까지 남은 거리를 확인해 보세요.' },
    ],
    correct: answer,
    success: `${subject(farther.id)}이 깃대에서 ${distance(farther)}m로, ${subject(nearer.id)}(${distance(nearer)}m)보다 멀어요.`,
    hint: `티에서 깃대 쪽으로 가면 ${subject(farther.id)}, ${subject(nearer.id)}, 깃대를 차례로 만납니다.`,
    refs: ['R1 제14조'], views: ['top', 'front', 'side'],
  };
}

export const holeLesson: Lesson = {
  id: 'L07', title: '동반자와 첫 홀', goal: '대기하고, 타순을 고르고, 내 타수를 기록합니다.',
  description: '평탄한 50m 파3 홀에서 동반자와 첫 라운드를 마칩니다.',
  references: ['R1'],
  steps: [
    {
      id: 'tee-address', title: '티에서 시작하기',
      prompt: '추첨을 마쳤습니다. 이번 첫 홀은 내가 먼저 칩니다. 티, 내 공, 목표 깃대를 살펴보세요.',
      kind: 'observe', scene: holeSnapshot('tee-address').scene, still: teeStill,
      refs: ['R1 제14조·제15-1조'], views: ['front', 'side', 'top'],
      success: '두 발이 티잉 구역에 있고 공은 티 위에 있습니다.',
    },
    shotStep('my-tee'),
    {
      id: 'wait-at-tee', title: '동반자 기다리기', prompt: '내 티샷이 끝났습니다. 지금 내 공 쪽으로 걸어갈까요?',
      kind: 'question', scene: holeSnapshot('wait-at-tee').scene, still: teeStill,
      options: [
        { id: 'wait', label: '여기서 기다리기' },
        { id: 'move', label: '내 공으로 이동', feedback: '동반자는 아직 티에 있습니다. 동반자가 샷을 마칠 때까지 여기서 기다려요.' },
      ],
      correct: 'wait', success: '동반자가 샷을 마치면 함께 앞으로 이동합니다.',
      hint: '동반자는 아직 티에 서 있습니다.', views: ['front','side','top'], refs: ['R1 제2조'],
    },
    shotStep('partner-tee'),
    fairwayStep(),
    shotStep('partner-approach'),
    shotStep('my-approach'),
    shotStep('partner-putt'),
    shotStep('my-putt'),
    {
      id: 'score', title: '내 타수 기록하기',
      prompt: '티샷부터 컵인까지, 내 공을 몇 번 쳤나요?',
      kind: 'question', scene: holeSnapshot('score').scene, still: greenStill,
      options: [
        { id: '2', label: '2타', feedback: '마지막 퍼팅이 빠졌습니다. 공이 홀컵에 들어간 샷도 세어요.' },
        { id: '3', label: '3타' },
        { id: '6', label: '6타', feedback: '두 사람의 타수를 합친 값입니다. ‘내 공’의 샷만 세어 보세요.' },
      ],
      correct: String(holeSnapshot('score').strokes.me),
      hint: '내 공은 티샷, 두 번째 샷, 퍼팅에서 한 번씩 움직였습니다.',
      success: '내 타수는 3타입니다. 이 연습에서는 벌타 없이 파3 홀을 마쳤습니다.',
      views: ['top','side'], refs: ['R1 제9조'],
    },
    {
      id: 'review', title: '첫 홀 돌아보기', prompt: '대기, 다음 타자, 기록을 다시 확인할 수 있습니다.',
      kind: 'observe', scene: holeSnapshot('review').scene, still: courseStill,
      views: ['top'], refs: ['R1 제2조·제9조·제14조'],
    },
  ],
};
