import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { AnnotationBindings } from './bindings'
import {
  ANNOTATION_LIMITS,
  emptyAnnotationDocument,
  parseAnnotationDocument,
  serializeAnnotationDocument,
  SURFACE_PATH_RULE,
  type Annotation,
  type AnnotationAnchor,
  type AnnotationDocument,
  type PlaneFrame,
  type PlaneLocation,
  type SurfaceLocation,
} from './schema'
import { newId, nowIso } from './threads'

export type MarkupTool = 'point' | 'draw'

export type MarkupDraft =
  | { kind: 'surface'; points: SurfaceLocation[]; closed?: boolean }
  | { kind: 'plane'; frame: PlaneFrame; points: PlaneLocation[]; volumeBinding: string | null; geometryBinding: string; closed?: boolean }

export interface EmbeddedAnnotations {
  document: AnnotationDocument | null
  error: string | null
}

export type DragKind = 'move' | 'start' | 'end'

export interface AnnotationDrag {
  id: string
  kind: DragKind

  grab: number[]
  original: AnnotationAnchor
}

export interface SaveToken {
  session: number
  document: AnnotationDocument
}

export interface DraftOffer {
  savedAt: string
  count: number
}

const AUTHOR_KEY = 'a26.annotations.author'
const DRAFT_PREFIX = 'a26.annotations.draft.'

function readStorage(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null } catch { return null }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch {  }
}

export function draftKey(bindings: AnnotationBindings | null) {
  return bindings ? `${DRAFT_PREFIX}${bindings.geometry}` : null
}

function readDraft(bindings: AnnotationBindings | null): { savedAt: string; document: AnnotationDocument } | null {
  const key = draftKey(bindings)
  const raw = key ? readStorage(key) : null
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { savedAt?: unknown; document?: unknown }
    if (typeof parsed.savedAt !== 'string') return null
    return { savedAt: parsed.savedAt, document: parseAnnotationDocument(parsed.document) }
  } catch {
    return null
  }
}

export interface AnnotationState {
  document: AnnotationDocument
  bindings: AnnotationBindings | null
  sourceLabel: string | null
  loadError: string | null
  dirty: boolean

  commentMode: boolean

  tool: MarkupTool | null

  saveHandle: FileSystemFileHandle | null
  draft: MarkupDraft | null
  selectedId: string | null
  focusNameId: string | null
  author: string
  draftOffer: DraftOffer | null
  packageFile: File | null

  packageHandle: unknown

  packageHasComments: boolean
  setPackage: (file: File | null, handle: unknown, hasComments: boolean) => void

  compact: boolean
  lastPointer: { x: number; y: number } | null
  popoverAt: { x: number; y: number } | null
  setCompact: (compact: boolean) => void
  notePointer: (x: number, y: number) => void
  openPopover: (id: string, at: { x: number; y: number }) => void
  openThread: (id: string, at?: { x: number; y: number }) => void
  setSaveHandle: (handle: FileSystemFileHandle | null) => void
  closePopover: () => void
  openModel: (options: {
    bindings: AnnotationBindings
    embedded: EmbeddedAnnotations | null
    packageFile: File | null
    packageHandle?: unknown
  }) => void
  closeModel: () => void
  replaceDocument: (document: AnnotationDocument, sourceLabel: string) => void
  setLoadError: (message: string | null) => void
  restoreDraft: () => void
  discardDraft: () => void

  past: AnnotationDocument[]
  future: AnnotationDocument[]
  undo: () => void
  redo: () => void

  session: number

  saveToken: () => SaveToken
  markSaved: (token: SaveToken) => void
  discardChanges: () => void
  setCommentMode: (on: boolean) => void
  setTool: (tool: MarkupTool | null) => void
  addSurfaceVertex: (location: SurfaceLocation) => void
  addPlaneVertex: (vertex: {
    frame: PlaneFrame
    location: PlaneLocation
    volumeBinding: string | null
    geometryBinding: string
  }) => void
  drag: AnnotationDrag | null
  dragPreview: AnnotationAnchor | null

  handleHover: boolean

  quietClicksUntil: number
  beginDrag: (drag: AnnotationDrag) => void
  setDragPreview: (anchor: AnnotationAnchor | null) => void
  endDrag: () => void
  setHandleHover: (hover: boolean) => void

  stroking: boolean
  beginStroke: (draft: MarkupDraft) => void
  extendStroke: (point: SurfaceLocation | PlaneLocation) => void
  endStroke: (processed: MarkupDraft | null) => string | null
  removeLastVertex: () => void
  cancelDraft: () => void
  finishDraft: () => string | null
  createAnnotation: (anchor: AnnotationAnchor, name?: string) => string | null
  renameAnnotation: (id: string, name: string) => void
  deleteAnnotation: (id: string) => void
  addComment: (annotationId: string, parentId: string | null, text: string) => void
  deleteComment: (annotationId: string, commentId: string) => void
  setAuthor: (author: string) => void
  select: (id: string | null) => void
  consumeFocusName: () => void
}

