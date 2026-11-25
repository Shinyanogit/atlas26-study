import { useEffect, useRef, type ReactNode } from 'react'
import { useAtlasStore } from '../store'

const WHEEL_MM_PER_PIXEL = 0.08
const MAX_WHEEL_STEP_MM = 4

function wheelDeltaMm(deltaY: number, deltaMode: number) {
  const pixels = deltaY * (deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : deltaMode === WheelEvent.DOM_DELTA_PAGE ? 800 : 1)
  return Math.max(-MAX_WHEEL_STEP_MM, Math.min(MAX_WHEEL_STEP_MM, -pixels * WHEEL_MM_PER_PIXEL))
}

export function ReadingViewLayout({
  cuttingMode,
  scene,
  controls,
  panel,
}: {
  cuttingMode: boolean
  scene: ReactNode
  controls?: ReactNode
  panel?: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!cuttingMode || !root) return
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey) {

        event.preventDefault()
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const delta = wheelDeltaMm(event.deltaY, event.deltaMode)
      if (delta === 0) return
      const state = useAtlasStore.getState()
      state.setCutOffset(state.cutOffset + delta)
    }
    root.addEventListener('wheel', handleWheel, { capture: true, passive: false })
    return () => root.removeEventListener('wheel', handleWheel, { capture: true })
  }, [cuttingMode])

  return (
    <div
      ref={rootRef}
      className={`reading-view ${cuttingMode ? 'is-cutting' : ''}`}
      data-cut-plane-widget={cuttingMode ? 'visible' : undefined}
    >
      <section className="reading-view__scene" aria-label="3D scene">
        {scene}
        {controls}
      </section>
      {cuttingMode && panel}
    </div>
  )
}
