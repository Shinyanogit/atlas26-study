import { useEffect, useRef, type CSSProperties } from 'react'
import { Image as ImageIcon, ImageOff, RotateCcw } from 'lucide-react'
import type { SectionContours } from '../cut/contours'
import {
  sectionContextColors,
  sectionContextOrder,
  sectionDiagnosticColors,
  sectionDiagnosticOrder,
  sectionShellColors,
  sectionShellOrder,
  type SectionContextKey,
  type SectionSnapshot,
  type SharedSectionSource,
} from '../cut/sectionSource'
import {
  SECTION_SCREEN_CONVENTION,
  chooseGridSpacingMm,
  fitSectionPoints,
  sectionPointToScreen,
  screenToSectionPoint,
  sectionPolylineToPath,
  transformSectionFit,
  type SectionViewTransform,
} from '../cut/sectionView'
import { layerIsEffectivelyVisible, useAtlasStore } from '../store'
import type { DiagnosticKey, ShellKey } from '../types'
import { rasterizeVolumeSection } from '../volume'
import { drawSectionAnnotations } from '../annotations/sectionOverlay'
import { isMarking, useAnnotationStore } from '../annotations/store'
import { assistStroke, strokeCloses } from '../annotations/stroke'
import { reshapeEnd } from '../annotations/edit'
import { uvShiftForFrame } from '../annotations/surface'
import type { AnnotationAnchor } from '../annotations/schema'
import type { DragKind } from '../annotations/store'
import { frameFromCutPlane, planeLocationFromUv } from '../annotations/surface'

const CLICK_SLOP_PX = 4

const MIN_SECTION_ZOOM = 0.25
const MAX_SECTION_ZOOM = 8
const FAST_RASTER_EDGE_PX = 360
const SETTLED_RASTER_EDGE_PX = 720
const RASTER_SETTLE_MS = 90
const POINTER_TRANSIENT_CONTROL = 'button, input[type="checkbox"], input[type="range"]'

function blurSectionPanelPointerFocus(panel: HTMLElement | null) {
  if (!panel) return
  const active = panel.ownerDocument.activeElement
  if (
    active instanceof HTMLElement
    && panel.contains(active)
    && active.matches(POINTER_TRANSIENT_CONTROL)
  ) {
    active.blur()
  }
}

function pathData(contours: SectionContours | undefined, fit: ReturnType<typeof fitSectionPoints>) {
  return contours?.polylines.map((polyline) => (
    sectionPolylineToPath(polyline, fit)
  )).join(' ') ?? ''
}

function sectionAxisGuide() {
  const uSide = SECTION_SCREEN_CONVENTION.uSign > 0 ? 'right' : 'left'
  const vSide = SECTION_SCREEN_CONVENTION.vSign < 0 ? 'top' : 'bottom'
  const vDirection = SECTION_SCREEN_CONVENTION.vSign < 0 ? 'up' : 'down'
  if (
    SECTION_SCREEN_CONVENTION.positiveU !== uSide
    || SECTION_SCREEN_CONVENTION.positiveV !== vDirection
  ) {
    throw new Error('Section screen convention labels do not match its axis signs')
  }
  const uStyle: CSSProperties = {
    [uSide]: 12,
    top: '50%',
    transform: 'translateY(-50%)',
  }
  const vStyle: CSSProperties = {
    [vSide]: 10,
    left: '50%',
    transform: 'translateX(-50%)',
  }
  return {
    uSide,
    vSide,
    uStyle,
    vStyle,
    footer: `+u ${SECTION_SCREEN_CONVENTION.positiveU} · +v ${SECTION_SCREEN_CONVENTION.positiveV} · mm isotropic`,
  }
}

