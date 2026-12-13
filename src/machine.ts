import { CARDS, type CardId } from './cards'
import { fanHit, fanPose, type Point } from './layout'

export type InputEvent =
  | { type: 'POINTER_MOVE'; x: number; y: number; stableHit?: boolean }
  | { type: 'SWIPE' | 'FIST' | 'OPEN_PALM' | 'POINTER_LEAVE' | 'PINCH_END' | 'RESET' | 'TOGGLE_REVEAL' }
  | { type: 'PINCH_START'; origin?: Point }
  | { type: 'PICK_CARD'; slot: number }

export type Phase = 'IDLE' | 'SHUFFLING' | 'GATHERED' | 'FANNED' | 'HOVERING'
  | 'DRAWING' | 'REVEALED' | 'TRANSFER_READY'
export type DrawBeat = 'spark' | 'flight' | 'flip'

export interface Session {
  phase: Phase
  hasShuffled: boolean
  order: CardId[]
  pendingOrder: CardId[] | null
  fromGathered: boolean
  settling: boolean
  beat: DrawBeat
  pointer: Point | null
  sparkOrigin: Point | null
  hovered: number | null
  selected: number | null
  lastInput: InputEvent['type'] | null
  pinchDown: boolean
  revision: number
}

export const TIMING = { shuffle: 1450, gather: 510, fan: 790, spark: 350, flight: 670, flip: 880 }
export type Action = { event: InputEvent; shuffled?: CardId[] } | { elapsed: true }

export function initialState(revision = 0): Session {
  return {
    phase: 'IDLE', hasShuffled: false, order: CARDS.map(card => card.id), pendingOrder: null, fromGathered: false,
    settling: false, beat: 'spark', pointer: null, sparkOrigin: null, hovered: null,
    selected: null, lastInput: null, pinchDown: false, revision,
  }
}

export function shuffle(order: CardId[]): CardId[] {
  const next = [...order]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  if (next.every((id, i) => id === order[i])) next.push(next.shift()!)
  return next
}

export function phaseDuration(state: Session): number | null {
  switch (state.phase) {
    case 'SHUFFLING': return TIMING.shuffle
    case 'GATHERED': return state.settling ? TIMING.gather : null
    case 'FANNED': return state.settling ? TIMING.fan : null
    case 'DRAWING': return TIMING[state.beat]
    default: return null
  }
}

export function reduce(state: Session, action: Action): Session {
  if ('elapsed' in action) {
    if (state.phase === 'SHUFFLING' && state.pendingOrder) {
      return { ...state, phase: 'IDLE', hasShuffled: true, order: state.pendingOrder, pendingOrder: null }
    }
    if (state.phase === 'DRAWING') {
      if (state.beat === 'spark') return { ...state, beat: 'flight' }
      if (state.beat === 'flight') return { ...state, beat: 'flip' }
      return { ...state, phase: 'REVEALED' }
    }
    if (state.settling) {
      const hovered = state.phase === 'FANNED' && state.pointer ? fanHit(state.pointer) : null
      return { ...state, settling: false, hovered, phase: hovered === null ? state.phase : 'HOVERING' }
    }
    return state
  }

  const { event } = action
  const updated = { ...state, lastInput: event.type }
  const canPoint = !state.settling && (state.phase === 'FANNED' || state.phase === 'HOVERING')
  switch (event.type) {
    case 'RESET':
      return { ...initialState(state.revision + 1), lastInput: 'RESET' }
    case 'SWIPE':
      if (!state.settling && (state.phase === 'IDLE' || state.phase === 'GATHERED') && action.shuffled) {
        return { ...updated, phase: 'SHUFFLING', pendingOrder: action.shuffled, fromGathered: state.phase === 'GATHERED' }
      }
      return updated
    case 'FIST':
      if (!state.settling && ['IDLE', 'FANNED', 'HOVERING'].includes(state.phase)) {
        return { ...updated, phase: 'GATHERED', hovered: null, settling: true }
      }
      return updated
    case 'OPEN_PALM':
      return state.phase === 'GATHERED' && !state.settling
        ? { ...updated, phase: 'FANNED', settling: true } : updated
    case 'POINTER_MOVE': {
      const pointer = { x: event.x, y: event.y }
      if (!canPoint) return { ...updated, pointer }
      const hovered = fanHit(pointer, event.stableHit ? null : state.hovered)
      return { ...updated, pointer, hovered, phase: hovered === null ? 'FANNED' : 'HOVERING' }
    }
    case 'POINTER_LEAVE':
      return { ...updated, pointer: null, hovered: null, phase: state.phase === 'HOVERING' ? 'FANNED' : state.phase }
    case 'PINCH_START':
      if (state.pinchDown) return updated
      if (state.phase === 'HOVERING' && state.hovered !== null && state.pointer) {
        // The raw mouse origin is a guard against clicking a stale smoothed hover.
        if (event.origin && fanHit(event.origin, state.hovered) !== state.hovered) return { ...updated, pinchDown: true }
        return { ...updated, pinchDown: true, phase: 'DRAWING', selected: state.hovered, hovered: null, sparkOrigin: state.pointer }
      }
      return { ...updated, pinchDown: true }
    case 'PICK_CARD':
      if ((state.phase === 'FANNED' || state.phase === 'HOVERING') && !state.settling &&
        Number.isInteger(event.slot) && event.slot >= 0 && event.slot < state.order.length) {
        const pose = fanPose(event.slot, true)
        return { ...updated, phase: 'DRAWING', beat: 'spark', selected: event.slot, hovered: null,
          sparkOrigin: { x: pose.x, y: pose.y } }
      }
      return updated
    case 'PINCH_END':
      return { ...updated, pinchDown: false }
    case 'TOGGLE_REVEAL':
      if (state.phase === 'REVEALED') return { ...updated, phase: 'TRANSFER_READY' }
      if (state.phase === 'TRANSFER_READY') return { ...updated, phase: 'REVEALED' }
      return updated
  }
}
