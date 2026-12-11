// The scenery of the Session Map: everything drawn in 3D. main.js decides where things are and
// what they mean; this file decides what they look like.
//
//   sky        a nebula painted once into a cube, and far stars
//   dust       motes around the camera at every scale, so that zooming reads as travelling
//   galaxies   one per project: a spiral of dust with a glowing core
//   sprites    main.js's own points: session stars, glows, engine light, thinking clouds
//   sun        the session you are inside
//   planets    one per prompt, with rings and moons
//   models     one per call: outposts on the planet, satellites round it, beacons for what Claude said
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng, gauss, hash, lerp, swell, planetOf } from './util.js'

const NOISE = `
float hash31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= .5; } return s; }
`

export const PLANET_R = .5 // the world you are in orbit round, once you have gone down to it
export const SUN_R = .16
export let ratio = 1
let renderer, composer, scene, camera, W = 1, H = 1
const uPx = { value: 1 }, uTime = { value: 0 }, uRatio = { value: 1 }, uBlur = { value: 0 } // uBlur: how far out of focus the distance is (0 to 1)
const m4 = new THREE.Matrix4()
const add = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }

export function init(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(46, 1, .01, 6000)
  makeSky(); makeDust(); makeSprites(); makeLines(); makeSun(); makeShips()
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
  composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), .5, .5, 1))
  composer.addPass(new OutputPass())
  warm()
  return true
}
// Every shader is built now, while the page is still opening, instead of the first time its kind of
// thing comes into view: otherwise the first dive into a solar system stalls while its planets compile.
const kept = []
function warm() {
  const g = makeGalaxy({ seed: 1, tint: [1, 1, 1], tiltX: 0, tiltZ: 0 }), p = makePlanet({ id: 'warm' })
  planets.delete('warm')
  const fl = Object.values(models), all = [sun, corona, glare, ...fl, sprites, lines, p.mesh, p.orbit, ...p.moons], was = all.map(o => o.visible)
  for (const o of all) o.visible = true
  for (const m of fl) m.count = 1
  renderer.compile(scene, camera)
  all.forEach((o, i) => (o.visible = was[i])); for (const m of fl) m.count = 0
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
const galaxies = new Map() // path → { group, points, core, h }
const lin = c => c.map(v => Math.pow(v, 2.2))
function makeGalaxy(c) {
  const r = rng(c.seed ^ 0x51ed77), N = 3400, arms = r() < .3 ? 3 : 2, twist = 3.4 + r() * 2.4, dir = (r(), 1) // arms wind outward the same way the spiral of sessions does, in every galaxy
  const tint = lin(c.tint), pos = new Float32Array(N * 3), col = new Float32Array(N * 3), misc = new Float32Array(N * 2)
  for (let i = 0; i < N; i++) {
    const u = r()
    let rr, th, y, k, size, b
    if (u < .2) { rr = Math.abs(gauss(r)) * .12; th = r() * 6.2831853; y = gauss(r) * .05; k = [1, .82, .55]; size = .014 + r() * .02; b = .34 + r() * .5 }
    else if (u < .86) {
      rr = .06 + .94 * Math.pow(r(), .72)
      th = Math.floor(r() * arms) * 6.2831853 / arms + dir * twist * Math.log(1 + 3 * rr) / 1.386 + gauss(r) * .34 / (.45 + rr)
      y = gauss(r) * .022 * (1 - rr * .5)
      const w = r(), knot = r() < .05
      k = knot ? [1, .3, .5] : [lerp(tint[0], .55, w * .6), lerp(tint[1], .7, w * .6), lerp(tint[2], 1, w * .6)]
      size = knot ? .03 + r() * .025 : .011 + r() * .02; b = (knot ? .6 : .2 + r() * .38) * (1.1 - .62 * rr)
    } else { rr = Math.sqrt(r()) * 1.08; th = r() * 6.2831853; y = gauss(r) * .03; k = [.5, .58, .8]; size = .01 + r() * .014; b = .1 + r() * .1 }
    pos.set([Math.cos(th) * rr, y, Math.sin(th) * rr], i * 3)
    col.set([k[0] * b, k[1] * b, k[2] * b], i * 3); misc.set([size, r() * 6.28], i * 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); g.setAttribute('aMisc', new THREE.BufferAttribute(misc, 2))
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    ...add, uniforms: { uPx, uRatio, uBlur, uScale: { value: 1 }, uAlpha: { value: 1 }, uNear: { value: 1 }, uCap: { value: 28 } },
    vertexShader: `attribute vec3 aCol; attribute vec2 aMisc; uniform float uPx, uRatio, uBlur, uScale, uAlpha, uNear, uCap; varying vec4 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.); float z = max(-mv.z, .001);
        gl_Position = projectionMatrix * mv;
        float s = aMisc.x * uScale * uPx / z, a = uAlpha * smoothstep(uNear * .5, uNear * 2.2, z);
        if (s < 1.6) { a *= max(s / 1.6, .3); s = 1.6; }
        float cap = uCap * uRatio; if (s > cap) { a *= (cap / s) * (cap / s); s = cap; } // seen from inside, its dust is the stars around you
        // out of focus: the further away, the wider and fainter each point is smeared
        float wide = uBlur * pow(clamp((z - 4.) / 120., 0., 1.), .55) * 22. * uRatio;
        a *= pow(s / (s + wide), 1.45); s += wide;
        gl_PointSize = s;
        vCol = vec4(aCol, a);
      }`,
    fragmentShader: `varying vec4 vCol; void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vCol.rgb * vCol.a * pow(1. - d, 1.5), 1.); }`,
  }))
  points.frustumCulled = false
  const core = makeGlow(5, 0), group = new THREE.Group()
  group.rotation.set(c.tiltX, 0, c.tiltZ, 'XYZ')
  group.add(points)
  scene.add(group, core)
  return { group, points, core, h: 0, dir, warm: [1, .8, .56].map((v, i) => lerp(v, tint[i], .35)) }
}
function stepGalaxies(s) {
  const seen = new Set()
  for (const c of s.clusters) {
    seen.add(c.project.path)
    let g = galaxies.get(c.project.path)
    if (!g) galaxies.set(c.project.path, (g = makeGalaxy(c)))
    const grow = swell(c.grow) * Math.min(1, c.grow * 2), R = c.gR * grow, mine = c === s.focusC
    g.group.position.set(c.center[0], c.center[1], c.center[2]); g.group.scale.setScalar(Math.max(1e-4, R))
    g.points.rotation.y = s.time * .004 // and turn so that the arms trail
    const u = g.points.material.uniforms
    u.uScale.value = R
    // inside a galaxy its dust steps back so its stars can be read; deeper in, it is a backdrop
    u.uAlpha.value = lerp(u.uAlpha.value, s.level === 0 ? 1 : mine ? (s.level === 1 ? .5 : .28) : .7, .08) * Math.min(1, c.grow * 2)
    u.uNear.value = s.level >= 2 && mine ? 14 : R * .08
    u.uCap.value = lerp(u.uCap.value, s.level >= 2 && mine ? 2.2 : 28, .08)
    // its core burns in the colour of what is going on inside it, and beats while something runs
    const live = c.running + c.waiting > 0
    g.h = lerp(g.h, live ? 1 : 0, 1 - Math.exp(-s.dt * (live ? 4 : 2)))
    if (live) g.hc = lin(c.waiting ? s.status.waiting : s.status.running)
    const beat = c.running ? .5 + .5 * Math.sin(s.time * 2.6 + c.seed) : .6, k = g.h * (.75 + .7 * beat), cu = g.core.material.uniforms
    cu.uColor.value.set(g.warm[0] + (g.hc ? g.hc[0] * k * 2.2 : 0), g.warm[1] + (g.hc ? g.hc[1] * k * 2.2 : 0), g.warm[2] + (g.hc ? g.hc[2] * k * 2.2 : 0))
    cu.uGain.value = (s.level === 0 ? .2 : mine ? (s.level === 1 ? .08 : 0) : .16) * Math.min(1, c.grow * 2) * (1 + g.h * .5)
    cu.uSize.value = R * (.8 + g.h * (.5 + .22 * beat))
    g.core.position.copy(g.group.position)
  }
  for (const [path, g] of galaxies) if (!seen.has(path)) { scene.remove(g.group, g.core); g.points.geometry.dispose(); g.points.material.dispose(); g.core.material.dispose(); galaxies.delete(path) }
}

