import { useEffect, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { TreeHandFrame } from './hand-input'

const TAU = Math.PI * 2
const PARTICLE_COUNT = 30_000
const SNOW_FINE_COUNT = 1_656
const SNOW_MEDIUM_COUNT = 240
const SNOW_LARGE_COUNT = 90
const SNOW_COUNT = SNOW_FINE_COUNT + SNOW_MEDIUM_COUNT + SNOW_LARGE_COUNT

const particleVertex = `
  attribute vec3 aTree;
  attribute vec3 aGalaxy;
  attribute vec3 aTint;
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uMorph;
  uniform float uMorphTarget;
  varying vec3 vTint;
  varying float vAlpha;
  void main() {
    float morph = smoothstep(0.0, 1.0, uMorph);
    vec3 p = mix(aTree, aGalaxy, morph);
    float pulse = 0.82 + 0.18 * sin(uTime * 1.8 + aPhase);
    p.x += sin(uTime * 0.35 + aPhase) * 0.035;
    p.y += cos(uTime * 0.29 + aPhase * 1.7) * 0.045;
    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(aSize * pulse * (120.0 / max(1.0, -viewPosition.z)), 1.0, 9.0);
    vTint = aTint;
    vAlpha = 0.67 + 0.33 * pulse;
  }
`

const particleFragment = `
  varying vec3 vTint;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float core = 1.0 - smoothstep(0.05, 0.34, d);
    float halo = exp(-d * 8.0) * 0.4;
    float alpha = (core * 0.84 + halo) * vAlpha;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(vTint, alpha);
  }
`

const snowVertex = `
  attribute float aSeed;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aKind;
  attribute float aSpin;
  uniform float uTime;
  uniform float uStartTime;
  uniform float uStopTime;
  uniform float uEmit;
  varying float vAlpha;
  varying float vKind;
  varying float vRotation;
  void main() {
    vec3 p = position;
    float life = 24.0 / max(aSpeed, 0.1);
    float elapsed = uTime - uStartTime;
    float safeElapsed = max(elapsed, 0.0);
    float phaseTime = safeElapsed + aPhase;
    float cycle = floor(phaseTime / life);
    float age = mod(phaseTime, life);
    float lastCycle = floor((uStopTime - uStartTime + aPhase) / life);
    float afterStop = 1.0 - step(lastCycle + 0.5, cycle);
    float visibleCycle = mix(afterStop, 1.0, uEmit);
    float spawned = step(0.0, elapsed) * visibleCycle;
    float fadeIn = smoothstep(0.0, 0.55, age);
    float fadeOut = 1.0 - smoothstep(life - 1.15, life, age);
    float layer = clamp(aKind * 0.5, 0.0, 1.0);
    p.y = 15.5 - age * aSpeed;
    p.x += sin(uTime * 0.34 + aSeed * 1.7) * mix(0.22, 0.38, layer)
      + age * sin(aSeed * 2.0) * 0.09
      + sin(age * 0.48 + aSeed) * mix(0.09, 0.19, layer);
    p.z += cos(uTime * 0.22 + aSeed) * 0.16
      + sin(age * 0.3 + aSeed * 1.4) * mix(0.07, 0.15, layer);
    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(aSize * (150.0 / max(1.0, -viewPosition.z)), 1.0, 24.0);
    vAlpha = spawned * fadeIn * fadeOut * (0.76 + 0.22 * sin(aSeed * 3.0));
    vKind = aKind;
    vRotation = aSeed * 0.8 + age * aSpin;
  }
`

const snowFragment = `
  uniform float uOpacity;
  varying float vAlpha;
  varying float vKind;
  varying float vRotation;
  const float PI = 3.14159265;
  float segmentDistance(vec2 p, vec2 a, vec2 b) {
    vec2 delta = b - a;
    float t = clamp(dot(p - a, delta) / max(dot(delta, delta), 0.0001), 0.0, 1.0);
    return length(p - (a + delta * t));
  }
  float flakeShape(vec2 p) {
    float distanceToLine = 1.0;
    for (int arm = 0; arm < 6; arm++) {
      float angle = float(arm) * PI / 3.0;
      vec2 axis = vec2(cos(angle), sin(angle));
      distanceToLine = min(distanceToLine, segmentDistance(p, vec2(0.0), axis * 0.84));
      for (int branch = 0; branch < 3; branch++) {
        float along = branch == 0 ? 0.36 : (branch == 1 ? 0.56 : 0.74);
        vec2 base = axis * along;
        vec2 sideA = vec2(cos(angle + 0.82), sin(angle + 0.82));
        vec2 sideB = vec2(cos(angle - 0.82), sin(angle - 0.82));
        distanceToLine = min(distanceToLine, segmentDistance(p, base, base + sideA * 0.2));
        distanceToLine = min(distanceToLine, segmentDistance(p, base, base + sideB * 0.2));
      }
    }
    float crispArms = 1.0 - smoothstep(0.025, 0.095, distanceToLine);
    float softGlow = exp(-distanceToLine * 14.0) * 0.3;
    float crystalCore = 1.0 - smoothstep(0.035, 0.14, length(p));
    return max(crispArms, max(softGlow, crystalCore * 0.72));
  }
  void main() {
    vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0;
    float c = cos(vRotation);
    float s = sin(vRotation);
    p = mat2(c, -s, s, c) * p;
    float d = length(p);
    float fineFlake = (1.0 - smoothstep(0.36, 0.55, d)) + exp(-d * 5.5) * 0.2;
    float largeFlake = flakeShape(p);
    float shape = mix(fineFlake, largeFlake, step(0.5, vKind));
    float layerOpacity = vKind < 0.5 ? 0.54 : (vKind < 1.5 ? 0.78 : 0.94);
    float alpha = shape * vAlpha * uOpacity * layerOpacity;
    if (alpha < 0.025) discard;
    gl_FragColor = vec4(0.91, 0.96, 1.0, alpha);
  }
`

const groundVertex = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.65 + aPhase) * 0.018;
    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(aSize * (190.0 / max(1.0, -viewPosition.z)), 1.0, 12.0);
    vColor = aColor;
    vAlpha = 0.48 + 0.46 * (0.5 + 0.5 * sin(uTime * 1.8 + aPhase));
  }
