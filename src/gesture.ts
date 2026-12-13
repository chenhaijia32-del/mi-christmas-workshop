import { clamp, defaultAim, mapAim, oneEuro, POSE_GRACE_MS, type AimTuning } from './aim.ts'
import { HAND } from './hand-config.ts'
import type { AimBounds } from './calibration'
import type { Point } from './layout'
import type { InputEvent, Session } from './machine'

interface Landmark extends Point { z?: number }
export interface HandSample {
  points: Landmark[]
  pose: string
  score: number | null
  hand: string | null
  handScore: number | null
  aspect: number
}
export interface Reading {
  gesture: string
  tip?: Point
  rawTip?: Point
  mappedTip?: Point
  palm?: Point
  speed?: number
  pinch?: number
  modelPose?: string
  score?: number | null
  hand?: string | null
  handScore?: number | null
}

type Stage = Pick<Session, 'phase' | 'settling' | 'hovered' | 'revision' | 'hasShuffled'>
type TimedPoint = Point & { time: number }
const mirror = ({ x, y }: Point): Point => ({ x: 1 - x, y })
const average = (points: Landmark[], indices: number[]) => ({
  x: indices.reduce((sum, id) => sum + points[id].x, 0) / indices.length,
  y: indices.reduce((sum, id) => sum + points[id].y, 0) / indices.length,
})

