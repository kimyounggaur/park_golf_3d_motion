import * as THREE from 'three'

// Rendering quality layer: sky-based image lighting, soft sun shadows, and procedural surface
// detail (fabric weave, leather grain, brushed metal, clear-coated resin, mown turf) added to
// the flat-colour Blender materials at load time. Nothing here needs extra downloads.

export type Tier = 'high' | 'mobile'

export function detectTier(): Tier {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const small = Math.min(screen.width, screen.height) < 700
  return coarse || small ? 'mobile' : 'high'
}

// ---------------------------------------------------------------------------------------------
// Sky environment (prefiltered once per renderer, used for reflections and ambient light)

export const SUN_DIRECTION = new THREE.Vector3(.55, .78, .42).normalize()

export function createSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene()
  const geo = new THREE.SphereGeometry(10, 48, 24)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { sun: { value: SUN_DIRECTION.clone() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 sun; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zenith = vec3(.36,.58,.86);
        vec3 horizon = vec3(.94,.93,.86);
        vec3 ground = vec3(.20,.27,.14);
        vec3 sky = mix(horizon, zenith, pow(max(h,0.), .55));
        vec3 col = h > 0. ? sky : mix(vec3(.48,.52,.38), ground, pow(min(-h*3.,1.), .6));
        float s = max(dot(d, sun), 0.);
        col += vec3(1.,.93,.78) * (pow(s, 900.) * 60. + pow(s, 24.) * .45);
        // a few soft clouds help clear-coat highlights read as outdoors
        float band = smoothstep(.05,.25,h) * (1. - smoothstep(.35,.6,h));
        col = mix(col, vec3(1.), band * .25 * (.5 + .5 * sin(d.x * 9. + sin(d.z * 7.) * 2.)));
        gl_FragColor = vec4(col, 1.);
      }`,
  })
  scene.add(new THREE.Mesh(geo, mat))
  const pmrem = new THREE.PMREMGenerator(renderer)
  const target = pmrem.fromScene(scene, 0)
  pmrem.dispose()
  geo.dispose()
  mat.dispose()
  return target.texture
}

// ---------------------------------------------------------------------------------------------
// Procedural surface detail

type Space = 'object' | 'world'
type Detail = {
  space: Space
  /** Height pattern GLSL expression of `p` (vec3), returning 0..1. */
  height?: string
  /** Bump strength. */
  bump?: number
  /** Feature frequency (per metre) used to fade detail out before it aliases. */
  freq?: number
  /** Colour variation GLSL: returns a multiplier around 1.0, given `p`. */
  tint?: string
  /** Roughness offset GLSL expression of `p`. */
  rough?: string
}

const NOISE = /* glsl */`
float pgHash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pgNoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(pgHash(i), pgHash(i + vec3(1,0,0)), f.x), mix(pgHash(i + vec3(0,1,0)), pgHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pgHash(i + vec3(0,0,1)), pgHash(i + vec3(1,0,1)), f.x), mix(pgHash(i + vec3(0,1,1)), pgHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float pgFbm(vec3 p){ return .55 * pgNoise(p) + .3 * pgNoise(p * 2.03 + 7.1) + .15 * pgNoise(p * 4.01 + 3.7); }
float pgFade(vec3 p, float f){ return 1. - smoothstep(.12, .6, length(fwidth(p * f))); }
vec3 pgPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir){
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`

function patch(material: THREE.MeshStandardMaterial, d: Detail, key: string) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPgPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (d.space === 'world'
        ? 'vPgPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        : 'vPgPos = position;'))
    let frag = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPgPos;\n' + NOISE)
    if (d.tint) frag = frag.replace('#include <color_fragment>',
      `#include <color_fragment>\n{ vec3 p = vPgPos; diffuseColor.rgb *= (${d.tint}); }`)
    if (d.rough) frag = frag.replace('#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>\n{ vec3 p = vPgPos; roughnessFactor = clamp(roughnessFactor + (${d.rough}), .04, 1.); }`)
    if (d.height && d.bump) frag = frag.replace('#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>\n{ vec3 p = vPgPos; float h = (${d.height}) * pgFade(p, ${(d.freq ?? 100).toFixed(1)});
        vec2 dH = vec2(dFdx(h), dFdy(h)) * ${d.bump.toFixed(3)};
        normal = pgPerturb(-vViewPosition, normal, dH, faceDirection); }`)
    shader.fragmentShader = frag
  }
  material.customProgramCacheKey = () => 'pg-' + key
}

// Height patterns (p is in metres)
const n = (v: number) => v.toFixed(2)
const weave = (f: number) => `(.65 * pgNoise(p * ${n(f)}) + .35 * pgNoise(p * ${n(f * .35)}))`
const grain = (f: number) => `(pgFbm(p * ${n(f)}) * .8 + .2 * abs(sin(pgNoise(p * ${n(f * .3)}) * 12.)))`
const knurl = (f: number) => `pgNoise(p * ${n(f)})`
const brushed = (f: number) => `pgNoise(vec3(p.x * ${n(f)}, p.y * ${n(f / 40)}, p.z * ${n(f)}))`

type Recipe = { match: RegExp; physical?: Partial<THREE.MeshPhysicalMaterialParameters>; standard?: Partial<THREE.MeshStandardMaterialParameters>; detail?: Detail }

const RECIPES: Recipe[] = [
  // Character
  { match: /^(Skin|Shadow|Cheek|Lip)$/, physical: { sheen: .35, sheenRoughness: .55, sheenColor: new THREE.Color('#ff9f84'), roughness: .52 },
    detail: { space: 'object', height: 'pgFbm(p * 900.)', bump: .35, freq: 900, tint: '(.97 + .06 * pgFbm(p * 40.))' } },
  { match: /^(Hair|Strand|StrandDark|Brow)$/, physical: { sheen: .8, sheenRoughness: .35, sheenColor: new THREE.Color('#6b5a4a'), roughness: .5 },
    detail: { space: 'object', height: 'pgNoise(vec3(p.x * 600., p.y * 40., p.z * 600.))', bump: 1.2, freq: 600 } },
  { match: /^(EyeWhite|Iris|Pupil|Glint)$/, physical: { clearcoat: 1, clearcoatRoughness: .04 } },
  { match: /^(Polo|PoloPanel|Collar|Piping)$/, physical: { sheen: 1, sheenRoughness: .7, sheenColor: new THREE.Color('#7bd3b2'), roughness: .9 },
    detail: { space: 'object', height: weave(520), bump: .9, freq: 520, tint: '(.94 + .1 * pgFbm(p * 18.))' } },
  { match: /^(Pants|PantsShade|Stitch|Belt)$/, physical: { sheen: .7, sheenRoughness: .6, sheenColor: new THREE.Color('#8ab0d0'), roughness: .82 },
    detail: { space: 'object', height: 'pgNoise(vec3((p.x + p.y) * 520., (p.x - p.y) * 90., p.z * 90.))', bump: .7, freq: 520, tint: '(.94 + .1 * pgFbm(p * 14.))' } },
  { match: /^(Cap|CapBand|CapStitch|CapUnder|Lace)$/, physical: { sheen: .9, sheenRoughness: .8, sheenColor: new THREE.Color('#fff4dc'), roughness: .88 },
    detail: { space: 'object', height: weave(600), bump: .9, freq: 600 } },
  { match: /^(Shoe|ShoeTrim)$/, physical: { clearcoat: .35, clearcoatRoughness: .35, roughness: .55 },
    detail: { space: 'object', height: grain(380), bump: .8, freq: 380 } },
  { match: /^(Sole|Outsole)$/, standard: { roughness: .9 }, detail: { space: 'object', height: knurl(420), bump: .8, freq: 300 } },
  { match: /glove_(Cream|Panel|Terracotta)|^Lead_glove_Panel|^Trail_glove_Panel/, physical: { sheen: .4, sheenRoughness: .5, sheenColor: new THREE.Color('#fff0dc'), roughness: .5 },
    detail: { space: 'object', height: grain(700), bump: .7, freq: 500 } },
  { match: /Cuff|glove_Stitches|binding/, physical: { sheen: .8, sheenRoughness: .7, roughness: .85 },
    detail: { space: 'object', height: weave(700), bump: .8, freq: 700 } },
  // Equipment
  { match: /^Smooth_resin/, physical: { clearcoat: 1, clearcoatRoughness: .05, roughness: .3 } },
  { match: /^(Crown_ivory_paint|Flat_forest_resin|Dark_walnut_print|Warm_ochre_print|Oiled_hardwood|Tee_OchrePrint|Marker_Enamel|Marker_Ivory)$/,
    physical: { clearcoat: .9, clearcoatRoughness: .07 } },
  { match: /^Carbon_petrol_graphite$|^Club_Shaft$/, physical: { clearcoat: 1, clearcoatRoughness: .05, roughness: .35 },
    detail: { space: 'object', height: 'pgNoise(p * 900.)', bump: .3, freq: 900 } },
  { match: /^(Metal|Brushed_honey_brass|Brushed stainless steel|Marker_BrushedBronze)$/, standard: { roughness: .32, metalness: .9 },
    detail: { space: 'object', height: brushed(2400), bump: .5, freq: 1200, rough: '(pgNoise(p * 60.) - .5) * .15' } },
  { match: /^(Grip_|Tee_Rubber)/, standard: { roughness: .62 }, detail: { space: 'object', height: knurl(900), bump: .9, freq: 450 } },
  // Course
  { match: /^(FwayA|FwayB|Green|GreenB|Fringe)$/, standard: { roughness: .92 },
    detail: { space: 'world', height: 'pgNoise(p * 160.)', bump: 1.4, freq: 160,
      tint: '(.9 + .16 * pgFbm(p * .45) + .06 * pgNoise(p * 7.) + .05 * smoothstep(-.2, .2, sin(p.x * 1.4)))',
      rough: '(pgNoise(p * 3.) - .5) * .1' } },
  { match: /^(Rough|EdgeTurf|TeeMat)$/, standard: { roughness: .95 },
    detail: { space: 'world', height: 'pgNoise(p * 110.)', bump: 1.8, freq: 110, tint: '(.82 + .3 * pgFbm(p * .6) + .08 * pgNoise(p * 9.))' } },
  { match: /^(Linden|LindenLight|Pine|PineLight|Sage|SageLight|Ginkgo|GinkgoLight)$/, standard: { roughness: .8 },
    detail: { space: 'world', height: 'pgFbm(p * 14.)', bump: 2.2, freq: 30, tint: '(.75 + .45 * pgFbm(p * 3.5))' } },
  { match: /^(Trunk|PineBark|Birch|BirchScars|Wood|WoodLit)$/,
    detail: { space: 'world', height: 'pgNoise(vec3(p.x * 60., p.y * 6., p.z * 60.))', bump: 1.5, freq: 60, tint: '(.85 + .25 * pgNoise(vec3(p.x * 30., p.y * 3., p.z * 30.)))' } },
  { match: /^(Path|PathEdge|Soil|DeepSoil|Stone|Stone2)$/,
    detail: { space: 'world', height: 'pgFbm(p * 40.)', bump: 1.6, freq: 60, tint: '(.85 + .3 * pgFbm(p * 2.5))' } },
]

function toPhysical(source: THREE.MeshStandardMaterial) {
  const material = new THREE.MeshPhysicalMaterial()
  THREE.MeshStandardMaterial.prototype.copy.call(material, source)
  material.defines = { STANDARD: '', PHYSICAL: '' }
  return material
}

const upgraded = new WeakSet<THREE.Material>()

/** Upgrade every material of a freshly loaded asset in place. Call once per loaded GLTF. */
export function enhanceAsset(root: THREE.Object3D, tier: Tier) {
  const swap = new Map<THREE.Material, THREE.Material>()
  const upgrade = (source: THREE.Material): THREE.Material => {
    if (upgraded.has(source)) return source
    const known = swap.get(source)
    if (known) return known
    let result: THREE.Material = source
    if (source instanceof THREE.MeshStandardMaterial) {
      const name = source.name.replace(/\.\d+$/, '')
      const recipe = RECIPES.find(r => r.match.test(name))
      let material: THREE.MeshStandardMaterial = source
      if (recipe?.physical) {
        material = toPhysical(source)
        material.setValues(recipe.physical)
        if (tier === 'mobile') Object.assign(material, { sheen: (material as THREE.MeshPhysicalMaterial).sheen * .6 })
      }
      if (recipe?.standard) material.setValues(recipe.standard)
      if (recipe?.detail) patch(material, recipe.detail, name)
      material.envMapIntensity = 1
      if (material !== source) source.dispose()
      result = material
    }
    upgraded.add(result)
    swap.set(source, result)
    return result
  }
  root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(upgrade) : upgrade(mesh.material)
  })
}

// ---------------------------------------------------------------------------------------------
// Ground pieces built in code

/**
 * A soft-edged patch of mown turf (or putting green) that fades into the stage background,
 * so a small practice area reads as part of a larger field instead of a floating card.
 */
export function makeTurf(width: number, depth: number, kind: 'turf' | 'green' = 'turf') {
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1)
  const mat = new THREE.MeshStandardMaterial({
    color: kind === 'green' ? '#6f9e4c' : '#5f8f45', roughness: .95, transparent: true, depthWrite: false,
  })
  const size = new THREE.Vector2(width / 2, depth / 2)
  mat.onBeforeCompile = shader => {
    shader.uniforms.pgSize = { value: size }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPgPos; varying vec2 vPgLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPgLocal = position.xy; vPgPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    const stripe = kind === 'green' ? '.03' : '.07'
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 pgSize; varying vec3 vPgPos; varying vec2 vPgLocal;\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 p = vPgPos;
          float stripes = smoothstep(-.15, .15, sin(p.z * 2.2));
          diffuseColor.rgb *= .86 + .2 * pgFbm(p * .9) + .1 * pgNoise(p * 14.) + ${stripe} * stripes;
          vec2 q = abs(vPgLocal) / pgSize;
          float r = length(max(q - .55, 0.)) / .45;
          float edge = 1. - smoothstep(.15, 1., r + (pgNoise(p * 5.) - .5) * .25);
          diffuseColor.a *= edge; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 p = vPgPos; float h = pgNoise(p * ${kind === 'green' ? '260.' : '140.'}) * pgFade(p, 140.);
          normal = pgPerturb(-vViewPosition, normal, vec2(dFdx(h), dFdy(h)) * 1.6, faceDirection); }`)
  }
  mat.customProgramCacheKey = () => 'pg-turf-' + kind
  const mesh = new THREE.Mesh(geo, mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.receiveShadow = true
  mesh.renderOrder = -1
  return { mesh, dispose() { geo.dispose(); mat.dispose() } }
}

/** A rubber-backed artificial turf hitting mat with a cream border line. */
export function makeMat(width: number, depth: number) {
  const group = new THREE.Group()
  const baseGeo = new THREE.BoxGeometry(width, .012, depth)
  const baseMat = new THREE.MeshStandardMaterial({ color: '#2b3a33', roughness: .8 })
  const base = new THREE.Mesh(baseGeo, baseMat)
  base.position.y = .001
  const topGeo = new THREE.PlaneGeometry(width - .06, depth - .06)
  const topMat = new THREE.MeshStandardMaterial({ color: '#2f6a45', roughness: .9 })
  patch(topMat, { space: 'world', height: 'pgNoise(p * 420.)', bump: 1.6, freq: 300,
    tint: '(.9 + .12 * pgNoise(p * 30.) + .05 * pgNoise(p * 400.))' }, 'mat-top')
  const top = new THREE.Mesh(topGeo, topMat)
  top.rotation.x = -Math.PI / 2
  top.position.y = .0075
  const lineGeo = new THREE.PlaneGeometry(.02, depth - .2)
  const lineMat = new THREE.MeshStandardMaterial({ color: '#efe6c8', roughness: .7 })
  const line = new THREE.Mesh(lineGeo, lineMat)
  line.rotation.x = -Math.PI / 2
  line.position.set(width / 2 - .12, .008, 0)
  for (const m of [base, top, line]) { m.receiveShadow = true; group.add(m) }
  return { mesh: group, dispose() { [baseGeo, topGeo, lineGeo].forEach(g => g.dispose()); [baseMat, topMat, lineMat].forEach(m => m.dispose()) } }
}
