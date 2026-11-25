import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useAnnotationStore } from '../annotations/store'
import { AnnotationCard, type PanelMessage } from './AnnotationPanel'

const GAP = 12
const MARGIN = 8

export function AnnotationPopover({ onMessage }: { onMessage: PanelMessage }) {
  const at = useAnnotationStore((state) => state.popoverAt)
  const selectedId = useAnnotationStore((state) => state.selectedId)
  const annotations = useAnnotationStore((state) => state.document.annotations)
  const closePopover = useAnnotationStore((state) => state.closePopover)
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const index = annotations.findIndex((annotation) => annotation.id === selectedId)

  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !at) return
    const { width, height } = node.getBoundingClientRect()
    const left = at.x + GAP + width > window.innerWidth - MARGIN ? at.x - GAP - width : at.x + GAP
    const top = Math.min(Math.max(MARGIN, at.y - 24), window.innerHeight - height - MARGIN)
    setPosition({ left: Math.max(MARGIN, left), top: Math.max(MARGIN, top) })
  }, [at, index, annotations])

  useEffect(() => {
    if (!at) return
    const dismiss = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (ref.current?.contains(target) || target.closest('.annotation-pin, .scene-context-menu')) return
      closePopover()
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [at, closePopover])

  if (!at || index < 0) return null
  return (
    <div ref={ref} className="annotation-popover" role="dialog" aria-label="Annotation"
      style={position ? { left: position.left, top: position.top } : { left: -9999, top: 0 }}>
      <button type="button" className="icon-small annotation-popover__close" aria-label="Close" onClick={closePopover}><X /></button>
      <AnnotationCard annotation={annotations[index]} onMessage={onMessage} />
    </div>
  )
}