// ───────────────────────── main.js's own points and lines
let sprites, spriteData = new Float32Array(10 * 4096), lines, lineData = new Float32Array(7 * 4096)
function spriteGeometry() {
  const ib = new THREE.InterleavedBuffer(spriteData, 10); ib.setUsage(THREE.DynamicDrawUsage)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(ib, 4, 3)); g.setAttribute('aMisc', new THREE.InterleavedBufferAttribute(ib, 3, 7))
  g.userData.ib = ib
  return g
}
function makeSprites() {
  sprites = new THREE.Points(spriteGeometry(), new THREE.ShaderMaterial({
    ...add, uniforms: { uPx, uRatio, uBlur },
    // kinds: 1 star (core, halo, spikes) · 2 thought (soft) · 3 glow (softer) · 4 engine (a hot point)
    vertexShader: `attribute vec4 aCol; attribute vec3 aMisc; uniform float uPx, uRatio, uBlur; varying vec4 vCol; varying float vKind, vSoft;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.); float z = max(-mv.z, .001);
        gl_Position = projectionMatrix * mv;
        float s = aMisc.x * uPx / z; if (aMisc.z < 1.5) s *= 2.25;
        // a star far behind what you are looking at goes soft: wider, fainter, no spikes
        float soft = aMisc.z < 1.5 ? uBlur * pow(clamp((z - 4.) / 120., 0., 1.), .55) : 0., wide = soft * 26. * uRatio, a = aCol.a * pow(s / (s + wide), 1.2);
        gl_PointSize = clamp(s + wide, 1., 220.);
        vCol = vec4(pow(aCol.rgb, vec3(2.2)), a); vKind = aMisc.z; vSoft = soft;
      }`,
    fragmentShader: `varying vec4 vCol; varying float vKind, vSoft;
      void main() {
        vec2 q = gl_PointCoord - .5; float d = length(q) * 2.; if (d > 1.) discard;
        float m;
        if (vKind < 1.5) m = mix(smoothstep(.24, .1, d) * 1.9 + pow(1. - d, 3.) * .5 + (exp(-abs(q.x) * 70.) + exp(-abs(q.y) * 70.)) * pow(1. - d, 2.) * .6, pow(1. - d, 1.6) * 1.2, clamp(vSoft * 2.5, 0., 1.));
        else if (vKind < 2.5) m = pow(1. - d, 1.8);
        else if (vKind < 3.5) m = pow(1. - d, 2.4) * .9;
        else m = smoothstep(.34, 0., d) * 2.6 + pow(1. - d, 2.) * .6;
        gl_FragColor = vec4(vCol.rgb * vCol.a * m, 1.);
      }`,
  }))
  sprites.frustumCulled = false
  scene.add(sprites)
}
function makeLines() {
  const ib = new THREE.InterleavedBuffer(lineData, 7); ib.setUsage(THREE.DynamicDrawUsage)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(ib, 4, 3))
  g.userData.ib = ib
  lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    ...add,
    vertexShader: `attribute vec4 aCol; varying vec4 vCol; void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); vCol = vec4(pow(aCol.rgb, vec3(2.2)), aCol.a); }`,
    fragmentShader: `varying vec4 vCol; void main() { gl_FragColor = vec4(vCol.rgb * vCol.a, 1.); }`,
  }))
  lines.frustumCulled = false
  scene.add(lines)
}
// main.js fills these each frame: room for n sprites (10 floats each) and n line ends (7 each)
export function spriteBuf(n) {
  if (spriteData.length < n * 10) { spriteData = new Float32Array(n * 20); sprites.geometry.dispose(); sprites.geometry = spriteGeometry() }
  return spriteData
}
export function lineBuf(n) {
  if (lineData.length < n * 7) {
    lineData = new Float32Array(n * 14); lines.geometry.dispose()
    const ib = new THREE.InterleavedBuffer(lineData, 7); ib.setUsage(THREE.DynamicDrawUsage)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(ib, 4, 3))
    g.userData.ib = ib; lines.geometry = g
  }
  return lineData
}

