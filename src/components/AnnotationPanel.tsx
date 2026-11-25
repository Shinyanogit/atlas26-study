import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Trash2, X } from 'lucide-react'
import { anchorStatus } from '../annotations/bindings'
import { goToAnnotation, objectDisplayName } from '../annotations/navigation'
import { anchorLabel, type Annotation } from '../annotations/schema'
import { useAnnotationStore } from '../annotations/store'
import { buildCommentTree, flattenCommentTree } from '../annotations/threads'
import { useAtlasStore } from '../store'

export type PanelMessage = (kind: 'info' | 'error', message: string) => void

function isComposing(event: KeyboardEvent<HTMLElement>) {
  return event.nativeEvent.isComposing || event.keyCode === 229
}

function formatTime(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function Composer({ annotationId, parentId, onDone, autoFocus = false }: {
  annotationId: string
  parentId: string | null
  onDone?: () => void
  autoFocus?: boolean
}) {
  const author = useAnnotationStore((state) => state.author)
  const setAuthor = useAnnotationStore((state) => state.setAuthor)
  const addComment = useAnnotationStore((state) => state.addComment)
  const annotations = useAnnotationStore((state) => state.document.annotations)
  const select = useAnnotationStore((state) => state.select)
  const listId = useId()
  const [text, setText] = useState('')

  const knownAuthors = useMemo(() => [...new Set([
    author.trim(),
    ...annotations.flatMap((annotation) => annotation.comments.map((comment) => comment.author)),
  ].filter(Boolean))], [annotations, author])
  const canPost = author.trim().length > 0 && text.trim().length > 0
  const post = () => {
    if (!canPost) return
    addComment(annotationId, parentId, text)
    setText('')
    onDone?.()
  }
  const handleKey = (event: KeyboardEvent<HTMLElement>) => {
    if (isComposing(event)) return
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); post(); return }
    if (event.key === 'Escape') {
      event.preventDefault()
      if (onDone) onDone()
      else select(null)
    }
  }
  return (
    <div className="annotation-composer">
      <textarea value={text} rows={1} placeholder={parentId ? 'Reply' : 'Comment'} autoFocus={autoFocus}
        onChange={(event) => setText(event.target.value)} onKeyDown={handleKey} />
      <div className="annotation-composer__row">
        <input className="annotation-composer__name" value={author} placeholder="Your name" aria-label="Your name"
          list={listId} onChange={(event) => setAuthor(event.target.value)} onKeyDown={handleKey} />
        <datalist id={listId}>{knownAuthors.map((name) => <option key={name} value={name} />)}</datalist>
        <button type="button" className="primary-small" disabled={!canPost} onClick={post} title="⌘/Ctrl+Enter">
          {parentId ? 'Reply' : 'Post'}
        </button>
      </div>
    </div>
  )
}

function Thread({ annotation, readOnly }: { annotation: Annotation; readOnly: boolean }) {
  const deleteComment = useAnnotationStore((state) => state.deleteComment)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const nodes = useMemo(() => flattenCommentTree(buildCommentTree(annotation.comments)), [annotation.comments])
  const parents = useMemo(() => new Set(annotation.comments.map((comment) => comment.parentId)), [annotation.comments])
  return (
    <div className="annotation-thread">
      {nodes.map(({ comment, depth }) => (
        <div key={comment.id} className="annotation-comment" style={{ marginLeft: Math.min(depth, 4) * 12 }}>
          <div className="annotation-comment__meta">
            <strong>{comment.author}</strong>
            <time dateTime={comment.createdAt}>{formatTime(comment.createdAt)}</time>
            {!readOnly && (
              <span className="annotation-comment__actions">
                <button type="button" tabIndex={-1} className="text-button" onClick={() => setReplyTo(replyTo === comment.id ? null : comment.id)}>Reply</button>
                {!parents.has(comment.id) && (
                  <button type="button" tabIndex={-1} className="text-button" onClick={() => deleteComment(annotation.id, comment.id)}>Delete</button>
                )}
              </span>
            )}
          </div>
          <p>{comment.text}</p>
          {replyTo === comment.id && (
            <Composer annotationId={annotation.id} parentId={comment.id} onDone={() => setReplyTo(null)} autoFocus />
          )}
        </div>
      ))}
      {!readOnly && <Composer annotationId={annotation.id} parentId={null} />}
    </div>
  )
}