function withAnnotations(document: AnnotationDocument, annotations: Annotation[]): AnnotationDocument {
  return { ...document, annotations }
}

function updateAnnotation(
  document: AnnotationDocument,
  id: string,
  update: (annotation: Annotation) => Annotation,
): AnnotationDocument {
  return withAnnotations(document, document.annotations.map((annotation) => (
    annotation.id === id ? update(annotation) : annotation
  )))
}

export function isMarking(state: Pick<AnnotationState, 'commentMode' | 'tool'>) {
  return state.commentMode && state.tool !== null
}

function anchorFromDraft(draft: MarkupDraft, tool: MarkupTool): AnnotationAnchor | null {
  if (draft.kind === 'surface') {
    if (tool === 'point') return draft.points.length === 1 ? { type: 'surfacePoint', point: draft.points[0] } : null
    const closed = draft.closed ?? false
    if (draft.points.length < (closed ? 3 : 2)) return null
    return { type: 'surfacePath', points: draft.points, closed, pathRule: SURFACE_PATH_RULE }
  }
  const binding = { frame: draft.frame, volumeBinding: draft.volumeBinding, geometryBinding: draft.geometryBinding }
  if (tool === 'point') return draft.points.length === 1 ? { type: 'cutPlanePoint', ...binding, point: draft.points[0] } : null
  const closed = draft.closed ?? false
  if (draft.points.length < (closed ? 3 : 2)) return null
  return { type: 'cutPlanePath', ...binding, points: draft.points, closed }
}

function sameFrame(left: PlaneFrame, right: PlaneFrame) {
  return (['origin', 'n', 'u', 'v'] as const).every((key) => (
    left[key].every((value, index) => Math.abs(value - right[key][index]) <= 1e-9)
  ))
}

const HISTORY_LIMIT = 200
let lastRename: { id: string; at: number } | null = null

function edited(state: AnnotationState, document: AnnotationDocument, renameId?: string): Partial<AnnotationState> {
  const now = Date.now()
  const continuingRename = renameId !== undefined && lastRename?.id === renameId && now - lastRename.at < 1500
  lastRename = renameId === undefined ? null : { id: renameId, at: now }
  return {
    document,
    dirty: true,
    past: continuingRename ? state.past : [...state.past, state.document].slice(-HISTORY_LIMIT),
    future: [],
  }
}