`

const groundFragment = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0;
    float d = length(p);
    float core = 1.0 - smoothstep(0.06, 0.34, d);
    float glow = exp(-d * 7.0) * 0.34;
    float crossX = exp(-abs(p.x) * 22.0) * exp(-abs(p.y) * 4.5);
    float crossY = exp(-abs(p.y) * 22.0) * exp(-abs(p.x) * 4.5);
    float alpha = (core * 0.46 + glow + max(crossX, crossY) * 0.2) * vAlpha;
    if (alpha < 0.025) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`

function rand(min: number, max: number) { return min + Math.random() * (max - min) }

function makeParticleData() {
  const tree = new Float32Array(PARTICLE_COUNT * 3)
  const galaxy = new Float32Array(PARTICLE_COUNT * 3)
  const tint = new Float32Array(PARTICLE_COUNT * 3)
  const sizes = new Float32Array(PARTICLE_COUNT)
  const phases = new Float32Array(PARTICLE_COUNT)
  const color = new THREE.Color()

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const index = i * 3
    const height = Math.random()
    const y = -11.6 + height * 23.2
    const outerRadius = 0.42 + (1 - height) * 7.65
    const isBough = i % 2 === 0
    const strand = Math.floor(i / 2) % 4
    const strandTurn = strand * TAU / 4 + height * TAU * 5.8
    const turn = isBough
      ? strandTurn + rand(-0.1, 0.1)
      : Math.random() * TAU + height * TAU * 0.34
    const radius = outerRadius * (isBough
      ? 0.86 + Math.random() * 0.14
      : Math.random() < 0.28 ? 0.78 + Math.random() * 0.22 : Math.sqrt(Math.random()) * 0.96)
    tree[index] = Math.cos(turn) * radius + rand(-0.18, 0.18)
    tree[index + 1] = y + rand(-0.28, 0.28) - (isBough ? Math.abs(Math.sin(strandTurn)) * 0.22 : 0)
    tree[index + 2] = Math.sin(turn) * radius + rand(-0.18, 0.18)

    if (i % 18 === 0) {
      const ring = Math.floor(Math.random() * 9)
      const ringAngle = Math.random() * TAU
      const ringRadius = 3.0 + (ring % 3) * 1.7 + rand(-0.26, 0.26)
      galaxy[index] = Math.cos(ringAngle) * ringRadius
      galaxy[index + 1] = -8.8 + ring * 0.35 + rand(-0.3, 0.3)
      galaxy[index + 2] = Math.sin(ringAngle) * ringRadius
    } else {
      const arm = i % 4
      const r = 1.3 + Math.sqrt(Math.random()) * 14.2
      const angle = arm * TAU / 4 + r * 0.31 + rand(-0.46, 0.46)
      galaxy[index] = Math.cos(angle) * r + rand(-0.9, 0.9)
      galaxy[index + 1] = rand(-9.5, 10.8)
      galaxy[index + 2] = Math.sin(angle) * r + rand(-0.9, 0.9)
    }

    const accent = Math.random()
    if (isBough && Math.random() < 0.38) color.setHSL(0.105, 0.92, rand(0.62, 0.82))
    else if (accent < 0.12) color.setHSL(0.10, 0.92, rand(0.56, 0.78))
    else if (accent < 0.29) color.setHSL(0.47, 0.82, rand(0.45, 0.69))
    else if (accent < 0.36) color.setHSL(0.98, 0.72, rand(0.48, 0.66))
    else color.setHSL(0.36 + rand(-0.035, 0.035), 0.76, rand(0.32, 0.58))
    tint[index] = color.r
    tint[index + 1] = color.g
    tint[index + 2] = color.b
    sizes[i] = rand(1.0, 2.55)
    phases[i] = Math.random() * TAU
  }

  return { tree, galaxy, tint, sizes, phases }
}

interface OrnamentSpec {
  tree: THREE.Vector3
  galaxy: THREE.Vector3
  scale: number
  rotation: THREE.Euler
  color: THREE.Color
  phase: number
}

interface OrnamentBatch {
  mesh: THREE.InstancedMesh
  specs: OrnamentSpec[]
  isLight?: boolean
}

function mergeParts(parts: Array<{ geometry: THREE.BufferGeometry; position?: THREE.Vector3; rotation?: THREE.Euler; scale?: THREE.Vector3 }>) {
  const transformed = parts.map(part => {
    const geometry = part.geometry.clone()
    part.geometry.dispose()
    const matrix = new THREE.Matrix4().compose(
      part.position ?? new THREE.Vector3(),
      new THREE.Quaternion().setFromEuler(part.rotation ?? new THREE.Euler()),
      part.scale ?? new THREE.Vector3(1, 1, 1),
    )
    geometry.applyMatrix4(matrix)
    return geometry
  })
  const merged = mergeGeometries(transformed, false)
  transformed.forEach(geometry => geometry.dispose())
  if (!merged) throw new Error('Unable to assemble a Christmas ornament geometry')
  merged.computeVertexNormals()
  return merged
}

