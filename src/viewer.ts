import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { Ball, SceneSpec, Vec, View } from './types'
import { createSkyEnvironment, detectTier, enhanceAsset, makeMat, makeTurf, SUN_DIRECTION, type Tier } from './look'

type Hooks = { onError?: (error: unknown) => void; onReady?: () => void; onSelect?: (id: string) => void }
type Guide = { id: string; text: string; point: THREE.Vector3; color?: string; clickable?: boolean }
type Layout = { point: THREE.Vector3; width: number; height: number; angle: THREE.Vector3; defaultView?: View }

const COURSE = 'Course/pg_course_50m_par3.glb'
const TEE_SCENE = 'Scene/pg_first_tee.glb'
const CLUB = 'Equipment/pg_club.glb'
const TEE = 'Equipment/pg_tee.glb'
const RED_BALL = 'Equipment/pg_ball_partner.glb'
const GOLD_BALL = 'Equipment/pg_ball_self.glb'
const ADDRESS = 'Characters/PG_Coach_Address.glb'
const DEMO = 'Motion/pg_coach_demo.glb'
const SWING_STUDY = 'Motion/pg_swing_study.glb'
const CUP: Vec = [0, 0, -50]
const BALL_Y = .03
const TEE_BALL_Y = .05374
const MOSS = '#6e9072'
const DARK = '#234a48'
const COPPER = '#b34233'
const GOLD = '#d99a44'
const pathRoot = new URL('./assets/GLB/', document.baseURI)
const vector = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2])
const trackAt = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const lerp = THREE.MathUtils.lerp
const ballPath = (p: Ball['player']) => p === 'partner' ? RED_BALL : GOLD_BALL
const ballName = (p: Ball['player']) => p === 'partner' ? '동반자 공' : '내 공'
const ballColor = (p: Ball['player']) => p === 'partner' ? COPPER : GOLD
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true

function disposeTree(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse(o => {
    if (!isMesh(o)) return
    geometries.add(o.geometry)
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      materials.add(m)
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value)
    }
  })
  geometries.forEach(g => g.dispose())
  materials.forEach(m => m.dispose())
  textures.forEach(t => t.dispose())
}

function figureLayout(p = trackAt(-.25, .77, 0), width = 1.75, height = 1.88): Layout {
  return { point: p, width, height, angle: trackAt(1.7, .66, .92) }
}

