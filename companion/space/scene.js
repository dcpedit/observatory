// The scenery of the Observatory map: everything drawn in 3D. main.js decides where things are and
// what they mean; this file decides what they look like.
//
//   sky        a nebula painted once into a cube, and far stars
//   dust       motes around the camera at every scale, so that zooming reads as travelling
//   galaxies   one per project: a star field with a glowing core
//   sprites    main.js's own points: session stars, glows, engine light
//   sun        the session you are inside
//   planets    one per prompt, with rings and moons
//   streets    branching roads and windows on the globe
//   trails     one luminous path per connection, rising into aurorae for agent branches
import { sunTransition } from './camera.js'
import { armAngle, galaxyFor } from './galaxy.js'
import { planetRadius, sunlight, worldFor } from './world.js'
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { rng, gauss, lerp, swell, planetOf } from './util.js'

const NOISE = `
float hash31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= .5; } return s; }
`

export const SUN_R = .16
export let ratio = 1
let renderer, composer, scene, camera, W = 1, H = 1
const uPx = { value: 1 }, uTime = { value: 0 }, uRatio = { value: 1 }
const m4 = new THREE.Matrix4()
const add = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }

// Read the shaded globe before drawing the network. A small, filtered luminance
// map includes clouds, ice, ring shadows and highlights without a CPU readback.
// Render back into the same depth buffer so the globe still hides far-side roads.
const network = new THREE.Scene()
let networkPass
const luminance = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false })
const contrast = { transparent: true, depthWrite: false, premultipliedAlpha: true }
const surfaceUniforms = { uLuma: { value: luminance.texture }, uViewport: { value: new THREE.Vector2() } }
const SURFACE = `
  uniform sampler2D uLuma;
  uniform vec2 uViewport;
  float surfaceBrightness() {
    return smoothstep(.055, .29, texture2D(uLuma, gl_FragCoord.xy / uViewport).r);
  }
`
class NetworkPass extends RenderPass {
  constructor() {
    super(network, camera)
    this.clear = false
    this.sample = new FullScreenQuad(new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { uScene: { value: null } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D uScene;
        void main() {
          vec2 d = 1. / vec2(textureSize(uScene, 0));
          vec3 rgb = .25 * (texture2D(uScene,vUv+d).rgb + texture2D(uScene,vUv-d).rgb
                         + texture2D(uScene,vUv+vec2(d.x,-d.y)).rgb + texture2D(uScene,vUv+vec2(-d.x,d.y)).rgb);
          gl_FragColor = vec4(dot(rgb,vec3(.2126,.7152,.0722)),0.,0.,1.);
        }`,
    }))
  }
  setSize(w, h) {
    surfaceUniforms.uViewport.value.set(w, h)
    luminance.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
  }
  render(renderer, write, read) {
    this.sample.material.uniforms.uScene.value = read.texture
    renderer.setRenderTarget(luminance)
    this.sample.render(renderer)
    super.render(renderer, write, read)
  }
}

export function init(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(46, 1, .01, 6000)
  makeSky(); makeDust(); makeSprites(); makeTrails(); makeStreets(); makeSun()
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
  composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera))
  networkPass = new NetworkPass()
  composer.addPass(networkPass)
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), .5, .5, 1))
  composer.addPass(new OutputPass())
  warm()
  return true
}
// Every shader is built now, while the page is still opening, instead of the first time its kind of
// thing comes into view: otherwise the first dive into a solar system stalls while its planets compile.
const kept = []
function warm() {
  const g = makeGalaxy({ seed: 1, tint: [1, 1, 1], tiltX: 0, tiltZ: 0 }), p = makePlanet(worldFor('', 'warm'))
  p.mesh.add(scarMesh(1))
  planets.delete(p.key)
  const all = [sun, corona, glare, sprites, trails, streets, streetShade, atmosphere, p.mesh, p.orbit, ...p.moons], was = all.map(o => o.visible)
  for (const o of all) o.visible = true
  renderer.compile(scene, camera)
  renderer.compile(network, camera)
  renderer.compile(landUse, camera)
  all.forEach((o, i) => (o.visible = was[i]))
  scene.remove(g.group, g.core, p.mesh, p.orbit, ...p.moons)
  kept.push(g, p) // their materials stay alive, so the programs they share are never thrown away
}
export function resize(w, h, wanted) {
  W = Math.max(1, w); H = Math.max(1, h); ratio = wanted; uRatio.value = ratio
  renderer.setPixelRatio(ratio); renderer.setSize(W, H, false)
  composer.setPixelRatio(ratio); composer.setSize(W, H)
  camera.aspect = W / H
}
// places the camera and hands back the matrix main.js projects its labels with
export function look(eye, target, near, far) {
  camera.near = near; camera.far = far
  camera.position.set(eye[0], eye[1], eye[2]); camera.up.set(0, 1, 0); camera.lookAt(target[0], target[1], target[2])
  camera.updateProjectionMatrix(); camera.updateMatrixWorld()
  return m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
}

// ───────────────────────── sky: a nebula, painted once, and the far stars
function makeSky() {
  const paint = new THREE.Scene()
  paint.add(new THREE.Mesh(new THREE.SphereGeometry(5, 64, 48), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 vDir; ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float n = fbm(d * 2.8 + 3.), m = fbm(d * 6.4 + n * 1.8 + 11.);
        float band = exp(-pow(d.y * 2.1 + (fbm(d * 1.3 + 7.) - .5) * 1.1, 2.));
        float cloud = smoothstep(.44, .82, n * .62 + m * .5);
        vec3 col = mix(vec3(.05, .10, .34), vec3(.34, .08, .30), smoothstep(.38, .68, fbm(d * 1.6 + 40.)));
        col = mix(col, vec3(.03, .24, .28), smoothstep(.56, .8, fbm(d * 1.9 + 80.)));
        col = mix(col, vec3(.5, .22, .1), smoothstep(.66, .86, fbm(d * 2.6 + 120.)) * .5);
        float lanes = smoothstep(.44, .7, fbm(d * 5.2 + 60.));
        vec3 c = col * cloud * (.22 + .85 * band) * (1. - .65 * lanes);
        c += vec3(.006, .009, .022) + vec3(.02, .024, .045) * band * (1. - .5 * lanes);
        gl_FragColor = vec4(c * .42, 1.);
      }`,
  })))
  const cube = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType })
  new THREE.CubeCamera(.1, 10, cube).update(renderer, paint)
  scene.background = cube.texture

  const r = rng(90210), N = 5200, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const th = r() * 6.2831853
    let y = r() * 2 - 1
    if (r() < .45) y = Math.max(-1, Math.min(1, gauss(r) * .2)) // more of them along the band
    const s = Math.sqrt(1 - y * y), heat = r(), bright = Math.pow(r(), 7) * 2.6 + .12 + r() * .25
    pos.set([Math.cos(th) * s, y, Math.sin(th) * s], i * 3)
    col.set([bright * (heat < .3 ? 1 : .75), bright * .86, bright * (heat < .3 ? .7 : 1)], i * 3)
    size[i] = 1.1 + Math.pow(r(), 5) * 2.4
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  const stars = new THREE.Points(g, new THREE.ShaderMaterial({
    ...add, uniforms: { uRatio },
    vertexShader: `attribute vec3 aCol; attribute float aSize; uniform float uRatio; varying vec3 vCol;
      void main() { vCol = aCol; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position.z = gl_Position.w * .99995; gl_PointSize = aSize * uRatio; }`,
    fragmentShader: `varying vec3 vCol; void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vCol * pow(1. - d, 1.6), 1.); }`,
  }))
  stars.frustumCulled = false; stars.renderOrder = -10
  scene.add(stars)
}

