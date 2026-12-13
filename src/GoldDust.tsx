import { useEffect, useRef, useState } from 'react'

const COUNT = 124
const palette = ['#d2a96d', '#e7c18d', '#f4d39b', '#ffe4b7', '#fff0d6']
const tau = Math.PI * 2
const random = (min: number, max: number) => min + Math.random() * (max - min)
const ease = (n: number) => {
  const t = Math.max(0, Math.min(1, n))
  return t * t * (3 - 2 * t)
}

function makeMote(index: number) {
  const side = index < 96
  const [minX, maxX] = index < 48 ? [0.02, 0.43] : side ? [0.57, 0.98] : [0.27, 0.73]
  const glint = index % 17 === 0
  return {
    minX, maxX,
    x: random(minX, maxX),
    y: Math.random(),
    radius: glint ? random(2.25, 3) : random(0.85, 2.35),
    shape: random(0.63, 0.96),
    vx: random(-2.5, 2.5),
    vy: random(8, 17),
    sway: random(0.45, 0.95),
    opacity: side ? random(0.54, 0.94) : random(0.39, 0.78),
    period: random(3, 8),
    phase: random(0, tau),
    glint,
    colorIndex: glint ? palette.length - 1 : Math.floor(Math.random() * (palette.length - 1)),
  }
}

function makeHalo(color: string) {
  const stamp = document.createElement('canvas')
  stamp.width = stamp.height = 24
  const paint = stamp.getContext('2d')
  if (!paint) return stamp
  const gradient = paint.createRadialGradient(12, 12, 0, 12, 12, 12)
  gradient.addColorStop(0, color)
  gradient.addColorStop(0.42, color + '65')
  gradient.addColorStop(1, color + '00')
  paint.fillStyle = gradient
  paint.fillRect(0, 0, 24, 24)
  return stamp
}

export function useGoldDust() {
  const [enabled, setEnabled] = useState(true)
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.code !== 'KeyP' || event.repeat || event.metaKey || event.ctrlKey ||
        event.altKey || event.isComposing) return
      setEnabled(value => !value)
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
  return enabled
}

export function GoldDust({ enabled, measure, onFps }: {
  enabled: boolean
  measure: boolean
  onFps: (fps: number | null) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const motes = useRef<ReturnType<typeof makeMote>[] | null>(null)
  const halos = useRef<HTMLCanvasElement[] | null>(null)
  const elapsed = useRef(0)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const particles = motes.current ??= Array.from({ length: COUNT }, (_, index) => makeMote(index))
    const haloStamps = halos.current ??= palette.map(makeHalo)
    let width = 0
    let height = 0
    let request: number | null = null
    let last: number | null = null
    let sampleStart: number | null = null
    let frames = 0

    function draw(context: CanvasRenderingContext2D, dt: number) {
      if (!width || !height) return
      context.clearRect(0, 0, width, height)
      elapsed.current += dt
      for (const mote of particles) {
        const wind = Math.sin(elapsed.current * mote.sway + mote.phase)
        mote.x += (mote.vx + wind * 3.0) * dt / width
        mote.y -= mote.vy * dt / height
        if (mote.y < 0) {
          mote.y += 1
          mote.x = random(mote.minX, mote.maxX)
        }
        const laneWidth = mote.maxX - mote.minX
        if (mote.x < mote.minX) mote.x += laneWidth
        if (mote.x > mote.maxX) mote.x -= laneWidth

        const edgeFade = ease(Math.min(mote.y, 1 - mote.y) / 0.09) *
          ease(Math.min(mote.x - mote.minX, mote.maxX - mote.x) / 0.036)
        const titleFade = 1 - (1 - ease((Math.abs(mote.x - 0.5) - 0.16) / 0.07)) *
          (1 - ease((mote.y - 0.24) / 0.12))
        const wave = (1 + Math.sin(elapsed.current * tau / mote.period + mote.phase)) / 2
        const glint = mote.glint ? wave ** 9 : 0
        const alpha = Math.min(0.94, mote.opacity * (0.74 + 0.26 * wave) + 0.19 * glint) *
          edgeFade * titleFade
        if (alpha < 0.006) continue
        const x = mote.x * width
        const y = mote.y * height

        if (mote.radius >= 0.9) {
          const haloRadius = mote.radius + 1.3 + 0.85 * glint
          context.globalAlpha = alpha * (0.43 + 0.28 * glint)
          context.drawImage(haloStamps[mote.colorIndex],
            x - haloRadius, y - haloRadius, haloRadius * 2, haloRadius * 2)
        }
        context.fillStyle = palette[mote.colorIndex]
        context.globalAlpha = alpha
        context.beginPath()
        context.ellipse(x, y, mote.radius, mote.radius * mote.shape, mote.phase + wind * 0.38, 0, tau)
        context.fill()
      }
    }

    function frame(now: number) {
      request = null
      if (document.hidden) return
      if (enabled && ctx) draw(ctx, last === null ? 0 : Math.min(0.05, (now - last) / 1000))
      last = now
      if (measure) {
        sampleStart ??= now
        const interval = now - sampleStart
        if (interval >= 900) {
          onFps(Math.round(frames * 1000 / interval))
          sampleStart = now
          frames = 0
        }
        frames++
      }
      request = requestAnimationFrame(frame)
    }

    function syncVisibility() {
      if (request !== null) cancelAnimationFrame(request)
      request = null
      last = sampleStart = null
      frames = 0
      if (measure) onFps(null)
      if (!document.hidden && (enabled || measure)) request = requestAnimationFrame(frame)
    }

    const observer = new ResizeObserver(([entry]) => {
      if (!enabled) return
      width = entry.contentRect.width
      height = entry.contentRect.height
      const density = Math.min(window.devicePixelRatio || 1, 1.5)
      canvas.width = Math.max(1, Math.round(width * density))
      canvas.height = Math.max(1, Math.round(height * density))
      ctx.setTransform(canvas.width / (width || 1), 0, 0, canvas.height / (height || 1), 0, 0)
    })
    if (enabled) observer.observe(canvas)
    document.addEventListener('visibilitychange', syncVisibility)
    syncVisibility()
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', syncVisibility)
      if (request !== null) cancelAnimationFrame(request)
    }
  }, [enabled, measure, onFps])

  return <canvas ref={ref} className="gold-dust" aria-hidden="true" hidden={!enabled} width={1} height={1} />
}
