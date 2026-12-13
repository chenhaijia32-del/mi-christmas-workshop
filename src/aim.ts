import type { AimBounds } from './calibration'
import type { Point } from './layout'

export const aimControls = {
  xGain: { label: 'Horizontal gain', min: 0.6, max: 1.8, step: 0.05, initial: 1 },
  yGain: { label: 'Vertical gain', min: 0.6, max: 1.8, step: 0.05, initial: 1 },
  xOffset: { label: 'Horizontal center offset', min: -0.25, max: 0.25, step: 0.01, initial: 0 },
  yOffset: { label: 'Vertical center offset', min: -0.25, max: 0.25, step: 0.01, initial: 0 },
  smoothing: { label: 'Smoothing strength', min: 0, max: 1, step: 0.05, initial: 0.20 },
  poseTolerance: { label: 'Index pose tolerance', min: 0, max: 1, step: 0.05, initial: 0.65 },
  lostMs: { label: 'Tracking loss (ms)', min: 80, max: 450, step: 10, initial: 200 },
}
export type AimTuning = Record<keyof typeof aimControls, number>
export const aimKeys = Object.keys(aimControls) as (keyof AimTuning)[]
export const defaultAim = Object.fromEntries(aimKeys.map(key => [key, aimControls[key].initial])) as AimTuning
export const AIM_KEY = 'mi.hand-aim.v1'
export const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(value, max))
export const POSE_GRACE_MS = 200

export function loadAim(): AimTuning {
  try {
    const values = JSON.parse(localStorage.getItem(AIM_KEY) ?? '{}')
    return Object.fromEntries(aimKeys.map(key => {
      const spec = aimControls[key]
      const value = values?.[key]
      return [key, Number.isFinite(value) ? clamp(value, spec.min, spec.max) : spec.initial]
    })) as AimTuning
  } catch {
    return defaultAim
  }
}

export function mapAim(raw: Point, tune: AimTuning, bounds: AimBounds | null = null): Point {
  if (bounds) return {
    x: (1 - raw.x - bounds.minX) / (bounds.maxX - bounds.minX),
    y: (raw.y - bounds.minY) / (bounds.maxY - bounds.minY),
  }
  // Normalize camera point 8 exactly once. Leave values unbounded until after filtering.
  return {
    x: 0.5 + ((1 - raw.x) - (0.5 + tune.xOffset)) * tune.xGain / 0.60,
    y: 0.5 + (raw.y - (0.5 + tune.yOffset)) * tune.yGain / 0.60,
  }
}

export function oneEuro() {
  let previous: Point | null = null
  let filtered: Point | null = null
  let velocity = { x: 0, y: 0 }
  let timestamp = 0
  const weight = (hz: number, dt: number) => (2 * Math.PI * hz * dt) / (1 + 2 * Math.PI * hz * dt)
  return {
    reset() { previous = filtered = null; velocity = { x: 0, y: 0 } },
    step(point: Point, now: number, strength: number): Point {
      if (!previous || !filtered) {
        timestamp = now
        return previous = filtered = point
      }
      const dt = clamp((now - timestamp) / 1000, 1 / 120, 1 / 12)
      const derivative = weight(2.5, dt)
      const nextAxis = (axis: keyof Point) => {
        velocity[axis] += derivative * ((point[axis] - previous![axis]) / dt - velocity[axis])
        const cutoff = (4.2 - 3.6 * strength) + 4.0 * Math.abs(velocity[axis])
        return filtered![axis] + weight(cutoff, dt) * (point[axis] - filtered![axis])
      }
      filtered = { x: nextAxis('x'), y: nextAxis('y') }
      previous = point
      timestamp = now
      return filtered
    },
  }
}
