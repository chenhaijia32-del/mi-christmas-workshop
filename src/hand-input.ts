import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { GestureRecognizer } from '@mediapipe/tasks-vision'
import type { Session } from './machine'
import type { SendInput } from './input'
import { createGestureGate, type HandSample, type Reading } from './gesture'
import { HAND } from './hand-config'
import { AIM_KEY, defaultAim, loadAim, type AimTuning } from './aim'
import { drawHand, type HandReport } from './HandDebug'
import { useRangeCalibration } from './use-range-calibration'
import { CENTER_X, type Point } from './layout'

const cameraErrors: Record<string, string> = {
  NotAllowedError: '摄像头权限被拒绝。请在浏览器地址栏允许摄像头，再重新开启。鼠标操作仍可用。',
  NotFoundError: '没有检测到摄像头。鼠标操作仍可用。',
  NotReadableError: '摄像头正被其他程序占用。鼠标操作仍可用。',
  AbortError: '摄像头启动中断，请重新开启。',
}

export type TreeGesture = 'scatter' | 'gather' | 'snow-on' | 'snow-off'
export interface TreeHandFrame {
  pose: string
  palm: Point | null
  tip: Point | null
  circleAngle: number | null
  circleAngularVelocity: number
  circleActive: boolean
  now: number
}

const SNOW_GESTURE_RELEASE_MS = 1_000

function measureCircularMotion(samples: Array<{ x: number; y: number; at: number }>) {
  if (samples.length < 5) return null
  const duration = samples.at(-1)!.at - samples[0].at
  if (duration < 120 || duration > 560) return null
  const center = samples.reduce((sum, point) => ({ x: sum.x + point.x / samples.length, y: sum.y + point.y / samples.length }), { x: 0, y: 0 })
  const vectors = samples.map(point => ({ x: point.x - center.x, y: point.y - center.y }))
  const radii = vectors.map(vector => Math.hypot(vector.x, vector.y))
  const radius = radii.reduce((sum, value) => sum + value, 0) / radii.length
  if (radius < 0.032 || radius > 0.32) return null
  const radialError = radii.reduce((sum, value) => sum + Math.abs(value - radius), 0) / radii.length
  if (radialError / radius > 0.68) return null
  let turns = 0
  for (let i = 1; i < vectors.length; i++) {
    const before = Math.atan2(vectors[i - 1].y, vectors[i - 1].x)
    const after = Math.atan2(vectors[i].y, vectors[i].x)
    const delta = Math.atan2(Math.sin(after - before), Math.cos(after - before))
    turns += delta
  }
  const angularVelocity = turns * 1000 / duration
  if (Math.abs(turns) < 0.48 || Math.abs(angularVelocity) < 1.1) return null
  return { angle: Math.atan2(vectors.at(-1)!.y, vectors.at(-1)!.x), angularVelocity }
}