export function createGestureGate(send: (event: InputEvent) => void, toStage: (point: Point) => Point,
  onRevealSwipe: () => void = () => {}) {
  let revision = -1
  let seenAt = -Infinity
  let lastPalm: TimedPoint | null = null
  let speed = 0
  let swipe: TimedPoint[] = []
  let lastSwipe = -Infinity
  let candidate: { pose: string; at: number; frames: number } | null = null
  let latched = ''
  const filter = oneEuro()
  let lockedPoint: Point | undefined
  let aimedAt = -Infinity
  let aiming = false
  let openPinch = false
  let pinching = false
  let sentPinch = false
  let pending: { at: number; slot: number; frames: number } | null = null

  function clearAim() {
    if (aiming) send({ type: 'POINTER_LEAVE' })
    aiming = false
    filter.reset()
    lockedPoint = undefined
  }

  function release() {
    if (sentPinch) send({ type: 'PINCH_END' })
    sentPinch = pinching = openPinch = false
    pending = null
  }

  function reset() {
    clearAim()
    release()
    seenAt = aimedAt = -Infinity
    lastPalm = null
    candidate = null
    swipe = []
    lastSwipe = -Infinity
    latched = ''
    speed = 0
  }

  function stable(pose: string, now: number) {
    if (candidate?.pose !== pose) candidate = { pose, at: now, frames: 0 }
    candidate.frames += 1
    if (latched === pose || now - candidate.at < HAND.stableMs || candidate.frames < HAND.stableFrames) return false
    latched = pose
    return true
  }

  function step(sample: HandSample | null, now: number, stage: Stage, tune: AimTuning = defaultAim, bounds: AimBounds | null = null): Reading {
    if (revision !== stage.revision) {
      reset()
      revision = stage.revision
    }

    if (!sample || sample.points.length !== 21) {
      pending = null
      candidate = null
      swipe = []
      lastPalm = null
      speed = 0
      if (now - seenAt >= tune.lostMs) {
        clearAim()
        release()
        latched = ''
      }
      return { gesture: aiming ? 'Tracking · holding' : 'No hand', mappedTip: lockedPoint }
    }

    seenAt = now
    const { points, aspect } = sample
    const palm = mirror(average(points, [0, 5, 9, 13, 17]))
    const tip = mirror(points[8])
    const distance = (a: number, b: number) =>
      Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y)
    const palmSize = Math.max(0.001, (distance(0, 9) + distance(5, 17)) / 2)
    const pinch = distance(4, 8) / palmSize
    if (lastPalm && now > lastPalm.time) speed = speed * 0.55 + 0.45 * (palm.x - lastPalm.x) * 1000 / (now - lastPalm.time)
    lastPalm = { ...palm, time: now }

    const pose = (sample.score ?? 0) >= HAND.classification ? sample.pose : ''
    const reading: Reading = {
      gesture: pose || 'Unclassified', tip, rawTip: points[8], palm, speed, pinch,
      modelPose: sample.pose, score: sample.score, hand: sample.hand, handScore: sample.handScore,
    }
    if (pose !== latched) latched = ''

    const canSwipeToShuffle = !stage.settling && stage.phase === 'IDLE'
    const canSwipeToTree = !stage.settling && (stage.phase === 'REVEALED' || stage.phase === 'TRANSFER_READY')
    if ((canSwipeToShuffle || canSwipeToTree) && pose === 'Open_Palm') {
      swipe.push({ ...palm, time: now })
      swipe = swipe.filter(point => now - point.time <= HAND.swipeWindowMs)
      const first = swipe[0]
      const dx = palm.x - first.x
      const dy = palm.y - first.y
      const windowMs = now - first.time
      const travel = swipe.slice(1).reduce((sum, point, i) => sum + Math.abs(point.x - swipe[i].x), 0)
      if (swipe.length >= 3 && windowMs >= 70 && now - lastSwipe >= HAND.swipeCooldownMs &&
        Math.abs(dx) >= HAND.swipeDistance && Math.abs(dx) * 1000 >= HAND.swipeSpeed * windowMs &&
        Math.abs(dx) >= HAND.swipeDominance * Math.abs(dy) && Math.abs(dx) >= HAND.swipeStraightness * travel) {
        lastSwipe = now
        swipe = []
        if (canSwipeToTree) {
          onRevealSwipe()
          reading.gesture = 'Enter Christmas tree'
        } else {
          send({ type: 'SWIPE' })
          reading.gesture = dx > 0 ? 'Swipe right' : 'Swipe left'
        }
      }
    } else swipe = []

    if (!stage.settling && stage.phase === 'IDLE' && stage.hasShuffled && pose === 'Closed_Fist') {
      if (stable(pose, now)) send({ type: 'FIST' })
    } else if (!stage.settling && stage.phase === 'GATHERED' && pose === 'Open_Palm') {
      if (stable(pose, now)) send({ type: 'OPEN_PALM' })
    } else candidate = null

    const selecting = !stage.settling && (stage.phase === 'FANNED' || stage.phase === 'HOVERING')
    // Use finger geometry as a fallback when the canned upright gesture drops out.
    // Ratios are relative to joint chains, so rotating the wrist in the image does not change them.
    const straightness = (base: number) => distance(base, base + 3) /
      Math.max(0.001, distance(base, base + 1) + distance(base + 1, base + 2) + distance(base + 2, base + 3))
    const straightIndex = straightness(5)
    const other = Math.min(straightness(9), straightness(13), straightness(17))
    const validIndex = Math.min(distance(5, 6), distance(6, 7), distance(7, 8)) > 0.04 * palmSize
    const posed = pose === 'Pointing_Up' || (pose !== 'Open_Palm' && pose !== 'Closed_Fist' &&
      validIndex && distance(5, 8) / palmSize > 0.60 - 0.20 * tune.poseTolerance &&
      straightIndex > 0.88 - 0.26 * tune.poseTolerance &&
      straightIndex - other > 0.17 - 0.12 * tune.poseTolerance)
    const canAim = posed || (aiming && now - aimedAt <= POSE_GRACE_MS)
    if (pinch >= HAND.pinchRelease) {
      if (pinching || sentPinch) release()
      if (selecting && posed) openPinch = true
    }

    // Freeze aim at the first threshold crossing, even if classification changes as the fingers meet.
    if (selecting && openPinch && !pinching && pose !== 'Closed_Fist' && pinch <= HAND.pinchEnter) {
      pinching = true
      if (aiming && stage.hovered !== null) pending = { at: now, slot: stage.hovered, frames: 0 }
    }
    if (pending) {
      if (!selecting || stage.hovered !== pending.slot) pending = null
      else if (++pending.frames >= HAND.stableFrames && now - pending.at >= HAND.pinchMs) {
        sentPinch = true
        pending = null
        send({ type: 'PINCH_START' })
      }
    }
    if (pinching) reading.gesture = sentPinch ? 'Pinch confirmed' : pending ? 'Pinch · holding' : 'Pinch'

    if (selecting && canAim && !pinching) {
      const filtered = filter.step(mapAim(points[8], tune, bounds), now, tune.smoothing)
      lockedPoint = toStage({ x: clamp(filtered.x), y: clamp(filtered.y) })
      send({ type: 'POINTER_MOVE', ...lockedPoint, stableHit: true })
      aiming = true
      if (posed) aimedAt = now
    } else if (!(selecting && pending) && (!selecting || now - aimedAt >= POSE_GRACE_MS)) {
      if (selecting) clearAim()
      else aiming = false // The existing draw keeps the locked spark origin.
      if (!pinching) openPinch = false
    }
    reading.mappedTip = lockedPoint

    return reading
  }

  return { step, reset }
}