// ───────────────────────── dust: the same motes at every scale, so there is always something to fly past
const dust = []
function makeDust() {
  const r = rng(4242), N = 900, pos = new Float32Array(N * 3), b = new Float32Array(N)
  for (let i = 0; i < N; i++) { pos.set([r(), r(), r()], i * 3); b[i] = Math.pow(r(), 3) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aB', new THREE.BufferAttribute(b, 1))
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Points(g, new THREE.ShaderMaterial({
      ...add, uniforms: { uRatio, uEye: { value: new THREE.Vector3() }, uScale: { value: 1 }, uAlpha: { value: 0 } },
      vertexShader: `attribute float aB; uniform vec3 uEye; uniform float uScale, uAlpha, uRatio; varying float vA;
        void main() {
          vec3 rel = (fract(position - uEye) - .5) * uScale;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rel, 1.);
          float d = length(rel) / uScale;
          vA = uAlpha * smoothstep(.5, .3, d) * smoothstep(.04, .14, d) * (.25 + aB);
          gl_PointSize = uRatio * (1. + aB * 1.5);
        }`,
      fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vec3(.62, .72, 1.) * vA * (1. - d), 1.); }`,
    }))
    p.frustumCulled = false
    dust.push(p); scene.add(p)
  }
}
function stepDust(eye, dist) {
  const L = Math.log2(Math.max(1e-4, dist) * 2.4), i = Math.floor(L), f = L - i
  dust.forEach((p, n) => {
    const scale = Math.pow(2, i + n), u = p.material.uniforms
    u.uScale.value = scale; u.uAlpha.value = (n ? f : 1 - f) * .55
    u.uEye.value.set(...eye.map(v => ((v / scale) % 1 + 1) % 1))
  })
}

// ───────────────────────── a glow that always faces you: galaxy cores, the sun's corona, its glare
const glowGeo = new THREE.PlaneGeometry(1, 1)
function makeGlow(fall, spike) {
  const m = new THREE.Mesh(glowGeo, new THREE.ShaderMaterial({
    ...add, uniforms: { uSize: { value: 1 }, uColor: { value: new THREE.Vector3(1, 1, 1) }, uGain: { value: 1 }, uFall: { value: fall }, uSpike: { value: spike } },
    vertexShader: `uniform float uSize; varying vec2 vUv;
      void main() { vUv = position.xy * 2.; vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.); mv.xy += position.xy * uSize; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uGain, uFall, uSpike; varying vec2 vUv;
      void main() {
        float r2 = dot(vUv, vUv); if (r2 > 1.) discard;
        float g = exp(-r2 * uFall) * .45 + exp(-r2 * uFall * 9.);
        g += uSpike * (exp(-abs(vUv.y) * 46.) * exp(-abs(vUv.x) * 3.4) + exp(-abs(vUv.x) * 46.) * exp(-abs(vUv.y) * 3.4));
        gl_FragColor = vec4(uColor * uGain * g * smoothstep(1., .55, sqrt(r2)), 1.);
      }`,
  }))
  m.frustumCulled = false
  return m
}

// ───────────────────────── galaxies: one per project
const galaxies = new Map() // path → project scenery
const lin = c => c.map(v => Math.pow(v, 2.2))
// Sample a thin volume from the far side towards the eye. Dust on the
// near side absorbs the light behind it, especially along the disk edge.
const diskBox = new THREE.BoxGeometry(2.2, .18, 2.2)
let gasNoise
function makeDisk(profile, tint) {
  if (!gasNoise) {
    const random = rng(47213)
    gasNoise = new THREE.Data3DTexture(Uint8Array.from({ length: 64 ** 3 }, () => random() * 256), 64, 64, 64)
    gasNoise.format = THREE.RedFormat
    gasNoise.minFilter = gasNoise.magFilter = THREE.LinearFilter
    gasNoise.wrapS = gasNoise.wrapT = gasNoise.wrapR = THREE.RepeatWrapping
    gasNoise.needsUpdate = true
  }
  const { kind, arms, twist, phase, offset } = profile
  const mesh = new THREE.Mesh(diskBox, new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.BackSide,
    uniforms: {
      uBar: { value: profile.bar },
      uPatchy: { value: kind === 'flocculent' },
      uRing: { value: kind === 'ringed' },
      uShape: { value: new THREE.Vector4(arms, twist, phase, offset) },
      uGas: { value: gasNoise }, uTint: { value: new THREE.Vector3(...tint) }, uGain: { value: 0 },
    },
    vertexShader: `varying vec3 vExit, vEye;
      void main() {
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
        vExit = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform highp sampler3D uGas;
      uniform vec4 uShape;
      uniform float uBar;
      uniform bool uPatchy, uRing;
      uniform vec3 uTint;
      uniform float uGain;
      varying vec3 vExit, vEye;
      float gas(vec3 p) { return texture(uGas, p / 64.).r - .5; }
      void main() {
        vec3 ray = normalize(vEye - vExit);
        vec3 span = (vec3(1.1, .09, 1.1) - sign(ray) * vExit) / max(abs(ray), vec3(.00001));
        float travel = min(min(span.x, span.y), min(span.z, length(vEye - vExit)));
        int steps = int(clamp(6. + travel * 8., 7., 24.));
        float ds = travel / float(steps);
        vec3 light = vec3(0.);
        float transmission = 1.;
        vec3 blue = mix(vec3(.14,.44,1.), uTint, .44);
        for (int i = 0; i < steps; i++) {
          vec3 p = vExit + ray * (ds * (float(i) + .5));
          float r = length(p.xz);
          if (r > 1.08) continue;
          // Armless systems have smooth, older stellar populations. The
          // lenticular disk also carries a narrow outer ring and dust lane.
          if (uShape.x == 0.) {
            float h = p.y * (uRing ? 38. : 27.);
            float d = length(vec2(r, p.y * 11.2));
            float body = exp(-4.6*d) * (1. - smoothstep(.7, 1., d));
            light += ds * 5. * body * vec3(1., .68, .39);
            if (uRing) {
              float ring = (r - .64 + .025*gas((p + uShape.w)*9.)) * 14.;
              float lane = (r - .51) * 27.;
              float density = ds * 21. * exp(-h*h);
              float absorb = exp(-density * 1.5 * exp(-lane*lane));
              transmission *= absorb;
              light = light * absorb + density * (vec3(.84,.58,.33) * .13 * exp(-3.*r) * (1. - smoothstep(.74, 1., r))
                + mix(blue, vec3(.87,.83,1.), .58) * .14 * exp(-ring*ring) * (1. + gas((p + uShape.w)*38.)));
            }
            continue;
          }
          vec3 q = p + uShape.w;
          float coarse = gas(q*5.) + .55*gas(q*13.);
          float cloud = coarse + .46*gas(q*32.) + .34*gas(q*78.) + .24*gas(q*180.);
          float bearing = atan(p.z, p.x) - uShape.z;
          float angle = bearing - uShape.y * log(1. + 3.*max(0., r - uBar));
          float a = uShape.x * angle + (uPatchy ? 5. : 1.35) * coarse + .55 * cloud;
          float arm = exp(2.3 * (cos(a) - 1.));
          float filament = exp(6. * (cos(a - 1.7 + 1.4*cloud) - 1.));
          float lane = exp(8. * (cos(a + .85 * sign(uShape.y)) - 1.));
          float rim = 1. - smoothstep(.55, 1.08, r + .09*coarse);
          float h = (p.y + .012 * coarse) * 42.;
          float density = exp(-h*h) * rim * ds * 22.;
          float wisps = exp((uPatchy ? 3.8 : 2.35) * cloud);
          if (uBar > 0.) {
            // An elongated cloud of older stars fades into the disk on both axes.
            float along = r * cos(bearing) / uBar;
            float across = (r * sin(bearing) + .018 * coarse) / (.29 * uBar);
            float glow = exp(-1.45 * along*along - across*across);
            light += density * glow * vec3(.31,.19,.095) * (1. + .42 * cloud);
            float blend = smoothstep(.48 * uBar, 1.18 * uBar, r);
            arm *= blend;
            filament *= blend;
            lane *= blend;
          }
          float absorb = exp(-density * (.13 + 2.6 * lane) * wisps);
          transmission *= absorb;
          light *= absorb;
          vec3 old = vec3(1.,.60,.32) * exp(-6.5*r);
          vec3 young = mix(blue, vec3(.69,.78,1.), .32*arm);
          young += vec3(1.,.07,.19) * smoothstep(.39,.83,cloud);
          light += density * (old * (.44 + .22 * cloud) +
            young * (.019 + .235 * arm + .052 * filament) * wisps * (.95 - .48*r));
        }
        gl_FragColor = vec4(light, 1. - transmission) * uGain;
      }`,
  }))
  // Stretch the sampled volume into a spheroid without changing the
  // thin disk geometry shared by the other profiles.
  if (kind === 'elliptical') mesh.scale.y = 4.8
  mesh.renderOrder = -5
  return mesh
}
function makeGalaxy(c) {
  const profile = galaxyFor(c.seed), r = rng(c.seed ^ 0x9105), N = 4200
  const elliptical = profile.kind === 'elliptical', ringed = profile.kind === 'ringed'
  const patchy = profile.kind === 'flocculent'
  const tint = lin(c.tint), disk = makeDisk(profile, tint)
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const radius = elliptical ? Math.min(.99, Math.hypot(gauss(r), gauss(r)) * .27)
      : ringed && r() < .55 ? .64 + gauss(r) * .052 : .035 + .96 * Math.pow(r(), .76)
    const field = !profile.arms || r() < .23
    const spread = patchy ? .24 : profile.kind === 'grand-design' ? .075 : .11
    const angle = field ? r() * Math.PI * 2 : armAngle(profile, radius, Math.floor(r() * profile.arms)) + gauss(r) * spread / (.16 + radius)
    pos.set([Math.cos(angle) * radius, gauss(r) * (elliptical ? .17 : field ? .045 : .017), Math.sin(angle) * radius], i * 3)
    const knot = !field && radius > profile.bar && r() < (patchy ? .085 : .035)
    const color = elliptical || radius < Math.max(.22, profile.bar) ? [1, .78, .5] : knot ? [1, .16, .34] : [.48, .72, 1]
    const intensity = (.095 + .72 * r() ** 4) * (1 - radius ** 3)
    col.set(color.map(v => v * intensity), i * 3)
    size[i] = knot ? .023 + r() * .018 : .005 + r() * .009
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    ...add, uniforms: { uPx, uRatio, uScale: { value: 1 }, uAlpha: { value: 1 }, uNear: { value: 1 }, uCap: { value: 28 } },
    vertexShader: `attribute vec3 aCol; attribute float aSize; uniform float uPx, uRatio, uScale, uAlpha, uNear, uCap; varying vec4 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.); float z = max(-mv.z, .001);
        gl_Position = projectionMatrix * mv;
        float s = aSize * uScale * uPx / z, a = uAlpha * smoothstep(uNear * .5, uNear * 2.2, z);
        if (s < 1.6) { a *= pow(s / 1.6, 1.75); s = 1.6; }
        float cap = uCap * uRatio; if (s > cap) { a *= (cap / s) * (cap / s); s = cap; } // seen from inside, its dust is the stars around you
        gl_PointSize = s;
        vCol = vec4(aCol, a);
      }`,
    fragmentShader: `varying vec4 vCol; void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vCol.rgb * vCol.a * pow(1. - d, 1.5), 1.); }`,
  }))
  points.frustumCulled = false
  const core = makeGlow(5, 0), group = new THREE.Group()
  group.rotation.set(c.tiltX, 0, c.tiltZ, 'XYZ')
  core.renderOrder = -6 // foreground dust can silhouette against the bulge
  group.add(disk, points)
  scene.add(group, core)
  const coreSize = patchy ? .23 : profile.kind === 'grand-design' ? .32 : .46
  return { group, points, disk, core, coreSize, h: 0, gain: 0, warm: [1, .73, .42] }
}
function stepGalaxies(s) {
  const seen = new Set(), ease = 1 - Math.exp(-s.dt * 4)
  scene.backgroundIntensity = lerp(scene.backgroundIntensity, s.level < 2 ? .24 : 1, ease)
  for (const c of s.clusters) {
    seen.add(c.project.path)
    let g = galaxies.get(c.project.path)
    if (!g) galaxies.set(c.project.path, (g = makeGalaxy(c)))
    const grow = swell(c.grow) * Math.min(1, c.grow * 2), R = c.gR * grow, mine = c === s.focusC
    g.group.position.set(c.center[0], c.center[1], c.center[2]); g.group.scale.setScalar(Math.max(1e-4, R))
    const brightness = c.inFrame || c.hot ? 1 : .52
    g.gain = lerp(g.gain, s.level === 0 ? brightness : mine ? (s.level === 1 ? .82 : 0) : .055, ease)
    const distance = camera.position.distanceTo(g.group.position) / Math.max(.001, R)
    const visible = Math.min(1, c.grow * 2, Math.max(0, (distance - .65) * 1.65))
    const gain = g.gain * visible
    g.disk.visible = gain > .003
    g.disk.material.uniforms.uGain.value = gain
    const u = g.points.material.uniforms
    u.uScale.value = R
    // inside a galaxy its dust steps back so its stars can be read; deeper in, it is a backdrop
    u.uAlpha.value = lerp(u.uAlpha.value, s.level === 0 ? brightness : mine ? (s.level === 1 ? .68 : .28) : .085, ease) * Math.min(1, c.grow * 2)
    u.uNear.value = s.level >= 2 && mine ? 14 : R * .08
    u.uCap.value = lerp(u.uCap.value, s.level >= 2 && mine ? 2.2 : 28, ease)
    // its core burns in the colour of what is going on inside it, and beats while something runs
    const live = c.running + c.waiting > 0
    g.h = lerp(g.h, live && s.level === 0 ? 1 : 0, 1 - Math.exp(-s.dt * (live ? 4 : 2)))
    if (live) g.hc = lin(c.waiting ? s.status.waiting : s.status.running)
    const beat = c.running ? .5 + .5 * Math.sin(s.time * 2.6 + c.seed) : .6, k = g.h * (.75 + .7 * beat), cu = g.core.material.uniforms
    cu.uColor.value.set(g.warm[0] + (g.hc ? g.hc[0] * k * 2.2 : 0), g.warm[1] + (g.hc ? g.hc[1] * k * 2.2 : 0), g.warm[2] + (g.hc ? g.hc[2] * k * 2.2 : 0))
    cu.uGain.value = gain * gain * (1.05 + .25 * g.h)
    cu.uSize.value = R * (g.coreSize + g.h * (.17 + .07 * beat))
    g.core.position.copy(g.group.position)
  }
  for (const [path, g] of galaxies) if (!seen.has(path)) { scene.remove(g.group, g.core); g.disk.material.dispose(); g.points.geometry.dispose(); g.points.material.dispose(); g.core.material.dispose(); galaxies.delete(path) }
}

// ───────────────────────── main.js's own points
let sprites, spriteData = new Float32Array(10 * 4096)
function spriteGeometry() {
  const ib = new THREE.InterleavedBuffer(spriteData, 10); ib.setUsage(THREE.DynamicDrawUsage)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(ib, 4, 3)); g.setAttribute('aMisc', new THREE.InterleavedBufferAttribute(ib, 3, 7))
  g.userData.ib = ib
  return g
}
function makeSprites() {
  sprites = new THREE.Points(spriteGeometry(), new THREE.ShaderMaterial({
    ...contrast, uniforms: { uPx, uRatio, ...surfaceUniforms },
    // kinds: 1 star (core, halo, spikes) · 2 soft point · 3 glow (softer) · 4 hot point · 5 city halo
    vertexShader: `attribute vec4 aCol; attribute vec3 aMisc; uniform float uPx, uRatio; varying vec4 vCol; varying float vKind;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.); float z = max(-mv.z, .001);
        // Lift the halo toward the eye so the sloping surface doesn't slice it in half.
        if (aMisc.z > 4.5) mv.xyz *= 1. - min(.15, .035 / z);
        gl_Position = projectionMatrix * mv;
        float s = aMisc.x * uPx / z; if (aMisc.z < 1.5) s *= 2.25;
        gl_PointSize = clamp(s, 1., 220.);
        vCol = vec4(pow(aCol.rgb, vec3(2.2)), aCol.a); vKind = aMisc.z;
      }`,
    fragmentShader: `${SURFACE} varying vec4 vCol; varying float vKind;
      void main() {
        vec2 q = gl_PointCoord - .5; float d = length(q) * 2.; if (d > 1.) discard;
        float m;
        if (vKind < 1.5) {
          float rays = exp(-abs(q.x) * 130.) + exp(-abs(q.y) * 130.);
          m = 5. * exp(-210. * d*d) + .34 * exp(-25. * d*d) + (.09 + .83 * rays) * pow(1. - d, 3.);
        }
        else if (vKind < 2.5) m = pow(1. - d, 1.8);
        else if (vKind < 3.5 || vKind > 4.5) m = pow(1. - d, 2.4) * .9;
        else m = smoothstep(.34, 0., d) * 2.6 + pow(1. - d, 2.) * .6;
        // Premultiplied blending with zero alpha keeps stars additive.
        float bright = vKind > 3.5 ? surfaceBrightness() : 0.;
        float footprint = vKind > 4.5 ? .52 * exp(-4.5*d*d) : .74 * exp(-4.5*d*d);
        float shade = bright * footprint * smoothstep(0., .30, vCol.a);
        vec3 tint = mix(vCol.rgb, pow(vCol.rgb,vec3(1.65)),bright);
        gl_FragColor = vec4(tint * vCol.a * m * (1. - .81 * bright), shade);
      }`,
  }))
  sprites.frustumCulled = false
  sprites.renderOrder = 1
  scene.add(sprites)
}
export function spriteBuf(n) {
  if (spriteData.length < n * 10) { spriteData = new Float32Array(n * 20); sprites.geometry.dispose(); sprites.geometry = spriteGeometry() }
  return spriteData
}
// ───────────────────────── the sun: the session you are inside
let sun, corona, glare
function makeSun() {
  sun = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.ShaderMaterial({
    uniforms: { uTime, uDetail: { value: 1 }, uOpacity: { value: 1 }, uColor: { value: new THREE.Vector3(1, .8, .5) }, uGain: { value: 1 } },
    vertexShader: `varying vec3 vObj, vN, vW; void main() { vObj = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime, uGain, uOpacity, uDetail; uniform vec3 uColor; varying vec3 vObj, vN, vW; ${NOISE}
      void main() {
        vec3 n = normalize(vObj); float t = uTime * .04;
        float g = fbm(n * 7. + vec3(0., t, 0.)), g2 = fbm(n * 16. - vec3(t * 1.7, 0., t));
        float spots = smoothstep(.6, .74, fbm(n * 3.2 + vec3(5., t * .3, 0.)));
        float ndv = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.);
        vec3 col = uColor * (.9 + 2.6 * g * g2) * (.5 + .5 * sqrt(ndv)) * (1. - .55 * spots);
        col += vec3(1., .92, .75) * pow(g2, 3.) * 1.6 + uColor * pow(1. - ndv, 2.) * .6;
        // Dissolve the sharp limb and sunspots into a soft, luminous core
        // while the sun is still bright enough to bloom.
        vec3 core = mix(uColor, vec3(1.), .28) * (1.45 + .65 * ndv);
        float edge = mix(smoothstep(0., .93, ndv * ndv), 1., uDetail);
        gl_FragColor = vec4(mix(core, col, uDetail) * uGain, uOpacity * edge);
      }`,
  }))
  corona = makeGlow(4.5, .16); glare = makeGlow(6, .3)
  sun.visible = corona.visible = glare.visible = false
  scene.add(sun, corona, glare)
}
const light = new THREE.Vector3(1, 0, 0) // from the world you are over, toward its sun
function stepSun(s) {
  const on = !!(s.sun && s.sun.amt > .01) // a real false: three.js hides only what is exactly false, and draws a null
  const { detail, disk, halo } = sunTransition(s.deep)
  sun.visible = on && disk > 0
  corona.visible = on && halo > 0
  glare.visible = on && !!s.focusP && s.deep > .55
  if (!on) return
  const c = lin(s.sun.color), p = s.sun.pos, beat = s.sun.live ? Math.sin(s.time * 2.4) * .05 : 0
  // Keep the disk at orbital scale while it fades into the horizon light.
  sun.material.uniforms.uDetail.value = detail
  sun.material.uniforms.uOpacity.value = disk
  sun.material.transparent = detail < 1
  sun.material.depthWrite = detail === 1
  sun.position.set(p[0], p[1], p[2]); sun.scale.setScalar(Math.max(1e-4, SUN_R * s.sun.amt))
  sun.material.uniforms.uColor.value.set(c[0], c[1], c[2]); sun.material.uniforms.uGain.value = 1.2 + beat * 3
  corona.position.copy(sun.position)
  const cu = corona.material.uniforms
  cu.uColor.value.set(c[0], c[1], c[2]); cu.uGain.value = .55 * s.sun.amt * halo; cu.uSize.value = SUN_R * (5.5 + beat * 8) * s.sun.amt
  if (glare.visible) {
    const f = s.focusP.pos, gu = glare.material.uniforms
    glare.position.set(f[0] + light.x * 40, f[1] + light.y * 40, f[2] + light.z * 40)
    gu.uColor.value.set(c[0], c[1], c[2])
    gu.uGain.value = 2.2 * THREE.MathUtils.smoothstep(s.deep, .55, 1)
    gu.uSize.value = 26
  }
}

// ───────────────────────── planets: one per prompt
const sphere = new THREE.SphereGeometry(1, 72, 48), moonGeo = new THREE.SphereGeometry(1, 20, 14), ringGeo = new THREE.RingGeometry(1.4, 2.25, 96, 1)
const circle = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 193 }, (_, i) => new THREE.Vector3(Math.cos(i / 192 * 6.2831853), 0, Math.sin(i / 192 * 6.2831853))))
const PLANET_VS = `varying vec3 vObj, vN, vW; void main() { vObj = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
// The visible ring and its shadow sample the same bands in planet radii.
// Filter fine divisions once they fall below a pixel in the system view.
const RING_BANDS = `
uniform vec2 uRing; // width, phase
float bands(float radius) {
  float t = (radius - 1.4) / max(.001, uRing.x);
  float pixel = fwidth(t);
  float broad = .5 + .5 * sin(t * 40. + uRing.y);
  float fine = sin(t * 224. + uRing.y) * (1. - smoothstep(.004,.027,pixel));
  float gap = smoothstep(.009,.024 + pixel,abs(t - .68));
  float edge = smoothstep(0.,.06,t) * (1. - smoothstep(.91,1.,t));
  float detail = (.27 + .46 * broad + .12 * fine) * (.74 + .26 * sin(t * 11. + 2. * uRing.y)) * gap;
  return edge * mix(detail,.36,smoothstep(.04,.16,pixel));
}`
const RING_FS = `
uniform vec3 uColor, uL, uCenter;
uniform float uRadius, uDim, uOpacity, uDeep;
varying vec3 vW;
${RING_BANDS}
void main() {
  vec3 p = (vW - uCenter) / uRadius;
  // Only the half behind the globe can fall into its shadow.
  float sunward = dot(p,uL);
  float clearance = length(p - min(0.,sunward) * uL);
  float penumbra = .025 + min(.08,fwidth(clearance));
  float lit = smoothstep(1. - penumbra,1. + penumbra,clearance);
  // Continue the viewing ray past this fragment. If it grazes or hits
  // terrain, thin the foreground ice without fading the sky behind it.
  vec3 ray = normalize(vW - cameraPosition);
  float miss = length(p - min(0.,dot(p,ray)) * ray);
  float behind = smoothstep(.95,1.18,miss);
  float nearFade = smoothstep(.03,.4,length(cameraPosition - vW) / uRadius);
  float coverage = mix(1., (.13 + .87 * behind) * nearFade, uDeep);
  vec3 color = mix(uColor,vec3(.84,.81,.76),.28) * mix(vec3(.06,.08,.14),vec3(1.),lit);
  gl_FragColor = vec4(color * uDim, bands(length(p)) * coverage * uOpacity);
}`
// A south-centred equal-area projection keeps the route continuous across
// longitude wraps. Its only singularity is at the unpopulated north pole.
const PROJECT_CITY = `
  vec2 cityUV(vec3 n) {
    return .5 + n.xz * inversesqrt(max(.0001,8. * (1. - n.y)));
  }`
const urban = new THREE.WebGLRenderTarget(1024, 1024, { format: THREE.RedFormat, depthBuffer: false })
const landUse = new THREE.Scene()
const PLANET_FS = `
${PROJECT_CITY}
uniform sampler2D uUrban;
uniform float uSettlement;
uniform vec3 uAxis;
${RING_BANDS}
uniform float uComplete, uType, uDim, uOpacity, uDeep, uTime, uTilt;
uniform vec3 uL, uA, uB, uC, uAtm, uOffset, uTerrain, uWeather;
varying vec3 vObj, vN, vW;
${NOISE}

// A shallow basin with a raised rim in each occupied cell of a 3D lattice.
float craters(vec3 p) {
  vec3 cell = floor(p), f = fract(p);
  vec3 center = .28 + .44 * vec3(hash31(cell), hash31(cell+3.), hash31(cell+9.));
  float d = length(f - center) / (.11 + .14 * hash31(cell+16.));
  return .32 * (1. - smoothstep(.0, .19, abs(d-.88))) - .42 * (1. - smoothstep(.44,.86,d));
}
void main() {
  vec3 n = normalize(vObj);
  float cs = cos(uTilt), sn = sin(uTilt);
  vec3 q = vec3(cs*n.x - sn*n.y, sn*n.x + cs*n.y, n.z);
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  float freq = uTerrain.x, sea = uTerrain.y, iceLine = uTerrain.z;
  float density = uWeather.x, clouds = uWeather.y, drift = uTime * uWeather.z;
  vec3 p = q * freq + uOffset;
  float h = fbm(p), detail = fbm(p * 3.6);
  h += (detail - .5) * .18;
  float relief = h + .26 * detail, spec = 0., water = 0.;
  vec3 alb, emission = vec3(0.);
  if (uType < .5) {
    float crater = craters(p * 1.65) + .55 * craters(p * 4.7);
    relief += .65 * crater;
    alb = mix(uA, uB, smoothstep(.29,.71,h + crater)) * (.65 + detail);
    alb = mix(alb, uC, smoothstep(.13,.4,crater));
  } else if (uType < 1.5 || (uType > 5.5 && uType < 6.5)) {
    float land = smoothstep(sea-.006, sea+.008, h);
    vec3 shallows = uType > 5.5 ? uB : vec3(.025,.46,.49);
    vec3 ocean = mix(uA * (.32 + detail), shallows, smoothstep(sea-.12, sea, h));
    vec3 soil = uType > 5.5 ? uC : mix(uB, uC, smoothstep(sea+.05,sea+.22,h));
    soil = mix(vec3(.93,.81,.53), soil * (.52 + detail), smoothstep(sea, sea+.018, h));
    float ice = smoothstep(iceLine-.04, iceLine+.035, abs(q.y) + (detail-.5)*.22);
    alb = mix(mix(ocean, soil, land), vec3(.82,.93,1.), ice);
    water = (1. - land) * (1. - ice); spec = water;
  } else if (uType < 2.5) {
    float dunes = sin(130. * (q.y + .22 * h) + 9. * detail);
    float canyon = 1. - smoothstep(.003,.027,abs(h-sea));
    relief += .015 * dunes - .2 * canyon;
    alb = mix(uA, uB, smoothstep(.28,.66,h)) * (1. + .09*dunes - .55*canyon);
    alb = mix(alb,uC,smoothstep(.56,.8,detail) * .84);
  } else if (uType < 3.5) {
    float shelf = abs(detail + .28 * h - .64);
    alb = mix(uA, mix(uB,uC,smoothstep(.32,.66,h)), smoothstep(.0,.045,shelf));
    spec = .5;
    emission = uAtm * .095 * (1. - smoothstep(.0,.014,shelf));
  } else if (uType < 4.5) {
    // A tilted belt system with turbulent shear and an elliptical storm.
    vec2 eye = vec2(q.x * .68, q.y - .24 * sin(uOffset.x));
    float storm = length(eye) + .04 * (detail-.5);
    float vortex = (1. - smoothstep(.04,.25,storm)) * smoothstep(.35,.65,q.z);
    float lat = q.y + .065 * (detail-.5) + .18 * (h-.5);
    float bands = sin(lat * (13. + freq * 6.)) + .36 * sin(lat * 103.);
    alb = mix(uA,uB,smoothstep(-.82,.72,bands));
    alb = mix(alb,uC,smoothstep(.56,.79,detail) * .75);
    alb = mix(alb,mix(uA,uC,.5 + .48 * cos(85.*storm + detail*5.)),vortex);
    relief = .6; water = 1.;
  } else if (uType < 5.5) {
    float lava = (1. - smoothstep(.0,.026,abs(h-sea))) * smoothstep(.39,.62,detail);
    alb = mix(uA,uB,smoothstep(.24,.76,h));
    emission = mix(uC,vec3(1.,.42,.04),.55) * lava * .52;
  } else {
    float veins = smoothstep(.56,.72,detail) * (1. - smoothstep(.015,.09,abs(h-sea)));
    alb = mix(uA,uB,smoothstep(.33,.72,h + .18 * sin(24.*detail)));
    emission = uC * veins * (1. + .18 * sin(uTime * .6 + h*24.));
    spec = .28;
  }
  float town = 0., clearing = 0.;
  if (uSettlement > 0. && n.y < .85) {
    float coverage = texture2D(uUrban,cityUV(n)).r;
    // Break up the outskirts with terrain detail fixed to this world.
    float grain = coverage > .0 ? vnoise(n * 132. + uOffset) : .5;
    town = smoothstep(.0,.94,coverage * (.58 + .42 * detail + .36 * grain)) * uSettlement;
    clearing = smoothstep(.0,.36,coverage) * uSettlement;
  }
  if (clouds > .01) {
    vec3 wind = vec3(q.x*cos(drift) - q.z*sin(drift),q.y,q.z*cos(drift) + q.x*sin(drift));
    float cloud = smoothstep(.46,.71,fbm(wind * 5. + uOffset.zyx + .45 * h)) * clouds;
    cloud *= 1. - .83 * clearing;
    alb = mix(alb,vec3(.96,.97,1.),cloud);
    spec *= 1. - cloud;
    emission *= 1. - cloud;
  }
  float ndl = dot(N, uL), ndv = clamp(dot(N,V),0.,1.);
  float day = smoothstep(-.02 - .14*density,.16 + .19*density,ndl);
  if (uRing.x > 0.) {
    // Intersect the ray towards the star with the tilted equatorial plane.
    float elevation = dot(uAxis,uL);
    float distanceToRing = -dot(uAxis,N) / (abs(elevation) < .001 ? .001 : elevation);
    float shadow = bands(length(N + distanceToRing * uL));
    day *= 1. - shadow * step(0.,distanceToRing) * smoothstep(.001,.05,abs(elevation));
  }
  vec3 col = alb * (day * 1.3 + .1);
  if (uDeep > .001) {
    relief += .072 * fbm(p * 24.);
    // Terrain slope is local to the globe, independent of orbital radius.
    vec3 dx = .5 * dFdx(N), dy = .5 * dFdy(N);
    vec3 slope = dFdx(relief) * cross(dy, N) + dFdy(relief) * cross(N, dx);
    vec3 rock = normalize(N - .009 * slope / max(1e-9, abs(dot(dx, cross(dy, N)))));
    float diffuse = mix(max(0.,dot(rock,uL)), max(0.,ndl), water);
    vec3 night = (vec3(.009,.016,.037) + .088 * alb) * (.38 + relief);
    vec3 sunlight = mix(vec3(1.),vec3(1.,.73,.54),density * (1. - smoothstep(.0,.38,ndl)));
    col = mix(col, night + alb * sunlight * diffuse * day * 1.4, uDeep);
  }
  col += spec * pow(max(dot(N,normalize(uL+V)),0.),70.) * 1.4 * day;
  // Roll off highlights without clipping individual colour channels.
  col *= 1. - .20 * uDeep;
  col += uAtm * density * pow(1. - ndv,3.) * (day + .16 + uDeep * .45) * (1. - .72 * clearing);
  if (uDeep > .001) {
    float luminance = dot(col,vec3(.2126,.7152,.0722));
    float excess = max(0.,luminance - .27);
    col /= 1. + uDeep * 1.55 * excess * excess / (.12 + excess);
    // Keep terrain variation between blocks. Leave night-side shadows alone.
    float built = town * smoothstep(.045,.32,luminance);
    col = mix(col, col * vec3(.27,.30,.36) + vec3(.009,.014,.023), built);
    emission *= 1. - .60 * town * day;
  }
  // At system scale the real city is subpixel and may be on the far side.
  // Use a small cluster of gold lights on the visible disk as its map symbol.
  if (uComplete > 0.) {
    vec2 q = (mat3(viewMatrix) * N).xy - vec2(.23,-.20);
    float footprint = exp(-9. * dot(q,q));
    float lights = exp(-56. * dot(q,q));
    for (int i = 0; i < 5; i++) {
      float a = float(i) * 2.4 + uTilt;
      vec2 block = q + vec2(sin(a),cos(a)) * (.15 + .047 * float(i));
      lights += .68 * exp(-125. * dot(block,block));
    }
    col *= 1. - .68 * footprint * uComplete;
    emission += vec3(1.,.45,.07) * (lights * 2.2 + .26 * footprint) * uComplete;
  }
  gl_FragColor = vec4((col + emission) * uDim, uOpacity);
}`
// Each failure gets a small curved patch, tangent to its call's location. Work
// stays proportional to the area of the cracks, even on a very large planet.
const scarMaterial = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `
    attribute vec3 aSite;
    attribute vec2 aFault;
    varying vec2 vP, vFault;
    void main() {
      vec3 axis = abs(aSite.y) < .93 ? vec3(0.,1.,0.) : vec3(1.,0.,0.);
      vec3 east = normalize(cross(axis,aSite)), north = cross(aSite,east);
      vP = position.xy; vFault = aFault;
      vec3 n = normalize(aSite + .225 * (east*vP.x + north*vP.y));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(1.002 * n, 1.);
    }`,
  fragmentShader: `
    varying vec2 vP, vFault;
    ${NOISE}
    void main() {
      float r = length(vP), seed = vFault.x;
      float envelope = vFault.y * (1. - smoothstep(.58,1.,r));
      float width = max(.012, .48 * fwidth(r));
      if (envelope < .001) discard;
      // Warp radial fault lines with two scales of noise. The shorter
      // secondary fissures branch off partway down each arm.
      float jitter = .21 * (vnoise(vec3(vP * 9.,seed)) - .5)
                   + .072 * (vnoise(vec3(vP * 24.,seed)) - .5);
      float theta = atan(vP.y,vP.x) + seed;
      float primary = sin(theta * 2.5 + .31 * sin(theta + seed)) * r * .4;
      float d = abs(primary + jitter);
      if (r > .31) d = min(d,abs(primary + jitter - .43 * (r - .31)) + .009);
      float core = 1. - smoothstep(.0, width * 1.7, d);
      float glow = exp(-d * 19.);
      vec3 color = vec3(.51,.008,.01) * glow + vec3(3.6,.21,.055) * core;
      gl_FragColor = vec4(color, envelope * min(1.,glow + core));
    }`,
})
function scarMesh(count) {
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2, 10, 10))
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 5), 5)
  data.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('aSite', new THREE.InterleavedBufferAttribute(data, 3, 0))
  geometry.setAttribute('aFault', new THREE.InterleavedBufferAttribute(data, 2, 3))
  geometry.instanceCount = 0
  return new THREE.Mesh(geometry, scarMaterial)
}
function stepScars(o, p) {
  if (!p.scars.length) {
    if (o.scars) o.scars.visible = false
    return
  }
  if (!o.scars || o.scars.geometry.attributes.aSite.count < p.scars.length) {
    if (o.scars) { o.mesh.remove(o.scars); o.scars.geometry.dispose() }
    o.scars = scarMesh(p.scars.length * 2)
    o.mesh.add(o.scars)
  }
  const data = o.scars.geometry.attributes.aSite.data
  let i = 0
  for (const scar of p.scars) {
    if (!scar.call.fracture) continue
    data.array.set(scar.normal, i)
    data.array[i + 3] = scar.seed
    data.array[i + 4] = scar.call.fracture * p.opacity
    i += 5
  }
  o.scars.visible = i > 0
  o.scars.geometry.instanceCount = i / 5
  data.needsUpdate = true
}

