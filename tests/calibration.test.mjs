import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boundsFrom, stableMedian } from '../src/calibration.ts'
import { mapAim, defaultAim } from '../src/aim.ts'
import { fanHit, fanPose, CENTER_X } from '../src/layout.ts'

test('the median rejects moving samples and withstands isolated noisy values', () => {
  assert.equal(stableMedian(Array.from({length: 20}, (_, i) => ({ x: i / 50, y: 0.5 }))), null)
  assert.deepEqual(stableMedian([
    ...Array.from({length: 19}, () => ({ x: 0.27, y: 0.5 })), { x: 0.9, y: 0.9 },
  ]), { x: 0.27, y: 0.5 })
})

test('reversed, tiny, or out-of-frame ranges are rejected', () => {
  const good = [{x:0.27,y:0.5},{x:0.6,y:0.5},{x:0.45,y:0.33},{x:0.45,y:0.68}]
  assert.equal(boundsFrom([good[1], good[0], ...good.slice(2)]), null)
  assert.equal(boundsFrom([{x:0.55,y:0.5}, ...good.slice(1)]), null)
  assert.equal(boundsFrom([...good.slice(0,3),{x:0.45,y:1.2}]), null)
})

test('an asymmetric range reaches both stage edges and all six fixed hit zones', () => {
  const bounds = {minX:0.27,maxX:0.60,minY:0.33,maxY:0.68}
  const tune = {...defaultAim,xGain:1.8,xOffset:0.19,yOffset:-0.11}
  for (const [raw, edge] of [[{x:0.73,y:0.33},0],[{x:0.40,y:0.68},1]]) {
    const mapped = mapAim(raw, tune, bounds)
    assert.ok(Math.abs(mapped.x-edge)<1e-9 && Math.abs(mapped.y-edge)<1e-9)
  }
  for(const sequence of [[0,1,2,3,4,5],[5,4,3,2,1,0]]) {
    for(const slot of sequence) {
      const x = fanPose(slot).x/(2*CENTER_X)
      const mapped = mapAim({x:1-(bounds.minX+x*(bounds.maxX-bounds.minX)),y:0.55},tune,bounds)
      assert.equal(fanHit({x:mapped.x*2*CENTER_X,y:mapped.y*100}),slot)
    }
  }
})
