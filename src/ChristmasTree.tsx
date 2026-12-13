import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { TreeGesture, TreeHandFrame } from './hand-input'

const TreeScene = lazy(() => import('./TreeScene').then(({ TreeScene: scene }) => ({ default: scene })))

const wishes = [
  '愿温暖与好消息，在新的一年常伴你左右。',
  '愿每一个小小的期待，都慢慢长成惊喜。',
  '愿你被爱包围，也记得好好爱自己。',
  '愿平安、快乐和勇气，陪你走过每一天。',
  '愿这个冬天有雪、有灯，也有想念的人。',
  '愿新的一年，心有所盼，行有所成。',
]

export function ChristmasTree({ cardTitle, onBack, cameraOn, cameraStatus, onToggleCamera, gesture, handFrame, musicNeedsTap, onPlayMusic }: {
  cardTitle: string
  onBack: () => void
  cameraOn: boolean
  cameraStatus: string
  onToggleCamera: () => void
  gesture: { id: number; gesture: TreeGesture } | null
  handFrame: { current: TreeHandFrame | null }
  musicNeedsTap: boolean
  onPlayMusic: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [scatter, setScatter] = useState(false)
  const [snow, setSnow] = useState(false)
  const [gestureNotice, setGestureNotice] = useState('')
  const wishIndex = Math.max(0, ['love', 'hope', 'light', 'abundance', 'freedom', 'luck']
    .findIndex(id => cardTitle.toLowerCase().includes(id)))

  useEffect(() => {
    if (!gesture) return
    const notice = gesture.gesture === 'scatter' ? '识别到张掌 · 粒子向星云散开'
      : gesture.gesture === 'gather' ? '识别到握拳 · 粒子汇聚成树'
        : gesture.gesture === 'snow-on' ? '画圈中 · 圣诞树跟随旋转 · 飘雪与彩灯闪烁'
          : '停止画圈 · 飘雪渐停'
    setGestureNotice(notice)
    const timer = window.setTimeout(() => setGestureNotice(''), 1800)
    if (gesture.gesture === 'scatter') setScatter(true)
    else if (gesture.gesture === 'gather') setScatter(false)
    else setSnow(gesture.gesture === 'snow-on')
    return () => window.clearTimeout(timer)
  }, [gesture?.id])

  return (
    <main className="galaxy-page">
      <Suspense fallback={<div className="galaxy-scene-loading" aria-label="正在载入星河圣诞树" />}>
        <TreeScene canvasRef={canvasRef} scatter={scatter} snow={snow} handFrame={handFrame} />
      </Suspense>
      <div className="galaxy-vignette" aria-hidden="true" />
      <header className="galaxy-header">
        <span className="galaxy-kicker">A LITTLE CHRISTMAS WISH</span>
        <h1>Merry Christmas</h1>
        <p>{cardTitle} · {wishes[wishIndex]}</p>
      </header>
      <div className="galaxy-state" aria-live="polite">
        <span className="galaxy-state-dot" />
        {gestureNotice || (snow ? '星河飘雪已开启' : scatter ? '星云形态 · 张掌散开' : '星树形态 · 握拳聚合')}
      </div>
      <footer className="galaxy-footer">
        <div className="galaxy-gesture-hint">
          {cameraOn
            ? '握拳聚合 · 张掌散开 · 食指画圈：树同向旋转并飘雪、灯闪烁 · 停圈渐停'
            : cameraStatus}
        </div>
        <div className="galaxy-actions">
          {musicNeedsTap && <button onClick={onPlayMusic}>点击播放音乐</button>}
          <button onClick={() => setScatter(value => !value)}>{scatter ? '聚合成树' : '散开星云'}</button>
          <button onClick={() => setSnow(value => !value)}>{snow ? '关闭飘雪' : '开启飘雪'}</button>
          <button onClick={onToggleCamera}>{cameraOn ? '关闭摄像头' : '开启摄像头'}</button>
          <button onClick={onBack}>← 回到祝福卡</button>
        </div>
        <a className="galaxy-credit" href="https://github.com/zwxll/galaxy-christmas-tree" target="_blank" rel="noreferrer">
          灵感来源：Galaxy Christmas Tree · zwxll
        </a>
      </footer>
    </main>
  )
}
