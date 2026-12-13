import { useEffect, useRef, useState } from 'react'

const backgroundIds = ['final', '02', '01'] as const
type BackgroundId = typeof backgroundIds[number]
const backgroundUrl = (id: BackgroundId) => `${import.meta.env.BASE_URL}backgrounds/background-${id}.png`

export function useBackdrops() {
  const layer = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState<BackgroundId[]>([])
  const [missing, setMissing] = useState<BackgroundId[]>([])
  const [selected, setSelected] = useState<BackgroundId>('final')

  useEffect(() => {
    let active = true
    const images = Array.from(layer.current?.querySelectorAll('img') ?? [])
    Promise.allSettled(images.map(image => image.decode())).then(results => {
      if (!active) return
      setLoaded(backgroundIds.filter((_, index) => results[index].status === 'fulfilled'))
      setMissing(backgroundIds.filter((_, index) => results[index].status === 'rejected'))
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loaded.length < 2) return
    function keydown(event: KeyboardEvent) {
      if (event.code !== 'KeyB' || event.repeat || event.metaKey || event.ctrlKey ||
        event.altKey || event.isComposing) return
      setSelected(value => loaded[(loaded.indexOf(value) + 1) % loaded.length])
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [loaded])

  const current = loaded.includes(selected) ? selected : loaded[0]
  return { layer, current, missing }
}

export function Backdrops({ layer, current, missing }: ReturnType<typeof useBackdrops>) {
  return (
    <>
      <div ref={layer} className="backdrops" aria-hidden="true" data-background={current}>
        {backgroundIds.map(id => (
          <img key={id} src={backgroundUrl(id)} alt="" data-visible={current === id} />
        ))}
      </div>
      {missing.length > 0 && (
        <p className="asset-error backdrop-error" role="alert">
          Missing or invalid background: {missing.map(id => `background-${id}.png`).join(', ')}
        </p>
      )}
    </>
  )
}