export function useHandInput(session: Session, send: SendInput, debug: boolean,
  treeMode = false, onTreeGesture: (gesture: TreeGesture) => void = () => {},
  onEnterTree: () => void = () => {}, onTreeFrame: (frame: TreeHandFrame) => void = () => {}) {
  const [tune, setTune] = useState(loadAim)
  const [saveStatus, setSaveStatus] = useState('')
  const tuning = useEffectEvent(() => tune)
  function changeTune(key: keyof AimTuning, value: number) {
    setTune(current => ({ ...current, [key]: value }))
    setSaveStatus('')
  }
  function resetTune() {
    setTune(defaultAim)
    setSaveStatus('Defaults applied. Save to keep them.')
  }
  function toggleCamera() { setWanted(value => !value) }
  function saveTune() {
    try {
      localStorage.setItem(AIM_KEY, JSON.stringify(tune))
      setSaveStatus('Saved for this browser.')
    } catch {
      setSaveStatus('Browser storage unavailable.')
    }
  }
  const [wanted, setWanted] = useState(false)
  const [running, setRunning] = useState(false)
  const [handDetected, setHandDetected] = useState(false)
  const [status, setStatus] = useState('摄像头已关闭')
  const [report, setReport] = useState<HandReport | null>(null)
  const calibration = useRangeCalibration(debug, running,
    !session.settling && session.phase !== 'DRAWING' && session.phase !== 'SHUFFLING')
  const range = useEffectEvent(() => calibration.bounds)
  const capture = useEffectEvent(calibration.capture)
  const preview = useRef<HTMLCanvasElement>(null)
  const publish = useEffectEvent(send)
  const stageState = useEffectEvent(() => session)
  const isDebug = useEffectEvent(() => debug)
  const isTreeMode = useEffectEvent(() => treeMode)
  const publishTreeGesture = useEffectEvent(onTreeGesture)
  const enterTree = useEffectEvent(onEnterTree)
  const publishTreeFrame = useEffectEvent(onTreeFrame)

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.code !== 'KeyH' || event.repeat || event.metaKey || event.ctrlKey ||
        event.altKey || event.isComposing) return
      setWanted(value => !value)
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])

  useEffect(() => {
    if (!wanted) return
    const gate = createGestureGate(event => publish(event),
      point => ({ x: point.x * CENTER_X * 2, y: point.y * 100 }), () => enterTree())
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true

    let disposed = false
    let owned = false
    let frame = 0
    let stream: MediaStream | null = null
    let model: GestureRecognizer | null = null
    let lastMediaTime = -1
    let lastFrameAt = 0
    let nextInference = 0
    let sampleAt = 0
    let frames = 0
    let hz = 0
    let lastReport = -Infinity
    let rangeAtFrame = range()
    let calibrating = false
    let lastHandDetected = false
    let treePose = ''
    let treePoseAt = 0
    let treePoseFrames = 0
    let treePoseSent = ''
    let circlePath: Array<{ x: number; y: number; at: number }> = []
    let lastCircleMotionAt = -Infinity
    let lastCircleAngularVelocity = 0
    let snowActive = false

    function syncSnowGesture(active: boolean) {
      if (snowActive === active) return
      snowActive = active
      publishTreeGesture(active ? 'snow-on' : 'snow-off')
    }

    function stop() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(frame)
      if (owned) gate.reset()
      stream?.getTracks().forEach(track => track.stop())
      video.pause()
      video.srcObject = null
      model?.close()
      model = null
    }

    function fail(message: string) {
      stop()
      setStatus(message)
      setWanted(false)
    }

    function ended() { fail('摄像头连接中断，请重新开启。') }
    function pageHide() {
      stop()
      setStatus('摄像头已关闭')
      setWanted(false)
    }
    function visibility() {
      if (!owned) return
      gate.reset()
      lastFrameAt = performance.now()
      nextInference = lastFrameAt
      sampleAt = 0
      frames = hz = 0
      setReport(null)
      if (!document.hidden && frame === 0) frame = requestAnimationFrame(tick)
      if (document.hidden) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    }

    function tick(now: number) {
      frame = 0
      if (disposed || !model || document.hidden) return
      if (now - lastFrameAt > 6000) return fail('摄像头画面停止，请重新开启。')
      if (video.currentTime !== lastMediaTime && video.readyState >= 2 && now >= nextInference - 2) {
        lastMediaTime = video.currentTime
        lastFrameAt = now
        const interval = 1000 / HAND.inferenceHz
        nextInference = Math.max(nextInference + interval, now - interval * 0.2)
        try {
          const started = performance.now()
          const result = model.recognizeForVideo(video, now)
          const cost = performance.now() - started
          const top = result.gestures[0]?.[0]
          const hand = result.handedness[0]?.[0]
          const points = result.landmarks[0]
          const sample: HandSample | null = points ? {
            points, pose: top?.categoryName ?? '', score: top?.score ?? null,
            hand: hand?.categoryName ?? null, handScore: hand?.score ?? null,
            aspect: video.videoWidth / video.videoHeight,
          } : null
          const detected = sample !== null
          if (detected !== lastHandDetected) {
            lastHandDetected = detected
            setHandDetected(detected)
          }
          if (preview.current) drawHand(preview.current, video, sample)
          if (isTreeMode()) {
            const pose = sample && (sample.score ?? 0) >= HAND.classification ? sample.pose : ''
            if (pose !== treePose) {
              treePose = pose
              treePoseAt = now
              treePoseFrames = 0
              treePoseSent = ''
            }
            if (pose === 'Open_Palm' || pose === 'Closed_Fist') {
              treePoseFrames++
              if (treePoseSent !== pose && treePoseFrames >= HAND.stableFrames && now - treePoseAt >= HAND.stableMs) {
                treePoseSent = pose
                publishTreeGesture(pose === 'Open_Palm' ? 'scatter' : 'gather')
              }
            }
          } else {
            treePose = ''
            treePoseSent = ''
          }
          const paused = capture(sample?.points[8], now)
          const currentRange = range()
          if (paused !== calibrating || currentRange !== rangeAtFrame) gate.reset()
          calibrating = paused
          rangeAtFrame = currentRange
          const reading: Reading = paused
            ? { gesture: sample ? 'Calibration · tracking' : 'Calibration · no hand', rawTip: sample?.points[8] }
            : gate.step(sample, now, stageState(), tuning(), currentRange)
          if (isTreeMode()) {
            const pose = sample && (sample.score ?? 0) >= HAND.classification ? sample.pose : ''
            let circleMotion: ReturnType<typeof measureCircularMotion> = null
            const pointingUp = pose === 'Pointing_Up' && Boolean(reading.tip)
            if (pointingUp && reading.tip) {
              circlePath.push({ x: reading.tip.x * (sample?.aspect ?? 1), y: reading.tip.y, at: now })
              circlePath = circlePath.filter(point => now - point.at <= 560)
              circleMotion = measureCircularMotion(circlePath)
              if (circleMotion) {
                lastCircleMotionAt = now
                lastCircleAngularVelocity = circleMotion.angularVelocity
              }
            }
            if (circleMotion) syncSnowGesture(true)
            else if (snowActive && now - lastCircleMotionAt > SNOW_GESTURE_RELEASE_MS) syncSnowGesture(false)
            if (!pointingUp && (!snowActive || now - lastCircleMotionAt > SNOW_GESTURE_RELEASE_MS)) {
              circlePath = []
              lastCircleMotionAt = -Infinity
              lastCircleAngularVelocity = 0
              syncSnowGesture(false)
            }
            const circleActive = now - lastCircleMotionAt < 350
            publishTreeFrame({
              pose,
              palm: reading.palm ?? null,
              tip: reading.tip ?? null,
              circleAngle: circleActive ? circleMotion?.angle ?? null : null,
              circleAngularVelocity: circleActive ? lastCircleAngularVelocity : 0,
              circleActive,
              now,
            })
          } else {
            circlePath = []
            lastCircleMotionAt = -Infinity
            lastCircleAngularVelocity = 0
            syncSnowGesture(false)
          }
          if (!sampleAt) sampleAt = now
          if (now - sampleAt >= 900) {
            hz = Math.round(frames * 1000 / (now - sampleAt))
            frames = 0
            sampleAt = now
          }
          frames++
          if (isDebug()) {
            if (now - lastReport >= 200) {
              lastReport = now
              setReport({ ...reading, hz, cost })
            }
          }
        } catch {
          return fail('Hand recognition stopped. Press H to retry.')
        }
      } else if (now - lastFrameAt >= tuning().lostMs) {
        if (!capture(undefined, now)) gate.step(null, now, stageState(), tuning(), range())
      }
      frame = requestAnimationFrame(tick)
    }

    async function start() {
      setStatus('等待摄像头权限…')
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        return fail('摄像头需要在本机 localhost 地址中使用。鼠标操作仍可用。')
      }
      try {
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
          audio: false,
        })
        if (disposed) {
          camera.getTracks().forEach(track => track.stop())
          return
        }
        stream = camera
        const track = camera.getVideoTracks()[0]
        track.addEventListener('ended', ended, { once: true })
        setStatus('正在载入本地手势模型…')
        video.srcObject = camera
        await video.play()
        if (disposed) return
        const { loadHandModel } = await import('./hand-model')
        if (disposed) return
        const recognizer = await loadHandModel()
        if (disposed) {
          recognizer.close()
          return
        }
        model = recognizer
        if (track.readyState !== 'live') return ended()
        publish({ type: 'PINCH_END' })
        publish({ type: 'POINTER_LEAVE' })
        owned = true
        setRunning(true)
        setStatus('摄像头已开启 · 请在画面前伸出一只手')
        visibility()
      } catch (error) {
        if (!disposed) fail(cameraErrors[(error as Error).name] ?? '无法启动摄像头或载入手势模型，请重新开启。')
      }
    }

    window.addEventListener('pagehide', pageHide)
    document.addEventListener('visibilitychange', visibility)
    void start()
    return () => {
      stop()
      window.removeEventListener('pagehide', pageHide)
      document.removeEventListener('visibilitychange', visibility)
      setRunning(false)
      setHandDetected(false)
      setReport(null)
      setStatus(value => (value === '摄像头已开启 · 请在画面前伸出一只手' ||
        value === '正在载入本地手势模型…' || value === '等待摄像头权限…')
        ? '摄像头已关闭' : value)
    }
  }, [wanted])

  function restoreRange() {
    const axes = { xGain: defaultAim.xGain, yGain: defaultAim.yGain, xOffset: defaultAim.xOffset, yOffset: defaultAim.yOffset }
    setTune(current => ({ ...current, ...axes }))
    try { localStorage.setItem(AIM_KEY, JSON.stringify({ ...loadAim(), ...axes })) } catch { /* Apply in memory. */ }
    calibration.restore()
  }

  return { running, handDetected, status, report, preview, tune, changeTune, resetTune, saveTune, saveStatus, toggleCamera,
    calibration: { ...calibration, restore: restoreRange } }
}
