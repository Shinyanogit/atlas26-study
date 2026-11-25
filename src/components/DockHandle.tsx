import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { useAtlasStore } from '../store'

const MOBILE_QUERY = '(max-width: 900px)'
const DOCK_WIDTH_STORAGE_KEY = 'atlas26:dock-width'
const DOCK_HEIGHT_STORAGE_KEY = 'atlas26:dock-height'
const DESKTOP_MIN_WIDTH = 300
const DESKTOP_MAX_WIDTH = 560
const MOBILE_MIN_HEIGHT = 220
const MOBILE_MAX_HEIGHT = 620

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function restoreDockSize(property: '--dock-w' | '--dock-h', storageKey: string) {
  try {
    const stored = Number(window.localStorage.getItem(storageKey))
    if (Number.isFinite(stored) && stored > 0) {
      document.documentElement.style.setProperty(property, `${stored}px`)
    }
  } catch {

  }
}

export function DockHandle() {
  const dockOpen = useAtlasStore((state) => state.dockOpen)
  const setDockOpen = useAtlasStore((state) => state.setDockOpen)
  const [narrow, setNarrow] = useState(false)
  const drag = useRef<{
    pointerId: number
    startX: number
    startY: number
    startSize: number
  } | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(MOBILE_QUERY)
    const sync = () => setNarrow(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    restoreDockSize('--dock-w', DOCK_WIDTH_STORAGE_KEY)
    restoreDockSize('--dock-h', DOCK_HEIGHT_STORAGE_KEY)
  }, [])

  const beginResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!dockOpen || event.button !== 0) return
    const dock = document.getElementById('layer-dock')
    if (!dock) return
    const bounds = dock.getBoundingClientRect()
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startSize: narrow ? bounds.height : bounds.width,
    }
    suppressClick.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
    document.documentElement.classList.add('is-dock-resizing')
  }

  const resize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = drag.current
    if (!active || active.pointerId !== event.pointerId) return

    const delta = narrow
      ? active.startY - event.clientY
      : active.startX - event.clientX
    if (Math.abs(delta) > 3) suppressClick.current = true

    if (narrow) {
      const maxHeight = Math.max(MOBILE_MIN_HEIGHT, Math.min(MOBILE_MAX_HEIGHT, window.innerHeight - 180))
      const next = clamp(active.startSize + delta, MOBILE_MIN_HEIGHT, maxHeight)
      document.documentElement.style.setProperty('--dock-h', `${next}px`)
    } else {
      const maxWidth = Math.max(DESKTOP_MIN_WIDTH, Math.min(DESKTOP_MAX_WIDTH, window.innerWidth - 280))
      const next = clamp(active.startSize + delta, DESKTOP_MIN_WIDTH, maxWidth)
      document.documentElement.style.setProperty('--dock-w', `${next}px`)
    }
  }

  const finishResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = drag.current
    if (!active || active.pointerId !== event.pointerId) return
    drag.current = null
    document.documentElement.classList.remove('is-dock-resizing')
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    const dock = document.getElementById('layer-dock')
    if (!dock) return
    const bounds = dock.getBoundingClientRect()
    try {
      window.localStorage.setItem(
        narrow ? DOCK_HEIGHT_STORAGE_KEY : DOCK_WIDTH_STORAGE_KEY,
        String(Math.round(narrow ? bounds.height : bounds.width)),
      )
    } catch {

    }
  }

  const handleToggle = () => {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    setDockOpen(!dockOpen)
  }

  const icon = narrow
    ? (dockOpen ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />)
    : (dockOpen ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />)

  return (
    <button
      type="button"
      className={`dock-handle ${dockOpen ? 'dock-handle--open' : ''}`}
      aria-label={`${dockOpen ? 'Close' : 'Open'} layer dock`}
      aria-expanded={dockOpen}
      aria-controls="layer-dock"
      title={`${dockOpen ? 'Close' : 'Open'} layers — D${dockOpen ? ' · drag edge to resize' : ''}`}
      onPointerDown={beginResize}
      onPointerMove={resize}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      onClick={handleToggle}
    >
      {icon}
    </button>
  )
}