export function AnnotationCard({ annotation, onMessage }: {
  annotation: Annotation
  onMessage: PanelMessage
}) {
  const bindings = useAnnotationStore((state) => state.bindings)
  const selected = useAnnotationStore((state) => state.selectedId === annotation.id)
  const focusName = useAnnotationStore((state) => state.focusNameId === annotation.id)
  const select = useAnnotationStore((state) => state.select)
  const rename = useAnnotationStore((state) => state.renameAnnotation)
  const remove = useAnnotationStore((state) => state.deleteAnnotation)
  const consumeFocusName = useAnnotationStore((state) => state.consumeFocusName)
  const geometry = useAtlasStore((state) => state.geometry)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const status = anchorStatus(annotation.anchor, bindings, geometry)
  const stale = status.state === 'stale'
  const target = objectDisplayName(annotation.anchor)

  useEffect(() => {
    if (!focusName) return
    nameRef.current?.focus()
    consumeFocusName()
  }, [consumeFocusName, focusName])
  useEffect(() => {
    if (selected) cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])
  useEffect(() => { if (!selected) setConfirmDelete(false) }, [selected])

  const show = () => {
    if (!selected) select(annotation.id)
    if (stale) return
    const message = goToAnnotation(annotation)
    if (message) onMessage('info', message)
  }

  return (
    <article ref={cardRef} className={`annotation-card ${selected ? 'is-selected' : ''} ${stale ? 'is-stale' : ''}`}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('textarea, button, .annotation-thread input')) return
        show()
      }}>
      <header>
        <span className="annotation-card__dot" />
        <input ref={nameRef} value={annotation.name} placeholder={target ?? anchorLabel(annotation.anchor)} aria-label="Annotation name"
          readOnly={stale} onChange={(event) => rename(annotation.id, event.target.value)}
          onKeyDown={(event) => {

            if (isComposing(event)) return
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') { event.preventDefault(); select(null) }
          }}
          onFocus={() => { if (!selected) show() }} />
        {!selected && annotation.comments.length > 0 && <span className="annotation-card__count">{annotation.comments.length}</span>}
        {selected && (
          <>
            <button type="button" tabIndex={-1} className={`icon-small ${confirmDelete ? 'is-danger' : ''}`}
              title={confirmDelete ? 'Delete?' : 'Delete'} aria-label="Delete annotation"
              onClick={(event) => {
                event.stopPropagation()
                if (confirmDelete) remove(annotation.id)
                else setConfirmDelete(true)
              }}>
              <Trash2 />
            </button>
          </>
        )}
      </header>
      {stale && <p className="annotation-card__stale" title={status.reason}>Not on this model</p>}
      {selected && <Thread annotation={annotation} readOnly={stale} />}
    </article>
  )
}

export function AnnotationPanel({ onMessage }: { onMessage: PanelMessage }) {
  const annotations = useAnnotationStore((state) => state.document.annotations)
  const dirty = useAnnotationStore((state) => state.dirty)
  const loadError = useAnnotationStore((state) => state.loadError)
  const draftOffer = useAnnotationStore((state) => state.draftOffer)
  const store = useAnnotationStore.getState

  return (
    <aside className="annotation-panel" aria-label="Comments">
      <header className="annotation-panel__header">
        <strong>Comments{dirty && <i className="annotation-panel__dirty" title="Unsaved" />}</strong>
        <button type="button" className="icon-small" title="Close — M" aria-label="Close comments"
          onClick={() => store().setCommentMode(false)}><X /></button>
      </header>

      {loadError && <p className="annotation-banner is-error">{loadError}</p>}
      {draftOffer && (
        <div className="annotation-banner">
          <span>Unsaved from {formatTime(draftOffer.savedAt)} ({draftOffer.count})</span>
          <button type="button" className="text-button" onClick={() => store().restoreDraft()}>Restore</button>
          <button type="button" className="text-button" onClick={() => store().discardDraft()}>Discard</button>
        </div>
      )}

      {annotations.length > 0 && (
        <div className="annotation-list">
          {annotations.map((annotation) => (
            <AnnotationCard key={annotation.id} annotation={annotation} onMessage={onMessage} />
          ))}
        </div>
      )}
      {annotations.length === 0 && !draftOffer && <p className="annotation-list__empty">None yet</p>}
    </aside>
  )
}
