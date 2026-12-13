import type { CSSProperties } from 'react'
import { CARDS, CARD_BACK } from './cards'
import { CARD_HEIGHT, CARD_WIDTH, CENTER_X, fanPose, revealPose, stackPose, type Point, type Pose } from './layout'
import { TIMING, type Session } from './machine'

type Variables = CSSProperties & Record<`--${string}`, string | number>

function poseVars(pose: Pose): Variables {
  return { '--x': pose.x, '--y': pose.y, '--angle': `${pose.angle}deg`, '--scale': pose.scale }
}

function coordinates(point: Point): Variables {
  return { '--x': point.x, '--y': point.y }
}

export function Deck({ session, onPick }: { session: Session; onPick?: (slot: number) => void }) {
  const { phase, order, selected, hovered, beat } = session
  const inFan = ['FANNED', 'HOVERING', 'DRAWING', 'REVEALED', 'TRANSFER_READY'].includes(phase)
  return (
    <div className="deck" key={session.revision}>
      {order.map((id, slot) => {
        const card = CARDS.find(item => item.id === id)!
        const picked = selected === slot
        const lifted = hovered === slot || (picked && phase === 'DRAWING' && beat === 'spark')
        const central = picked && !lifted && phase !== 'TRANSFER_READY'
        const faceUp = picked && (beat === 'flip' || phase === 'REVEALED' || phase === 'TRANSFER_READY')
        const pose = central ? revealPose : inFan ? fanPose(slot, lifted) :
          stackPose(slot, phase === 'GATHERED' || (phase === 'SHUFFLING' && session.fromGathered))
        const shuffleDestination = stackPose(session.pendingOrder?.indexOf(id) ?? slot, false)
        const displacement = (slot % 2 ? 1 : -1) * (22 + slot * 4.7)
        const style: Variables = {
          ...poseVars(pose),
          '--slot': slot,
          '--fan-delay': `${slot * 43}ms`,
          '--shuffle-delay': `${slot * 35}ms`,
          '--throw': `${displacement}cqh`,
          '--swing': `${displacement * 0.83}deg`,
          '--shuffle-end-x': shuffleDestination.x,
          '--shuffle-end-y': shuffleDestination.y,
          '--shuffle-end-angle': `${shuffleDestination.angle}deg`,
          '--shuffle-end-z': (session.pendingOrder?.indexOf(id) ?? slot) + 1,
          '--flight-duration': `${TIMING.flight}ms`,
          '--flip-duration': `${TIMING.flip - 25}ms`,
          zIndex: picked ? 30 : lifted ? 20 : slot + 1,
        }
        const classes = ['card', lifted && 'lifted', central && 'central', faceUp && 'face-up',
          picked && phase === 'DRAWING' && beat !== 'spark' && 'lit',
          picked && phase === 'TRANSFER_READY' && 'removed'].filter(Boolean).join(' ')
        return (
          <div className={classes} key={id} style={style} data-card={id} data-slot={slot}
            role={phase === 'FANNED' || phase === 'HOVERING' ? 'button' : undefined}
            tabIndex={phase === 'FANNED' || phase === 'HOVERING' ? 0 : undefined}
            aria-label={phase === 'FANNED' || phase === 'HOVERING' ? `抽取祝福卡 ${slot + 1}` : undefined}
            onClick={() => onPick?.(slot)}
            onKeyDown={event => { if ((event.key === 'Enter' || event.key === ' ') && onPick) { event.preventDefault(); onPick(slot) } }}>
            <div className="float">
              <div className="card-turn">
                <img className="card-side back" src={CARD_BACK} alt="" draggable={false} />
                <img className="card-side front" src={card.image} alt="" draggable={false} />
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function Starlight({ session }: { session: Session }) {
  const { phase, beat, pointer, selected, sparkOrigin } = session
  if (phase === 'DRAWING' && beat === 'spark' && selected !== null && sparkOrigin) {
    const end = fanPose(selected, true)
    const style: Variables = { ...coordinates(sparkOrigin),
      '--dx': end.x - sparkOrigin.x, '--dy': end.y - sparkOrigin.y,
      '--spark-duration': `${TIMING.spark}ms`,
    }
    return <div className="starlight spark" style={style} aria-hidden="true"><i /></div>
  }
  if (!pointer || (phase !== 'FANNED' && phase !== 'HOVERING')) return null
  return (
    <>
      <span className="trail" style={coordinates(pointer)} aria-hidden="true" />
      <div className="starlight pointer" style={coordinates(pointer)} aria-hidden="true"><i /></div>
    </>
  )
}

export function DebugPanel({ session, fullscreenError, background, dust, fps }: {
  session: Session; fullscreenError: string; background: string; dust: boolean; fps: number | null
}) {
  const { phase, pointer, hovered, selected, order, lastInput, beat } = session
  const picked = CARDS.find(card => selected !== null && card.id === order[selected])
  const values = [
    ['State', phase === 'DRAWING' ? `${phase} · ${beat}` : phase],
    ['Input', lastInput ?? '—'],
    ['Highlight', hovered === null ? '—' : `Slot ${hovered + 1}`],
    ['Pointer', pointer ? `${pointer.x.toFixed(1)}, ${pointer.y.toFixed(1)}` : '—'],
    ['Drawn card', picked?.title ?? '—'],
    ['Remaining', selected === null ? '6' : '5'],
    ['Background', background],
    ['Gold dust', dust ? 'On' : 'Off'],
    ['FPS', fps === null ? '—' : String(fps)],
  ]
  return (
    <aside className="debug" aria-label="Debug mode">
      <strong>DEBUG MODE</strong>
      <dl>{values.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <p>S Shuffle · G Gather · O Open<br />Mouse Aim / Draw · Space Transfer<br />R Reset · F Fullscreen · D Magic<br />B Background · P Gold dust · H Camera</p>
      {fullscreenError && <p role="status">{fullscreenError}</p>}
    </aside>
  )
}


export function HitZones({ hovered }: { hovered: number | null }) {
  return (
    <svg className="hit-zones" viewBox={`0 0 ${2 * CENTER_X} 100`} aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map(slot => {
        const pose = fanPose(slot)
        return <g key={slot} transform={`translate(${pose.x} ${pose.y}) rotate(${pose.angle})`} data-hit={hovered === slot}>
          <rect x={-CARD_WIDTH / 2} y={-CARD_HEIGHT / 2} width={CARD_WIDTH} height={CARD_HEIGHT} rx={0.78} />
          <text x={0} y={0}>{slot + 1}</text>
        </g>
      })}
    </svg>
  )
}
