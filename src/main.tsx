import { useEffect, useReducer, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ALL_IMAGES, CARDS } from './cards'
import { initialState, phaseDuration, reduce, shuffle } from './machine'
import { useInput, type InputSource, type SendInput } from './input'
import { DebugPanel, Deck, HitZones, Starlight } from './Stage'
import { Backdrops, useBackdrops } from './Backdrops'
import { GoldDust, useGoldDust } from './GoldDust'
import { useHandInput, type TreeGesture, type TreeHandFrame } from './hand-input'
import { CameraPreview } from './CameraPreview'
import { HandDebug } from './HandDebug'
import { ChristmasTree } from './ChristmasTree'
import './style.css'

function App({ inputSource }: { inputSource?: InputSource }) {
  const stage = useRef<HTMLElement>(null)
  const [session, dispatch] = useReducer(reduce, 0, initialState)
  const [debug, setDebug] = useState(() => new URLSearchParams(location.search).get('mode') === 'debug')
  const [assets, setAssets] = useState<{ ready: boolean; missing: string[] }>({ ready: false, missing: [] })
  const [fullscreenError, setFullscreenError] = useState('')
  const backdrops = useBackdrops()
  const dust = useGoldDust()
  const [fps, setFps] = useState<number | null>(null)
  const [treeMode, setTreeMode] = useState(false)
  const [treeGesture, setTreeGesture] = useState<{ id: number; gesture: TreeGesture } | null>(null)
  const treeHandFrame = useRef<TreeHandFrame | null>(null)
  const treeMusic = useRef<HTMLAudioElement | null>(null)
  const [musicNeedsTap, setMusicNeedsTap] = useState(false)

  useEffect(() => {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/merry-christmas.m4a`)
    audio.preload = 'auto'
    audio.volume = 0.48
    audio.loop = true
    treeMusic.current = audio
    void audio.play().then(() => setMusicNeedsTap(false)).catch(() => setMusicNeedsTap(true))
    return () => {
      audio.pause()
      treeMusic.current = null
    }
  }, [])

  function playTreeMusic() {
    let audio = treeMusic.current
    if (!audio) {
      audio = new Audio(`${import.meta.env.BASE_URL}audio/merry-christmas.m4a`)
      audio.preload = 'auto'
      audio.volume = 0.48
      audio.loop = true
      treeMusic.current = audio
    }
    void audio.play().then(() => setMusicNeedsTap(false)).catch(() => setMusicNeedsTap(true))
  }

  function enterTree() {
    setTreeMode(true)
  }

  function leaveTree() {
    setTreeMode(false)
  }

  useEffect(() => {
    let active = true
    Promise.allSettled(ALL_IMAGES.map(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      if (image.naturalWidth !== 1240 || image.naturalHeight !== 1748) throw new Error(url)
    })).then(results => {
      if (!active) return
      const missing = ALL_IMAGES.filter((_, index) => results[index].status === 'rejected')
      setAssets({ ready: missing.length === 0, missing })
    })
    return () => { active = false }
  }, [])

  const duration = phaseDuration(session)
  const { phase, beat, revision } = session
  useEffect(() => {
    if (duration === null) return
    const timer = window.setTimeout(() => dispatch({ elapsed: true }), duration)
    return () => window.clearTimeout(timer)
  }, [duration, phase, beat, revision])

  const send: SendInput = event => {
    dispatch({ event, shuffled: event.type === 'SWIPE' ? shuffle(session.order) : undefined })
  }
  const hand = useHandInput(session, send, debug, treeMode, gesture =>
    setTreeGesture(current => ({ id: (current?.id ?? 0) + 1, gesture })), () => setTreeMode(true),
    frame => { treeHandFrame.current = frame })
  const calibrating = hand.calibration.step !== null
  const gesturePrompt = !hand.running
    ? hand.status === '摄像头已关闭' ? '开启摄像头后可全程用手势；鼠标操作可备用' : hand.status
    : session.phase === 'IDLE' && !session.hasShuffled ? '张开手掌，向左或向右挥一下洗牌'
      : session.phase === 'SHUFFLING' ? '正在洗牌，请稍候…'
        : session.phase === 'IDLE' && session.hasShuffled ? '握拳并稍作保持，卡牌会自动收拢（不用点按钮）'
          : session.phase === 'GATHERED' && session.settling ? '卡牌正在收拢/展开动画中，请稍候…'
            : session.phase === 'GATHERED' ? '张开手掌并保持，自动展开卡牌'
              : session.phase === 'FANNED' || session.phase === 'HOVERING' ? '伸出食指瞄准一张卡，再用拇指和食指捏合抽取'
                : session.phase === 'DRAWING' ? '正在揭晓祝福…'
                  : '张开手掌，向左或向右挥一下，直接进入圣诞树'
  useInput(stage, assets.ready && !treeMode, send, () => setDebug(value => !value), setFullscreenError, inputSource, !hand.running && !calibrating, calibrating)

  const selectedIndex = session.selected
  const selectedCard = selectedIndex === null ? null :
    CARDS.find(card => card.id === session.order[selectedIndex]) ?? null
  if (treeMode) return <>
    <ChristmasTree cardTitle={selectedCard?.title ?? 'Christmas Wish'}
      cameraOn={hand.running} cameraStatus={hand.status} gesture={treeGesture}
      handFrame={treeHandFrame} onToggleCamera={hand.toggleCamera} onBack={leaveTree}
      musicNeedsTap={musicNeedsTap} onPlayMusic={() => playTreeMusic()} />
    <CameraPreview preview={hand.preview} running={hand.running} handDetected={hand.handDetected} status={hand.status} />
  </>

  const customCursor = assets.ready && ['FANNED', 'HOVERING', 'DRAWING'].includes(phase)
  const spotlight = phase === 'REVEALED' || phase === 'TRANSFER_READY' || (phase === 'DRAWING' && beat !== 'spark')

  return (
    <main ref={stage} className={`stage${customCursor ? ' custom-cursor' : ''}`}
      data-phase={phase} data-beat={beat} data-settling={session.settling}
      aria-label="MI · The Christmas Collection · 2026"
      data-spotlight={spotlight} data-mode={debug ? 'debug' : 'magic'}>
      <Backdrops {...backdrops} />
      <GoldDust enabled={dust} measure={debug} onFps={setFps} />
      {assets.ready && <><Deck session={session} onPick={slot => send({ type: 'PICK_CARD', slot })} />{!calibrating && <Starlight session={session} />}</>}
      {assets.missing.length > 0 && (
        <p className="asset-error" role="alert">Missing or invalid card artwork: {assets.missing.map(url => url.split('/').at(-1)).join(', ')}</p>
      )}
      {debug && <DebugPanel session={session} fullscreenError={fullscreenError} background={backdrops.current ?? "—"} dust={dust} fps={fps} />}
      {debug && hand.calibration.showZones && (phase === 'FANNED' || phase === 'HOVERING') &&
        <HitZones hovered={session.hovered} />}
      {debug && <HandDebug {...hand} hovered={session.hovered} />}
      {assets.ready && <div className="journey-controls" onPointerDown={event => event.stopPropagation()}>
        {musicNeedsTap && <button onClick={playTreeMusic}>点击播放音乐</button>}
        <div className="gesture-help">
          <button onClick={hand.toggleCamera}>{hand.running ? '关闭手势' : '开启摄像头手势'}</button>
          <span>{gesturePrompt}</span>
        </div>
        {session.phase === 'IDLE' && !session.hasShuffled && <><span>开始后还可以全程用手势操作</span><button onClick={() => send({ type: 'SWIPE' })}>{hand.running ? '鼠标备用 · 洗牌' : '开始洗牌'}</button></>}
        {session.phase === 'IDLE' && session.hasShuffled && <button onClick={() => send({ type: 'FIST' })}>{hand.running ? '鼠标备用 · 收拢' : '收拢卡牌'}</button>}
        {session.phase === 'GATHERED' && !session.settling && <button onClick={() => send({ type: 'OPEN_PALM' })}>{hand.running ? '鼠标备用 · 展开' : '展开卡牌'}</button>}
        {(session.phase === 'FANNED' || session.phase === 'HOVERING') && <span>选一张卡，开启你的圣诞祝福</span>}
        {session.phase === 'REVEALED' && <div className="wish-reveal">
          <span className="wish-eyebrow">YOUR CHRISTMAS WISH</span>
          <strong>Merry Christmas</strong>
          <span className="gesture-transition-hint">张开手掌，向左或向右挥一下，直接进入圣诞树</span>
          <button onClick={enterTree}>{hand.running ? '鼠标备用 · 进入圣诞树' : '进入圣诞树 →'}</button>
        </div>}
        {session.phase === 'TRANSFER_READY' && <><span>张开手掌，横向挥一下进入圣诞树</span><button onClick={enterTree}>{hand.running ? '鼠标备用 · 进入圣诞树' : '进入圣诞树 →'}</button></>}
        {session.phase !== 'IDLE' && session.phase !== 'DRAWING' && session.phase !== 'REVEALED' && session.phase !== 'TRANSFER_READY' &&
          <button className="reset-draw" onClick={() => send({ type: 'RESET' })}>重新开始</button>}
      </div>}
      <CameraPreview preview={hand.preview} running={hand.running} handDetected={hand.handDetected} status={hand.status} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
