import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Point } from './layout'
import { boundsFrom, CALIBRATION_KEY, HOLD_MS, RANGE_STEPS, readBounds, stableMedian } from './calibration'

type Frame = Point & { time: number }
interface Attempt { edges: Point[]; samples: Frame[]; armed: boolean }

export function useRangeCalibration(debug: boolean, running: boolean, available: boolean) {
  const [bounds, setBounds] = useState(readBounds)
  const [step, setStep] = useState<number | null>(null)
  const [armed, setArmed] = useState(false)
  const [status, setStatus] = useState('')
  const [showZones, setShowZones] = useState(false)
  const attempt = useRef<Attempt | null>(null)

  function cancel() {
    attempt.current = null
    setStep(null)
    setArmed(false)
    setStatus('Calibration cancelled.')
  }

  function beginOrCapture() {
    if (!debug) return
    if (!running || !available) {
      setStatus(running ? 'Wait for the card animation to finish.' : 'Press H to enable the camera first.')
      return
    }
    if (!attempt.current) {
      attempt.current = { edges: [], samples: [], armed: false }
      setStep(0)
      setStatus('')
      return
    }
    if (attempt.current.armed) return
    attempt.current.samples = []
    attempt.current.armed = true
    setArmed(true)
    setStatus('Hold still for one second…')
  }

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!debug || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
    if (event.code === 'KeyC') { event.preventDefault(); beginOrCapture() }
    if (event.code === 'Escape' && attempt.current) cancel()
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcut(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  useEffect(() => {
    if ((!debug || !running) && attempt.current) cancel()
  }, [debug, running])

  function capture(raw: Point | undefined, now: number) {
    const active = attempt.current
    if (!active) return false
    if (!active.armed) return true
    if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y) ||
        raw.x < 0 || raw.x > 1 || raw.y < 0 || raw.y > 1) {
      active.samples = []
      return true
    }
    if (now - (active.samples.at(-1)?.time ?? now) > 200) active.samples = []
    active.samples.push({ x: 1 - raw.x, y: raw.y, time: now })
    if (now - active.samples[0].time < HOLD_MS || active.samples.length < 10) return true
    const point = stableMedian(active.samples)
    active.samples = []
    if (!point) {
      setStatus('Movement detected. Hold still for one second…')
      return true
    }
    active.edges.push(point)
    active.armed = false
    setArmed(false)
    if (active.edges.length < RANGE_STEPS.length) {
      setStep(active.edges.length)
      setStatus('Edge captured.')
      return true
    }
    attempt.current = null
    setStep(null)
    const next = boundsFrom(active.edges)
    if (!next) {
      setStatus('Range too small or edges out of order. Press C to try again.')
      return true
    }
    setBounds(next)
    try {
      localStorage.setItem(CALIBRATION_KEY, JSON.stringify(next))
      setStatus('Calibration saved.')
    } catch { setStatus('Calibration applied for this visit. Browser storage unavailable.') }
    return true
  }

  function restore() {
    setBounds(null)
    try {
      localStorage.removeItem(CALIBRATION_KEY)
      setStatus('Default range restored.')
    } catch { setStatus('Default range applied for this visit. Browser storage unavailable.') }
  }

  return { bounds, step, armed, status, showZones, setShowZones, beginOrCapture, cancel, capture, restore }
}

export type RangeCalibration = ReturnType<typeof useRangeCalibration>