// ───────────────────────── the sun: the session you are inside
let sun, corona, glare
function makeSun() {
  sun = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.ShaderMaterial({
    uniforms: { uTime, uColor: { value: new THREE.Vector3(1, .8, .5) }, uGain: { value: 1 } },
    vertexShader: `varying vec3 vObj, vN, vW; void main() { vObj = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime, uGain; uniform vec3 uColor; varying vec3 vObj, vN, vW; ${NOISE}
      void main() {
        vec3 n = normalize(vObj); float t = uTime * .04;
        float g = fbm(n * 7. + vec3(0., t, 0.)), g2 = fbm(n * 16. - vec3(t * 1.7, 0., t));
        float spots = smoothstep(.6, .74, fbm(n * 3.2 + vec3(5., t * .3, 0.)));
        float ndv = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.);
        vec3 col = uColor * (.9 + 2.6 * g * g2) * (.5 + .5 * sqrt(ndv)) * (1. - .55 * spots);
        col += vec3(1., .92, .75) * pow(g2, 3.) * 1.6 + uColor * pow(1. - ndv, 2.) * .6;
        gl_FragColor = vec4(col * uGain, 1.);
      }`,
  }))
  corona = makeGlow(4.5, .16); glare = makeGlow(6, .3)
  sun.visible = corona.visible = glare.visible = false
  scene.add(sun, corona, glare)
}
const light = new THREE.Vector3(1, 0, 0) // from the world you are over, toward its sun
function stepSun(s) {
  const on = s.sun && s.sun.amt > .01
  sun.visible = corona.visible = on && s.deep < .98
  glare.visible = on && s.deep > .02
  if (!on) return
  const c = lin(s.sun.color), p = s.sun.pos, shrink = 1 - s.deep, beat = s.sun.live ? Math.sin(s.time * 2.4) * .05 : 0
  sun.position.set(p[0], p[1], p[2]); sun.scale.setScalar(Math.max(1e-4, SUN_R * s.sun.amt * shrink))
  sun.material.uniforms.uColor.value.set(c[0], c[1], c[2]); sun.material.uniforms.uGain.value = 1.5 + beat * 4
  corona.position.copy(sun.position)
  const cu = corona.material.uniforms
  cu.uColor.value.set(c[0], c[1], c[2]); cu.uGain.value = 1.05 * s.sun.amt * shrink; cu.uSize.value = SUN_R * (9 + beat * 14) * s.sun.amt * Math.max(.05, shrink)
  if (s.focusP) {
    // over a world, its sun is a glare on the horizon
    const f = s.focusP.pos, gu = glare.material.uniforms
    glare.position.set(f[0] + light.x * 40, f[1] + light.y * 40, f[2] + light.z * 40)
    gu.uColor.value.set(c[0], c[1], c[2]); gu.uGain.value = 2.2 * s.deep; gu.uSize.value = 26
  }
}

