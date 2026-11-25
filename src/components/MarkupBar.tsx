import { useLayoutEffect, useState } from 'react'
import { CircleDot, PenLine } from 'lucide-react'
import { useAnnotationStore, type MarkupTool } from '../annotations/store'

export const COMMENT_BUTTON_ID = 'comment-tool-button'

const tools: { tool: MarkupTool; label: string; key: string; title: string; icon: typeof CircleDot }[] = [
  { tool: 'point', label: 'Point', key: '1', title: 'Click the wall or the section', icon: CircleDot },
  { tool: 'draw', label: 'Draw', key: '2', title: 'Drag to draw; end near the start to enclose. Right-drag rotates', icon: PenLine },
]

export function MarkupBar() {
  const tool = useAnnotationStore((state) => state.tool)
  const store = useAnnotationStore.getState
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const place = () => {
      const button = document.getElementById(COMMENT_BUTTON_ID)
      if (!button) { setAnchor(null); return }
      const rect = button.getBoundingClientRect()
      setAnchor({ left: rect.left + rect.width / 2, top: rect.bottom + 8 })
    }
    place()
    const toolbar = document.querySelector('.toolbar')
    window.addEventListener('resize', place)
    toolbar?.addEventListener('scroll', place)
    return () => {
      window.removeEventListener('resize', place)
      toolbar?.removeEventListener('scroll', place)
    }
  }, [])

  if (!anchor) return null
  return (
    <div className="markup-palette" role="toolbar" aria-label="Mark" style={{ left: anchor.left, top: anchor.top }}>
      {tools.map(({ tool: value, label, key, title, icon: Icon }) => (
        <button key={value} type="button" className={tool === value ? 'is-active' : ''} aria-pressed={tool === value}
          title={title} aria-label={label} onClick={() => store().setTool(tool === value ? null : value)}>
          <Icon /><span>{label}</span><kbd>{key}</kbd>
        </button>
      ))}
    </div>
  )
}