function makeStarGeometry(radius = 0.3) {
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5
    const pointRadius = i % 2 === 0 ? radius : radius * 0.43
    const x = Math.cos(angle) * pointRadius
    const y = Math.sin(angle) * pointRadius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: radius * 0.28, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: radius * 0.04, bevelThickness: radius * 0.04 })
  geometry.center()
  return geometry
}

function makeBellGeometry() {
  const profile = [
    [0.02, 0.2], [0.11, 0.17], [0.15, 0.08], [0.21, -0.1], [0.24, -0.18],
    [0.19, -0.21], [0.1, -0.16], [0.02, -0.12],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  return new THREE.LatheGeometry(profile, 14)
}

function makeCandyCaneGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.29, 0), new THREE.Vector3(0, -0.02, 0), new THREE.Vector3(0, 0.22, 0),
    new THREE.Vector3(0.035, 0.36, 0), new THREE.Vector3(0.14, 0.42, 0), new THREE.Vector3(0.24, 0.37, 0),
    new THREE.Vector3(0.27, 0.28, 0),
  ])
  const geometry = new THREE.TubeGeometry(curve, 46, 0.065, 9, false)
  const uv = geometry.getAttribute('uv')
  const colors = new Float32Array(uv.count * 3)
  const red = new THREE.Color('#bd2638')
  const white = new THREE.Color('#fff0d9')
  for (let i = 0; i < uv.count; i++) {
    const stripe = Math.floor(uv.getY(i) * 13 + uv.getX(i) * 2) % 2 === 0 ? red : white
    colors[i * 3] = stripe.r
    colors[i * 3 + 1] = stripe.g
    colors[i * 3 + 2] = stripe.b
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

function makeGingerbreadGeometry() {
  return mergeParts([
    { geometry: new THREE.CapsuleGeometry(0.12, 0.2, 4, 9) },
    { geometry: new THREE.SphereGeometry(0.115, 12, 9), position: new THREE.Vector3(0, 0.255, 0) },
    { geometry: new THREE.CapsuleGeometry(0.052, 0.19, 3, 7), position: new THREE.Vector3(-0.19, 0.045, 0), rotation: new THREE.Euler(0, 0, -0.78) },
    { geometry: new THREE.CapsuleGeometry(0.052, 0.19, 3, 7), position: new THREE.Vector3(0.19, 0.045, 0), rotation: new THREE.Euler(0, 0, 0.78) },
    { geometry: new THREE.CapsuleGeometry(0.055, 0.16, 3, 7), position: new THREE.Vector3(-0.085, -0.245, 0), rotation: new THREE.Euler(0, 0, -0.18) },
    { geometry: new THREE.CapsuleGeometry(0.055, 0.16, 3, 7), position: new THREE.Vector3(0.085, -0.245, 0), rotation: new THREE.Euler(0, 0, 0.18) },
  ])
}

function makeBowGeometry() {
  return mergeParts([
    { geometry: new THREE.TorusGeometry(0.12, 0.027, 6, 16, Math.PI * 1.72), position: new THREE.Vector3(-0.12, 0.02, 0), rotation: new THREE.Euler(0, 0, 0.28), scale: new THREE.Vector3(1.05, 0.78, 0.72) },
    { geometry: new THREE.TorusGeometry(0.12, 0.027, 6, 16, Math.PI * 1.72), position: new THREE.Vector3(0.12, 0.02, 0), rotation: new THREE.Euler(0, 0, Math.PI - 0.28), scale: new THREE.Vector3(1.05, 0.78, 0.72) },
    { geometry: new THREE.SphereGeometry(0.052, 9, 7) },
    { geometry: new THREE.ConeGeometry(0.055, 0.22, 4), position: new THREE.Vector3(-0.075, -0.15, 0), rotation: new THREE.Euler(0, 0, -0.24) },
    { geometry: new THREE.ConeGeometry(0.055, 0.22, 4), position: new THREE.Vector3(0.075, -0.15, 0), rotation: new THREE.Euler(0, 0, 0.24) },
  ])
}

function makeCupcakeGeometry() {
  return mergeParts([
    { geometry: new THREE.ConeGeometry(0.17, 0.24, 10), position: new THREE.Vector3(0, -0.06, 0) },
    { geometry: new THREE.SphereGeometry(0.17, 12, 9), position: new THREE.Vector3(0, 0.095, 0), scale: new THREE.Vector3(1, 0.75, 1) },
  ])
}

const ornamentPalettes = {
  baubles: ['#d82f48', '#e8b34f', '#2d9a78', '#e8e1d1', '#6da9d6', '#933d62'],
  bells: ['#e9bd60', '#f3d98e', '#c78c38'],
  gingerbread: ['#a95d34', '#bd7141', '#d08c53'],
  stars: ['#ffdd82', '#fff0be', '#e3ac45'],
  cupcakes: ['#efb7bd', '#f1d59c', '#e7a9d0', '#fae7cf'],
  bows: ['#bb273d', '#218565', '#e0ae56', '#e6d8c3'],
  gifts: ['#b9273d', '#19785d', '#d3a143', '#f2e6d2', '#704568'],
  lights: ['#fff0a0', '#ff5b5e', '#75f0bc', '#74c9ff', '#ffc66e'],
}

function makeOrnamentSpecs(count: number, palette: string[], minScale: number, maxScale: number, options: { base?: boolean; helix?: number } = {}) {
  return Array.from({ length: count }, (_, i): OrnamentSpec => {
    const height = options.base ? 0.035 + Math.random() * 0.025 : 0.08 + Math.random() * 0.84
    const angle = options.helix !== undefined
      ? height * TAU * options.helix + 0.4
      : options.base ? i * TAU / count + rand(-0.18, 0.18) : Math.random() * TAU
    const y = options.base ? -10.55 + rand(-0.08, 0.08) : -10.25 + height * 20.1
    const radius = options.base ? 7.25 + rand(-0.35, 0.35)
      : (0.45 + (1 - height) * 7.25) * (options.helix !== undefined ? 0.92 : 0.82 + Math.random() * 0.16)
    const tree = new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius)
    const scatterAngle = Math.random() * TAU
    const scatterRadius = rand(4.2, 12.4)
    const galaxy = new THREE.Vector3(Math.cos(scatterAngle) * scatterRadius, rand(-8.7, 9.3), Math.sin(scatterAngle) * scatterRadius)
    return {
      tree,
      galaxy,
      scale: rand(minScale, maxScale),
      rotation: new THREE.Euler(rand(-0.16, 0.16), angle, rand(-0.14, 0.14)),
      color: new THREE.Color(palette[Math.floor(Math.random() * palette.length)]),
      phase: Math.random() * TAU,
    }
  })
}