export const useAnnotationStore = create<AnnotationState>()(
  subscribeWithSelector((set, get) => ({
    document: emptyAnnotationDocument(),
    bindings: null,
    sourceLabel: null,
    loadError: null,
    dirty: false,
    session: 0,
    past: [],
    future: [],
    undo: () => set((state) => {
      const previous = state.past.at(-1)
      if (!previous) return {}
      lastRename = null
      return {
        document: previous,
        past: state.past.slice(0, -1),
        future: [state.document, ...state.future],
        dirty: true,
        selectedId: previous.annotations.some((annotation) => annotation.id === state.selectedId) ? state.selectedId : null,
      }
    }),
    redo: () => set((state) => {
      const next = state.future[0]
      if (!next) return {}
      lastRename = null
      return {
        document: next,
        past: [...state.past, state.document],
        future: state.future.slice(1),
        dirty: true,
        selectedId: next.annotations.some((annotation) => annotation.id === state.selectedId) ? state.selectedId : null,
      }
    }),
    commentMode: false,
    tool: null,
    saveHandle: null,
    draft: null,
    selectedId: null,
    focusNameId: null,
    author: readStorage(AUTHOR_KEY) ?? '',
    draftOffer: null,
    packageFile: null,
    packageHandle: null,
    packageHasComments: false,
    setPackage: (packageFile, packageHandle, packageHasComments) => set({ packageFile, packageHandle, packageHasComments }),
    compact: false,
    lastPointer: null,
    popoverAt: null,
    setCompact: (compact) => set({ compact }),
    notePointer: (x, y) => set({ lastPointer: { x, y } }),
    openPopover: (id, at) => set({ selectedId: id, popoverAt: at }),
    openThread: (id, at) => set((state) => ({
      commentMode: true,
      selectedId: id,
      popoverAt: state.compact ? at ?? state.lastPointer ?? { x: window.innerWidth / 2, y: 120 } : null,
    })),
    setSaveHandle: (saveHandle) => set({ saveHandle }),
    closePopover: () => set({ popoverAt: null }),
    openModel: ({ bindings, embedded, packageFile, packageHandle = null }) => {
      const stored = readDraft(bindings)
      const embeddedDocument = embedded?.document ?? null
      const storedText = stored ? serializeAnnotationDocument(stored.document) : null

      const differs = stored !== null
        && storedText !== serializeAnnotationDocument(embeddedDocument ?? emptyAnnotationDocument())
      set((state) => ({
        session: state.session + 1,
        past: [],
        future: [],
        document: embeddedDocument ?? emptyAnnotationDocument(),
        bindings,
        sourceLabel: embeddedDocument ? 'embedded in package' : null,
        loadError: embedded?.error ?? null,
        dirty: false,
        tool: null,
        draft: null,
        selectedId: null,
        focusNameId: null,
        popoverAt: null,
        saveHandle: null,

        commentMode: !get().compact && (Boolean(embedded?.error) || differs),
        draftOffer: differs && stored ? { savedAt: stored.savedAt, count: stored.document.annotations.length } : null,
        packageFile,
        packageHandle,
        packageHasComments: embedded !== null,
      }))
    },
    closeModel: () => set((state) => ({
      session: state.session + 1,
      past: [],
      future: [],
      document: emptyAnnotationDocument(),
      bindings: null,
      sourceLabel: null,
      loadError: null,
      dirty: false,
      commentMode: false,
      tool: null,
      saveHandle: null,
      draft: null,
      selectedId: null,
      focusNameId: null,
      popoverAt: null,
      draftOffer: null,
      packageFile: null,
      packageHandle: null,
      packageHasComments: false,
    })),
    replaceDocument: (document, sourceLabel) => set({
      document,
      past: [],
      future: [],
      sourceLabel,
      loadError: null,
      dirty: false,
      draft: null,
      selectedId: null,
      draftOffer: null,
      commentMode: true,
    }),
    setLoadError: (loadError) => set({ loadError }),
    restoreDraft: () => {
      const stored = readDraft(get().bindings)
      if (!stored) { set({ draftOffer: null }); return }
      set({ document: stored.document, sourceLabel: `unsaved draft from ${stored.savedAt}`, dirty: true, draftOffer: null, commentMode: true, past: [], future: [] })
    },
    discardDraft: () => {
      const key = draftKey(get().bindings)
      if (key) writeStorage(key, null)
      set({ draftOffer: null })
    },
    saveToken: () => ({ session: get().session, document: get().document }),
    markSaved: (token) => {
      const state = get()

      if (token.session !== state.session || token.document !== state.document) return
      const key = draftKey(state.bindings)
      if (key) writeStorage(key, null)
      set({ dirty: false })
    },
    discardChanges: () => {
      const key = draftKey(get().bindings)
      if (key) writeStorage(key, null)
      set({ dirty: false })
    },
    setCommentMode: (commentMode) => set(() => (commentMode
      ? { commentMode }
      : { commentMode, tool: null, draft: null, popoverAt: null, selectedId: null, focusNameId: null }) as Partial<AnnotationState>),
    setTool: (tool) => set((state) => ({ tool, commentMode: tool ? true : state.commentMode, draft: tool === state.tool ? state.draft : null })),
    addSurfaceVertex: (location) => {
      const state = get()
      if (!isMarking(state)) return
      const draft = state.draft?.kind === 'surface' ? state.draft : { kind: 'surface' as const, points: [] }
      if (draft.points.length >= ANNOTATION_LIMITS.maxPoints) return
      set({ draft: { ...draft, points: [...draft.points, location] } })
      if (state.tool === 'point') get().finishDraft()
    },
    addPlaneVertex: ({ frame, location, volumeBinding, geometryBinding }) => {
      const state = get()
      if (!isMarking(state)) return
      const current = state.draft
      const draft = current?.kind === 'plane' && sameFrame(current.frame, frame)
        ? current
        : { kind: 'plane' as const, frame, points: [], volumeBinding, geometryBinding }
      if (draft.points.length >= ANNOTATION_LIMITS.maxPoints) return
      set({ draft: { ...draft, points: [...draft.points, location] } })
      if (state.tool === 'point') get().finishDraft()
    },
    drag: null,
    dragPreview: null,
    handleHover: false,
    quietClicksUntil: 0,
    beginDrag: (drag) => set({ drag, dragPreview: null }),
    setDragPreview: (dragPreview) => set((state) => (state.drag ? { dragPreview } : {})),
    endDrag: () => set((state) => {
      const { drag, dragPreview } = state
      const quiet = { drag: null, dragPreview: null, quietClicksUntil: performance.now() + 400 }
      if (!drag || !dragPreview) return quiet
      return {
        ...quiet,
        ...edited(state, updateAnnotation(state.document, drag.id, (annotation) => ({ ...annotation, anchor: dragPreview, updatedAt: nowIso() }))),
      }
    }),
    setHandleHover: (handleHover) => set({ handleHover }),
    stroking: false,
    beginStroke: (draft) => set({ draft, stroking: true }),
    extendStroke: (point) => set((state) => {
      if (!state.stroking || !state.draft || state.draft.points.length >= 4096) return {}
      return state.draft.kind === 'surface'
        ? { draft: { ...state.draft, points: [...state.draft.points, point as SurfaceLocation] } }
        : { draft: { ...state.draft, points: [...state.draft.points, point as PlaneLocation] } }
    }),
    endStroke: (processed) => {
      set({ stroking: false, draft: processed, quietClicksUntil: performance.now() + 400 })
      if (!processed) return null
      return get().finishDraft()
    },
    removeLastVertex: () => set((state) => {
      if (!state.draft) return {}
      const points = state.draft.points.slice(0, -1)
      if (points.length === 0) return { draft: null }
      return { draft: state.draft.kind === 'surface' ? { ...state.draft, points: points as SurfaceLocation[] } : { ...state.draft, points: points as PlaneLocation[] } }
    }),
    cancelDraft: () => set({ draft: null }),
    finishDraft: () => {
      const state = get()
      if (!state.draft || !state.tool) return null
      const anchor = anchorFromDraft(state.draft, state.tool)
      if (!anchor) return null
      const id = get().createAnnotation(anchor)
      set({ draft: null, tool: null })
      return id
    },
    createAnnotation: (anchor, name = '') => {
      if (get().document.annotations.length >= ANNOTATION_LIMITS.maxAnnotations) return null
      const id = newId('ann')
      const createdAt = nowIso()
      const annotation: Annotation = { id, name, createdAt, updatedAt: createdAt, anchor, comments: [] }
      set((state) => ({
        ...edited(state, withAnnotations(state.document, [...state.document.annotations, annotation])),
        selectedId: id,
        focusNameId: name ? null : id,
        commentMode: true,
        popoverAt: state.compact ? state.lastPointer ?? { x: window.innerWidth / 2, y: 120 } : null,
      }))
      return id
    },
    renameAnnotation: (id, name) => set((state) => edited(state, updateAnnotation(state.document, id, (annotation) => ({
      ...annotation,
      name: name.slice(0, ANNOTATION_LIMITS.maxNameLength),
      updatedAt: nowIso(),
    })), id)),
    deleteAnnotation: (id) => set((state) => ({
      ...edited(state, withAnnotations(state.document, state.document.annotations.filter((annotation) => annotation.id !== id))),
      selectedId: state.selectedId === id ? null : state.selectedId,
      popoverAt: state.selectedId === id ? null : state.popoverAt,
    })),
    addComment: (annotationId, parentId, text) => {
      const author = get().author.trim()
      const body = text.slice(0, ANNOTATION_LIMITS.maxTextLength)
      if (!author || !body.trim()) return
      const target = get().document.annotations.find((annotation) => annotation.id === annotationId)
      if (!target || target.comments.length >= ANNOTATION_LIMITS.maxCommentsPerAnnotation) return
      const createdAt = nowIso()
      set((state) => edited(state, updateAnnotation(state.document, annotationId, (annotation) => ({
        ...annotation,
        updatedAt: createdAt,
        comments: [...annotation.comments, { id: newId('c'), parentId, author, text: body, createdAt }],
      }))))
    },
    deleteComment: (annotationId, commentId) => set((state) => edited(state, updateAnnotation(state.document, annotationId, (annotation) => (
      annotation.comments.some((comment) => comment.parentId === commentId)
        ? annotation
        : { ...annotation, updatedAt: nowIso(), comments: annotation.comments.filter((comment) => comment.id !== commentId) }
    )))),
    setAuthor: (author) => {
      const value = author.slice(0, ANNOTATION_LIMITS.maxAuthorLength)
      writeStorage(AUTHOR_KEY, value.trim() ? value : null)
      set({ author: value })
    },
    select: (selectedId) => set((state) => ({ selectedId, popoverAt: selectedId ? state.popoverAt : null })),
    consumeFocusName: () => set({ focusNameId: null }),
  })),
)

useAnnotationStore.subscribe(
  (state) => [state.document, state.dirty] as const,
  ([document, dirty]) => {
    const key = draftKey(useAnnotationStore.getState().bindings)
    if (!key || !dirty) return
    writeStorage(key, JSON.stringify({ savedAt: nowIso(), document }))
  },
  { equalityFn: (left, right) => left[0] === right[0] && left[1] === right[1] },
)
