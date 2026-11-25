import { EyeOff, Focus, Maximize2, MessageSquarePlus, X } from 'lucide-react'
import { anchorForSelection, objectDisplayName } from '../annotations/navigation'
import { useAnnotationStore } from '../annotations/store'
import { useEffect, useRef } from 'react'
import { useAtlasStore } from '../store'

export function SceneContextMenu() {
  const menu = useAtlasStore((state) => state.contextMenu)
  const layers = useAtlasStore((state) => state.layers)
  const partition = useAtlasStore((state) => state.partition)
  const isolateSelection = useAtlasStore((state) => state.isolateSelection)
  const hideSelection = useAtlasStore((state) => state.hideSelection)
  const requestFit = useAtlasStore((state) => state.requestFit)
  const clearSelection = useAtlasStore((state) => state.clearSelection)
  const closeContextMenu = useAtlasStore((state) => state.closeContextMenu)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const dismissOutside = (event: MouseEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      closeContextMenu()
    }
    document.addEventListener('click', dismissOutside)
    return () => document.removeEventListener('click', dismissOutside)
  }, [closeContextMenu, menu])

  if (!menu) return null
  const layer = menu.target.kind === 'layer' ? layers[menu.target.id] : undefined
  const region = menu.target.kind === 'region' ? partition?.dictionaryById.get(menu.target.id) : undefined
  if (!layer && !region) return null
  const color = region?.color ?? layer?.color ?? '#22D3EE'
  const title = region?.name ?? layer?.name ?? 'Selection'
  const detail = region ? `${region.level} · ${region.wallGroup}` : layer?.group === 'context' ? layer.detail : layer?.shortName

  return (
    <div ref={menuRef} className="scene-context-menu" style={{ left: menu.x, top: menu.y }} role="menu">
      <div className="scene-context-menu__title">
        <i style={{ '--menu-color': color } as React.CSSProperties} />
        <span><strong>{title}</strong><small>{detail}</small></span>
      </div>
      <button type="button" onClick={isolateSelection}>
        <Focus /><span>Isolate selection</span><kbd>I</kbd>
      </button>
      <button type="button" onClick={hideSelection}>
        <EyeOff /><span>Hide selection</span><kbd>H</kbd>
      </button>
      {(region || layer?.group === 'wall') && (
        <button type="button" onClick={() => {
          const anchor = anchorForSelection()
          useAnnotationStore.getState().notePointer(menu.x, menu.y)
          if (anchor) useAnnotationStore.getState().createAnnotation(anchor, objectDisplayName(anchor) ?? '')
          closeContextMenu()
        }}>
          <MessageSquarePlus /><span>Comment</span><kbd />
        </button>
      )}
      <button type="button" onClick={() => { requestFit(); closeContextMenu() }}>
        <Maximize2 /><span>Fit model</span><kbd>F</kbd>
      </button>
      <button type="button" onClick={clearSelection}>
        <X /><span>Clear selection</span><kbd>Esc</kbd>
      </button>
    </div>
  )
}
