let context: AudioContext | undefined
let click: AudioBuffer | undefined

export function armImpact() {
  try {
    const AudioConstructor = window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioConstructor) return
    context ??= new AudioConstructor()
    if (context.state === 'suspended') void context.resume().catch(() => {})
    if (click) return

    const seconds = .063
    const samples = Math.ceil(context.sampleRate * seconds)
    click = context.createBuffer(1, samples, context.sampleRate)
    const channel = click.getChannelData(0)
    let state = 7239
    let filtered = 0
    for (let i = 0; i < samples; i++) {
      const t = i / context.sampleRate
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      filtered += .19 * ((state / 0xffffffff * 2 - 1) - filtered)
      const transient = filtered * .22 * Math.exp(-128 * t)
      const resonance = Math.sin(2 * Math.PI * 465 * t) * .14 * Math.exp(-82 * t)
      channel[i] = (transient + resonance) * Math.min(1, i / 20) * Math.min(1, (samples - 1 - i) / 30)
    }
  } catch {
    click = undefined
  }
}

export function soundImpact() {
  if (!click || !context || context.state !== 'running') return
  const node = context.createBufferSource()
  node.buffer = click
  node.connect(context.destination)
  node.onended = () => node.disconnect()
  node.start()
}