export function SourceImageOverlayControl() {
  const volume = useAtlasStore((state) => state.volume)
  const visible = useAtlasStore((state) => state.volumeOverlayVisible)
  const windowLevel = useAtlasStore((state) => state.volumeWindowLevel)
  const toggle = useAtlasStore((state) => state.toggleVolumeOverlay)
  const setWindowLevel = useAtlasStore((state) => state.setVolumeWindowLevel)

  if (volume) {
    const levelMin = Math.floor(volume.suggestedWindow.low)
    const levelMax = Math.ceil(volume.suggestedWindow.high)
    const widthMax = Math.max(
      2,
      Math.ceil((volume.suggestedWindow.high - volume.suggestedWindow.low) * 2),
      Math.ceil(volume.suggestedWindow.width * 2),
    )
    return (
      <div className="section-panel__image-control is-available">
        <label>
          <input
            type="checkbox"
            checked={visible}
            onChange={toggle}
            aria-label="Source image overlay"
          />
          {visible ? <ImageIcon aria-hidden="true" /> : <ImageOff aria-hidden="true" />}
          <span>Source overlay {visible ? 'ON' : 'OFF'}</span>
        </label>
        <div className="section-panel__window-controls">
          <label>
            <span>L {Number(windowLevel.level.toFixed(1))}</span>
            <input
              type="range"
              min={levelMin}
              max={levelMax}
              step="1"
              value={windowLevel.level}
              onChange={(event) => setWindowLevel({ level: Number(event.target.value) })}
              aria-label="Window level"
            />
          </label>
          <label>
            <span>W {Number(windowLevel.width.toFixed(1))}</span>
            <input
              type="range"
              min="1"
              max={widthMax}
              step="1"
              value={windowLevel.width}
              onChange={(event) => setWindowLevel({ width: Number(event.target.value) })}
              aria-label="Window width"
            />
          </label>
        </div>
      </div>
    )
  }

  return (
    <div className="section-panel__image-control">
      <label>
        <input type="checkbox" disabled aria-label="Source image overlay" />
        <ImageOff aria-hidden="true" />
        <span>Source image overlay</span>
      </label>
      <small>source image overlay, available with the image package</small>
    </div>
  )
}

