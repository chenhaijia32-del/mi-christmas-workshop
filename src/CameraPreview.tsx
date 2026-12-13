import type { RefObject } from 'react'

export function CameraPreview({ preview, running, handDetected, status }: {
  preview: RefObject<HTMLCanvasElement | null>
  running: boolean
  handDetected: boolean
  status: string
}) {
  const label = !running ? status : handDetected ? '已捕捉手部 · 骨架追踪中' : '请把手完整放进画面'
  return (
    <aside className={`camera-pip${running ? ' is-running' : ''}`} aria-live="polite">
      <div className="camera-pip-screen">
        {running
          ? <canvas ref={preview} width={640} height={480} aria-label="实时摄像头画面和手部骨架追踪" />
          : <div className="camera-pip-off">摄像头预览</div>}
        <span className="camera-pip-badge">{running ? 'LIVE · HAND TRACKING' : 'CAMERA OFF'}</span>
      </div>
      <span className="camera-pip-caption">{label}</span>
    </aside>
  )
}
