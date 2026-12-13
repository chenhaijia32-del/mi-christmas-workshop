import { useEffect, useEffectEvent, type RefObject } from 'react'
import type { InputEvent } from './machine'
import type { Point } from './layout'

export type SendInput = (event: InputEvent) => void
export interface InputContext {
  send: SendInput
  // Convert client coordinates to stage units, with 100 units per stage height.
  toStage: (clientX: number, clientY: number) => Point | null
}
export type InputSource = (context: InputContext) => () => void

const KEYMAP: Record<string, InputEvent | undefined> = {
  KeyS: { type: 'SWIPE' }, KeyG: { type: 'FIST' }, KeyO: { type: 'OPEN_PALM' },
  KeyR: { type: 'RESET' }, Space: { type: 'TOGGLE_REVEAL' },
}

export function useInput(
  stage: RefObject<HTMLElement | null>,
  enabled: boolean,
  send: SendInput,
  toggleDebug: () => void,
  reportFullscreenError: (message: string) => void,
  source?: InputSource,
  mouseEnabled = true,
  calibrationActive = false,
) {
  const calibrating = useEffectEvent(() => calibrationActive)
  const emit = useEffectEvent(send)
  const canUseMouse = useEffectEvent(() => mouseEnabled)
  const debug = useEffectEvent(toggleDebug)
  const fullscreenError = useEffectEvent(reportFullscreenError)

  useEffect(() => {
    if (!enabled || !stage.current) return
    const element = stage.current
    let target: Point | null = null
    let position: Point | null = null
    let frame = 0
    let mouseDown = false

    function toStage(clientX: number, clientY: number): Point | null {
      const bounds = element.getBoundingClientRect()
      if (!bounds.height || clientX < bounds.left || clientX >= bounds.right ||
        clientY < bounds.top || clientY >= bounds.bottom) return null
      return { x: (clientX - bounds.left) * 100 / bounds.height, y: (clientY - bounds.top) * 100 / bounds.height }
    }

    function tick() {
      frame = 0
      if (!canUseMouse()) {
        target = position = null
        return
      }
      if (!target) return
      position ??= target
      const dx = target.x - position.x
      const dy = target.y - position.y
      const moving = Math.hypot(dx, dy) > 0.08
      position = moving ? { x: position.x + dx * 0.36, y: position.y + dy * 0.36 } : target
      emit({ type: 'POINTER_MOVE', ...position })
      if (moving) frame = requestAnimationFrame(tick)
    }

    function leave() {
      if (!target && !position) return
      target = position = null
      cancelAnimationFrame(frame)
      frame = 0
      if (canUseMouse()) emit({ type: 'POINTER_LEAVE' })
    }

    function move(event: PointerEvent) {
      if (!canUseMouse() || !event.isPrimary || event.pointerType !== 'mouse') return
      const point = toStage(event.clientX, event.clientY)
      if (!point) return leave()
      target = point
      if (!frame) frame = requestAnimationFrame(tick)
    }

    function down(event: PointerEvent) {
      if (!canUseMouse() || !event.isPrimary || event.pointerType !== 'mouse' || event.button !== 0) return
      const origin = toStage(event.clientX, event.clientY)
      if (!origin) return
      mouseDown = true
      emit({ type: 'PINCH_START', origin })
    }

    function up() {
      if (!mouseDown) return
      mouseDown = false
      if (canUseMouse()) emit({ type: 'PINCH_END' })
    }

    function blur() {
      leave()
      up()
    }

    async function fullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
        fullscreenError('')
      } catch {
        fullscreenError('Fullscreen is unavailable in this window. Open the local address in a browser.')
      }
    }

    function keydown(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return
      if (event.code === 'KeyD') return debug()
      if (event.code === 'KeyF') return void fullscreen()
      if (calibrating()) return
      const input = KEYMAP[event.code]
      if (!input) return
      event.preventDefault()
      if (input.type === 'RESET') leave()
      emit(input)
    }

    window.addEventListener('pointermove', move)
    element.addEventListener('pointerleave', leave)
    element.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', leave)
    window.addEventListener('keydown', keydown)
    const disconnect = source?.({ send: event => emit(event), toStage })
    return () => {
      disconnect?.()
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      element.removeEventListener('pointerleave', leave)
      element.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', leave)
      window.removeEventListener('keydown', keydown)
    }
  }, [stage, enabled, source])
}