export function SectionPanel({ source }: { source: SharedSectionSource }) {

  const axisGuide = sectionAxisGuide()
  const panelRef = useRef<HTMLElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const gridPatternRef = useRef<SVGPatternElement>(null)
  const gridPathRef = useRef<SVGPathElement>(null)
  const scaleLineRef = useRef<SVGLineElement>(null)
  const scaleLabelRef = useRef<SVGTextElement>(null)
  const emptyRef = useRef<HTMLDivElement>(null)
  const annotationGroupRef = useRef<SVGGElement>(null)
  const resetViewRef = useRef<() => void>(() => undefined)
  const redrawRef = useRef<() => void>(() => undefined)
  const wallPathRefs = useRef<Record<ShellKey, SVGPathElement | null>>({
    lvfw: null,
    ivs: null,
    rvfw: null,
  })
  const contextPathRefs = useRef<Partial<Record<SectionContextKey, SVGPathElement | null>>>({})
  const diagnosticPathRefs = useRef<Partial<Record<DiagnosticKey, SVGPathElement | null>>>({})
  const layers = useAtlasStore((state) => state.layers)
  const isolation = useAtlasStore((state) => state.isolation)
  const contextSectionsVisible = useAtlasStore((state) => state.contextSectionsVisible)
  const toggleContextSections = useAtlasStore((state) => state.toggleContextSections)
  const volume = useAtlasStore((state) => state.volume)
  const volumeOverlayVisible = useAtlasStore((state) => state.volumeOverlayVisible)
  const windowLevel = useAtlasStore((state) => state.volumeWindowLevel)
  const visibleWallKey = sectionShellOrder.filter((shell) => {
    const layerId = `shell:${shell}` as const
    return layers[layerId]?.visible && layerIsEffectivelyVisible(layerId, isolation)
  }).join(',')
  const visibleContextKey = sectionContextOrder.filter((key) => {
    const layerId = `context:${key}` as const
    return layers[layerId]?.visible && layerIsEffectivelyVisible(layerId, isolation)
  }).join(',')
  const visibleDiagnosticKey = sectionDiagnosticOrder.filter((key) => {
    const layerId = `diagnostic:${key}` as const
    return layers[layerId]?.visible && layerIsEffectivelyVisible(layerId, isolation)
  }).join(',')
  const visibilityRef = useRef({
    walls: new Set<ShellKey>(),
    contexts: new Set<SectionContextKey>(),
    diagnostics: new Set<DiagnosticKey>(),
  })
  visibilityRef.current = {
    walls: new Set(visibleWallKey.split(',').filter(Boolean) as ShellKey[]),
    contexts: new Set(
      visibleContextKey.split(',').filter(Boolean) as SectionContextKey[],
    ),
    diagnostics: new Set(
      visibleDiagnosticKey.split(',').filter(Boolean) as DiagnosticKey[],
    ),
  }

  useEffect(() => {
    let width = Math.max(320, viewportRef.current?.clientWidth ?? 0)
    let height = Math.max(320, viewportRef.current?.clientHeight ?? 0)
    let baseFit = fitSectionPoints(source.modelExtentPoints, width, height)
    const view: SectionViewTransform = { zoom: 1, panX: 0, panY: 0 }
    let latestSnapshot = source.current
    let pendingRaster: { snapshot: SectionSnapshot; fit: ReturnType<typeof fitSectionPoints> } | null = null
    let rasterFrame: number | null = null
    let settleTimer: number | null = null

    const hideRaster = () => {
      pendingRaster = null
      if (rasterFrame !== null) window.cancelAnimationFrame(rasterFrame)
      if (settleTimer !== null) window.clearTimeout(settleTimer)
      rasterFrame = null
      settleTimer = null
      if (canvasRef.current) canvasRef.current.hidden = true
    }

    const renderRaster = (edgeLimit: number) => {
      const pending = pendingRaster
      const canvas = canvasRef.current
      const state = useAtlasStore.getState()
      if (!pending || !canvas || !state.volume || !state.volumeOverlayVisible) {
        hideRaster()
        return
      }
      const scale = Math.min(1, edgeLimit / Math.max(width, height))
      const rasterWidth = Math.max(1, Math.round(width * scale))
      const rasterHeight = Math.max(1, Math.round(height * scale))
      const rgba = rasterizeVolumeSection(
        state.volume,
        pending.snapshot.plane,
        pending.fit,
        rasterWidth,
        rasterHeight,
        state.volumeWindowLevel,
      )
      canvas.width = rasterWidth
      canvas.height = rasterHeight
      canvas.hidden = false
      canvas.dataset.sectionRevision = String(pending.snapshot.revision)
      const context = canvas.getContext('2d')
      if (!context) {
        canvas.hidden = true
        return
      }
      context.putImageData(new ImageData(rgba, rasterWidth, rasterHeight), 0, 0)
    }

    const scheduleRaster = (
      snapshot: SectionSnapshot,
      fit: ReturnType<typeof fitSectionPoints>,
    ) => {
      const state = useAtlasStore.getState()
      if (!state.volume || !state.volumeOverlayVisible) {
        hideRaster()
        return
      }
      pendingRaster = { snapshot, fit }
      if (rasterFrame === null) {
        rasterFrame = window.requestAnimationFrame(() => {
          rasterFrame = null
          renderRaster(FAST_RASTER_EDGE_PX)
        })
      }
      if (settleTimer !== null) window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => {
        settleTimer = null
        renderRaster(SETTLED_RASTER_EDGE_PX)
      }, RASTER_SETTLE_MS)
    }

    const draw = (snapshot: SectionSnapshot) => {
      latestSnapshot = snapshot
      const fit = transformSectionFit(baseFit, view)
      const {
        walls: visibleWalls,
        contexts: visibleContexts,
        diagnostics: visibleDiagnostics,
      } = visibilityRef.current
      const showContext = Object.keys(snapshot.contextContours).length > 0
      const hasWallPoints = sectionShellOrder.some((shell) => (
        visibleWalls.has(shell) && snapshot.contours[shell].polylines.length > 0
      ))
      const hasContextPoints = showContext && sectionContextOrder.some((key) => (
        visibleContexts.has(key) && (snapshot.contextContours[key]?.polylines.length ?? 0) > 0
      ))
      const hasDiagnosticPoints = sectionDiagnosticOrder.some((key) => (
        visibleDiagnostics.has(key) && (snapshot.diagnosticContours[key]?.polylines.length ?? 0) > 0
      ))
      if (svgRef.current) {
        svgRef.current.setAttribute('viewBox', `0 0 ${width} ${height}`)
        svgRef.current.dataset.sectionZoom = String(view.zoom)
        svgRef.current.dataset.sectionPanX = String(view.panX)
        svgRef.current.dataset.sectionPanY = String(view.panY)
      }

      sectionContextOrder.forEach((key) => {
        const path = contextPathRefs.current[key]
        if (!path) return
        path.setAttribute(
          'd',
          showContext && visibleContexts.has(key)
            ? pathData(snapshot.contextContours[key], fit)
            : '',
        )
      })
      sectionShellOrder.forEach((shell) => {
        const path = wallPathRefs.current[shell]
        if (!path) return
        path.setAttribute('d', visibleWalls.has(shell) ? pathData(snapshot.contours[shell], fit) : '')
      })
      sectionDiagnosticOrder.forEach((key) => {
        const path = diagnosticPathRefs.current[key]
        if (!path) return
        path.setAttribute(
          'd',
          visibleDiagnostics.has(key)
            ? pathData(snapshot.diagnosticContours[key], fit)
            : '',
        )
      })

      const gridMm = chooseGridSpacingMm(fit.scalePxPerMm)
      const gridPx = gridMm * fit.scalePxPerMm
      const origin = sectionPointToScreen({ u: 0, v: 0 }, fit)
      const modulo = (value: number, divisor: number) => ((value % divisor) + divisor) % divisor
      gridPatternRef.current?.setAttribute('width', String(gridPx))
      gridPatternRef.current?.setAttribute('height', String(gridPx))
      gridPatternRef.current?.setAttribute('x', String(modulo(origin.x, gridPx)))
      gridPatternRef.current?.setAttribute('y', String(modulo(origin.y, gridPx)))
      gridPathRef.current?.setAttribute('d', `M ${gridPx} 0 L 0 0 0 ${gridPx}`)

      if (scaleLineRef.current) {
        scaleLineRef.current.setAttribute('x1', '24')
        scaleLineRef.current.setAttribute('x2', String(24 + gridPx))
        scaleLineRef.current.setAttribute('y1', String(height - 24))
        scaleLineRef.current.setAttribute('y2', String(height - 24))
      }
      if (scaleLabelRef.current) {
        scaleLabelRef.current.setAttribute('x', String(24 + gridPx / 2))
        scaleLabelRef.current.setAttribute('y', String(height - 31))
        scaleLabelRef.current.textContent = `${Number(gridMm.toPrecision(3))} mm`
      }
      if (emptyRef.current) {
        emptyRef.current.hidden = hasWallPoints || hasContextPoints || hasDiagnosticPoints
      }
      drawSectionAnnotations(annotationGroupRef.current, snapshot.plane, fit, useAnnotationStore.getState(), useAtlasStore.getState().geometry)
      scheduleRaster(snapshot, fit)
    }

    resetViewRef.current = () => {
      view.zoom = 1
      view.panX = 0
      view.panY = 0
      draw(latestSnapshot)
    }
    redrawRef.current = () => draw(latestSnapshot)

    const viewport = viewportRef.current
    let activePointer: number | null = null
    let pointerX = 0
    let pointerY = 0
    let downX = 0
    let downY = 0
    const handlePinch = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      event.stopPropagation()
      const rect = viewport?.getBoundingClientRect()
      const x = event.clientX - (rect?.left ?? 0)
      const y = event.clientY - (rect?.top ?? 0)
      const nextZoom = Math.max(
        MIN_SECTION_ZOOM,
        Math.min(MAX_SECTION_ZOOM, view.zoom * Math.exp(-event.deltaY * 0.01)),
      )
      const ratio = nextZoom / view.zoom
      view.panX = x - width / 2 - ratio * (x - width / 2 - view.panX)
      view.panY = y - height / 2 - ratio * (y - height / 2 - view.panY)
      view.zoom = nextZoom
      draw(latestSnapshot)
    }
    let stroking = false
    let dragging = false

    const frameUv = (anchor: AnnotationAnchor, uv: [number, number]): [number, number] => {
      if (anchor.type !== 'cutPlanePoint' && anchor.type !== 'cutPlanePath') return uv
      const [du, dv] = uvShiftForFrame(anchor.frame, latestSnapshot.plane)
      return [uv[0] - du, uv[1] - dv]
    }
    const planeDragPreview = (uv: [number, number]): AnnotationAnchor | null => {
      const drag = useAnnotationStore.getState().drag
      if (!drag) return null
      const anchor = drag.original
      const target = frameUv(anchor, uv)
      if (anchor.type === 'cutPlanePoint') {
        return drag.kind === 'move' ? { ...anchor, point: planeLocationFromUv(anchor.frame, target) } : null
      }
      if (anchor.type !== 'cutPlanePath') return null
      if (drag.kind === 'move') {
        const delta = [target[0] - drag.grab[0], target[1] - drag.grab[1]]
        return { ...anchor, points: anchor.points.map((point) => planeLocationFromUv(anchor.frame, [point.uv[0] + delta[0], point.uv[1] + delta[1]])) }
      }
      if (anchor.closed) return null
      const points = reshapeEnd(anchor.points, drag.kind, target, (point) => point.uv,
        (coordinate) => planeLocationFromUv(anchor.frame, coordinate as [number, number]))
      return points ? { ...anchor, points } : null
    }
    const planeAt = (clientX: number, clientY: number) => {
      const rect = viewport!.getBoundingClientRect()
      const point = screenToSectionPoint({ x: clientX - rect.left, y: clientY - rect.top }, transformSectionFit(baseFit, view))
      return [point.u, point.v] as [number, number]
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      blurSectionPanelPointerFocus(panelRef.current)
      event.preventDefault()
      const annotations = useAnnotationStore.getState()
      const hit = document.elementFromPoint(event.clientX, event.clientY)
      const hitId = hit instanceof Element ? hit.getAttribute('data-annotation-id') : null
      const target = hitId ? annotations.document.annotations.find((annotation) => annotation.id === hitId) : undefined
      if (!isMarking(annotations) && target && hitId === annotations.selectedId && viewport) {

        dragging = true
        const kind = (hit?.getAttribute('data-handle') ?? 'move') as DragKind
        annotations.beginDrag({ id: target.id, kind, grab: frameUv(target.anchor, planeAt(event.clientX, event.clientY)), original: target.anchor })
      } else if (isMarking(annotations) && annotations.tool !== 'point' && annotations.bindings && viewport) {

        stroking = true
        annotations.notePointer(event.clientX, event.clientY)
        const frame = frameFromCutPlane(latestSnapshot.plane)
        annotations.beginStroke({
          kind: 'plane',
          frame,
          points: [planeLocationFromUv(frame, planeAt(event.clientX, event.clientY))],
          volumeBinding: annotations.bindings.volume,
          geometryBinding: annotations.bindings.geometry,
        })
      }
      activePointer = event.pointerId
      pointerX = event.clientX
      pointerY = event.clientY
      downX = event.clientX
      downY = event.clientY
      viewport?.setPointerCapture?.(event.pointerId)
    }
    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerId !== activePointer) return
      if (dragging) {
        useAnnotationStore.getState().setDragPreview(planeDragPreview(planeAt(event.clientX, event.clientY)))
        return
      }
      if (stroking) {
        const draft = useAnnotationStore.getState().draft
        if (draft?.kind !== 'plane') return
        const uv = planeAt(event.clientX, event.clientY)
        const last = draft.points[draft.points.length - 1].uv
        if (Math.hypot(uv[0] - last[0], uv[1] - last[1]) >= 0.3) {
          useAnnotationStore.getState().extendStroke(planeLocationFromUv(draft.frame, uv))
        }
        return
      }
      view.panX += event.clientX - pointerX
      view.panY += event.clientY - pointerY
      pointerX = event.clientX
      pointerY = event.clientY
      draw(latestSnapshot)
    }
    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerId !== activePointer) return
      activePointer = null
      viewport?.releasePointerCapture?.(event.pointerId)
      const annotations = useAnnotationStore.getState()
      if (dragging) {
        dragging = false
        annotations.endDrag()
        return
      }
      if (stroking) {
        stroking = false
        const draft = annotations.draft
        const raw = draft?.kind === 'plane' ? draft.points.map((point) => point.uv) : []
        const closed = strokeCloses(raw)
        const assisted = draft?.kind === 'plane' ? assistStroke(raw, closed) : null
        annotations.endStroke(draft?.kind === 'plane' && assisted
          ? { ...draft, closed, points: assisted.map((uv) => planeLocationFromUv(draft.frame, uv as [number, number])) }
          : null)
        return
      }
      if (event.type !== 'pointerup' || Math.hypot(event.clientX - downX, event.clientY - downY) > CLICK_SLOP_PX) return
      annotations.notePointer(event.clientX, event.clientY)
      if (!isMarking(annotations)) {
        const hit = document.elementFromPoint(event.clientX, event.clientY)
        const id = hit instanceof Element ? hit.getAttribute('data-annotation-id') : null
        if (id) annotations.openThread(id, { x: event.clientX, y: event.clientY })
        return
      }
      if (!annotations.bindings || !viewport) return
      const rect = viewport.getBoundingClientRect()
      const fit = transformSectionFit(baseFit, view)
      const point = screenToSectionPoint({ x: event.clientX - rect.left, y: event.clientY - rect.top }, fit)
      const frame = frameFromCutPlane(latestSnapshot.plane)
      annotations.addPlaneVertex({
        frame,
        location: planeLocationFromUv(frame, [point.u, point.v]),
        volumeBinding: annotations.bindings.volume,
        geometryBinding: annotations.bindings.geometry,
      })
    }

    const unsubscribe = source.subscribe(draw)
    const unsubscribeAnnotations = useAnnotationStore.subscribe(
      (state) => [state.document, state.bindings, state.draft, state.selectedId, state.dragPreview] as const,
      () => draw(latestSnapshot),
      { equalityFn: (left, right) => left.every((value, index) => value === right[index]) },
    )
    viewport?.addEventListener('wheel', handlePinch, { passive: false })
    viewport?.addEventListener('pointerdown', handlePointerDown)
    viewport?.addEventListener('pointermove', handlePointerMove)
    viewport?.addEventListener('pointerup', handlePointerUp)
    viewport?.addEventListener('pointercancel', handlePointerUp)
    const observer = viewport && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => {
        const entry = entries[0]
        if (!entry || entry.contentRect.width <= 0 || entry.contentRect.height <= 0) return
        width = entry.contentRect.width
        height = entry.contentRect.height
        baseFit = fitSectionPoints(source.modelExtentPoints, width, height)
        draw(latestSnapshot)
      })
      : undefined
    if (viewport && observer) observer.observe(viewport)
    return () => {
      observer?.disconnect()
      unsubscribe()
      unsubscribeAnnotations()
      hideRaster()
      viewport?.removeEventListener('wheel', handlePinch)
      viewport?.removeEventListener('pointerdown', handlePointerDown)
      viewport?.removeEventListener('pointermove', handlePointerMove)
      viewport?.removeEventListener('pointerup', handlePointerUp)
      viewport?.removeEventListener('pointercancel', handlePointerUp)
      resetViewRef.current = () => undefined
      redrawRef.current = () => undefined
    }
  }, [source, volume])

  useEffect(() => {
    redrawRef.current()
  }, [visibleContextKey, visibleDiagnosticKey, visibleWallKey, volumeOverlayVisible, windowLevel.level, windowLevel.width])

  return (
    <aside
      ref={panelRef}
      className="section-panel"
      aria-label="Linked 2D section panel"
      onPointerUpCapture={() => blurSectionPanelPointerFocus(panelRef.current)}
      onPointerCancelCapture={() => blurSectionPanelPointerFocus(panelRef.current)}
    >
      <header className="section-panel__header">
        <div>
          <strong>Linked section</strong>
          <span>Math plane · u,v (provisional axes)</span>
        </div>
        <div className="section-panel__controls">
          <label className="section-panel__context-control">
            <input
              type="checkbox"
              checked={contextSectionsVisible}
              onChange={toggleContextSections}
            />
            <span>Other structures</span>
          </label>
          <button type="button" onClick={() => resetViewRef.current()} title="Reset section zoom and pan">
            <RotateCcw aria-hidden="true" />
            <span>Reset view</span>
          </button>
          <SourceImageOverlayControl />
        </div>
      </header>
      <div ref={viewportRef} className="section-panel__viewport">
        <canvas
          ref={canvasRef}
          className="section-panel__image"
          hidden
          aria-label="Co-registered grayscale source-image section"
        />
        <svg ref={svgRef} role="img" aria-label="Section contours in mathematical u and v coordinates">
          <defs>
            <pattern ref={gridPatternRef} id="section-mm-grid" patternUnits="userSpaceOnUse">
              <path ref={gridPathRef} className="section-panel__grid-line" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#section-mm-grid)" />
          {sectionContextOrder.map((key) => (
            <path
              key={key}
              ref={(element) => { contextPathRefs.current[key] = element }}
              data-context={key}
              className="section-panel__contour section-panel__contour--context"
              stroke={sectionContextColors[key]}
            />
          ))}
          {sectionShellOrder.map((shell) => (
            <path
              key={shell}
              ref={(element) => { wallPathRefs.current[shell] = element }}
              data-shell={shell}
              className="section-panel__contour"
              stroke={sectionShellColors[shell]}
            />
          ))}
          {sectionDiagnosticOrder.map((key) => (
            <path
              key={key}
              ref={(element) => { diagnosticPathRefs.current[key] = element }}
              data-diagnostic={key}
              className="section-panel__contour section-panel__contour--diagnostic"
              stroke={sectionDiagnosticColors[key]}
            />
          ))}
          <g ref={annotationGroupRef} className="section-panel__annotations" aria-label="Annotations on this section" />
          <g className="section-panel__scale" aria-label="Millimetre scale">
            <line ref={scaleLineRef} />
            <text ref={scaleLabelRef} textAnchor="middle" />
          </g>
        </svg>
        <div ref={emptyRef} className="section-panel__empty">No wall intersection at this offset</div>
        <span className="section-panel__axis" data-axis="u" data-side={axisGuide.uSide} style={axisGuide.uStyle}>+u</span>
        <span className="section-panel__axis" data-axis="v" data-side={axisGuide.vSide} style={axisGuide.vStyle}>+v</span>
      </div>
      <footer className="section-panel__legend" aria-label="Section contour legend">
        {sectionShellOrder.map((shell) => (
          <span key={shell}><i style={{ background: sectionShellColors[shell] }} />{shell.toUpperCase()}</span>
        ))}
        {sectionDiagnosticOrder.map((key) => (
          <span key={key}><i style={{ background: sectionDiagnosticColors[key] }} />{key.replaceAll('_', ' ')}</span>
        ))}
        <small data-testid="section-axis-guide">{axisGuide.footer}</small>
      </footer>
    </aside>
  )
}