export class Viewer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly observer: ResizeObserver
  private readonly controls: OrbitControls
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .002, 1600)
  private readonly loader = new GLTFLoader()
  private readonly assets = new Map<string, Promise<GLTF>>()
  private readonly layer = document.createElement('div')
  private readonly guideGroups = new Map<string, HTMLElement>()
  private readonly guides: Guide[] = []
  private stage = new THREE.Group()
  private generated: { dispose(): void }[] = []
  private layout = figureLayout()
  private active: SceneSpec | undefined
  private activeView: View = 'reset'
  private userOrbit = false
  private ticket = 0
  private destroyed = false
  private time = 0
  private raf = 0
  private mixer: THREE.AnimationMixer | undefined
  private action: THREE.AnimationAction | undefined
  private stepFrame: ((seconds: number) => void) | undefined
  private trail: THREE.Group | undefined
  private headLabel: Guide | undefined
  private spinning = 0
  private follow: THREE.Object3D | undefined
  private readonly tier: Tier = detectTier()
  private readonly sun = new THREE.DirectionalLight('#fff1d6', 2.9)
  private readonly environment: THREE.Texture

  constructor(private readonly container: HTMLElement, private readonly hooks: Hooks = {}) {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: this.tier === 'high' ? 'high-performance' : 'default' })
    this.renderer.setClearColor('#cce3d4', 0)
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.tier === 'high' ? 2 : 1.75))
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = .98
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = true
    const canvas = this.renderer.domElement
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none'
    canvas.addEventListener('webglcontextlost', this.contextLost)
    container.append(canvas, this.layer)
    this.layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
    this.layer.setAttribute('aria-hidden', 'true')
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = false
    this.controls.enablePan = false
    this.controls.minDistance = .004
    this.controls.minZoom = .68
    this.controls.maxZoom = 4
    this.controls.maxPolarAngle = Math.PI * .91
    this.controls.minPolarAngle = .015
    this.controls.addEventListener('change', this.requestRender)
    this.controls.addEventListener('start', () => { this.userOrbit = true })
    // Image-based sky light for reflections and soft ambient, a warm shadow-casting sun,
    // a cool fill from the opposite side, and a back rim light that separates the figure.
    this.environment = createSkyEnvironment(this.renderer)
    this.scene.environment = this.environment
    this.scene.environmentIntensity = .75
    this.scene.add(new THREE.HemisphereLight('#fff7e6', '#5d7254', .7))
    const size = this.tier === 'high' ? 2048 : 1024
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(size, size)
    this.sun.shadow.radius = 3
    this.sun.shadow.bias = -.0004
    this.sun.shadow.normalBias = .012
    this.scene.add(this.sun, this.sun.target)
    const fill = new THREE.DirectionalLight('#cfe6ff', .55)
    fill.position.set(-5, 4, -4)
    const rim = new THREE.DirectionalLight('#fff4e0', 1.1)
    rim.position.set(-6, 5, 2)
    this.scene.add(fill, rim, this.stage)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    this.view('reset')
    this.resize()
  }

  private contextLost = (event: Event) => {
    event.preventDefault()
    this.hooks.onError?.(new Error('WebGL context lost'))
  }

  private load(path: string): Promise<GLTF> {
    let pending = this.assets.get(path)
    if (!pending) {
      pending = this.loader.loadAsync(new URL(path, pathRoot).href).then(asset => {
        enhanceAsset(asset.scene, this.tier)
        return asset
      }).catch(error => {
        this.assets.delete(path)
        throw new Error('모델을 열 수 없습니다. ' + path, { cause: error })
      })
      this.assets.set(path, pending)
    }
    return pending
  }

  private model(path: string, loaded: Map<string, GLTF>) {
    const source = loaded.get(path)
    if (!source) throw new Error('장면 모델 누락 ' + path)
    const model = clone(source.scene)
    this.stage.add(model)
    return model
  }

  private clearStage() {
    this.mixer?.stopAllAction()
    if (this.mixer) this.mixer.uncacheRoot(this.mixer.getRoot())
    this.mixer = undefined
    this.action = undefined
    this.stepFrame = undefined
    this.trail = undefined
    this.headLabel = undefined
    this.follow = undefined
    this.stage.traverse(o => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose()
    })
    this.stage.clear()
    this.guides.length = 0
    this.guideGroups.clear()
    this.layer.replaceChildren()
    this.generated.forEach(obj => obj.dispose())
    this.generated.length = 0
  }

  async show(spec: SceneSpec) {
    if (this.destroyed) return
    const token = ++this.ticket
    const old = this.active
    const keepFrame = old?.kind === spec.kind && old?.shot === spec.shot
    if (!keepFrame) this.time = 0
    this.active = spec
    try {
      const paths = this.dependencies(spec)
      const loaded = new Map(await Promise.all(paths.map(async path => [path, await this.load(path)] as const)))
      if (token !== this.ticket || this.destroyed) return
      this.clearStage()
      this.layout = this.build(spec, loaded)
      this.fitSun()
      if (keepFrame) {
        const centerChange = this.controls.target.distanceTo(this.layout.point) > Math.max(this.layout.width, .08) * .22
        if (centerChange || spec.lines !== old?.lines) this.view('reset')
        else this.resize()
      } else this.view('reset')
      this.frame(this.time)
      this.hooks.onReady?.()
    } catch (error) {
      if (token === this.ticket && !this.destroyed) this.hooks.onError?.(error)
    }
  }

  // Keep the sun's shadow frustum tight around what the scene frames, so shadows stay crisp
  // for a close-up glove and still cover the whole hole in the overview.
  private fitSun() {
    const { point, width, height } = this.layout
    const half = Math.max(width, height) * .8 + .4
    const center = point.clone()
    center.y = 0
    this.sun.target.position.copy(center)
    this.sun.position.copy(center).addScaledVector(SUN_DIRECTION, half * 3)
    const cam = this.sun.shadow.camera
    cam.left = -half
    cam.right = half
    cam.top = half
    cam.bottom = -half
    cam.near = .01
    cam.far = half * 6
    cam.updateProjectionMatrix()
    this.sun.target.updateMatrixWorld()
    this.sun.shadow.normalBias = Math.min(.04, .006 + half * .0025)
    this.sun.shadow.needsUpdate = true
  }

  private dependencies(s: SceneSpec) {
    const variant = s.variant || ''
    switch (s.kind) {
      case 'course': return [COURSE]
      case 'safety': return [TEE_SCENE]
      case 'equipment': return [CLUB, TEE, GOLD_BALL]
      case 'club': return [CLUB, GOLD_BALL]
      case 'tee': return ['outside', 'inside', 'stance', 'stand', 'standing-inside', 'feet-outside', 'empty', 'placed'].includes(variant)
        ? [TEE_SCENE, TEE, GOLD_BALL] : [TEE, GOLD_BALL]
      case 'grip': return ['Grips/pg_grip_' + this.gripKind(variant) + '.glb']
      case 'address': return [ADDRESS, GOLD_BALL]
      case 'swing': return [DEMO, SWING_STUDY]
      case 'approach': return [COURSE, DEMO]
      case 'putt': return [COURSE, DEMO, GOLD_BALL]
      case 'hole': return [COURSE, TEE_SCENE, GOLD_BALL, RED_BALL, ...(s.shot ? [DEMO] : [])]
      case 'studio': return [DEMO]
    }
  }

  private gripKind(v: string) {
    return v.includes('interlock') ? 'interlock' : v.includes('baseball') ? 'baseball' : 'overlap'
  }

  private build(spec: SceneSpec, loaded: Map<string, GLTF>): Layout {
    const variant = spec.variant ?? ''
    switch (spec.kind) {
      case 'course': return this.course(variant, loaded)
      case 'safety': return this.safety(variant, loaded)
      case 'equipment':
      case 'club': {
        const club = this.model(CLUB, loaded)
        const ball = this.model(GOLD_BALL, loaded)
        ball.position.set(.005, .033, -.065)
        if (spec.kind === 'equipment') {
          const tee = this.model(TEE, loaded)
          tee.position.set(0, 0, -.16)
          ball.position.z = -.1
        }
        const sole = variant.includes('sole') || variant.includes('bottom')
        if (sole) club.rotation.z = .52
        if (spec.kind === 'equipment') {
          this.addGuide('club', '클럽', trackAt(-.23, .72, .02), DARK, true)
          this.addGuide('ball', '공', trackAt(.0, .05, -.1), GOLD, true)
          this.addGuide('tee', '티', trackAt(.0, .02, -.16), COPPER, true)
        }
        const close = variant === 'face' || variant === 'contact' || sole
        if (close) {
          if (sole) ball.visible = false
          if (!sole) {
            this.addGuide('face', '타구면', trackAt(-.014, .055, -.029), DARK, true)
            this.addGuide('sole', '바닥', trackAt(.035, .006, .036), COPPER, true)
          } else this.addGuide('sole', '바닥', trackAt(.04, .025, .019), DARK, true)
          return { point: trackAt(-.025, .07, -.034), width: .24, height: .20, angle: trackAt(1, .36, -1.7) }
        }
        return { point: trackAt(-.115, .41, -.05), width: .73, height: .91, angle: trackAt(1.6, .37, -1.5) }
      }
      case 'tee': return this.tee(variant, loaded)
      case 'grip': {
        const asset = this.model('Grips/pg_grip_' + this.gripKind(variant) + '.glb', loaded)
        const box = new THREE.Box3().setFromObject(asset)
        const size = box.getSize(new THREE.Vector3())
        const point = box.getCenter(new THREE.Vector3())
        const angle = trackAt(1.2, .48, 1.8)
        return { point, width: Math.max(size.x, size.z) * 1.29, height: size.y * 1.16, angle,
          defaultView: variant.includes('reverse') ? 'palm' : undefined }
      }
      case 'address': return this.address(variant, loaded)
      case 'swing': {
        this.model(DEMO, loaded)
        const demo = this.stage.children[0]
        this.bindClip(demo, loaded.get(DEMO)!, 'swing_basic')
        const track = this.model(SWING_STUDY, loaded)
        for (const child of [...track.children]) child.visible = child.name === 'Study_Guides'
        const halo = this.makeTarget(0, 0, .086, GOLD)
        halo.position.y = .065
        this.stepFrame = seconds => { halo.visible = seconds >= 2 && seconds < 2.19 }
        return { ...figureLayout(trackAt(-.23, .90, -.18), 2.35, 2.13), angle: trackAt(1.75, .53, .45) }
      }
      case 'approach':
      case 'putt': return this.shortGame(spec, loaded)
      case 'hole': return this.hole(spec, loaded)
      case 'studio': return this.studio(spec, loaded)
    }
  }

  // Motion studio: one coach on a practice mat, the club-head path, and phase markers along it.
  private studio(spec: SceneSpec, loaded: Map<string, GLTF>): Layout {
    const clip = spec.variant || 'swing_basic'
    const demo = this.model(DEMO, loaded)
    const tee = demo.getObjectByName('DemoTee')
    if (tee) tee.visible = clip === 'swing_basic'
    this.bindClip(demo, loaded.get(DEMO)!, clip)
    const putt = clip.startsWith('putt')
    // Practice mat, target line and a direction arrow toward the target (-z).
    const ground = this.makeFloor(2.6, 4, putt ? 'green' : 'turf')
    ground.position.z = -.55
    if (!putt) {
      const mat = makeMat(1.25, 1.5)
      this.generated.push(mat)
      mat.mesh.position.set(-.32, 0, 0)
      this.stage.add(mat.mesh)
    }
    const reach = clip === 'putt_short' ? -.75 : -1.6
    this.makeLine([trackAt(0, .006, .55), trackAt(0, .006, reach)], MOSS, .006)
    const arrowGeo = new THREE.ConeGeometry(.045, .12, 18)
    const arrowMat = new THREE.MeshBasicMaterial({ color: MOSS })
    this.generated.push(arrowGeo, arrowMat)
    const arrow = new THREE.Mesh(arrowGeo, arrowMat)
    arrow.rotation.x = -Math.PI / 2
    arrow.position.set(0, .01, reach - .05)
    this.stage.add(arrow)
    this.addGuide('target', '목표 방향', trackAt(0, .06, reach - .14), MOSS)

    // Sample the club head across the clip to draw its path, then return to the requested frame.
    const head = demo.getObjectByName('Socket_Impact')
    const hand = demo.getObjectByName('handL') ?? demo.getObjectByName('hand.L') ?? undefined
    this.follow = hand
    const trail = new THREE.Group()
    this.trail = trail
    this.stage.add(trail)
    const sample = (t: number) => {
      this.action!.time = t
      this.mixer!.update(0)
      demo.updateMatrixWorld(true)
      return head!.getWorldPosition(new THREE.Vector3())
    }
    let marker: THREE.Mesh | undefined
    const dots: THREE.Mesh[] = []
    if (head && this.action && this.mixer) {
      const duration = this.action.getClip().duration
      const points: THREE.Vector3[] = []
      for (let i = 0; i <= 90; i++) points.push(sample(duration * i / 90))
      // Drop repeated samples (the still address frames) so the curve has usable tangents.
      const distinct = (list: THREE.Vector3[]) => list.filter((p, i) => i === 0 || p.distanceTo(list[i - 1]) > 1e-4)
      const back = distinct(points.slice(0, 61)), through = distinct(points.slice(60))
      if (back.length > 1) trail.add(this.makeLine(back, GOLD, putt ? .0045 : .007, 120))
      if (through.length > 1) trail.add(this.makeLine(through, COPPER, putt ? .0045 : .007, 120))
      const dotGeo = new THREE.SphereGeometry(putt ? .011 : .017, 16, 12)
      this.generated.push(dotGeo)
      for (const time of spec.marks ?? []) {
        const dotMat = new THREE.MeshBasicMaterial({ color: DARK, transparent: true, opacity: .85, depthWrite: false })
        this.generated.push(dotMat)
        const dot = new THREE.Mesh(dotGeo, dotMat)
        dot.position.copy(sample(time))
        dot.userData.time = time
        trail.add(dot)
        dots.push(dot)
      }
      const markerGeo = new THREE.SphereGeometry(putt ? .016 : .026, 20, 14)
      const markerMat = new THREE.MeshBasicMaterial({ color: '#fffdf1', depthTest: false, transparent: true })
      this.generated.push(markerGeo, markerMat)
      marker = new THREE.Mesh(markerGeo, markerMat)
      marker.renderOrder = 3
      trail.add(marker)
      sample(0)
    }
    this.headLabel = this.addGuide('phase', '', trackAt(0, .3, 0), DARK)
    const label = this.guideGroups.get('phase')
    if (label) { label.style.fontSize = 'clamp(12px,2.6vw,15px)'; label.style.background = '#14402f'; label.style.color = '#f4fbdc' }
    const ballHalo = this.makeTarget(0, 0, putt ? .05 : .08, GOLD)
    ballHalo.position.y = .02
    this.stepFrame = seconds => {
      if (head && marker) {
        demo.updateMatrixWorld(true)
        head.getWorldPosition(marker.position)
        this.headLabel?.point.copy(marker.position).add(trackAt(0, putt ? .09 : .14, 0))
        let current: THREE.Mesh | undefined
        for (const dot of dots) if (seconds + 1e-4 >= dot.userData.time) current = dot
        for (const dot of dots) {
          dot.scale.setScalar(dot === current ? 1.7 : 1)
          ;(dot.material as THREE.MeshBasicMaterial).color.set(dot === current ? GOLD : DARK)
        }
      }
      ballHalo.visible = seconds >= 1.94 && seconds < 2.2
      if (this.activeView === 'hands' && !this.userOrbit && hand) {
        demo.updateMatrixWorld(true)
        const aim = hand.getWorldPosition(new THREE.Vector3())
        aim.y -= putt ? .2 : .1
        this.camera.position.add(aim.clone().sub(this.controls.target))
        this.controls.target.copy(aim)
        this.controls.update()
      }
    }
    const span = clip === 'putt_short' ? 1.95 : clip === 'swing_basic' ? 2.85 : 2.5
    const center = clip === 'putt_short' ? -.12 : clip === 'swing_basic' ? -.18 : -.4
    return { point: trackAt(-.12, .72, center), width: span, height: 1.75, angle: trackAt(2, .55, .75) }
  }

  /** Show or hide the club-head path in the motion studio. */
  setTrail(visible: boolean) {
    if (this.trail) this.trail.visible = visible
    const label = this.guideGroups.get('phase')
    if (label) label.style.display = visible ? '' : 'none'
    this.requestRender()
  }

  /** Text shown next to the club head in the motion studio. */
  setHeadLabel(text: string) {
    const label = this.guideGroups.get('phase')
    if (label && label.textContent !== text) label.textContent = text
  }

  /** Slowly orbit around the current target. */
  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on
    this.controls.autoRotateSpeed = 1.6
    cancelAnimationFrame(this.spinning)
    this.spinning = 0
    if (!on || this.destroyed) return
    let last = performance.now()
    const spin = (now: number) => {
      if (this.destroyed || !this.controls.autoRotate) return
      this.controls.update((now - last) / 1000)
      last = now
      this.requestRender()
      this.spinning = requestAnimationFrame(spin)
    }
    this.spinning = requestAnimationFrame(spin)
  }

  private course(variant: string, loaded: Map<string, GLTF>): Layout {
    this.model(COURSE, loaded)
    if (variant === 'green' || variant === 'pin' || variant === 'cup') {
      this.addGuide('cup', '홀컵', trackAt(0, .25, -50), DARK, true)
      return { point: trackAt(.3, .70, -49.75), width: 6, height: 4, angle: trackAt(1.8, 1.05, 2.8) }
    }
    this.addGuide('tee-box', '티잉 구역', trackAt(0, .65, 0), DARK, true)
    this.addGuide('flag', '깃대', trackAt(0, 1.6, -50), COPPER, true)
    return { point: trackAt(0, 0, -25), width: 30, height: 62, angle: trackAt(.8, 2.5, 1.1), defaultView: 'top' }
  }

  private tee(variant: string, loaded: Map<string, GLTF>): Layout {
    if (loaded.has(TEE_SCENE)) {
      const staged = this.model(TEE_SCENE, loaded)
      const pose = staged.getObjectByName('Coach_at_tee')
      const setup = staged.getObjectByName('TeeUp_Assembly')
      const partner = staged.getObjectByName('Partner_at_waiting_point')
      if (partner) partner.visible = false
      const askPlacement = ['outside', 'inside', 'empty', 'placed'].includes(variant)
      if (askPlacement) {
        if (pose) pose.visible = false
        const isOutside = variant === 'outside'
        this.model(TEE, loaded).position.set(isOutside ? 1.15 : .27, isOutside ? .004 : .009, 0)
        this.addGuide('inside', '구역 안', trackAt(.20, .04, 0), DARK, true)
        this.addGuide('outside', '바깥 잔디', trackAt(1.26, .04, 0), DARK, true)
      } else {
        const wrongStance = variant === 'feet-outside'
        if (pose && wrongStance) {
          pose.position.x -= .56
          if (setup) setup.position.x += .56
        }
        if (variant === 'stand') {
          this.addGuide('both-feet-inside', '양발 안쪽', trackAt(-.30, .04, .12), DARK, true)
          this.addGuide('one-foot-outside', '발끝 선 밖', trackAt(-1.09, .04, .12), DARK, true)
          this.makeTarget(-1.09, .12, .12, COPPER)
        }
      }
      return { point: trackAt(askPlacement ? .18 : -.39, 0, .06),
        width: askPlacement ? 2.88 : 2.52, height: 2.36,
        angle: trackAt(1, 1.04, .8), defaultView: 'top' }
    }
    this.model(TEE, loaded)
    const ball = this.model(GOLD_BALL, loaded)
    const selected = ['bare', 'select', 'placement', 'object', 'ground'].includes(variant)
    ball.position.set(variant === 'ground' ? .066 : selected ? -.071 : 0, selected ? BALL_Y : .04674, 0)
    this.makeFloor(.23, .20)
    if (variant === 'placement' || variant === 'bare' || variant === 'select' || variant === 'ground') {
      this.addGuide('tee-top', '티 위', trackAt(.015, .029, -.005), DARK, true)
      this.addGuide('ground', '잔디', trackAt(.058, .023, .018), DARK, true)
    } else this.addGuide('tee', '티', trackAt(.026, .024, 0), DARK, true)
    return { point: trackAt(selected ? -.028 : 0, .034, 0), width: .21, height: .14, angle: trackAt(.72, .55, 1.1) }
  }

  private safety(variant: string, loaded: Map<string, GLTF>): Layout {
    const model = this.model(TEE_SCENE, loaded)
    const partner = model.getObjectByName('Partner_at_waiting_point')
    const near = variant === 'near' || variant === 'unsafe' || variant === 'close'
    if (partner) {
      partner.position.set(near ? -.80 : -3.20, 0, near ? .91 : 1.28)
      this.addGuide('partner', '동반자', partner.position.clone().add(trackAt(0, 1.74, 0)), COPPER)
    }
    return { point: trackAt(near ? -.46 : -1.44, .76, .44), width: near ? 2.4 : 5.1, height: 2.35, angle: trackAt(1.8, .9, 1.36) }
  }

  private address(variant: string, loaded: Map<string, GLTF>): Layout {
    const footComparison = variant === 'feet-comparison'
    const comparison = variant === 'comparison' || variant === 'compare' || variant === 'face-alignment' || variant === 'face'
    const align = ['feet-closed', 'feet-aligned', 'head', 'head-front', 'head-placement', 'rotated', 'aligned', 'target'].includes(variant)
    if (footComparison || comparison) {
      const stacked = this.container.clientWidth < 560
      for (const i of [0, 1]) {
        const origin = trackAt(stacked ? 0 : (i - .5) * 1.34, 0, stacked ? (i - .5) * 1.33 : 0)
        const pose = this.model(ADDRESS, loaded)
        pose.position.copy(origin).add(trackAt(-.19, 0, 0))
        if (footComparison) this.arrangeFootDemo(pose, i === 0 ? 0 : -.46, loaded)
        const angle = comparison && i === 1 ? .48 : 0
        this.alignment(pose, angle, false, footComparison && i === 1)
        const id = footComparison ? (i === 0 ? 'parallel' : 'closed') : (i === 0 ? 'square' : 'turned')
        this.addGuide(id, i === 0 ? '그림 A' : '그림 B', origin.clone().add(trackAt(-.23, .06, .49)), DARK, true)
      }
      return { point: trackAt(-.1, .36, .01), width: stacked ? 1.18 : 2.92, height: stacked ? 2.75 : 1.56,
        angle: trackAt(0, 2, .08), defaultView: 'top' }
    }
    const model = this.model(ADDRESS, loaded)
    this.makeFloor(1.9, 1.6)
    if (variant.startsWith('feet-')) this.arrangeFootDemo(model, variant === 'feet-closed' ? -.46 : 0, loaded)
    if (align) this.alignment(model, variant === 'rotated' ? .48 : 0, variant === 'head-front', variant === 'feet-closed')
    if (variant === 'target') this.addGuide('flag', '목표 깃대 방향', trackAt(.426, .05, -.64), DARK, true)
    return { ...figureLayout(trackAt(.06, .75, .02), 1.72, 1.83),
      defaultView: align ? 'top' : variant === 'side' ? 'side' : undefined }
  }

  // Ball stays in its original lane when the whole stance is rotated for comparison.
  private arrangeFootDemo(actor: THREE.Object3D, rotation: number, loaded: Map<string, GLTF>) {
    if (rotation === 0) return
    const original = actor.getObjectByName('TeeUp_Assembly')
    if (original) original.visible = false
    const y = .047
    const fixedBall = this.model(GOLD_BALL, loaded)
    fixedBall.position.copy(actor.position).add(trackAt(.426, y, -.069))
    const stance = new THREE.Group()
    stance.position.copy(actor.position).add(trackAt(.012, 0, -.02))
    this.stage.add(stance)
    stance.attach(actor)
    stance.rotation.y = rotation
  }

  private alignment(actor: THREE.Object3D, rotation: number, headFront: boolean, rotatedFeet: boolean) {
    const pivotPosition = actor.getWorldPosition(new THREE.Vector3())
    const px = pivotPosition.x, pz = pivotPosition.z
    const impact = actor.getObjectByName('Socket_Impact')
    const club = actor.getObjectByName('ParkClub_RH')
    if (club && rotation && impact) {
      const pivot = new THREE.Group()
      pivot.position.copy(impact.getWorldPosition(new THREE.Vector3()))
      this.stage.add(pivot)
      pivot.attach(club)
      pivot.rotation.y = rotation
    }
    if (club && headFront) club.position.z -= .19
    this.makeLine([trackAt(px + .426, .014, pz + .39), trackAt(px + .426, .014, pz - .56)], MOSS, .009)
    this.makeLine([
      trackAt(px + (rotatedFeet ? -.12 : .02), .015, pz + .36),
      trackAt(px + (rotatedFeet ? .17 : .02), .015, pz - .36),
    ], GOLD, .009)
    if (impact && !rotatedFeet) {
      const p = impact.getWorldPosition(new THREE.Vector3())
      p.y = .052
      const end = p.clone().add(trackAt(-Math.sin(rotation) * .30, 0, -Math.cos(rotation) * .30))
      this.makeLine([p, end], rotation ? COPPER : MOSS, .008)
    }
  }

  private bindClip(root: THREE.Object3D, asset: GLTF, name: string) {
    const clip = asset.animations.find(c => c.name === name)
    if (!clip) throw new Error('모션 누락 ' + name)
    this.mixer = new THREE.AnimationMixer(root)
    this.action = this.mixer.clipAction(clip)
    this.action.setLoop(THREE.LoopOnce, 1).play()
    this.action.clampWhenFinished = true
    // The slider samples directly, so replay and seeking have no application-level side effects.
    this.action.paused = true
  }

  private shortGame(s: SceneSpec, loaded: Map<string, GLTF>): Layout {
    this.model(COURSE, loaded)
    const long = s.variant === 'long' || s.variant?.includes('far')
    const compare = s.variant === 'compare'
    const approach = s.kind === 'approach'
    const atZ = approach ? -41.65 : -47.65
    const nearStop = atZ - .56
    const farStop = atZ - 1.44
    const approachStop = atZ - 1.24
    if (compare) {
      for (const [position, text, color, xOffset] of [
        [nearStop, '짧은 퍼팅 정지점', GOLD, -.59],
        [farStop, '긴 퍼팅 정지점', MOSS, .59],
      ] as const) {
        this.model(GOLD_BALL, loaded).position.set(0, BALL_Y, position)
        this.makeTarget(0, position, .19, color)
        this.addGuide(text, text, trackAt(xOffset, .12, position), color)
        this.makeLine([trackAt(xOffset, .015, atZ), trackAt(xOffset, .015, position), trackAt(0, .015, position)], color, .012)
      }
      this.makeTarget(0, atZ, .10, DARK)
      this.addGuide('start', '같은 출발점', trackAt(0, .12, atZ + .23), DARK)
    } else {
      const demo = this.model(DEMO, loaded)
      demo.position.set(0, .001, atZ)
      const tee = demo.getObjectByName('DemoTee')
      if (tee) tee.visible = false
      const clip = approach ? 'approach_short' : long ? 'putt_long' : 'putt_short'
      this.bindClip(demo, loaded.get(DEMO)!, clip)
      if (approach) {
        this.makeTarget(0, approachStop, .72, MOSS)
        this.addGuide('near-green', '그린의 목표 구역', trackAt(0, .12, approachStop), DARK, true)
      } else {
        this.makeTarget(0, nearStop, .18, GOLD)
        this.makeTarget(0, farStop, .21, MOSS)
        this.addGuide('near', '가까운 목표', trackAt(-.15, .12, nearStop), DARK)
        this.addGuide('far', '먼 목표', trackAt(.15, .12, farStop), DARK)
      }
    }
    this.addGuide('pin', '깃대', trackAt(0, 1.45, -50), COPPER)
    const centerZ = approach ? -45.2 : -48.65
    return { point: trackAt(-.12, compare ? .08 : .58, centerZ),
      width: approach ? 4.7 : 3.5, height: approach ? 11.2 : 4.58,
      angle: trackAt(1.8, 2.7, 1.4), defaultView: compare ? 'top' : undefined }
  }

  private hole(spec: SceneSpec, loaded: Map<string, GLTF>): Layout {
    const shot = spec.shot
    const variant = spec.variant ?? ''
    const balls = spec.balls ?? []
    const waiting = ['wait', 'waiting', 'wait-at-tee', 'tee-wait'].includes(variant)
    if (!shot && (waiting || !balls.length || variant === 'tee' || variant === 'address')) {
      const group = this.model(TEE_SCENE, loaded)
      if (waiting) {
        const actor = group.getObjectByName('Coach_at_tee')
        const partner = group.getObjectByName('Partner_at_waiting_point')
        if (actor) actor.position.set(-3.73, .007, 1.03)
        if (partner) {
          partner.position.set(-.27, .007, 0)
          partner.rotation.set(0, 0, 0)
        }
        const oldBall = group.getObjectByName('TeeUp_Assembly')
        if (oldBall) oldBall.visible = false
        const readyBall = this.model(RED_BALL, loaded)
        readyBall.position.set(0, TEE_BALL_Y, 0)
        this.addGuide('wait', '대기 위치', trackAt(-3.28, 1.02, 1.1), DARK)
        this.addGuide('partner', '티샷을 준비하는 동반자', trackAt(-.27, 1.70, 0), COPPER)
      }
      return { point: trackAt(-1.95, .72, .38), width: 5.4, height: 2.47, angle: trackAt(1.65, .72, 1.95) }
    }
    this.model(COURSE, loaded)
    if (shot && shot.type === 'tee') {
      const teeSetup = this.model(TEE_SCENE, loaded)
      const partner = teeSetup.getObjectByName('Partner_at_waiting_point')
      const actor = teeSetup.getObjectByName('Coach_at_tee')
      for (const child of teeSetup.children) child.visible = child === (shot.player === 'me' ? partner : actor)
      if (actor && shot.player === 'partner') {
        actor.position.set(-2.7, .003, .82)
        const extraTee = actor.getObjectByName('TeeUp_Assembly')
        if (extraTee) extraTee.visible = false
      }
    }
    for (const b of balls) {
      if (shot?.player === b.player || b.holed) continue
      const model = this.model(ballPath(b.player), loaded)
      model.position.copy(vector(b.position)).add(trackAt(0, BALL_Y, 0))
      this.addBallGuide(b.player, b.position, Boolean(spec.lines))
    }
    if (!shot) {
      this.addGuide('flag', '깃대', trackAt(0, .75, -50), COPPER)
      if (balls.length && variant !== 'result' && variant !== 'score' && variant !== 'review') {
        const minZ = Math.min(...balls.filter(b => !b.holed).map(b => b.position[2]), -50)
        const maxZ = Math.max(...balls.filter(b => !b.holed).map(b => b.position[2]), -47)
        const span = maxZ - minZ
        return { point: trackAt(0, 0, (minZ + maxZ) / 2), width: span > 10 ? 11 : 4.6,
          height: Math.max(6, span + 4.3), angle: trackAt(0, 1, .12), defaultView: 'top' }
      }
      return { point: trackAt(.14, .62, -49.8), width: 6, height: 4, angle: trackAt(1.8, 1.05, 2.8) }
    }

    const start = vector(shot.from)
    const finish = vector(shot.to)
    const ball = this.model(ballPath(shot.player), loaded)
    const demo = this.model(DEMO, loaded)
    const clip = shot.type === 'tee' ? 'swing_basic' : shot.type === 'approach' ? 'approach_short' : 'putt_short'
    demo.position.copy(start).add(trackAt(0, shot.type === 'tee' ? .007 : .005, 0))
    demo.rotation.y = Math.atan2(start.x - finish.x, start.z - finish.z)
    const internalBall = demo.getObjectByName('DemoBall')
    if (internalBall) internalBall.visible = false
    const tee = demo.getObjectByName('DemoTee')
    if (tee) tee.visible = shot.type === 'tee'
    if (shot.player === 'partner') this.colorPartner(demo)
    this.bindClip(demo, loaded.get(DEMO)!, clip)
    const ballY = shot.type === 'tee' ? TEE_BALL_Y : BALL_Y
    const rollingTime = shot.type === 'tee' ? .97 : .78
    const guide = this.addGuide(shot.player, ballName(shot.player), start.clone().add(trackAt(0, .28, 0)), ballColor(shot.player))
    const halo = this.makeTarget(start.x, start.z, .094, GOLD)
    halo.position.y = ballY + .013
    const trajectory = this.makeLine([start.clone().add(trackAt(0, .025, 0)), finish.clone().add(trackAt(0, .025, 0))],
      ballColor(shot.player), shot.type === 'putt' ? .012 : .032)
    this.stepFrame = seconds => {
      const travel = Math.max(0, Math.min((seconds - 2) / rollingTime, 1))
      const m = 1 - Math.pow(1 - travel, 1.65)
      const lift = shot.type === 'tee' ? .14 : shot.type === 'approach' ? .075 : .008
      ball.position.lerpVectors(start, finish, m)
      ball.position.y += lerp(ballY, BALL_Y, m) + Math.sin(m * Math.PI) * lift
      ball.visible = shot.type !== 'putt' || travel < .999
      guide.point.copy(ball.position).add(trackAt(0, .26, 0))
      const label = this.guideGroups.get(guide.id)
      if (label) label.hidden = !ball.visible
      trajectory.visible = travel > .001
      halo.visible = seconds >= 2 && seconds < 2.19
      // Follow the trajectory only for the default camera. Any explicit view or orbit remains fixed.
      if (this.activeView === 'reset' && !this.userOrbit && start.distanceTo(finish) > 8) {
        const transition = THREE.MathUtils.smoothstep(seconds, 2, 2.48)
        const ballTarget = ball.position.clone().add(trackAt(0, .43, 0))
        const aim = this.layout.point.clone().lerp(ballTarget, transition)
        this.camera.position.add(aim.clone().sub(this.controls.target))
        this.controls.target.copy(aim)
        this.controls.update()
      }
    }
    return { ...figureLayout(start.clone().add(trackAt(-.27, .77, -.15)), shot.type === 'putt' ? 3.65 : 2.7,
      shot.type === 'putt' ? 2.72 : 2.29), angle: trackAt(1.8, .83, 1.01) }
  }

  private colorPartner(root: THREE.Object3D) {
    const palette: Record<string, string> = { Polo: '#ae543c', Shirt: '#ae543c', Cap: '#46677b', Pants: '#a99873', Collar: '#903a25' }
    root.traverse(part => {
      if (!isMesh(part)) return
      const recolor = (old: THREE.Material) => {
        const target = Object.entries(palette).find(([name]) => old.name.startsWith(name))
        if (!target || !(old as THREE.MeshStandardMaterial).color) return old
        const tinted = (old as THREE.MeshStandardMaterial).clone()
        tinted.onBeforeCompile = old.onBeforeCompile
        tinted.customProgramCacheKey = old.customProgramCacheKey
        this.generated.push(tinted)
        tinted.color.set(target[1])
        return tinted
      }
      part.material = Array.isArray(part.material) ? part.material.map(recolor) : recolor(part.material)
    })
  }

  private addBallGuide(player: Ball['player'], position: Vec, lines: boolean) {
    const base = vector(position)
    this.makeTarget(base.x, base.z, .25, ballColor(player))
    const meters = Math.hypot(position[0] - CUP[0], position[2] - CUP[2])
    if (lines) {
      // Offset parallel strokes slightly so nested distances can both be seen.
      const offset = player === 'me' ? -.19 : .19
      this.makeLine([base.clone().add(trackAt(offset, .037, 0)), trackAt(offset, .037, CUP[2])], ballColor(player), .043)
      this.addGuide(player + '-distance', meters + ' m',
        trackAt(base.x + (player === 'me' ? -.82 : .82), .20, (base.z + CUP[2]) / 2), ballColor(player))
    }
    this.addGuide(player, ballName(player), base.add(trackAt(0, .24, 0)), ballColor(player), true)
  }

  private addGuide(id: string, label: string, point: THREE.Vector3, color = DARK, clickable = false): Guide {
    const guide = { id, text: label, point, color, clickable }
    this.guides.push(guide)
    const element = document.createElement(clickable && this.hooks.onSelect ? 'button' : 'span')
    if (element instanceof HTMLButtonElement) {
      element.type = 'button'
      element.tabIndex = -1
      element.addEventListener('pointerdown', e => e.stopPropagation())
      element.addEventListener('click', e => { e.stopPropagation(); this.hooks.onSelect?.(id) })
    }
    element.style.cssText = 'position:absolute;transform:translate(-50%,-100%);white-space:nowrap;padding:.32em .58em;border-radius:999px;' +
      'background:#fffdf1;border:1px solid ' + color + ';color:#153c38;font:700 clamp(11px,2.4vw,14px)/1.2 system-ui;box-shadow:0 2px 8px #143a302b;' +
      (element instanceof HTMLButtonElement ? 'pointer-events:auto;cursor:pointer' : '')
    element.textContent = label
    element.dataset.object = id
    this.layer.append(element)
    this.guideGroups.set(id, element)
    return guide
  }

  private makeFloor(width: number, height: number, kind: 'turf' | 'green' = 'turf') {
    const turf = makeTurf(width * 1.6, height * 1.6, kind)
    this.generated.push(turf)
    turf.mesh.position.y = -.005
    this.stage.add(turf.mesh)
    return turf.mesh
  }

  private makeTarget(x: number, z: number, size: number, color: string) {
    const geo = new THREE.RingGeometry(size * .84, size, 40)
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, opacity: .8, transparent: true, depthWrite: false })
    this.generated.push(geo, mat)
    const marker = new THREE.Mesh(geo, mat)
    marker.position.set(x, .018, z)
    marker.rotation.x = -Math.PI / 2
    this.stage.add(marker)
    return marker
  }

  private makeLine(pts: THREE.Vector3[], color: string, width: number, segments = 4) {
    const curve = new THREE.CatmullRomCurve3(pts)
    const geo = new THREE.TubeGeometry(curve, segments, width, 6, false)
    const mat = new THREE.MeshBasicMaterial({ color, opacity: .83, transparent: true, depthWrite: false })
    this.generated.push(geo, mat)
    const line = new THREE.Mesh(geo, mat)
    this.stage.add(line)
    return line
  }

  frame(seconds: number) {
    if (this.destroyed) return
    this.time = seconds
    if (this.action && this.mixer) {
      this.action.time = Math.max(0, Math.min(seconds, this.action.getClip().duration))
      this.mixer.update(0)
    }
    this.stepFrame?.(seconds)
    this.requestRender()
  }

  view(choice: View) {
    if (this.destroyed) return
    this.activeView = choice
    this.userOrbit = false
    const view = choice === 'reset' ? this.layout.defaultView ?? 'reset' : choice
    const target = this.layout.point.clone()
    let distance = Math.max(this.layout.width, this.layout.height) * 2
    let direction = this.layout.angle
    this.camera.zoom = 1
    if (this.active?.kind === 'studio') {
      const studioDirections: Partial<Record<View, THREE.Vector3>> = {
        front: trackAt(2, .32, .02), line: trackAt(.42, .36, 2), target: trackAt(.42, .36, -2),
        top: trackAt(.02, 2, .035), hands: trackAt(2, .55, .9), back: trackAt(-2, .32, .02),
      }
      direction = studioDirections[view] ?? direction
      if (view === 'top') this.camera.zoom = 1.1
      if (view === 'hands') {
        this.camera.zoom = 2.3
        if (this.follow) {
          this.stage.updateMatrixWorld(true)
          this.follow.getWorldPosition(target)
          target.y -= this.active.variant?.startsWith('putt') ? .2 : .1
        }
      }
      distance = Math.max(.4, distance)
      this.controls.target.copy(target)
      this.camera.position.copy(target).add(direction.clone().normalize().multiplyScalar(distance))
      this.camera.lookAt(target)
      this.controls.update()
      this.resize()
      return
    }
    switch (view) {
      case 'front': direction = trackAt(2, .20, .18); break
      case 'side': direction = this.active?.kind === 'swing' ? trackAt(1.62, .24, .60) : trackAt(.2, .66, 2); break
      case 'top': direction = trackAt(0, 2, .035); break
      case 'hands':
        direction = this.active?.kind === 'grip' ? trackAt(1.2, .48, 1.8) : trackAt(1.6, .36, 1.3)
        this.camera.zoom = this.active?.kind === 'grip' ? 1.65 : 2.15
        if (this.active?.kind === 'address') target.set(.19, .74, -.015)
        if (this.active?.kind === 'swing') target.set(.03, .34, -.01)
        break
      case 'palm':
      case 'back': direction = view === 'palm' && this.active?.kind === 'grip' ? trackAt(-1.2, .46, -1.8) : trackAt(-1.6, .35, -.48); break
      default: break
    }
    distance = Math.max(.4, distance)
    this.controls.target.copy(target)
    this.camera.position.copy(target).add(direction.clone().normalize().multiplyScalar(distance))
    this.camera.lookAt(target)
    this.controls.update()
    this.resize()
  }

  resize() {
    if (this.destroyed) return
    const rect = this.container.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    const aspect = width / height
    const vertical = Math.max(this.layout.height, this.layout.width / aspect)
    this.camera.left = -vertical * aspect / 2
    this.camera.right = vertical * aspect / 2
    this.camera.top = vertical / 2
    this.camera.bottom = -vertical / 2
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
    this.requestRender()
  }

  private requestRender = () => {
    if (this.destroyed || this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      if (this.destroyed) return
      try {
        this.renderer.render(this.scene, this.camera)
        for (const guide of this.guides) {
          const element = this.guideGroups.get(guide.id)
          if (!element) continue
          const position = guide.point.clone().project(this.camera)
          element.style.left = (position.x + 1) * 50 + '%'
          element.style.top = (1 - position.y) * 50 + '%'
          element.style.visibility = Math.abs(position.x) > .98 || Math.abs(position.y) > .98 || Math.abs(position.z) > 1 ? 'hidden' : 'visible'
        }
      } catch (error) {
        this.hooks.onError?.(error)
      }
    })
  }

  dispose() {
    if (this.destroyed) return
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    cancelAnimationFrame(this.spinning)
    this.clearStage()
    this.observer.disconnect()
    this.controls.dispose()
    for (const pending of this.assets.values()) void pending.then(asset => disposeTree(asset.scene)).catch(() => {})
    this.assets.clear()
    this.renderer.domElement.removeEventListener('webglcontextlost', this.contextLost)
    this.environment.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
    this.layer.remove()
  }
}