function addOrnamentBatch(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, specs: OrnamentSpec[], options: { isLight?: boolean; scaleFactor?: number } = {}): OrnamentBatch {
  const mesh = new THREE.InstancedMesh(geometry, material, specs.length)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  const dummy = new THREE.Object3D()
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]
    dummy.position.copy(spec.tree)
    dummy.rotation.copy(spec.rotation)
    dummy.scale.setScalar(spec.scale * (options.scaleFactor ?? 1))
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, spec.color)
  }
  group.add(mesh)
  return { mesh, specs, isLight: options.isLight }
}

function createOrnaments(group: THREE.Group) {
  const batches: OrnamentBatch[] = []
  const shiny = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.28, roughness: 0.2, clearcoat: 0.92, clearcoatRoughness: 0.12, emissive: 0x170a05, emissiveIntensity: 0.2 })
  const enamel = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.16, roughness: 0.34, emissive: 0x120803, emissiveIntensity: 0.14 })
  const gold = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.68, roughness: 0.24, emissive: 0x3c2108, emissiveIntensity: 0.22 })
  const candy = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.3, metalness: 0.02 })
  const cookie = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.02, emissive: 0x1c0903, emissiveIntensity: 0.12 })
  const cake = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.04, emissive: 0x160b0b, emissiveIntensity: 0.12 })
  const satin = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.24, roughness: 0.31, emissive: 0x180506, emissiveIntensity: 0.18 })
  const giftRibbon = new THREE.MeshStandardMaterial({ color: 0xf3d18a, metalness: 0.65, roughness: 0.25, emissive: 0x4c2d0b, emissiveIntensity: 0.22 })
  const ballSpecs = makeOrnamentSpecs(16, ornamentPalettes.baubles, 1.6, 2.2)
  batches.push(addOrnamentBatch(group, new THREE.SphereGeometry(0.22, 16, 12), shiny, ballSpecs))
  batches.push(addOrnamentBatch(group, makeBellGeometry(), gold, makeOrnamentSpecs(6, ornamentPalettes.bells, 1.25, 1.65)))
  batches.push(addOrnamentBatch(group, makeCandyCaneGeometry(), candy, makeOrnamentSpecs(5, ['#ffffff'], 1.3, 1.7)))
  batches.push(addOrnamentBatch(group, makeGingerbreadGeometry(), cookie, makeOrnamentSpecs(4, ornamentPalettes.gingerbread, 1.2, 1.55)))
  batches.push(addOrnamentBatch(group, makeStarGeometry(0.25), gold, makeOrnamentSpecs(7, ornamentPalettes.stars, 0.95, 1.35)))
  batches.push(addOrnamentBatch(group, makeCupcakeGeometry(), cake, makeOrnamentSpecs(4, ornamentPalettes.cupcakes, 1.3, 1.6)))
  batches.push(addOrnamentBatch(group, makeBowGeometry(), satin, makeOrnamentSpecs(6, ornamentPalettes.bows, 1.25, 1.7)))

  const gifts = makeOrnamentSpecs(4, ornamentPalettes.gifts, 1.6, 2.1, { base: true })
  batches.push(addOrnamentBatch(group, new THREE.BoxGeometry(0.56, 0.46, 0.5), enamel, gifts))
  batches.push(addOrnamentBatch(group, new THREE.BoxGeometry(0.085, 0.48, 0.52), giftRibbon, gifts))
  batches.push(addOrnamentBatch(group, new THREE.BoxGeometry(0.58, 0.075, 0.52), giftRibbon, gifts))

  const garlandSpecs = makeOrnamentSpecs(72, ['#e9bd72', '#f7d990'], 0.065, 0.09, { helix: 5.2 })
  batches.push(addOrnamentBatch(group, new THREE.SphereGeometry(1, 7, 5), gold, garlandSpecs))

  const lightSpecs = makeOrnamentSpecs(56, ornamentPalettes.lights, 0.14, 0.18, { helix: 4.35 })
  const bulbs = addOrnamentBatch(group, new THREE.SphereGeometry(1, 9, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), lightSpecs, { isLight: true })
  batches.push(bulbs)
  const glowSpecs = lightSpecs.map(spec => ({ ...spec, scale: spec.scale * 2.35 }))
  const halos = addOrnamentBatch(group, new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), glowSpecs, { isLight: true })
  halos.mesh.renderOrder = 1
  batches.push(halos)
  return batches
}

