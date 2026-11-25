import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { StudyScreen } from './study/StudyScreen'
import { mountTeachingViewer } from './study/teachingModelState'
import { detectStudyServer } from './study/serverTransport'
import { useStudyStore } from './study/studyStore'
import { backFromStudyView, clearStudyEntry, markStudyRoot, pushStudyView, subscribeStudyHistory } from './study/studyHistory'
import { ScanEye } from 'lucide-react'
import { createCutKeyboardScrubber, isEditableShortcutTarget } from './cut/input'
import { LayerDock } from './components/LayerDock'
import { DockHandle } from './components/DockHandle'
import { HomeScreen } from './components/HomeScreen'
import { HomeIntro } from './components/HomeIntro'
import { LoadingScreen } from './components/LoadingScreen'
import { ModelWorkspace } from './components/ModelWorkspace'
import { AnnotationPanel } from './components/AnnotationPanel'
import { MarkupBar } from './components/MarkupBar'
import { ChoicePrompt, UnsavedPrompt, type UnsavedChoice } from './components/UnsavedPrompt'

type PlaceChoice = 'here' | 'copy' | 'cancel'
import { toggleComments } from './annotations/navigation'
import { isMarking } from './annotations/store'
import { AnnotationPopover } from './components/AnnotationPopover'
import { useAnnotationStore } from './annotations/store'
import {
  annotationBaseName,
  annotationSidecarBlob,
  ANNOTATION_FILE_SUFFIX,
  exportAnnotatedPackage,
  fileFromHandle,
  writePackageInPlace,
  isAnnotationFileName,
  parseAnnotationText,
  saveBlob,
} from './annotations/packageIO'
import { SceneContextMenu } from './components/SceneContextMenu'
import { ShortcutGuide } from './components/ShortcutGuide'
import { Toolbar } from './components/Toolbar'
import { useAtlasStore } from './store'
import { readViewerFile } from './viewerFile'
import type { ViewerDocument } from './viewerFile'
import { isSyntheticParcelSpikeEnabled } from './parcel/syntheticParcelSpike'
import { captureDrop, pickFile, supportsFilePicker } from './localFiles/catalog'
import type { OpenSource } from './localFiles/catalog'
import { useLocalFiles } from './localFiles/useLocalFiles'
import type { ThumbnailRequest } from './scene/thumbnail'

type Notice = { kind: 'info' | 'error'; message: string } | null
type Entry = 'server' | 'local' | 'checking'

function initialEntry(): Entry {
  if (import.meta.env.VITE_STUDY_SERVER === '1') return 'server'
  if (import.meta.env.VITE_STUDY_URL) return 'local'
  return 'checking'
}