// ───────────────────────── planets: one per prompt
const sphere = new THREE.SphereGeometry(1, 72, 48), moonGeo = new THREE.SphereGeometry(1, 20, 14), ringGeo = new THREE.RingGeometry(1.4, 2.25, 96, 1)
const circle = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 193 }, (_, i) => new THREE.Vector3(Math.cos(i / 192 * 6.2831853), 0, Math.sin(i / 192 * 6.2831853))))
const PLANET_VS = `varying vec3 vObj, vN, vW; void main() { vObj = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const PLANET_FS = `
uniform float uSeed, uType, uDim, uSpin, uDeep; uniform vec3 uL, uA, uB, uC, uAtm; varying vec3 vObj, vN, vW; ${NOISE}
void main() {
  vec3 n = normalize(vObj); float cs = cos(uSpin), sn = sin(uSpin);
  vec3 q = vec3(n.x * cs - n.z * sn, n.y, n.x * sn + n.z * cs);
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  float h = fbm(q * 3. + uSeed);
  if (uDeep > .01) h += (fbm(q * 34. + uSeed) - .5) * .09 * uDeep; // close up, the ground has finer grain
  vec3 alb; float spec = 0., emis = 0.;
  if (uType < .5) { float cr = fbm(q * 9. + uSeed * 1.7); alb = mix(uA, uB, smoothstep(.3, .7, h)) * (.65 + .7 * cr); }
  else if (uType < 1.5) {
    float land = smoothstep(.5, .53, h);
    alb = mix(mix(uA * .45, uA, smoothstep(.3, .5, h)), mix(uB, uC, smoothstep(.56, .74, h)), land);
    float ice = smoothstep(.74, .86, abs(q.y) + (h - .5) * .35); alb = mix(alb, vec3(.88, .94, 1.), ice);
    float cloud = smoothstep(.5, .72, fbm(q * 5. + vec3(uSpin * 2., 0., uSeed * 3.)));
    alb = mix(alb, vec3(1.), cloud * .85); spec = (1. - land) * (1. - ice) * (1. - cloud);
  }
  else if (uType < 2.5) { float d2 = fbm(q * 8. + uSeed * 2.); alb = mix(mix(uA, uB, smoothstep(.34, .7, h)), uC, smoothstep(.58, .8, d2) * .65); alb = mix(alb, vec3(.9, .86, .8), smoothstep(.86, .93, abs(q.y) + (h - .5) * .2)); }
  else if (uType < 3.5) { float cr = abs(fbm(q * 7. + uSeed) - .5) * 2.; alb = mix(uC, mix(uA, uB, smoothstep(.2, .8, h)), smoothstep(0., .1, cr)); spec = .5; }
  else if (uType < 4.5) {
    float w = fbm(q * vec3(1.5, 6., 1.5) + uSeed), band = sin(q.y * 15. + w * 5.) * .5 + .5;
    alb = mix(mix(uA, uB, band), uC, smoothstep(.56, .86, fbm(q * vec3(3., 13., 3.) + uSeed * 2.)) * .8);
  }
  else {
    float cr = abs(fbm(q * 6. + uSeed) - .5) * 2.; alb = mix(uA, uB, h) * (.7 + .6 * fbm(q * 12. + uSeed));
    emis = smoothstep(.07, 0., cr) * smoothstep(.42, .6, fbm(q * 2.2 + uSeed * 3.)); // rivers of fire, in the regions that are still molten
    if (uDeep > .01) emis += smoothstep(.05, 0., abs(fbm(q * 24. + uSeed) - .5) * 2.) * .5 * uDeep * smoothstep(.4, .6, fbm(q * 2.2 + uSeed * 3.));
  }
  float ndl = dot(N, uL), day = smoothstep(-.14, .4, ndl), ndv = max(dot(N, V), 0.);
  vec3 col = alb * (day * 1.3 + .1);
  col += spec * pow(max(dot(N, normalize(uL + V)), 0.), 70.) * .9 * day;
  col += uAtm * pow(1. - ndv, 3.) * (day * 1. + .16);
  col += vec3(1., .32, .07) * emis * mix(1.7, .9, uDeep);
  gl_FragColor = vec4(col * uDim, 1.);
}`
const PALETTES = [
  [[[.3, .28, .27], [.5, .47, .44], [.2, .2, .2], [.2, .2, .26]]],
  [[[.02, .13, .4], [.1, .3, .09], [.42, .36, .26], [.28, .52, 1]], [[.02, .22, .34], [.3, .3, .1], [.5, .4, .3], [.3, .7, .9]]],
  [[[.5, .22, .09], [.76, .46, .2], [.28, .12, .07], [.8, .5, .28]], [[.56, .4, .2], [.8, .66, .4], [.36, .2, .12], [.8, .7, .45]]],
  [[[.5, .68, .88], [.84, .92, 1], [.16, .36, .58], [.45, .75, 1]]],
  [[[.66, .48, .32], [.88, .8, .64], [.5, .2, .12], [.8, .7, .5]], [[.07, .2, .62], [.24, .48, .86], [.75, .86, 1], [.3, .5, 1]], [[.74, .64, .4], [.92, .86, .62], [.56, .46, .28], [.85, .78, .5]], [[.38, .2, .55], [.7, .5, .82], [.9, .78, .95], [.6, .4, .9]], [[.1, .4, .36], [.4, .74, .62], [.85, .95, .85], [.3, .8, .7]]],
  [[[.05, .04, .04], [.17, .09, .07], [0, 0, 0], [.9, .25, .08]]],
]
const planets = new Map() // prompt id → { mesh, ring, moons, orbit, kind }
function makePlanet(p) {
  const seed = (hash(p.id) % 1000) / 10
  const uniforms = { uSeed: { value: seed }, uType: { value: 0 }, uDim: { value: 1 }, uSpin: { value: 0 }, uDeep: { value: 0 }, uL: { value: new THREE.Vector3(1, 0, 0) }, uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() }, uAtm: { value: new THREE.Vector3() } }
  const mesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VS, fragmentShader: PLANET_FS }))
  const ring = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uSeed: uniforms.uSeed, uDim: uniforms.uDim, uColor: uniforms.uB },
    vertexShader: `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float uSeed, uDim; uniform vec3 uColor; varying vec2 vP;
      void main() { float t = (length(vP) - 1.4) / .85, b = (.5 + .5 * sin(t * 40. + uSeed)) * (.55 + .45 * sin(t * 11. + uSeed * 2.)); gl_FragColor = vec4(uColor * .8 * uDim, smoothstep(0., .05, t) * smoothstep(1., .93, t) * (.2 + .6 * b) * uDim); }`,
  }))
  ring.rotation.set(-Math.PI / 2 + .32 + (seed % 7) * .04, 0, .2)
  mesh.add(ring)
  // a moon for each agent the prompt sent out: bare rock, lit by the same sun
  const mu = { ...uniforms, uSeed: { value: seed + 31 }, uType: { value: 0 }, uDeep: { value: 0 }, uA: { value: new THREE.Vector3(.34, .32, .3) }, uB: { value: new THREE.Vector3(.56, .53, .5) }, uAtm: { value: new THREE.Vector3(.1, .1, .13) } }
  const moonMat = new THREE.ShaderMaterial({ uniforms: mu, vertexShader: PLANET_VS, fragmentShader: PLANET_FS })
  const moons = Array.from({ length: 4 }, () => new THREE.Mesh(moonGeo, moonMat))
  const orbit = new THREE.Line(circle, new THREE.LineBasicMaterial({ ...add, color: 0x6f8fd8, opacity: 0 }))
  orbit.frustumCulled = false
  const o = { mesh, ring, moons, moonMat, orbit, kind: -1, seed, deep: 0, spin: seed, yaw: 0 }
  scene.add(mesh, orbit, ...moons)
  planets.set(p.id, o)
  return o
}
function dropPlanet(id, o) {
  scene.remove(o.mesh, o.orbit, ...o.moons)
  o.mesh.material.dispose(); o.ring.material.dispose(); o.moonMat.dispose(); o.orbit.material.dispose()
  planets.delete(id)
}
function stepPlanets(s) {
  const seen = new Set(), star = s.sun ? s.sun.pos : null
  if (s.level >= 2 && star) for (const p of s.prompts) {
    seen.add(p.id)
    const o = planets.get(p.id) || makePlanet(p), k = planetOf(p), u = o.mesh.material.uniforms
    if (k.type !== o.kind) {
      o.kind = k.type
      const set = PALETTES[k.type], pal = set[Math.floor(o.seed * 7) % set.length]
      u.uType.value = k.type; u.uA.value.set(...pal[0]); u.uB.value.set(...pal[1]); u.uC.value.set(...pal[2]); u.uAtm.value.set(...pal[3])
    }
    // the world you have gone down to swells until it fills the view beneath the fleet
    const mine = p === s.focusP
    o.deep = lerp(o.deep, mine ? s.deep : 0, mine ? 1 : .15)
    const g = swell(p.grow) * Math.min(1, p.grow * 2), R = lerp(p.rad * g * (p === s.hover ? 1.18 : 1), PLANET_R, o.deep), dim = mine ? 1 : p.alpha
    o.mesh.visible = g > .01 && dim > .02
    o.mesh.position.set(p.pos[0], p.pos[1], p.pos[2]); o.mesh.scale.setScalar(Math.max(1e-5, R))
    const lx = star[0] - p.pos[0], ly = star[1] - p.pos[1] + .25 * o.deep * Math.hypot(star[0] - p.pos[0], star[2] - p.pos[2]), lz = star[2] - p.pos[2], ll = Math.hypot(lx, ly, lz) || 1
    u.uL.value.set(lx / ll, ly / ll, lz / ll)
    if (mine) light.copy(u.uL.value)
    // a little dimmed once you are down at it, so what is built on it stands out
    u.uDim.value = dim * lerp(1, k.type === 3 ? .4 : k.type === 4 ? .5 : .7, o.deep); u.uDeep.value = o.deep
    // a world turns by itself until you go down to it; then it turns only as main.js turns it, and its ground stays under its outposts
    o.spin += s.dt * .05 * (1 - o.deep); if (mine) o.yaw = p.yaw || 0
    u.uSpin.value = o.spin - o.yaw
    o.ring.visible = k.type === 4 && o.deep < .1
    k.moons && o.deep < .1 && o.mesh.visible ? o.moons.forEach((m, i) => {
      m.visible = i < k.moons
      const a = s.time * (.09 + i * .03) + o.seed + i * 2.1, d = R * (2.7 + i * .75)
      m.position.set(p.pos[0] + Math.cos(a) * d, p.pos[1] + Math.sin(a * .7 + i) * d * .12, p.pos[2] + Math.sin(a) * d); m.scale.setScalar(R * (.2 - i * .025))
    }) : o.moons.forEach(m => (m.visible = false))
    // its orbit: brightest for the newest prompts, gone once you are down at a world
    const rr = Math.hypot(p.pos[0] - star[0], p.pos[2] - star[2]), want = s.level === 2 ? (.1 + .5 * Math.exp(-p.k / 6)) * Math.min(1, p.grow * 2) * (p === s.hover ? 1.8 : 1) : 0
    o.orbit.material.opacity = lerp(o.orbit.material.opacity, want, .1)
    o.orbit.visible = o.orbit.material.opacity > .01
    o.orbit.position.set(star[0], star[1], star[2]); o.orbit.scale.setScalar(Math.max(1e-4, rr))
  }
  for (const [id, o] of planets) if (!seen.has(id)) dropPlanet(id, o)
}

// ───────────────────────── what a prompt built: an outpost, a satellite or a beacon for each call
// Each model is drawn with x to its right, y straight up from the planet, z the way it is heading.
const fleet = new THREE.Group(), models = {}
let fleetCap = 0
const flat = parts => { const g = mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g))); g.computeVertexNormals(); return g }
const GEO = {
  // a colony, low and wide: a six-sided apron, a glass dome in the middle, three small domes round it
  // joined to it by tunnels, a dish to one side, and a landing light at each corner of the apron
  post: () => {
    const at = (g, deg, r, y = 0) => g.translate(Math.cos(deg * Math.PI / 180) * r, y, Math.sin(deg * Math.PI / 180) * r)
    const half = r => new THREE.SphereGeometry(r, 12, 6, 0, 6.2831853, 0, Math.PI / 2)
    return flat([
      new THREE.CylinderGeometry(.66, .72, .06, 6).translate(0, .03, 0),
      half(.3).translate(0, .06, 0),
      ...[90, 210, 330].flatMap(d => [at(half(.15), d, .43, .06), at(new THREE.BoxGeometry(.2, .07, .08).rotateY(-d * Math.PI / 180), d, .3, .095)]),
      at(new THREE.CylinderGeometry(.016, .016, .2, 5), 30, .45, .16), at(new THREE.ConeGeometry(.1, .06, 8).rotateZ(.6), 30, .45, .28),
      ...[0, 60, 120, 180, 240, 300].map(d => at(new THREE.BoxGeometry(.06, .05, .06), d, .62, .085)),
    ])
  },
  // a body, two solar panels, a dish pointed at the ground, an aerial
  sat: () => flat([
    new THREE.BoxGeometry(.3, .26, .46),
    new THREE.BoxGeometry(.74, .02, .3).translate(.56, 0, 0), new THREE.BoxGeometry(.74, .02, .3).translate(-.56, 0, 0),
    new THREE.ConeGeometry(.17, .13, 10).translate(0, -.2, 0),
    new THREE.CylinderGeometry(.014, .014, .32, 4).translate(0, .29, 0),
  ]),
  beacon: () => flat([new THREE.OctahedronGeometry(.5)]),
}
const SHIP_VS = `attribute vec3 aCol; attribute float aGlow; varying vec3 vW, vN, vCol, vObj; varying float vGlow;
  void main() { vObj = position; vCol = pow(aCol, vec3(2.2)); vGlow = aGlow; vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal); vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const SHIP_FS = `uniform vec3 uL; uniform float uKind; varying vec3 vW, vN, vCol, vObj; varying float vGlow;
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vW); float ndv = abs(dot(N, V)), ndl = max(dot(N, uL), 0.);
    vec3 metal = mix(vec3(.4, .43, .5), vCol, .28) * (ndl * 1.2 + .2) + vCol * pow(1. - ndv, 2.) * .4, col;
    if (uKind < .5) { // colony: dark on any ground, with its own colour only as light
      float rr = length(vObj.xz), up = step(.062, vObj.y);
      float panes = step(.14, fract(atan(vObj.z, vObj.x) * 1.9099)) * step(.16, fract(vObj.y * 11.)); // the big dome is glass, in frames
      float dome = step(rr, .31) * up, pods = step(.31, rr) * step(rr, .58) * step(.1, vObj.y), corner = step(.58, rr) * up;
      vec3 hull = mix(vec3(.07, .08, .11), vCol * .35, .4) * (ndl * 1.1 + .3) + vCol * pow(1. - ndv, 2.) * .5;
      col = mix(vec3(.012, .015, .024) * (ndl + .4), hull, up) + vCol * (dome * panes * (1.7 + 1.6 * vGlow) + pods * (.8 + 1.2 * vGlow) + corner * (3.2 + 3. * vGlow));
    } else if (uKind < 1.5) { // satellite: dark blue panels that catch the sun, a lit face and aerial
      float panel = step(.2, abs(vObj.x));
      vec3 glass = vec3(.03, .08, .3) * (ndl * 1.4 + .25) + vec3(.5, .7, 1.) * pow(max(dot(N, normalize(uL + V)), 0.), 30.) * .8;
      col = mix(metal, glass, panel) + vCol * (1. - panel) * (step(.19, vObj.z) + step(.3, vObj.y) * 2.) * (.7 + 2.2 * vGlow);
    } else col = vCol * (.9 + .9 * ndv + vGlow); // beacon: all light
    gl_FragColor = vec4(col, 1.);
  }`
