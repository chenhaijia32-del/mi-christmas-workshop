import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultAim, mapAim, oneEuro } from '../src/aim.ts'
import { fanHit, fanPose, CENTER_X } from '../src/layout.ts'
import { createGestureGate } from '../src/gesture.ts'

function frame(pose, x = 0.5, y = 0.6, close = false) {
  const points = Array.from({ length: 21 }, () => ({ x, y, z: 0 }))
  points[0] = { x, y: y + 0.12 }
  points[4] = { x: x + (close ? 0.006 : 0.095), y }
  points[5] = { x: x - 0.055, y }
  points[17] = { x: x + 0.055, y }
  return { pose, points, score: 0.9, hand: 'Left', handScore: 0.95, aspect: 4 / 3 }
}

function rig() {
  const events = []
  const gate = createGestureGate(event => events.push(event), point => point)
  const stage = { phase: 'IDLE', settling: false, hovered: null, revision: 0, hasShuffled: false }
  return {
    events, stage,
    step: (t, pose, x, y, close) => gate.step(pose ? frame(pose, x, y, close) : null, t, stage),
    count: type => events.filter(event => event.type === type).length,
  }
}

test('swipe requires fast, continuous horizontal displacement in either direction', () => {
  for (const direction of [-1, 1]) {
    const { step, count, stage } = rig()
    for (let i = 0; i < 10; i++) step(i * 50, 'Open_Palm', 0.3 + i * 0.025)
    assert.equal(count('SWIPE'), 0)
    for (let i = 0; i < 6; i++) step(700 + i * 42, 'Open_Palm', 0.5 + i * 0.045, 0.4 + i * 0.06)
    assert.equal(count('SWIPE'), 0)
    step(1000, null)
    for (let i = 0; i < 6; i++) step(1050 + i * 42, 'Open_Palm', 0.5 + direction * i * 0.06)
    assert.equal(count('SWIPE'), 1)
    for (let i = 0; i < 6; i++) step(1350 + i * 42, 'Open_Palm', 0.5 - direction * i * 0.06)
    assert.equal(count('SWIPE'), 1)
    stage.phase = 'HOVERING'
    for (let i = 0; i < 6; i++) step(4000 + i * 42, 'Open_Palm', 0.3 + i * 0.07)
    assert.equal(count('SWIPE'), 1)
  }
})

test('hold-to-gather requires a shuffle, and open palm waits for gather settling', () => {
  const { step, count, stage } = rig()
  for (let i = 0; i < 6; i++) step(i * 45, 'Closed_Fist')
  assert.equal(count('FIST'), 0)
  stage.hasShuffled = true
  for (let i = 0; i < 9; i++) step(300 + i * 45, 'Closed_Fist')
  assert.equal(count('FIST'), 1)
  stage.phase = 'GATHERED'
  stage.settling = true
  for (let i = 0; i < 6; i++) step(800 + i * 45, 'Open_Palm')
  assert.equal(count('OPEN_PALM'), 0)
  stage.settling = false
  for (let i = 0; i < 7; i++) step(1200 + i * 45, 'Open_Palm')
  assert.equal(count('OPEN_PALM'), 1)
})

test('pinch requires a hovered slot and holds its aim until confirmation or release', () => {
  const { step, count, stage, events } = rig()
  stage.phase = 'FANNED'
  step(0, 'Pointing_Up')
  for (const time of [45, 90, 135, 180]) step(time, 'None', 0.8, 0.6, true)
  assert.equal(count('PINCH_START'), 0)
  step(225, 'Pointing_Up')
  stage.phase = 'HOVERING'
  stage.hovered = 2
  const locked = events.at(-1)
  step(270, 'None', 0.8, 0.6, true)
  assert.equal(events.at(-1), locked)
  for (const time of [315, 360]) step(time, 'None', 0.8, 0.6, true)
  assert.equal(count('PINCH_START'), 0)
  step(400, 'None', 0.8, 0.6, true)
  step(450, 'None', 0.8, 0.6, true)
  assert.equal(count('PINCH_START'), 1)
  assert.equal(count('FIST'), 0)
  step(500, 'None')
  assert.equal(count('PINCH_END'), 1)
})

test('tracking loss clears hover after its grace period and cancels a pending pinch', () => {
  const { step, stage, count, events } = rig()
  stage.phase = 'HOVERING'
  stage.hovered = 1
  step(0, 'Pointing_Up', 0.7)
  step(45, 'None', 0.7, 0.6, true)
  step(100, null)
  assert.equal(count('POINTER_LEAVE'), 0)
  step(250, null)
  assert.equal(count('POINTER_LEAVE'), 1)
  step(280, 'None', 0.25, 0.6, true)
  assert.equal(count('PINCH_START'), 0)
  step(330, 'Pointing_Up', 0.2)
  const next = events.at(-1)
  assert.equal(next.type, 'POINTER_MOVE')
  assert.ok(next.x > 0.99) // A hidden cursor reappears at the newly acquired position.
})

test('all six stable fan slots are reachable from the central area of a mirrored frame', () => {
  for (let slot = 0; slot < 6; slot++) {
    const pose = fanPose(slot)
    const raw = { x: 0.8 - 0.6 * pose.x / (2 * CENTER_X), y: 0.2 + 0.6 * pose.y / 100 }
    assert.ok(raw.x > 0.34 && raw.x < 0.66 && raw.y > 0.54 && raw.y < 0.64)
    const point = mapAim(raw, defaultAim)
    assert.equal(fanHit({ x: point.x * 2 * CENTER_X, y: point.y * 100 }), slot)
  }
  assert.ok(mapAim({ x: 0.65, y: 0.5 }, { ...defaultAim, xGain: 1.4 }).x < 0.2)
  assert.ok(mapAim({ x: 0.5, y: 0.5 }, { ...defaultAim, xOffset: -0.06 }).x > 0.59)
})

test('adaptive smoothing damps jitter and responds quickly to faster motion', () => {
  const slow = oneEuro()
  const fast = oneEuro()
  slow.step({ x: 0.4, y: 0.5 }, 0, 0.45)
  fast.step({ x: 0.4, y: 0.5 }, 0, 0.45)
  const drift = slow.step({ x: 0.41, y: 0.5 }, 42, 0.45).x - 0.4
  const movement = fast.step({ x: 0.8, y: 0.5 }, 42, 0.45).x - 0.4
  assert.ok(drift < 0.005)
  assert.ok(movement > 0.26)
})

test('a bent index can aim without a canned pose and continues through a brief classification gap', () => {
  const events = []
  const gate = createGestureGate(event => events.push(event), point => point)
  const stage = { phase: 'FANNED', settling: false, hovered: null, revision: 0, hasShuffled: true }
  const sample = frame('None')
  sample.points[5] = { x: 0.48, y: 0.66 }
  sample.points[6] = { x: 0.47, y: 0.59 }
  sample.points[7] = { x: 0.49, y: 0.52 }
  sample.points[8] = { x: 0.52, y: 0.49 }
  gate.step(sample, 0, stage)
  assert.equal(events.at(-1).type, 'POINTER_MOVE')
  // Open palm has valid landmarks, but is not a new aim gesture.
  gate.step(frame('Open_Palm'), 100, stage)
  assert.equal(events.at(-1).type, 'POINTER_MOVE')
  gate.step(frame('Open_Palm'), 210, stage)
  assert.equal(events.at(-1).type, 'POINTER_LEAVE')
})