function App() {
  const [entry, setEntry] = useState<Entry>(initialEntry)
  const server = entry === 'server'
  const [studyOpen, setStudyOpen] = useState(server)

  const [teachingView, setTeachingView] = useState<ViewerDocument | null>(null)
  const teachingViewRef = useRef(teachingView), viewerReleases = useRef<(() => void)[]>([])
  teachingViewRef.current = teachingView
  const teaching = teachingView !== null
  const syntheticParcelSpike = isSyntheticParcelSpikeEnabled()
  const inputRef = useRef<HTMLInputElement>(null)
  const openRequestRef = useRef(0)
  const thumbnailTargetRef = useRef<string | null>(null)

  const displayedRequestRef = useRef(0)
  const dragDepth = useRef(0)
  const [notice, setNotice] = useState<Notice>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [hasModel, setHasModel] = useState(syntheticParcelSpike)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [thumbnailRequest, setThumbnailRequest] = useState<ThumbnailRequest | null>(null)
  const [introRunning, setIntroRunning] = useState(!syntheticParcelSpike)
  const finishIntro = useCallback(() => setIntroRunning(false), [])
  const setGeometry = useAtlasStore((state) => state.setGeometry)
  const dockOpen = useAtlasStore((state) => state.dockOpen)
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const xray = useAtlasStore((state) => state.xray)
  const xraySelection = useAtlasStore((state) => state.xraySelection)
  const toggleXray = useAtlasStore((state) => state.toggleXray)
  const commentMode = useAnnotationStore((state) => state.commentMode)
  const annotationsDirty = useAnnotationStore((state) => state.dirty)
  const marking = useAnnotationStore(isMarking)
  const compactAnnotations = useAnnotationStore((state) => state.compact)
  const popoverOpen = useAnnotationStore((state) => state.popoverAt !== null)
  const [unsavedResolver, setUnsavedResolver] = useState<((choice: UnsavedChoice) => void) | null>(null)
  const [placeResolver, setPlaceResolver] = useState<((choice: PlaceChoice) => void) | null>(null)
  const hasModelRef = useRef(hasModel)
  hasModelRef.current = hasModel
  const loadAnnotationFileRef = useRef<(file: File) => Promise<void>>(async () => undefined)
  const annotationImportRef = useRef(0)
  const confirmLeaveRef = useRef<() => Promise<boolean>>(async () => true)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(max-width: 900px)')
    const apply = () => useAnnotationStore.getState().setCompact(query.matches)
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [])
  useLayoutEffect(() => {
    if (teachingView) return mountTeachingViewer(teachingView)
    viewerReleases.current.splice(0).forEach(resolve => resolve())
  }, [teachingView])
  useEffect(() => () => { queueMicrotask(() => viewerReleases.current.splice(0).forEach(resolve => resolve())) }, [])
  useEffect(() => {
    if (entry === 'server') { markStudyRoot(); return }
    if (entry === 'local') { clearStudyEntry(); return }
    let active = true
    void detectStudyServer().then((isServer) => {
      if (!active) return
      setEntry(isServer ? 'server' : 'local')
      if (isServer) setStudyOpen(true)
    })
    return () => { active = false }
  }, [entry])
  const local = useLocalFiles()
  const remember = local.remember
  const attachThumbnail = local.attachThumbnail

  const goHome = useCallback(() => {
    openRequestRef.current += 1
    setHasModel(false)
    setIsLoading(false)
    setNotice(null)
    setThumbnailRequest(null)
    thumbnailTargetRef.current = null
    displayedRequestRef.current = openRequestRef.current
    setShowShortcuts(false)
    const state = useAtlasStore.getState()
    state.clearSelection()
    state.closeContextMenu()
    state.resetGeometry()
    useAnnotationStore.getState().closeModel()
  }, [])

  const saveCommentFile = useCallback(async (asNew: boolean) => {
    const annotations = useAnnotationStore.getState()
    const token = annotations.saveToken()
    try {
      const result = await saveBlob(
        annotationSidecarBlob(token.document),
        `${annotationBaseName(useAtlasStore.getState().fileName)}${ANNOTATION_FILE_SUFFIX}`,
        'Atlas26 comments',
        ANNOTATION_FILE_SUFFIX,
        asNew ? null : annotations.saveHandle,
      )
      if (!result.saved) return false
      const current = useAnnotationStore.getState()
      if (current.session === token.session) current.setSaveHandle(result.handle)
      current.markSaved(token)
      return true
    } catch (error) {
      setNotice({ kind: 'error', message: `Not saved: ${error instanceof Error ? error.message : 'unknown error'}` })
      return false
    }
  }, [])

  const saveComments = useCallback(async (asNew: boolean) => {
    const annotations = useAnnotationStore.getState()
    const packageFile = annotations.packageFile
    if (!packageFile) return saveCommentFile(asNew)
    const token = annotations.saveToken()
    let copy = asNew || !annotations.packageHandle
    if (!copy && !annotations.packageHasComments) {
      const choice = await new Promise<PlaceChoice>((resolve) => setPlaceResolver(() => resolve))
      setPlaceResolver(null)
      if (choice === 'cancel') return false
      copy = choice === 'copy'
    }
    try {
      const bytes = await exportAnnotatedPackage(packageFile, token.document)
      let handle = annotations.packageHandle
      let written: File | null
      if (copy) {
        const name = packageFile.name.replace(/\.a26p$/i, '')
        const result = await saveBlob(new Blob([Uint8Array.from(bytes)], { type: 'application/octet-stream' }),
          `${annotations.packageHasComments ? name : `${name}.annotated`}.a26p`, 'A26 package', '.a26p')
        if (!result.saved) return false
        handle = result.handle
        written = await fileFromHandle(result.handle)
      } else {
        written = await writePackageInPlace(handle, packageFile, bytes)
      }
      const current = useAnnotationStore.getState()
      if (current.session === token.session && written) current.setPackage(written, handle, true)
      current.markSaved(token)
      setNotice({ kind: 'info', message: `Comments saved in ${written?.name ?? 'the downloaded copy'}.` })
      return true
    } catch (error) {
      setNotice({ kind: 'error', message: `Not saved: ${error instanceof Error ? error.message : 'unknown error'}` })
      return false
    }
  }, [saveCommentFile])

  const confirmLeave = useCallback(async () => {
    if (!hasModelRef.current || !useAnnotationStore.getState().dirty) return true
    const choice = await new Promise<UnsavedChoice>((resolve) => setUnsavedResolver(() => resolve))
    setUnsavedResolver(null)
    if (choice === 'cancel') return false
    if (choice === 'save') return saveComments(false)
    useAnnotationStore.getState().discardChanges()
    return true
  }, [saveComments])

  confirmLeaveRef.current = confirmLeave

  const openTeachingViewer = useCallback((model: ViewerDocument) => {
    openRequestRef.current += 1
    setIsLoading(false)
    setNotice(null)
    setShowShortcuts(false)
    setTeachingView(model)
    setHasModel(true)
    pushStudyView('viewer')
  }, [])

  const closeTeachingViewer = useCallback(() => {
    setNotice(null)
    setShowShortcuts(false)
    setHasModel(false)
    setTeachingView(null)
  }, [])
  const releaseTeachingViewer = useCallback(() => {
    if (!teachingViewRef.current) return Promise.resolve()
    return new Promise<void>(resolve => { viewerReleases.current.push(resolve); closeTeachingViewer() })
  }, [closeTeachingViewer])

  const returnToStudy = useCallback(() => {
    closeTeachingViewer()
    backFromStudyView('viewer')
  }, [closeTeachingViewer])

  const requestHome = useCallback(async () => {
    if (teaching) { returnToStudy(); return }
    if (await confirmLeave()) goHome()
  }, [confirmLeave, goHome, teaching, returnToStudy])

  const openLocal = useCallback(async (source: OpenSource) => {
    const requestId = ++openRequestRef.current
    setIsLoading(true)
    setNotice(null)
    try {
      const opened = await source()
      if (!opened || requestId !== openRequestRef.current) return
      const { file, handle } = opened
      if (hasModelRef.current && isAnnotationFileName(file.name)) {
        await loadAnnotationFileRef.current(file)
        return
      }
      if (!await confirmLeave() || requestId !== openRequestRef.current) return
      const loaded = await readViewerFile(file)
      if (requestId !== openRequestRef.current) { loaded.partition?.dispose(); return }

      displayedRequestRef.current = requestId
      thumbnailTargetRef.current = null
      setThumbnailRequest(null)
      setGeometry(loaded.geometry, file.name, loaded.volume, loaded.partition, loaded.warnings, loaded.reviewFaces)
      useAnnotationStore.getState().openModel({
        bindings: loaded.annotationBindings,
        embedded: loaded.embeddedAnnotations,
        packageFile: file.name.toLowerCase().endsWith('.a26p') ? file : null,
        packageHandle: file.name.toLowerCase().endsWith('.a26p') ? handle ?? null : null,
      })
      setStudyOpen(false)
      setHasModel(true)
      void remember(file, handle).then(id => {

        if (requestId !== displayedRequestRef.current) return
        thumbnailTargetRef.current = id
        setThumbnailRequest({ id, nonce: requestId })
      })
      const warning = loaded.warnings[0]
      setNotice({
        kind: warning?.startsWith('P1 PARCELLATION REJECTED')
          || warning?.startsWith('REVIEW FACES REJECTED')
          || warning?.startsWith('P1 DIAGNOSTIC') ? 'error' : 'info',
        message: warning === 'AUXILIARY_GEOMETRY_OMITTED_UNBOUND_TO_SOURCE'
          ? `${file.name} opened. Auxiliary geometry is intentionally omitted because it is not bound to this source.`
          : warning ?? `${file.name} opened locally. No geometry was uploaded.`,
      })
    } catch (error) {
      if (requestId !== openRequestRef.current) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      setNotice({ kind: 'error', message: error instanceof Error ? error.message : 'The file could not be opened.' })
    } finally {
      if (requestId === openRequestRef.current) setIsLoading(false)
    }
  }, [setGeometry, remember, confirmLeave])

  const showMessage = useCallback((kind: 'info' | 'error', message: string) => setNotice({ kind, message }), [])

  const loadAnnotationFile = useCallback(async (file: File) => {
    const importId = ++annotationImportRef.current
    if (!await confirmLeaveRef.current()) return
    const session = useAnnotationStore.getState().session
    try {
      const parsed = parseAnnotationText(await file.text())
      const current = useAnnotationStore.getState()
      if (importId !== annotationImportRef.current || current.session !== session) return
      current.replaceDocument(parsed, file.name)
    } catch (error) {
      setNotice({ kind: 'error', message: `${file.name} was not loaded: ${error instanceof Error ? error.message : 'invalid file'}` })
    }
  }, [])
  loadAnnotationFileRef.current = loadAnnotationFile

  useEffect(() => {
    if (!hasModel || !annotationsDirty || teaching) return
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [annotationsDirty, hasModel, teaching])

  const enterStudy = useCallback(() => {
    openRequestRef.current += 1
    setIsLoading(false)
    setNotice(null)
    setStudyOpen(true)
  }, [])
  const leaveStudy = useCallback(() => {
    if (server) return
    openRequestRef.current += 1
    setIsLoading(false)
    setNotice(null)
    setStudyOpen(false)
  }, [server])
  const historyRef = useRef({ server, studyOpen, teaching })
  historyRef.current = { server, studyOpen, teaching }

  useEffect(() => subscribeStudyHistory((studyEntry) => {
    const current = historyRef.current
    if (studyEntry?.view !== 'viewer' && current.teaching) closeTeachingViewer()
    if (current.server) return
    if (!studyEntry && current.studyOpen) { useStudyStore.getState().reset(); leaveStudy() }
    else if (studyEntry && !current.studyOpen && !hasModelRef.current) enterStudy()
  }), [closeTeachingViewer, enterStudy, leaveStudy])

  const handleThumbnail = useCallback((id: string, thumbnail: string) => {
    if (thumbnailTargetRef.current !== id) return
    void attachThumbnail(id, thumbnail)
  }, [attachThumbnail])

  const requestOpen = useCallback(() => {
    if (supportsFilePicker()) void openLocal(pickFile)
    else inputRef.current?.click()
  }, [openLocal])

  useEffect(() => {
    if (notice?.kind !== 'info') return
    const timer = window.setTimeout(() => setNotice(null), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (studyOpen && !teaching) return
    const cutKeyboardScrubber = createCutKeyboardScrubber(() => useAtlasStore.getState())
    const handleKeyDown = (event: KeyboardEvent) => {
      const state = useAtlasStore.getState()
      const key = event.key.toLowerCase()
      const mod = event.metaKey || event.ctrlKey
      if (mod && key === 's' && hasModel) { event.preventDefault(); if (!teaching) void saveComments(event.shiftKey); return }

      if (mod && hasModel && !isEditableShortcutTarget(event.target) && (key === 'z' || key === 'y')) {
        event.preventDefault()
        const annotations = useAnnotationStore.getState()
        if (key === 'y' || event.shiftKey) annotations.redo()
        else annotations.undo()
        return
      }
      if (mod || isEditableShortcutTarget(event.target)) return
      if ((key === 'delete' || key === 'backspace') && hasModel) {
        const annotations = useAnnotationStore.getState()
        if (annotations.selectedId) { event.preventDefault(); annotations.deleteAnnotation(annotations.selectedId); return }
      }
      const cutKeyboardRoute = cutKeyboardScrubber.keyDown(state, event)
      if (cutKeyboardRoute === 'ignore-repeat') return
      if (cutKeyboardRoute === 'cut') { event.preventDefault(); return }
      if (key === '?') { event.preventDefault(); setShowShortcuts((visible) => !visible); return }
      if ((key === 'b' || key === 'home') && hasModel) { event.preventDefault(); void requestHome(); return }
      if (key === 'o') { event.preventDefault(); if (!teaching) requestOpen(); return }
      const annotations = useAnnotationStore.getState()
      if (key === 'escape') {
        event.preventDefault()
        if (showShortcuts) setShowShortcuts(false)
        else if (state.contextMenu) state.closeContextMenu()
        else if (annotations.popoverAt) annotations.closePopover()
        else if (annotations.draft) annotations.cancelDraft()
        else if (annotations.tool) annotations.setTool(null)
        else if (annotations.commentMode) annotations.setCommentMode(false)
        else if (state.cuttingMode) state.toggleCuttingMode()
        else if (state.selection.ids.size > 0) state.clearSelection()
        else if (state.isolation) state.clearIsolation()
        return
      }
      if (!hasModel) return
      const actions: Record<string, () => void> = {
        m: toggleComments,
        '1': () => annotations.setTool(annotations.tool === 'point' ? null : 'point'),
        '2': () => annotations.setTool(annotations.tool === 'draw' ? null : 'draw'),
        h: state.hideSelection, i: state.isolateSelection,
        d: () => state.setDockOpen(!state.dockOpen), '0': state.requestDefaultView,
        f: state.requestFit, p: state.toggleProjection,
        a: () => state.toggleOverlay('axes'), c: state.toggleCuttingMode,
        s: state.toggleSmoothSurface, x: state.toggleXray,
        l: () => state.toggleOverlay('annotations'),
      }
      const action = actions[key]
      if (action) { event.preventDefault(); action() }
    }
    const handleKeyUp = (event: KeyboardEvent) => cutKeyboardScrubber.keyUp(event.key)
    const handleBlur = () => { cutKeyboardScrubber.cancel(); dragDepth.current = 0; setIsDragging(false) }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleBlur)
      cutKeyboardScrubber.cancel()
    }
  }, [hasModel, showShortcuts, requestOpen, requestHome, saveComments, studyOpen, teaching])

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (hasModel && isAnnotationFileName(file.name)) void loadAnnotationFile(file)
    else void openLocal(async () => ({ file }))
  }
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    dragDepth.current = 0
    setIsDragging(false)
    if (teaching) return
    const dropped = event.dataTransfer.files[0]
    if (hasModel && dropped && isAnnotationFileName(dropped.name)) { void loadAnnotationFile(dropped); return }
    const pending = captureDrop(event.dataTransfer)
    void openLocal(() => pending)
  }

  if (entry === 'checking') return null
  const study = studyOpen && <StudyScreen suspended={teaching} onOpenViewer={openTeachingViewer} onReleaseViewer={releaseTeachingViewer} server={server}
    onHome={leaveStudy} />
  if (studyOpen && !teaching) return <>{study}<input ref={inputRef} className="visually-hidden" type="file"
    accept=".a26p" onChange={handleInput} />
    {notice && <button className="notice notice--error" onClick={() => setNotice(null)}>{notice.message}</button>}
    {isLoading && <LoadingScreen />}</>
  return (<>{study}
    <div
      className={`app-shell ${marking && hasModel ? 'is-marking' : ''} ${isDragging ? 'is-dragging' : ''} ${hasModel && dockOpen ? 'has-dock-open' : ''} ${hasModel && cuttingMode ? 'is-cutting-mode' : ''}`}
      onDragEnter={(event) => {
        if (teaching || !Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        dragDepth.current += 1
        setIsDragging(true)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault()
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setIsDragging(false)
      }}
      onDrop={handleDrop}
    >
      <input ref={inputRef} className="visually-hidden" type="file"
        accept=".a26p,.json,.a26n.json,application/json,application/octet-stream" onChange={handleInput} />
      <Toolbar hasModel={hasModel} onHome={() => { void requestHome() }} onOpen={requestOpen} brandHidden={introRunning && !teaching}
        readOnly={teaching} homeLabel={teaching ? 'Back to Learn' : undefined} homeText={teaching ? 'Back to Learn' : undefined}
        onExport={() => { void saveCommentFile(true) }}
        onSave={() => { void saveComments(false) }} onSaveAs={() => { void saveComments(true) }}
        onToggleShortcuts={() => setShowShortcuts((visible) => !visible)} />
      {!syntheticParcelSpike && !teaching && <HomeIntro onFinished={finishIntro} />}
      <main className="workspace" aria-label="Atlas26 3D workspace">
        {hasModel ? <ModelWorkspace syntheticParcelSpike={syntheticParcelSpike}
          thumbnailRequest={thumbnailRequest} onThumbnail={handleThumbnail} />
          : <HomeScreen onStudy={() => { const studyUrl = import.meta.env.VITE_STUDY_URL as string | undefined; if (studyUrl) { window.location.assign(studyUrl); return } enterStudy(); pushStudyView('learn') }} onOpen={requestOpen} onOpenSource={source => { void openLocal(source) }} local={local} />}
        {notice && <button type="button" className={`notice notice--${notice.kind}`}
          onClick={() => setNotice(null)} aria-label="Dismiss message">
          <span>{notice.message}</span><span aria-hidden="true">×</span>
        </button>}
        {hasModel && xray && <button type="button" className="view-mode-badge" onClick={toggleXray}
          title={xraySelection ? 'Turn off selection X-ray' : 'Turn off X-ray and restore solid surfaces'}>
          <ScanEye /><span><strong>{xraySelection ? 'SELECTION X-RAY' : 'X-RAY ON'}</strong>
            <small>{xraySelection ? 'Only the selected surface(s) are transparent · click to turn off' : 'Internal surfaces visible · click to turn off'}</small>
          </span>
        </button>}
        {hasModel && commentMode && !(compactAnnotations && popoverOpen) && <AnnotationPanel onMessage={showMessage} />}
        {hasModel && commentMode && <MarkupBar />}
        {unsavedResolver && <UnsavedPrompt onChoose={unsavedResolver} />}
        {placeResolver && <ChoicePrompt title="Write comments into this .a26p?" cancel="cancel" onChoose={placeResolver} choices={[
          { id: 'cancel', label: 'Cancel' },
          { id: 'copy', label: 'Save as copy' },
          { id: 'here', label: 'Write into it', primary: true },
        ]} />}
        {hasModel && compactAnnotations && <AnnotationPopover onMessage={showMessage} />}
        {isLoading && <LoadingScreen />}
        {hasModel && <SceneContextMenu />}
        {showShortcuts && <ShortcutGuide onClose={() => setShowShortcuts(false)} fromLearn={teaching} />}
        {isDragging && <div className="drop-target" role="presentation"><div className="drop-target__frame">
          <strong>Drop to open</strong><span>{hasModel ? '.a26p, geometry.json or .a26n.json annotations' : '.a26p or geometry.json'} · local processing only</span>
        </div></div>}
      </main>
      {hasModel && <LayerDock />}
      {hasModel && <DockHandle />}
    </div></>
  )
}
export default App