const planets = new Map()
function makePlanet(world) {
  const vector = values => ({ value: new THREE.Vector3(...values) })
  const uniforms = {
    uUrban: { value: urban.texture }, uSettlement: { value: 0 },
    uComplete: { value: 0 }, uRing: { value: new THREE.Vector2(world.rings ? .85 * world.ringWidth : 0, world.ringPhase) },
    uAxis: vector([0, 1, 0]),
    uTime, uOpacity: { value: 1 }, uType: { value: world.type }, uTilt: { value: world.tilt },
    uDim: { value: 1 }, uDeep: { value: 0 }, uL: vector([1, 0, 0]),
    uA: vector(world.low), uB: vector(world.high), uC: vector(world.accent), uAtm: vector(world.atmosphere),
    uOffset: vector(world.offset), uTerrain: vector([world.frequency, world.sea, world.ice]),
    uWeather: vector([world.density, world.cloud, world.drift]),
  }
  const mesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VS, fragmentShader: PLANET_FS }))
  const ring = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uRing: uniforms.uRing, uL: uniforms.uL, uDeep: uniforms.uDeep, uOpacity: uniforms.uOpacity,
      uCenter: { value: mesh.position }, uRadius: { value: 1 }, uDim: { value: 1 }, uColor: vector(world.ringColor),
    },
    vertexShader: PLANET_VS, fragmentShader: RING_FS,
  }))
  ring.rotation.set(-Math.PI / 2, 0, -world.tilt, 'ZXY')
  mesh.add(ring)
  // a moon for each agent the prompt sent out: bare rock, lit by the same sun
  const mu = {
    ...uniforms, uSettlement: { value: 0 }, uComplete: { value: 0 }, uRing: { value: new THREE.Vector2() }, uOffset: vector(world.offset.map(v => v + 31)), uType: { value: 0 },
    uDeep: { value: 0 }, uA: vector([.16, .15, .14]), uB: vector([.56, .53, .5]), uWeather: vector([0, 0, 0]),
  }
  const moonMat = new THREE.ShaderMaterial({ uniforms: mu, vertexShader: PLANET_VS, fragmentShader: PLANET_FS })
  const moons = Array.from({ length: 4 }, () => new THREE.Mesh(moonGeo, moonMat))
  const orbit = new THREE.Line(circle, new THREE.LineBasicMaterial({ ...add, color: 0x6f8fd8, opacity: 0 }))
  orbit.frustumCulled = false
  const o = { mesh, ring, moons, moonMat, orbit, key: world.key, deep: 0, yaw: 0 }
  scene.add(mesh, orbit, ...moons)
  planets.set(world.key, o)
  return o
}
function dropPlanet(id, o) {
  scene.remove(o.mesh, o.orbit, ...o.moons)
  o.mesh.material.dispose(); o.ring.material.dispose(); o.moonMat.dispose(); o.orbit.material.dispose()
  o.scars?.geometry.dispose()
  planets.delete(id)
}
function stepPlanets(s) {
  atmosphere.visible = !!s.focusP
  const seen = new Set(), star = s.sun ? s.sun.pos : null
  if (s.level >= 2 && star) for (const p of s.prompts) {
    const world = p.world
    seen.add(world.key)
    const o = planets.get(world.key) || makePlanet(world), k = planetOf(p), u = o.mesh.material.uniforms
    // Detail varies with altitude. Physical size is shared by both views.
    const mine = p === s.focusP
    o.deep = mine ? s.deep : Math.min(o.deep, s.deep)
    const g = swell(p.grow) * Math.min(1, p.grow * 2), R = planetRadius(p), dim = mine ? lerp(p.alpha, 1, o.deep) : p.alpha
    // Fade coverage rather than darkening an opaque silhouette. The focused
    // world keeps writing depth so its far-side trails stay occluded.
    const opacity = u.uOpacity.value = p.opacity
    for (const material of [o.mesh.material, o.moonMat]) {
      material.transparent = opacity < 1
      material.depthWrite = opacity === 1
    }
    o.mesh.visible = g > .01 && dim > .02 && opacity > .001
    o.mesh.position.set(p.pos[0], p.pos[1], p.pos[2]); o.mesh.scale.setScalar(Math.max(1e-5, R))
    // The terrain, rings, moons, atmosphere and glare share one sun.
    u.uL.value.fromArray(sunlight(p))
    if (mine) {
      light.copy(u.uL.value)
      atmosphere.position.copy(o.mesh.position)
      atmosphere.scale.setScalar(R * 1.09)
      atmosphere.material.uniforms.uFade.value = o.deep * world.density
      atmosphere.material.uniforms.uTint.value.copy(u.uAtm.value)
    }
    // a little dimmed once you are down at it, so what is built on it stands out
    u.uSettlement.value = mine && s.cities.length ? o.deep : 0
    u.uComplete.value = p.complete ? (1 - s.deep) ** 2 : 0
    u.uDim.value = dim * lerp(1, world.type === 3 ? .62 : .85, o.deep); u.uDeep.value = o.deep
    // Terrain, rings and scars share local coordinates with the route.
    if (mine) o.yaw = p.yaw || 0
    o.mesh.rotation.y = -o.yaw
    if (o.mesh.visible) stepScars(o, p)
    o.ring.visible = world.rings
    if (world.rings) {
      // Transform the actual ring normal along with the planet, including replay yaw.
      u.uAxis.value.set(0, 0, 1).applyQuaternion(o.ring.quaternion).applyQuaternion(o.mesh.quaternion)
      o.ring.material.uniforms.uRadius.value = o.mesh.scale.x
      o.ring.material.uniforms.uDim.value = dim
    }
    o.moons.forEach((m, i) => {
      m.visible = o.mesh.visible && i < k.moons
      if (!m.visible) return
      const a = s.time * (.09 + i * .03) + world.ringPhase + i * 2.1
      // Ease the focused planet’s moons clear of the surface camera.
      const d = R * (lerp(2.7, 6, o.deep) + i * .75)
      m.position.set(p.pos[0] + Math.cos(a) * d, p.pos[1] + Math.sin(a * .7 + i) * d * .12, p.pos[2] + Math.sin(a) * d)
      m.scale.setScalar(R * (.2 - i * .025))
    })
    // its orbit: brightest for the newest prompts, gone once you are down at a world
    const rr = Math.hypot(p.pos[0] - star[0], p.pos[2] - star[2]), want = s.systemAlpha * (.1 + .5 * Math.exp(-p.k / 6)) * Math.min(1, p.grow * 2) * (p === s.hover ? 1.8 : 1)
    o.orbit.material.opacity = Math.min(s.systemAlpha, lerp(o.orbit.material.opacity, want, .1))
    o.orbit.visible = o.orbit.material.opacity > .01
    o.orbit.position.set(star[0], star[1], star[2]); o.orbit.scale.setScalar(Math.max(1e-4, rr))
  }
  for (const [id, o] of planets) if (!seen.has(id)) dropPlanet(id, o)
}

