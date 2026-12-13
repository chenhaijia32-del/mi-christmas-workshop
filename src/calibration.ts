import type { Point } from './layout'

export interface AimBounds { minX: number; maxX: number; minY: number; maxY: number }
export const CALIBRATION_KEY = 'mi.hand-range.v1'
export const RANGE_STEPS = ['Left', 'Right', 'Top', 'Bottom'] as const
export const DEFAULT_BOUNDS: AimBounds = { minX: 0.2, maxX: 0.8, minY: 0.2, maxY: 0.8 }
export const MIN_SPAN = 0.16
export const HOLD_MS = 1000

export function validBounds(bounds: AimBounds | null): bounds is AimBounds {
  if (!bounds) return false
  return [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY].every(n => Number.isFinite(n) && n >= 0 && n <= 1)
    && bounds.maxX - bounds.minX >= MIN_SPAN && bounds.maxY - bounds.minY >= MIN_SPAN
}

export function boundsFrom(points: Point[]): AimBounds | null {
  if (points.length !== RANGE_STEPS.length) return null
  const bounds = { minX: points[0].x, maxX: points[1].x, minY: points[2].y, maxY: points[3].y }
  return validBounds(bounds) ? bounds : null
}

export function stableMedian(samples: Point[]): Point | null {
  if (samples.length < 10) return null
  const quantile = (xs: number[], p: number) => {
    const rank = (xs.length - 1) * p
    const i = Math.floor(rank)
    return xs[i] + (xs[Math.ceil(rank)] - xs[i]) * (rank - i)
  }
  const x = samples.map(p => p.x).sort((a, b) => a - b)
  const y = samples.map(p => p.y).sort((a, b) => a - b)
  if ([x, y].some(axis => quantile(axis, 0.9) - quantile(axis, 0.1) > 0.035)) return null
  return { x: quantile(x, 0.5), y: quantile(y, 0.5) }
}

export function readBounds() {
  try {
    const bounds = JSON.parse(localStorage.getItem(CALIBRATION_KEY) ?? 'null') as AimBounds | null
    return validBounds(bounds) ? bounds : null
  } catch { return null }
}
