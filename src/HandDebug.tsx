import type { HandSample, Reading } from './gesture'
import { DEFAULT_BOUNDS, RANGE_STEPS } from './calibration'
import type { RangeCalibration } from './use-range-calibration'
import { HAND } from './hand-config'
import { aimControls, aimKeys, type AimTuning } from './aim'

const EDGES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],
  [11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]]
export interface HandReport extends Reading {
  hz: number
  cost: number
}

export function drawHand(canvas: HTMLCanvasElement, video: HTMLVideoElement, sample: HandSample | null) {
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  ctx.drawImage(video, 0, 0, width, height)
  if (!sample || sample.points.length !== 21) return
  const points = sample.points.map(point => ({ x: point.x * width, y: point.y * height }))
  ctx.strokeStyle = '#9ff2cb'
  ctx.lineWidth = 2
  ctx.beginPath()
  for (const [a, b] of EDGES) {
    ctx.moveTo(points[a].x, points[a].y)
    ctx.lineTo(points[b].x, points[b].y)
  }
  ctx.stroke()
  ctx.fillStyle = '#ffd696'
  for (const point of points) {
    ctx.beginPath()
    ctx.arc(point.x, point.y, 3, 0, 2 * Math.PI)
    ctx.fill()
  }
}

const coordinates = (point?: { x: number; y: number }) => point ? `${point.x.toFixed(2)}, ${point.y.toFixed(2)}` : '—'
const percent = (value?: number | null) => value == null ? '—' : `${(value * 100).toFixed(0)}%`

export function HandDebug({ status, running, report, tune, changeTune, resetTune, saveTune, saveStatus, hovered, calibration }: {
  status: string; running: boolean; report: HandReport | null; preview: import('react').RefObject<HTMLCanvasElement | null>
  tune: AimTuning; changeTune: (key: keyof AimTuning, value: number) => void
  resetTune: () => void; saveTune: () => void; saveStatus: string; hovered: number | null; calibration: RangeCalibration
}) {
  const speed = report?.speed
  const moving = speed == null ? '—' : `${Math.abs(speed).toFixed(2)} w/s · ${Math.abs(speed) < 0.05 ? 'Still' : speed > 0 ? 'Right' : 'Left'}`
  const { bounds, step, armed, status: rangeStatus, showZones, setShowZones, beginOrCapture, cancel, restore } = calibration
  const effective = bounds ?? {
    minX: 0.5 + tune.xOffset - (0.5 - DEFAULT_BOUNDS.minX) / tune.xGain,
    maxX: 0.5 + tune.xOffset + (DEFAULT_BOUNDS.maxX - 0.5) / tune.xGain,
    minY: 0.5 + tune.yOffset - (0.5 - DEFAULT_BOUNDS.minY) / tune.yGain,
    maxY: 0.5 + tune.yOffset + (DEFAULT_BOUNDS.maxY - 0.5) / tune.yGain,
  }
  const span = (a: number, b: number) => `${a.toFixed(3)}–${b.toFixed(3)}`
  const rangeLabel = `X ${span(effective.minX, effective.maxX)} · Y ${span(effective.minY, effective.maxY)}`
  const rows = [
    ['Gesture', report?.gesture ?? '—'],
    ['Raw index #8', coordinates(report?.rawTip)],
    ['Mirror / palm', `${coordinates(report?.tip)} / ${coordinates(report?.palm)}`],
    ['Stage / slot', `${coordinates(report?.mappedTip)} / ${hovered === null ? '—' : hovered + 1}`],
    ['Horizontal speed', moving],
    ['Pinch / in / out', `${report?.pinch?.toFixed(2) ?? '—'} / ${HAND.pinchEnter} / ${HAND.pinchRelease}`],
    ['Model class', `${report?.modelPose || '—'} · ${percent(report?.score)}`],
    ['Model handedness', `${report?.hand ?? '—'} · ${percent(report?.handScore)}`],
    ['Inference', report ? `${report.hz || '—'} Hz · ${report.cost.toFixed(1)} ms` : '—'],
  ]
  return (
    <aside className="debug hand-debug" aria-label="Hand tracking">
      <div className="hand-readings">
        <strong>HAND TRACKING · H</strong>
        <p role="status">{status}</p>
        <div className="range-calibration" onKeyDown={event => {
          if (event.code === 'Space' && (event.target instanceof HTMLInputElement ||
              event.target instanceof HTMLButtonElement)) event.stopPropagation()
        }}>
          <p>{bounds ? 'Calibrated' : 'Default'} · {rangeLabel}</p>
          {step !== null && <p><strong>{step + 1}/4 · {RANGE_STEPS[step]}</strong> · Move to your comfortable edge, then press C.</p>}
          <button type="button" onClick={beginOrCapture} disabled={armed}>
            {step === null ? 'Calibration (C)' : armed ? 'Holding…' : 'Start 1s capture (C)'}
          </button>{' '}
          {step !== null
            ? <button type="button" onClick={cancel}>Cancel</button>
            : <button type="button" onClick={restore} disabled={!bounds}>Restore default range</button>}
          <label className="zone-toggle"><input type="checkbox" checked={showZones}
            onChange={event => setShowZones(event.target.checked)} /> Show hit zones</label>
          {rangeStatus && <p role="status">{rangeStatus}</p>}
        </div>
        {running && <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
        {running && <small>Detection / tracking score: unavailable per frame.</small>}
        <details className="aim-tuning" onKeyDown={event => {
          if (event.code === 'Space' || event.code.startsWith('Arrow')) event.stopPropagation()
        }}>
          <summary>Aim tuning</summary>
          {bounds && <p>The saved range sets reach and center. Smoothing and tolerance remain adjustable.</p>}
          {aimKeys.map(key => {
            const { label, min, max, step } = aimControls[key]
            return <label key={key} htmlFor={`aim-${key}`}>{label} <span className="aim-value">{tune[key]}</span>
              <input id={`aim-${key}`} type="range" disabled={Boolean(bounds && (key.endsWith('Gain') || key.endsWith('Offset')))} min={min} max={max} step={step} value={tune[key]}
                onChange={event => changeTune(key, event.target.valueAsNumber)} />
            </label>
          })}
          <button type="button" onClick={resetTune}>Restore defaults</button>{' '}
          <button type="button" onClick={saveTune}>Save calibration</button>
          {saveStatus && <p role="status">{saveStatus}</p>}
        </details>
      </div>
    </aside>
  )
}
