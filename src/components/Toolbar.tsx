import {
  ArrowLeft,
  Box,
  Compass,
  Download,
  Expand,
  FileUp,
  FolderOpen,
  Keyboard,
  MessageSquare,
  Redo2,
  Rotate3d,
  Save,
  Slice,
  Undo2,
} from 'lucide-react'
import { BrandMark } from './BrandMark'
import { useAtlasStore } from '../store'
import { toggleComments } from '../annotations/navigation'
import { COMMENT_BUTTON_ID } from './MarkupBar'
import { useAnnotationStore } from '../annotations/store'

interface ToolbarProps {
  onOpen: () => void
  onHome: () => void
  onToggleShortcuts: () => void
  onExport?: () => void
  onSave?: () => void
  onSaveAs?: () => void
  hasModel: boolean

  brandHidden?: boolean

  readOnly?: boolean
  homeLabel?: string

  homeText?: string
}

interface ToolButtonProps {
  id?: string
  label: string
  onClick?: () => void
  active?: boolean
  disabled?: boolean

  tooltipAlign?: 'center' | 'end'
  children: React.ReactNode
}

function ToolButton({ id, label, onClick, active, disabled, tooltipAlign = 'center', children }: ToolButtonProps) {
  return (
    <button
      id={id}
      type="button"
      className={`icon-button ${active ? 'is-active' : ''}`}
      data-tooltip={label}
      data-tooltip-align={tooltipAlign}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

export function Toolbar({ onOpen, onHome, onToggleShortcuts, onExport, onSave, onSaveAs, hasModel, brandHidden = false, readOnly = false, homeLabel = 'Return home', homeText }: ToolbarProps) {
  const commentMode = useAnnotationStore((state) => state.commentMode)
  const dirty = useAnnotationStore((state) => state.dirty)
  const hasComments = useAnnotationStore((state) => state.document.annotations.length > 0)
  const canUndo = useAnnotationStore((state) => state.past.length > 0)
  const canRedo = useAnnotationStore((state) => state.future.length > 0)
  const projection = useAtlasStore((state) => state.projection)
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const toggleProjection = useAtlasStore((state) => state.toggleProjection)
  const toggleCuttingMode = useAtlasStore((state) => state.toggleCuttingMode)
  const requestFit = useAtlasStore((state) => state.requestFit)
  const requestDefaultView = useAtlasStore((state) => state.requestDefaultView)

  return (
    <header className="toolbar">
      <button type="button" className={`brand-home-button ${brandHidden ? 'is-awaiting-mark' : ''} ${homeText ? 'has-home-text' : ''}`}
        onClick={onHome} title={`${homeLabel} — B`} aria-label={homeLabel}>
        <BrandMark />
        {homeText && <span className="brand-home-text"><ArrowLeft aria-hidden="true" />{homeText}</span>}
      </button>

      <div className="toolbar__group">
        {!readOnly && <>
          <ToolButton label="Open local model — O" onClick={onOpen}>
            <FolderOpen />
          </ToolButton>
          <ToolButton label="Save — ⌘S" disabled={!hasModel || (!dirty && !hasComments)} onClick={onSave}>
            <Save />
          </ToolButton>
          <ToolButton label="Save as — ⌘⇧S" disabled={!hasModel} onClick={onSaveAs}>
            <FileUp />
          </ToolButton>
          <ToolButton label="Export comments only (.a26n.json)" disabled={!hasModel || !hasComments} onClick={onExport}>
            <Download />
          </ToolButton>
        </>}
        <ToolButton id={COMMENT_BUTTON_ID} label="Comments — M" active={commentMode && hasModel} disabled={!hasModel} onClick={toggleComments}>
          <MessageSquare />
        </ToolButton>
      </div>

      <div className="toolbar__separator" />

      <div className="toolbar__group toolbar__group--history">
        <ToolButton label="Undo — ⌘Z" disabled={!hasModel || !canUndo} onClick={() => useAnnotationStore.getState().undo()}>
          <Undo2 />
        </ToolButton>
        <ToolButton label="Redo — ⌘⇧Z" disabled={!hasModel || !canRedo} onClick={() => useAnnotationStore.getState().redo()}>
          <Redo2 />
        </ToolButton>
      </div>

      <div className="toolbar__separator" />

      <div className="toolbar__group">
        <ToolButton label="Default view — 0" disabled={!hasModel} onClick={requestDefaultView}>
          <Compass />
        </ToolButton>
        <ToolButton label="Fit model (F)" disabled={!hasModel} onClick={requestFit}>
          <Expand />
        </ToolButton>
        <ToolButton
          label={projection === 'perspective' ? 'Orthographic projection — P' : 'Perspective projection — P'}
          active={projection === 'orthographic'}
          disabled={!hasModel}
          onClick={toggleProjection}
        >
          {projection === 'perspective' ? <Rotate3d /> : <Box />}
        </ToolButton>
        <ToolButton
          label="Cutting mode (C)"
          active={cuttingMode}
          disabled={!hasModel}
          onClick={toggleCuttingMode}
        >
          <Slice />
        </ToolButton>
      </div>

      <div className="toolbar__spacer" />

      <ToolButton label="Keyboard shortcuts — ?" tooltipAlign="end" onClick={onToggleShortcuts}>
        <Keyboard />
      </ToolButton>
    </header>
  )
}