// The back of a slightly larger sphere is visible only beyond the solid planet's limb.
let atmosphere, trails
function makeTrails() {
  atmosphere = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    ...add, side: THREE.BackSide, uniforms: { uL: { value: light }, uTint: { value: new THREE.Vector3() }, uFade: { value: 0 } },
    vertexShader: PLANET_VS,
    fragmentShader: `uniform vec3 uL, uTint; uniform float uFade; varying vec3 vN, vW;
      void main() {
        vec3 N = normalize(vN);
        float edge = dot(N, normalize(vW - cameraPosition));
        float haze = pow(smoothstep(.04, .45, edge), 3.);
        float sun = smoothstep(-.48, .75, dot(N, uL));
        gl_FragColor = vec4(uTint * haze * (.19 + 1.25 * sun) * uFade, 1.);
      }`,
  }))
  trails = new THREE.Mesh(trailGeometry(64), new THREE.ShaderMaterial({
    ...contrast, side: THREE.DoubleSide, uniforms: { uTime, uFinale: { value: -1 }, uCount: { value: 1 }, ...surfaceUniforms },
    vertexShader: `
      uniform float uTime, uFinale, uCount;
      varying float vDistance;
      attribute vec3 aStart, aEnd;
      attribute vec4 aPath;
      attribute float aIndex;
      varying vec2 vUV; varying vec3 vStyle;
      void main() {
        float t = uv.x * aPath.x, height = uv.y * 2. - 1.;
        float branch = aPath.y, phase = aPath.z;
        vec3 n = normalize(mix(aStart, aEnd, t));
        vec3 tangent = cross(aStart, aEnd);
        vec3 side = tangent / max(length(tangent), .00001);
        float radius = mix(length(aStart), length(aEnd), t);
        float arch = sin(3.14159 * t);
        float wave = sin(phase + t * 3. + uTime * .7) * (1. - smoothstep(1.6,3.,uFinale));
        vDistance = (aIndex - 1. + t) / uCount;
        vec3 p = n * (radius + arch * (.002 + branch * .009));
        p += side * (mix(.014,.007,branch) * height + arch * (.006 * sin(phase) + branch * .008 * wave));
        // The luminous base of the curtain follows the calls, its upper fringe sways.
        p += branch * height * (.052 * n + .029 * side) * (1. + .18 * wave);
        vUV = vec2(t, height); vStyle = aPath.yzw;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `${SURFACE}
      uniform float uTime, uFinale, uCount;
      varying float vDistance;
      varying vec2 vUV; varying vec3 vStyle;
      void main() {
        float x = vUV.x, h = vUV.y, d = abs(h), phase = vStyle.y;
        float pulse = pow(.5 + .5 * cos(x * 5. - uTime * 2.4 + phase), 8.);
        float calm = smoothstep(1.6,3.,uFinale);
        pulse = mix(pulse, .22, calm);
        float bright = surfaceBrightness();
        float shade = 0.;
        float width = clamp(.64 * fwidth(h), .10, .38);
        float core = exp(-d*d / (width*width));
        float haze = .13 * exp(-d*d * 9.);
        vec3 tint = mix(vec3(.48,.69,1.), vec3(.025,.32,1.), bright);
        vec3 glow = tint * (core + haze) * (.57 + .64 * pulse);
        if (vStyle.x < .5) {
          // A dark bed, blue carriageway and a thin luminous centre. Keep
          // the night route and the elevated agent ribbons independent.
          float bed = exp(-3.6*d*d);
          float lane = exp(-d*d / (width*width + .052));
          shade = .94 * bright * bed;
          vec3 highway = vec3(.006,.017,.046) * bed + vec3(.012,.13,.65) * lane
                       + vec3(.21,.61,.88) * core * (.57 + .48 * pulse);
          glow = mix(glow, highway, bright);
        } else {
          float rays = .72 + .18 * sin(x * 47. + phase + uTime) + .1 * sin(x * 93. - uTime);
          rays = mix(rays, .8, calm);
          tint = mix(vec3(.035,1.,.68), vec3(.48,.18,1.), smoothstep(-.15,.72,h));
          glow = .62 * tint * rays * (exp(-d * 18.) + .51 * pow(1. - d, 2.)) * (.88 + pulse);
        }
        // Route distance runs continuously from the first city to the capital.
        if (vStyle.x < .5 && uFinale > .7 && uFinale < 1.7) {
          float delta = vDistance - (uFinale - .8) / .8;
          glow += vec3(2.5,1.25,.32) * exp(-200.*delta*delta - 14.*d*d);
        }
        gl_FragColor = vec4(glow * vStyle.z, shade * min(1.,vStyle.z));
      }`,
  }))
  trails.frustumCulled = false
  scene.add(atmosphere)
  network.add(trails)
}
function trailGeometry(count) {
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 16, 1))
  const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 11), 11)
  ib.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('aStart', new THREE.InterleavedBufferAttribute(ib, 3, 0))
  g.setAttribute('aEnd', new THREE.InterleavedBufferAttribute(ib, 3, 3))
  g.setAttribute('aPath', new THREE.InterleavedBufferAttribute(ib, 4, 6))
  g.setAttribute('aIndex', new THREE.InterleavedBufferAttribute(ib, 1, 10))
  g.instanceCount = 0
  return g
}
function stepTrails(s) {
  trails.visible = !!s.focusP && s.chain.length > 1
  if (!trails.visible) return
  trails.material.uniforms.uFinale.value = s.focusP.finale
  trails.material.uniforms.uCount.value = Math.max(1, s.focusP.nextIndex - 1)
  trails.position.set(...s.focusP.pos)
  trails.scale.setScalar(s.scale)
  trails.rotation.y = -s.focusP.yaw
  if (trails.geometry.attributes.aStart.count < s.chain.length) {
    trails.geometry.dispose()
    trails.geometry = trailGeometry(s.chain.length * 2)
  }
  const ib = trails.geometry.attributes.aStart.data
  let i = 0
  for (const t of s.chain) {
    if (!t.prev || !t.gain) continue
    ib.array.set(t.prev.rel, i); ib.array.set(t.rel, i + 3)
    ib.array[i + 6] = t.progress
    ib.array[i + 7] = t.up ? 1 : 0
    ib.array[i + 8] = t.phase
    ib.array[i + 9] = t.gain * t.prev.progress
    ib.array[i + 10] = t.index
    i += 11
  }
  trails.geometry.instanceCount = i / ib.stride
  ib.clearUpdateRanges(); ib.addUpdateRange(0, i); ib.needsUpdate = true
}

// Each short street joins two points on the globe. Expand it in view space
// so even a subpixel road has a soft edge, with a brighter window at its end.
// Splat one soft block per street into a shared atlas before shading the
// planet. Max blending prevents dense capitals from accumulating black halos.
let streets, streetShade, blocks, settledCities
const STREET_GROWTH = `
  float streetGrowth(vec3 age, float arrival) {
    float growth = max(smoothstep(0.,.27,age.x - arrival),
                       smoothstep(0.,.32,age.y - .205 * arrival));
    if (age.z < .5) return growth;
    float expansion = smoothstep(0.,.24,age.y - .56 * clamp(arrival / 3.7,0.,1.));
    return max(age.z < 1.5 ? growth : 0., expansion);
  }`
function makeBlocks() {
  blocks = new THREE.Mesh(streets.geometry, new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `
      ${PROJECT_CITY}
      ${STREET_GROWTH}
      attribute vec3 aStart, aEnd, aAge;
      attribute vec4 aTiming, aColor;
      varying vec2 vOffset;
      varying float vStrength;
      void main() {
        vec2 start = cityUV(normalize(aStart)), end = cityUV(normalize(aEnd));
        float growth = streetGrowth(aAge,aTiming.y);
        vStrength = growth * clamp(aColor.a,0.,1.) * (.68 + .32 * aTiming.w);
        // Correct for projection stretch along and across meridians.
        vec3 n = normalize(aStart + aEnd);
        vec2 radial = length(n.xz) > .001 ? normalize(n.xz) : vec2(1.,0.);
        vec2 east = vec2(-radial.y,radial.x);
        float lat = sqrt(.5 * (1. - n.y));
        vec2 extent = .25 * vec2(lat,1. / lat);
        vec2 delta = end - start;
        vec2 span = vec2(dot(delta,radial),dot(delta,east)) / extent;
        float radius = .023 + .014 * aTiming.w;
        vOffset = uv * 2. - 1.;
        vec2 size = radius + .5 * abs(span);
        vec2 pad = size * extent * vOffset;
        gl_Position = vec4(start + end - 1. + 2. * (pad.x * radial + pad.y * east),0.,1.);
      }`,
    fragmentShader: `
      varying vec2 vOffset;
      varying float vStrength;
      void main() {
        float r2 = dot(vOffset,vOffset);
        gl_FragColor = vec4(vStrength * (1. - smoothstep(.0,1.,sqrt(r2))),0.,0.,1.);
      }`,
  }))
  blocks.frustumCulled = false
  landUse.add(blocks)
}
function streetGeometry(count) {
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1))
  const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 17), 17)
  ib.setUsage(THREE.DynamicDrawUsage)
  for (const [name, size, offset] of [['aStart',3,0], ['aEnd',3,3], ['aTiming',4,6], ['aColor',4,10], ['aAge',3,14]]) {
    g.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, size, offset))
  }
  g.instanceCount = 0
  return g
}
function makeStreets() {
  streets = new THREE.Mesh(streetGeometry(512), new THREE.ShaderMaterial({
    ...contrast, uniforms: { uPx, uRatio, ...surfaceUniforms },
    vertexShader: `
      attribute vec3 aStart, aEnd;
      attribute vec4 aTiming, aColor;
      attribute vec3 aAge;
      uniform float uPx, uRatio;
      varying vec3 vRoad;
      varying vec4 vTiming, vColor;
      varying vec3 vAge;
      void main() {
        vec4 start = modelViewMatrix * vec4(aStart,1.), end = modelViewMatrix * vec4(aEnd,1.);
        float px = uRatio / uPx;
        vec2 delta = (end.xy / -end.z - start.xy / -start.z) / px;
        float span = length(delta);
        vec2 dir = span > .001 ? delta / span : vec2(1.,0.);
        vec4 p = mix(start,end,uv.x);
        vec2 pad = (uv - .5) * 6.;
        p.xy += (dir * pad.x + vec2(-dir.y,dir.x) * pad.y) * (-p.z * px);
        gl_Position = projectionMatrix * p;
        vRoad = vec3(uv.x * span + pad.x, pad.y, span);
        vTiming = aTiming;
        vAge = aAge;
        vColor = vec4(pow(aColor.rgb,vec3(2.2)), aColor.a);
      }`,
    fragmentShader: `${SURFACE}
      ${STREET_GROWTH}
      varying vec3 vRoad;
      varying vec4 vTiming, vColor;
      varying vec3 vAge;
      void main() {
        float x = vRoad.x, y = vRoad.y, span = vRoad.z;
        float along = clamp(x / max(.01,span),0.,1.);
        float arrival = mix(vTiming.x,vTiming.y,along);
        float phase = vTiming.z, brightness = vTiming.w;
        float age = vAge.x, elapsed = vAge.y;
        // Independent branch rhythms drift in and out of sync. A tool
        // arriving early completes any streets still waiting to appear.
        float wave = elapsed - .205 * arrival;
        float settle = smoothstep(0.,.32,wave);
        float flash = settle * (1. - smoothstep(.32,.64,wave));
        float lit = streetGrowth(vAge,arrival);
        bool capital = vAge.z > .5;
        if (capital) {
          // Preserve existing gold streets, extend the roads, then bring
          // districts online from the centre out as the route wave arrives.
          float district = clamp(arrival / 3.7,0.,1.);
          float powerOn = elapsed - (1.6 + .55 * district);
          settle = smoothstep(0.,.25,powerOn);
          flash = settle * (1. - smoothstep(.25,.78,powerOn));
        }
        float bright = surfaceBrightness();
        float visible = lit * smoothstep(.08,1.3,span);
        #ifdef STREET_SHADE
        vec2 offset = vec2(x - clamp(x,0.,span),y);
        float shadow = exp(-.36 * dot(offset,offset));
        float shade = bright * .32 * shadow * visible * min(1.,vColor.a);
        gl_FragColor = vec4(vec3(.012,.022,.042) * shade, shade);
        #else
        float clock = age - arrival * .81;
        float pulse = pow(.5 + .5 * sin(clock * (1.9 + phase * .2) + phase + .9*sin(clock*1.13)), 6.);
        float flicker = .5 + .5 * sin(age * (2. + brightness) + brightness * 74.);
        float road = exp(-6. * y*y) * smoothstep(-.4,.4,x) * (1. - smoothstep(span-.4,span+.4,x));
        float d = length(vec2(x - span, y));
        float windowLight = exp(-2.4*d*d) + .13 * exp(-.5*d*d);
        vec3 gold = vec3(1.,.48,.12);
        vec3 tint = mix(gold, vColor.rgb, settle * mix(.56 + .44*flash, .92 + .08*flash, bright));
        float power = mix(.7 + .95*pulse + .27*flicker, .64 + 1.9*flash, settle);
        if (capital) {
          tint = mix(vec3(1.,.40,.055),vColor.rgb,brightness);
          power = .29 + .23 * settle + .74 * flash;
        }
        float intensity = (.12 + .32 * brightness) * road + 2.2 * brightness * windowLight;
        tint = mix(tint, pow(tint,vec3(1.45)), bright);
        gl_FragColor = vec4(tint * intensity * visible * power * vColor.a * mix(1.3,1.,bright), 0.);
        #endif
      }`,
  }))
  streets.frustumCulled = false
  // Draw every footprint before any lights so overlapping shadows at
  // junctions cannot cover neighboring windows. Share the instance data.
  const { uniforms, vertexShader, fragmentShader } = streets.material
  streetShade = new THREE.Mesh(streets.geometry, new THREE.ShaderMaterial({
    ...contrast, uniforms, vertexShader, fragmentShader, defines: { STREET_SHADE: 1 },
  }))
  streetShade.frustumCulled = false
  streetShade.renderOrder = -2
  streets.add(streetShade)
  streets.renderOrder = -1
  network.add(streets)
  makeBlocks()
}
function stepStreets(s) {
  const count = s.cities.reduce((n, c) => n + c.city.streets.length, 0)
  streets.visible = count > 0
  if (!s.cities.length) return
  streets.position.fromArray(s.focusP.pos)
  streets.rotation.y = -s.focusP.yaw
  streets.scale.setScalar(s.scale)
  if (streets.geometry.attributes.aStart.count < count) {
    streets.geometry.dispose()
    streets.geometry = streetShade.geometry = blocks.geometry = streetGeometry(count * 2)
  }
  const ib = streets.geometry.attributes.aStart.data
  let i = 0
  for (const { city, color, gain, age, elapsed } of s.cities) {
    for (const road of city.streets) {
      ib.array.set(road.from, i); ib.array.set(road.to, i + 3)
      ib.array[i + 6] = road.delay; ib.array[i + 7] = road.arrival
      ib.array[i + 8] = road.phase; ib.array[i + 9] = road.brightness
      ib.array.set(color, i + 10); ib.array[i + 13] = gain
      ib.array[i + 14] = age; ib.array[i + 15] = elapsed
      ib.array[i + 16] = city.kind === 'capital' ? (road.district ? 2 : 1) : 0
      i += 17
    }
  }
  streets.geometry.instanceCount = count
  ib.clearUpdateRanges(); ib.addUpdateRange(0, i); ib.needsUpdate = true
  // Once every road is fully visible, camera movement and drifting clouds
  // only change how we sample this planet-local texture.
  const settled = s.cities.every(c => c.elapsed >= 2 && c.gain >= 1)
  if (settled && settledCities?.length === s.cities.length &&
      s.cities.every((c, i) => c.city === settledCities[i])) return
  settledCities = settled ? s.cities.map(c => c.city) : null
  renderer.setRenderTarget(urban)
  renderer.render(landUse, camera)
  renderer.setRenderTarget(null)
}

// ───────────────────────── one frame
// s: { time, dt, eye, dist, pxScale, level, deep, clusters, focusC, focusP, prompts, chain, sun, hover, status, nSprite, scale }
export function render(s) {
  uTime.value = s.time; uPx.value = s.pxScale
  stepDust(s.eye, s.dist); stepGalaxies(s)
  const ib = sprites.geometry.userData.ib
  sprites.geometry.setDrawRange(0, s.nSprite); sprites.visible = s.nSprite > 0
  ib.clearUpdateRanges(); ib.addUpdateRange(0, s.nSprite * 10); ib.needsUpdate = true
  stepPlanets(s); stepSun(s); stepTrails(s); stepStreets(s)
  networkPass.enabled = !!s.focusP
  const layer = networkPass.enabled ? network : scene
  if (sprites.parent !== layer) layer.add(sprites)
  composer.render(s.dt)
}
