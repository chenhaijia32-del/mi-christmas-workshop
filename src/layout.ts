export interface Point { x: number; y: number }
export interface Pose extends Point { angle: number; scale: number }

export const CENTER_X = 800 / 9
export const CARD_HEIGHT = 39
export const CARD_WIDTH = CARD_HEIGHT * 105 / 148

export const revealPose: Pose = { x: CENTER_X, y: 50, angle: 0, scale: 2.19 }

export function stackPose(index: number, gathered: boolean): Pose {
  const d = index - 5
  return {
    x: CENTER_X + d * (gathered ? 0.28 : 0.85),
    y: 59 + d * (gathered ? 0.18 : 0.52),
    angle: d * (gathered ? 0.15 : 1.7),
    scale: 1.13,
  }
}

export function fanPose(index: number, lifted = false): Pose {
  const slot = index - 2.5
  return {
    x: CENTER_X + slot * (lifted ? 18.6 : 17.1),
    y: 60 + 1.58 * slot ** 2 - (lifted ? 5.2 : 0),
    angle: slot * 8.6,
    scale: lifted ? 1.10 : 1,
  }
}

function contains(point: Point, pose: Pose): boolean {
  const theta = pose.angle * Math.PI / 180
  const dx = (point.x - pose.x) / pose.scale
  const dy = (point.y - pose.y) / pose.scale
  const x = Math.abs(dx * Math.cos(theta) + dy * Math.sin(theta))
  const y = Math.abs(-dx * Math.sin(theta) + dy * Math.cos(theta))
  const radius = 0.78
  const cornerX = Math.max(0, x - (CARD_WIDTH / 2 - radius))
  const cornerY = Math.max(0, y - (CARD_HEIGHT / 2 - radius))
  return Math.hypot(cornerX, cornerY) <= radius
}

export function fanHit(point: Point, lifted: number | null = null): number | null {
  // The static layout owns overlaps. A lifted card can retain aim in the
  // new area it exposes, without taking over another slot's hit region.
  for (let slot = 5; slot >= 0; slot--) {
    if (contains(point, fanPose(slot))) return slot
  }
  if (lifted !== null && contains(point, fanPose(lifted, true))) return lifted
  return null
}