function makeSnowPoints() {
  const positions = new Float32Array(SNOW_COUNT * 3)
  const seeds = new Float32Array(SNOW_COUNT)
  const phases = new Float32Array(SNOW_COUNT)
  const speeds = new Float32Array(SNOW_COUNT)
  const sizes = new Float32Array(SNOW_COUNT)
  const kinds = new Float32Array(SNOW_COUNT)
  const spins = new Float32Array(SNOW_COUNT)
  for (let i = 0; i < SNOW_COUNT; i++) {
    const index = i * 3
    // Start each flake at its own place in a broad sky volume. On later cycles,
    // the shader respawns it above the whole scene rather than at the tree tip.
    positions[index] = rand(-15.5, 15.5)
    positions[index + 1] = 15.5
    positions[index + 2] = rand(-9.0, 8.0)
    seeds[i] = rand(0, 34)
    const kind = i < SNOW_FINE_COUNT ? 0 : i < SNOW_FINE_COUNT + SNOW_MEDIUM_COUNT ? 1 : 2
    kinds[i] = kind
    speeds[i] = kind === 0 ? rand(2.5, 3.6) : kind === 1 ? rand(2.0, 2.8) : rand(1.6, 2.2)
    phases[i] = rand(0, 24 / speeds[i])
    sizes[i] = kind === 0 ? rand(0.5, 1.0) : kind === 1 ? rand(2.2, 3.4) : rand(4.8, 6.5)
    spins[i] = kind === 0 ? rand(-0.16, 0.16) : kind === 1 ? rand(-0.48, 0.48) : rand(-0.7, 0.7)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1))
  geometry.setAttribute('aSpin', new THREE.BufferAttribute(spins, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uStartTime: { value: 0 },
      uStopTime: { value: 0 },
      uEmit: { value: 0 },
    },
    vertexShader: snowVertex,
    fragmentShader: snowFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  })
  return new THREE.Points(geometry, material)
}

function makeSparkleLayer(positions: Float32Array, colors: Float32Array, sizes: Float32Array, phases: Float32Array) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: groundVertex,
    fragmentShader: groundFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  return new THREE.Points(geometry, material)
}

function makeGroundStars() {
  const count = 7_800
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const phases = new Float32Array(count)
  const color = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const index = i * 3
    const angle = Math.random() * TAU
    const radius = Math.sqrt(Math.random()) * 28
    positions[index] = Math.cos(angle) * radius
    positions[index + 1] = -10.15 + rand(-0.035, 0.035)
    positions[index + 2] = Math.sin(angle) * radius * 0.8 + 3.5
    const hue = Math.random()
    color.set(hue < 0.76 ? '#f5c96f' : hue < 0.92 ? '#fff1c5' : '#d1e5cf')
    color.multiplyScalar(rand(0.72, 1.22))
    colors[index] = color.r
    colors[index + 1] = color.g
    colors[index + 2] = color.b
    sizes[i] = rand(0.45, 1.65)
    phases[i] = Math.random() * TAU
  }
  return makeSparkleLayer(positions, colors, sizes, phases)
}

function makeRippleBase() {
  const rings = 12
  const pointsPerRing = 100
  const count = rings * pointsPerRing
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const phases = new Float32Array(count)
  const color = new THREE.Color()
  for (let ring = 0; ring < rings; ring++) {
    const radius = 2.9 + ring * 0.48
    for (let point = 0; point < pointsPerRing; point++) {
      const i = ring * pointsPerRing + point
      const index = i * 3
      const angle = point / pointsPerRing * TAU
      const ripple = Math.sin(angle * 4 + ring * 0.65) * 0.06
      positions[index] = Math.cos(angle) * (radius + ripple)
      positions[index + 1] = -11.55 + Math.sin(angle * 6 + ring) * 0.035
      positions[index + 2] = Math.sin(angle) * (radius + ripple)
      color.setHSL(0.1 + (ring % 3) * 0.012, 0.54, 0.56 + Math.random() * 0.2)
      colors[index] = color.r
      colors[index + 1] = color.g
      colors[index + 2] = color.b
      sizes[i] = rand(0.42, 1.05)
      phases[i] = Math.random() * TAU
    }
  }
  return makeSparkleLayer(positions, colors, sizes, phases)
}

function makeStarTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')
  if (!context) return null
  const glow = context.createRadialGradient(64, 64, 0, 64, 64, 62)
  glow.addColorStop(0, 'rgba(255,247,205,1)')
  glow.addColorStop(0.12, 'rgba(255,219,139,.84)')
  glow.addColorStop(0.46, 'rgba(250,179,78,.22)')
  glow.addColorStop(1, 'rgba(250,179,78,0)')
  context.fillStyle = glow
  context.fillRect(0, 0, 128, 128)
  context.save()
  context.translate(64, 64)
  context.beginPath()
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5
    const radius = i % 2 === 0 ? 34 : 14
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  }
  context.closePath()
  context.fillStyle = '#fff3c6'
  context.shadowColor = '#ffd77f'
  context.shadowBlur = 16
  context.fill()
  context.restore()
  return new THREE.CanvasTexture(canvas)
}

function makeMeteorTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 48
  const context = canvas.getContext('2d')
  if (!context) return null
  const gradient = context.createLinearGradient(0, 24, 256, 24)
  gradient.addColorStop(0, 'rgba(255,220,150,0)')
  gradient.addColorStop(0.5, 'rgba(255,225,166,.22)')
  gradient.addColorStop(0.86, 'rgba(255,238,202,.82)')
  gradient.addColorStop(1, 'rgba(255,255,244,1)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 256, 48)
  const glow = context.createRadialGradient(236, 24, 0, 236, 24, 34)
  glow.addColorStop(0, 'rgba(255,255,245,1)')
  glow.addColorStop(0.25, 'rgba(255,224,164,.8)')
  glow.addColorStop(1, 'rgba(255,186,96,0)')
  context.fillStyle = glow
  context.fillRect(200, 0, 56, 48)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function TreeScene({ canvasRef, scatter, snow, handFrame }: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  scatter: boolean
  snow: boolean
  handFrame: RefObject<TreeHandFrame | null>
}) {
  const state = useRef({ scatter, snow })
  state.current = { scatter, snow }

  useEffect(() => {
    const activeCanvas = canvasRef.current
    if (!activeCanvas) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas: activeCanvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
    } catch {
      activeCanvas.dataset.webglError = 'true'
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35))
    renderer.setClearColor(0x02030a, 1)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120)
    camera.position.set(0, 0.6, 39)
    scene.add(new THREE.HemisphereLight(0xdce9ff, 0x28151a, 1.25))
    const keyLight = new THREE.DirectionalLight(0xffe9c9, 2.1)
    keyLight.position.set(-9, 14, 18)
    scene.add(keyLight)
    const fillLight = new THREE.PointLight(0x76b8ff, 8, 48, 1.8)
    fillLight.position.set(9, 1, 10)
    scene.add(fillLight)

    const treeGroup = new THREE.Group()
    scene.add(treeGroup)
    const rippleBase = makeRippleBase()
    treeGroup.add(rippleBase)
    const data = makeParticleData()
    const treeGeometry = new THREE.BufferGeometry()
    treeGeometry.setAttribute('position', new THREE.BufferAttribute(data.tree, 3))
    treeGeometry.setAttribute('aTree', new THREE.BufferAttribute(data.tree, 3))
    treeGeometry.setAttribute('aGalaxy', new THREE.BufferAttribute(data.galaxy, 3))
    treeGeometry.setAttribute('aTint', new THREE.BufferAttribute(data.tint, 3))
    treeGeometry.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1))
    treeGeometry.setAttribute('aPhase', new THREE.BufferAttribute(data.phases, 1))
    const treeMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uMorph: { value: 0 }, uMorphTarget: { value: 0 } },
      vertexShader: particleVertex,
      fragmentShader: particleFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const tree = new THREE.Points(treeGeometry, treeMaterial)
    treeGroup.add(tree)
    const ornamentBatches = createOrnaments(treeGroup)

    const starTexture = makeStarTexture()
    const star = new THREE.Sprite(new THREE.SpriteMaterial({
      map: starTexture ?? undefined,
      color: 0xffe5a6,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }))
    star.position.set(0, 12.2, 0)
    star.scale.set(3.2, 3.2, 1)
    treeGroup.add(star)
    const topper = new THREE.Mesh(makeStarGeometry(0.58), new THREE.MeshStandardMaterial({
      color: 0xffdc83,
      metalness: 0.52,
      roughness: 0.22,
      emissive: 0xffaa38,
      emissiveIntensity: 0.52,
    }))
    topper.position.set(0, 12.25, 0.12)
    treeGroup.add(topper)
    const starTreePosition = star.position.clone()
    const topperTreePosition = topper.position.clone()
    const starGalaxyPosition = new THREE.Vector3(-3.8, 8.1, -1.8)
    const topperGalaxyPosition = new THREE.Vector3(-3.8, 8.1, -1.65)
    treeGroup.scale.setScalar(0.86)

    const meteorTrailTexture = makeMeteorTexture()
    const meteor = new THREE.Group()
    const meteorTrailMaterial = new THREE.SpriteMaterial({
      map: meteorTrailTexture ?? undefined,
      color: 0xffe5aa,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const meteorTrail = new THREE.Sprite(meteorTrailMaterial)
    meteorTrail.position.x = -2.5
    meteorTrail.scale.set(5.8, 0.3, 1)
    meteor.add(meteorTrail)
    const meteorHeadMaterial = new THREE.SpriteMaterial({
      map: starTexture ?? undefined,
      color: 0xfff0c4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const meteorHead = new THREE.Sprite(meteorHeadMaterial)
    meteorHead.scale.set(0.85, 0.85, 1)
    meteor.add(meteorHead)
    meteor.visible = false
    scene.add(meteor)
    const meteorVelocity = new THREE.Vector3()
    let meteorActive = false
    let meteorAge = 0
    let meteorDuration = 1.15
    let meteorNextAt = rand(4.5, 8)

    function launchMeteor() {
      const direction = new THREE.Vector3(Math.random() < 0.5 ? 1 : -1, -rand(0.18, 0.58), 0).normalize()
      meteor.position.set(rand(-17, 17), rand(8, 16), rand(-13, -5))
      meteor.rotation.z = Math.atan2(direction.y, direction.x)
      meteorVelocity.copy(direction).multiplyScalar(rand(16, 23))
      meteorAge = 0
      meteorDuration = rand(0.9, 1.35)
      meteorActive = true
      meteor.visible = true
    }

    const backdropGeometry = new THREE.BufferGeometry()
    const backdropPositions = new Float32Array(1_500 * 3)
    const backdropColors = new Float32Array(1_500 * 3)
    const starColor = new THREE.Color()
    for (let i = 0; i < 1_500; i++) {
      const index = i * 3
      backdropPositions[index] = rand(-30, 30)
      backdropPositions[index + 1] = rand(-18, 18)
      backdropPositions[index + 2] = rand(-24, -12)
      starColor.setHSL(Math.random() < 0.25 ? 0.12 : 0.58, 0.48, rand(0.36, 0.72))
      backdropColors[index] = starColor.r
      backdropColors[index + 1] = starColor.g
      backdropColors[index + 2] = starColor.b
    }
    backdropGeometry.setAttribute('position', new THREE.BufferAttribute(backdropPositions, 3))
    backdropGeometry.setAttribute('color', new THREE.BufferAttribute(backdropColors, 3))
    const backdrop = new THREE.Points(backdropGeometry, new THREE.PointsMaterial({
      size: 0.12,
      vertexColors: true,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }))
    scene.add(backdrop)

    const groundStars = makeGroundStars()
    scene.add(groundStars)

    const snowPoints = makeSnowPoints()
    scene.add(snowPoints)
    let width = 1
    let height = 1
    let raf = 0
    let previous = performance.now()
    let time = 0
    let lastHandAt = -1
    let lastPalmX: number | null = null
    let rotationVelocity = 0
    let targetRotationVelocity = 0
    let dragging = false
    let dragX = 0
    let dragY = 0
    let rotationY = 0
    let rotationX = 0
    let snowOpacity = 0
    let snowWasActive = false
    let snowStartTime = 0
    let snowStopTime = 0
    let lastOrnamentMorph = -1
    const ornamentDummy = new THREE.Object3D()
    const flickerColor = new THREE.Color()

    function resize() {
      const rect = activeCanvas!.getBoundingClientRect()
      width = Math.max(1, rect.width)
      height = Math.max(1, rect.height)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.position.z = width < 650 ? 44 : 39
      camera.updateProjectionMatrix()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(activeCanvas)
    resize()

    function pointerDown(event: PointerEvent) {
      dragging = true
      dragX = event.clientX
      dragY = event.clientY
      activeCanvas!.setPointerCapture(event.pointerId)
    }
    function pointerMove(event: PointerEvent) {
      if (!dragging) return
      const dx = event.clientX - dragX
      const dy = event.clientY - dragY
      dragX = event.clientX
      dragY = event.clientY
      rotationY += dx * 0.006
      rotationX = THREE.MathUtils.clamp(rotationX + dy * 0.003, -0.22, 0.22)
      rotationVelocity = dx * 0.00035
    }
    function pointerUp() { dragging = false }
    activeCanvas.addEventListener('pointerdown', pointerDown)
    activeCanvas.addEventListener('pointermove', pointerMove)
    activeCanvas.addEventListener('pointerup', pointerUp)
    activeCanvas.addEventListener('pointercancel', pointerUp)

    function animate(now: number) {
      raf = requestAnimationFrame(animate)
      const dt = Math.min(0.05, Math.max(0.001, (now - previous) / 1000))
      previous = now
      time += dt
      const material = treeMaterial
      material.uniforms.uTime.value = time
      material.uniforms.uMorphTarget.value = state.current.scatter ? 1 : 0
      material.uniforms.uMorph.value += (material.uniforms.uMorphTarget.value - material.uniforms.uMorph.value) *
        (1 - Math.exp(-dt * 4.2))
      const snowMaterial = snowPoints.material as THREE.ShaderMaterial
      snowMaterial.uniforms.uTime.value = time
      if (state.current.snow !== snowWasActive) {
        snowWasActive = state.current.snow
        if (snowWasActive) snowStartTime = time
        else snowStopTime = time
      }
      snowMaterial.uniforms.uStartTime.value = snowStartTime
      snowMaterial.uniforms.uStopTime.value = snowStopTime
      snowMaterial.uniforms.uEmit.value = state.current.snow ? 1 : 0
      const snowFadeSpeed = state.current.snow ? 2.8 : 1.05
      snowOpacity += ((state.current.snow ? 1 : 0) - snowOpacity) * (1 - Math.exp(-dt * snowFadeSpeed))
      snowMaterial.uniforms.uOpacity.value = snowOpacity
      snowPoints.visible = snowOpacity > 0.015
      const groundMaterial = groundStars.material as THREE.ShaderMaterial
      const rippleMaterial = rippleBase.material as THREE.ShaderMaterial
      groundMaterial.uniforms.uTime.value = time
      rippleMaterial.uniforms.uTime.value = time
      const ornamentMorph = THREE.MathUtils.smoothstep(material.uniforms.uMorph.value, 0, 1)
      star.position.lerpVectors(starTreePosition, starGalaxyPosition, ornamentMorph)
      topper.position.lerpVectors(topperTreePosition, topperGalaxyPosition, ornamentMorph)
      const snowLights = snowOpacity > 0.08
      if (Math.abs(ornamentMorph - lastOrnamentMorph) > 0.00005) {
        for (const batch of ornamentBatches) {
          for (let i = 0; i < batch.specs.length; i++) {
            const spec = batch.specs[i]
            ornamentDummy.position.lerpVectors(spec.tree, spec.galaxy, ornamentMorph)
            ornamentDummy.rotation.copy(spec.rotation)
            ornamentDummy.scale.setScalar(spec.scale * (batch.isLight ? 1 : 1 - ornamentMorph * 0.12))
            ornamentDummy.updateMatrix()
            batch.mesh.setMatrixAt(i, ornamentDummy.matrix)
          }
          batch.mesh.instanceMatrix.needsUpdate = true
        }
        lastOrnamentMorph = ornamentMorph
      }
      for (const batch of ornamentBatches) {
        if (!batch.isLight) continue
        for (let i = 0; i < batch.specs.length; i++) {
          const spec = batch.specs[i]
          const flicker = snowLights
            ? 0.48 + 0.52 * (0.5 + 0.5 * Math.sin(time * 7.5 + spec.phase))
            : 0.9 + 0.1 * (0.5 + 0.5 * Math.sin(time * 1.4 + spec.phase))
          flickerColor.copy(spec.color).multiplyScalar(flicker)
          batch.mesh.setColorAt(i, flickerColor)
        }
        if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true
      }

      if (!meteorActive && time >= meteorNextAt) launchMeteor()
      if (meteorActive) {
        meteorAge += dt
        meteor.position.addScaledVector(meteorVelocity, dt)
        const progress = meteorAge / meteorDuration
        const envelope = Math.sin(Math.PI * THREE.MathUtils.clamp(progress, 0, 1))
        meteorTrailMaterial.opacity = envelope * 0.88
        meteorHeadMaterial.opacity = Math.min(1, envelope * 1.25)
        if (meteorAge >= meteorDuration) {
          meteorActive = false
          meteor.visible = false
          meteorTrailMaterial.opacity = 0
          meteorHeadMaterial.opacity = 0
          meteorNextAt = time + rand(8, 16)
        }
      }

      const hand = handFrame.current
      if (hand && hand.now !== lastHandAt) {
        const handDt = lastHandAt > 0 ? Math.max((hand.now - lastHandAt) / 1000, 0.035) : 0.08
        if (hand.circleActive && hand.circleAngularVelocity !== 0) {
          // Image-space Y points down, so negate its angular velocity to make the tree follow the same visible circle direction.
          targetRotationVelocity = THREE.MathUtils.clamp(-hand.circleAngularVelocity, -11.5, 11.5)
          lastPalmX = null
        } else if (hand.pose !== 'Pointing_Up' && hand.palm && now - hand.now < 220) {
          if (lastPalmX !== null) {
            const dx = hand.palm.x - lastPalmX
            targetRotationVelocity = THREE.MathUtils.clamp(dx * 2.5 / handDt, -3.6, 3.6)
          }
          lastPalmX = hand.palm.x
        } else if (hand.pose === 'Pointing_Up' || !hand.palm || now - hand.now >= 220) {
          targetRotationVelocity = 0
          lastPalmX = null
        }
        lastHandAt = hand.now
      }
      if (hand && now - hand.now >= 220) targetRotationVelocity = 0
      if (!dragging) {
        rotationVelocity += (targetRotationVelocity - rotationVelocity) * (1 - Math.exp(-dt * 15))
        rotationY += rotationVelocity * dt
        if (Math.abs(targetRotationVelocity) < 0.02) rotationVelocity *= Math.exp(-dt * 4.8)
        if (hand?.palm && now - hand.now < 220) {
          const targetX = THREE.MathUtils.clamp((hand.palm.y - 0.5) * -0.35, -0.18, 0.18)
          rotationX += (targetX - rotationX) * (1 - Math.exp(-dt * 1.8))
        }
      }
      treeGroup.rotation.y = rotationY
      treeGroup.rotation.x = rotationX
      star.material.rotation += dt * 0.1
      const pulse = 1 + Math.sin(time * 1.4) * 0.06
      star.scale.set(3.2 * pulse, 3.2 * pulse, 1)
      topper.rotation.y = Math.sin(time * 0.34) * 0.16
      topper.rotation.z = Math.sin(time * 0.58) * 0.04
      backdrop.rotation.z = Math.sin(time * 0.035) * 0.008
      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(raf)
      resizeObserver.disconnect()
      activeCanvas.removeEventListener('pointerdown', pointerDown)
      activeCanvas.removeEventListener('pointermove', pointerMove)
      activeCanvas.removeEventListener('pointerup', pointerUp)
      activeCanvas.removeEventListener('pointercancel', pointerUp)
      treeGeometry.dispose()
      treeMaterial.dispose()
      backdropGeometry.dispose()
      ;(backdrop.material as THREE.Material).dispose()
      ;(groundStars.geometry as THREE.BufferGeometry).dispose()
      ;(groundStars.material as THREE.Material).dispose()
      ;(rippleBase.geometry as THREE.BufferGeometry).dispose()
      ;(rippleBase.material as THREE.Material).dispose()
      for (const batch of ornamentBatches) {
        batch.mesh.geometry.dispose()
        const materials = Array.isArray(batch.mesh.material) ? batch.mesh.material : [batch.mesh.material]
        materials.forEach(ornamentMaterial => ornamentMaterial.dispose())
      }
      topper.geometry.dispose()
      topper.material.dispose()
      snowPoints.geometry.dispose()
      ;(snowPoints.material as THREE.Material).dispose()
      meteorTrailMaterial.dispose()
      meteorHeadMaterial.dispose()
      meteorTrailTexture?.dispose()
      starTexture?.dispose()
      star.material.dispose()
      renderer.dispose()
    }
  }, [canvasRef, handFrame])

  return <canvas ref={canvasRef} className="galaxy-canvas" aria-label="3D 粒子圣诞树与星云交互画布" />
}