const KINDS = ['post', 'sat', 'beacon']
const fleetMats = KINDS.map((_, kind) => new THREE.ShaderMaterial({ uniforms: { uL: { value: light }, uKind: { value: kind } }, vertexShader: SHIP_VS, fragmentShader: SHIP_FS }))
function makeShips() {
  scene.add(fleet)
  growFleet(256)
}
function growFleet(n) {
  fleetCap = n
  KINDS.forEach((name, kind) => {
    if (models[name]) { fleet.remove(models[name]); models[name].geometry.dispose() }
    const g = GEO[name]()
    g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aGlow', new THREE.InstancedBufferAttribute(new Float32Array(n), 1))
    const m = (models[name] = new THREE.InstancedMesh(g, fleetMats[kind], n))
    m.frustumCulled = false; m.count = 0
    fleet.add(m)
  })
}
function stepShips(s) {
  const chain = s.level === 3 && s.focusP ? s.chain : [], count = { post: 0, sat: 0, beacon: 0 }
  if (chain.length > fleetCap) growFleet(chain.length * 2)
  if (chain.length) {
    const at = s.focusP.pos
    fleet.position.set(at[0], at[1], at[2])
    for (const t of chain) {
      const g = swell(t.grow) * Math.min(1, t.grow * 2)
      if (g < .01 || !t.dir) continue
      const m = models[t.model], i = count[t.model]++, e = m.instanceMatrix.array, o = i * 16
      let f = t.dir
      if (t.model === 'beacon') { const a = s.time * .6 + (t.phase || 0), c = Math.cos(a), sn = Math.sin(a), ox = t.pos[0] - at[0], oy = t.pos[1] - at[1], oz = t.pos[2] - at[2], ol = Math.hypot(ox, oy, oz) || 1; f = [f[0] * c + (oy * f[2] - oz * f[1]) / ol * sn, f[1] * c + (oz * f[0] - ox * f[2]) / ol * sn, f[2] * c + (ox * f[1] - oy * f[0]) / ol * sn] } // it turns on the spot
      // up is straight out from the planet's centre
      const ox = t.pos[0] - at[0], oy = t.pos[1] - at[1], oz = t.pos[2] - at[2]
      let rx = oy * f[2] - oz * f[1], ry = oz * f[0] - ox * f[2], rz = ox * f[1] - oy * f[0], rl = Math.hypot(rx, ry, rz) // right = up × forward
      if (rl < 1e-6) { rx = 1; ry = 0; rz = 0; rl = 1 }
      rx /= rl; ry /= rl; rz /= rl
      const ol = Math.hypot(ox, oy, oz) || 1, ux = ox / ol, uy = oy / ol, uz = oz / ol
      const fx = ry * uz - rz * uy, fy = rz * ux - rx * uz, fz = rx * uy - ry * ux // forward again, squared up: right × up
      const L = t.len * g * (t.model === 'beacon' ? .55 : 1)
      e[o] = rx * L; e[o + 1] = ry * L; e[o + 2] = rz * L; e[o + 3] = 0
      e[o + 4] = ux * L; e[o + 5] = uy * L; e[o + 6] = uz * L; e[o + 7] = 0
      e[o + 8] = fx * L; e[o + 9] = fy * L; e[o + 10] = fz * L; e[o + 11] = 0
      e[o + 12] = ox; e[o + 13] = oy; e[o + 14] = oz; e[o + 15] = 1
      const c = m.geometry.attributes.aCol.array; c[i * 3] = t.col[0]; c[i * 3 + 1] = t.col[1]; c[i * 3 + 2] = t.col[2]
      m.geometry.attributes.aGlow.array[i] = t.lit || 0
    }
  }
  for (const name of KINDS) { const m = models[name], n = count[name]; m.count = n; m.visible = n > 0; if (n) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aCol.needsUpdate = true; m.geometry.attributes.aGlow.needsUpdate = true } }
}

// ───────────────────────── one frame
// s: { time, dt, eye, dist, pxScale, level, deep, clusters, focusC, focusP, prompts, chain, sun, hover, status, nSprite, nLine }
export function render(s) {
  uTime.value = s.time; uPx.value = s.pxScale; uBlur.value = s.blur // inside a solar system, what you are looking at is in focus and the galaxies behind it are not
  stepDust(s.eye, s.dist); stepGalaxies(s)
  for (const [obj, n, stride] of [[sprites, s.nSprite, 10], [lines, s.nLine, 7]]) {
    const ib = obj.geometry.userData.ib
    obj.geometry.setDrawRange(0, n); obj.visible = n > 0
    ib.clearUpdateRanges(); ib.addUpdateRange(0, n * stride); ib.needsUpdate = true
  }
  stepPlanets(s); stepSun(s); stepShips(s)
  composer.render(s.dt)
}
