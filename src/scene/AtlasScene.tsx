import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  captureThumbnail,
  THUMBNAIL_MAX_ATTEMPTS,
  THUMBNAIL_FIRST_ATTEMPT_MS,
  THUMBNAIL_RETRY_MS,
  type ThumbnailRequest,
} from './thumbnail'
import {
  CameraControls,
  Edges,
  Html,
  Line,
  OrthographicCamera,
  PerspectiveCamera,
} from '@react-three/drei'
import * as THREE from 'three'
import { acceleratedRaycast } from 'three-mesh-bvh'
import { clipPlanesForLayer, isClippedWallLayer, isKeptByCut, updateSharedClipPlane } from '../cut/clipping'
import { planeToThree } from '../cut/plane'
import {
  sectionContextColors,
  sectionContextOrder,
  sectionDiagnosticColors,
  sectionDiagnosticOrder,
  sectionShellColors,
  type SectionContextKey,
  type SectionSnapshot,
  type SharedSectionSource,
} from '../cut/sectionSource'
import {
  createWallParcelUniforms,
  wallMaterialShaderVariant,
  type WallParcelUniforms,
} from '../cut/wallMaterial'
import {
  buildSyntheticFaceRegionIds,
  regionIdForFaceIndex,
  SYNTHETIC_REGION_SLOT_BY_ID,
} from '../geometry/wallRenderGeometry'
import { acquireWallRenderGeometry } from './renderGeometryCache'
import type { PartitionRuntime } from '../geometry/sidecars'
import { buildAuditOverlayGeometry } from '../parcel/auditOverlay'
import {
  buildReviewFacesOverlayGeometry,
  updateReviewFacesOverlayGeometry,
} from '../parcel/reviewFacesOverlay'
import {
  assignDictionarySlots,
  buildFaceRegionSlots,
  classifyRegionFace,
  createPartitionPaletteTexture,
  createSelectedSurfacePalettes,
  isPartitionFaceEffectivelyVisible,
  resolveRegionPick,
} from '../parcel/partitionDisplay'
import { createSyntheticWallRegionPaletteTexture } from '../parcel/wallPalette'
import {
  annotationTextColor,
  buildWallSurfaceAnnotations,
  isAnnotationSurfaceVisible,
  shownSurfaceAnnotations,
  type WallSurfaceAnnotation,
} from '../parcel/surfaceAnnotations'
import {
  layerIsEffectivelyVisible,
  orderedContextKeys,
  orderedDiagnosticKeys,
  useAtlasStore,
  wallSmoothingEnabled,
} from '../store'
import type { ContextKey, DiagnosticKey, LayerId, LayerViewState, LineGeometry, ShellGeometry, ShellKey, ViewerGeometry } from '../types'
import {
  CameraLoadFitCoordinator,
  fitCameraToBounds,
} from './cameraInitialization'
import { faceRegionCameraPosition, orbitTeachingCamera, teachingDefaultView, turntableProfile, type TeachingMotion, type TurntableProfile } from './teachingMotion'
import { surfaceXray, selectedOpaqueRegions } from './surfaceXray'
import { viewerCameraControls } from './cameraControlsSettings'
import { AnnotationLayer } from './AnnotationLayer'
import { isMarking, useAnnotationStore } from '../annotations/store'
import { assistStroke, snapToSurface, strokeCloses } from '../annotations/stroke'
import { surfaceLocationFromPick } from '../annotations/surface'
import { reshapeEnd, translate } from '../annotations/edit'
import type { AnnotationAnchor, SurfaceLocation } from '../annotations/schema'

const STROKE_MIN_STEP_MM = 0.5
const STROKE_MAX_STEP_MM = 8

function isDrawingTool(state: ReturnType<typeof useAnnotationStore.getState>) {
  return isMarking(state) && state.tool !== 'point'
}

function leftDragIsAnnotation(state: ReturnType<typeof useAnnotationStore.getState>) {
  return isDrawingTool(state) || state.handleHover || state.drag !== null
}

function surfaceDragPreview(location: SurfaceLocation): AnnotationAnchor | null {
  const annotations = useAnnotationStore.getState()
  const drag = annotations.drag
  if (!drag || !annotations.bindings) return null
  const anchor = drag.original
  if (anchor.type === 'surfacePoint') return drag.kind === 'move' ? { ...anchor, point: location } : null
  if (anchor.type !== 'surfacePath') return null
  const geometry = useAtlasStore.getState().geometry
  const shells = [...new Set([...anchor.points.map((point) => point.shell), location.shell])]
  const snap = (coordinate: number[]) => snapToSurface(geometry, shells, annotations.bindings!.shells, coordinate as [number, number, number])
  if (drag.kind === 'move') {
    const delta = location.ras.map((value, axis) => value - drag.grab[axis])
    const moved = anchor.points.map((point) => snap(translate(point.ras, delta)))
    return moved.every((point) => point !== null) ? { ...anchor, points: moved as SurfaceLocation[] } : null
  }
  if (anchor.closed) return null
  const points = reshapeEnd(anchor.points, drag.kind, location.ras, (point) => point.ras, snap)
  return points ? { ...anchor, points } : null
}

function finishSurfaceStroke() {
  const annotations = useAnnotationStore.getState()
  const draft = annotations.draft
  if (!draft || draft.kind !== 'surface' || !annotations.bindings) { annotations.endStroke(null); return }
  const shells = [...new Set(draft.points.map((point) => point.shell))]
  const raw = draft.points.map((point) => point.ras)
  const closed = strokeCloses(raw)
  const assisted = assistStroke(raw, closed)
  const snapped = assisted
    ?.map((point) => snapToSurface(useAtlasStore.getState().geometry, shells, annotations.bindings!.shells, point as [number, number, number]))
    .filter((point) => point !== null)
  annotations.endStroke(snapped && snapped.length >= (closed ? 3 : 2) ? { kind: 'surface', points: snapped, closed } : null)
}
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'

const wallRenderOrder: ShellKey[] = ['ivs', 'lvfw', 'rvfw']
const contourRenderOffsetMm = 0.08
const contextSmoothingByKind = { cavity: true, lumen: true } as const
const annulusMetadata: Record<string, { label: string; color: string }> = {
  MV: { label: 'MV', color: '#F59E0B' },
  AV: { label: 'AV', color: '#FB7185' },
  TV: { label: 'TV', color: '#38BDF8' },
  PV: { label: 'PV', color: '#67E8F9' },
}
const railMetadata: Record<string, { color: string }> = {
  line1: { color: '#F8FAFC' },
  line2: { color: '#94A3B8' },
}
const sharedWallClipPlane = planeToThree(useAtlasStore.getState().cutPlane)
const sharedFarWallClipPlane = sharedWallClipPlane.clone().negate()
const emptyRegionIds = new Set<number>()
const captureSeamEnabled = import.meta.env.VITE_A26P_CAPTURE === '1'

type CaptureVector = [number, number, number]
type CaptureShellTarget = ShellKey | 'all'

interface CaptureViewRequest {
  direction: CaptureVector
  up: CaptureVector
  fitShell?: CaptureShellTarget
}

interface CaptureSnapshot {
  fileName: string
  bounds: { center: CaptureVector; size: CaptureVector }
  camera: {
    position: CaptureVector
    target: CaptureVector
    up: CaptureVector
    zoom: number
    projection: 'perspective' | 'orthographic'
  }
  longAxis: CaptureVector
  ivsFaceNormal: CaptureVector
  shells: Record<ShellKey, { vertices: number; faces: number }>
}

interface CaptureSeam {
  version: 1
  snapshot: () => CaptureSnapshot
  setView: (request: CaptureViewRequest) => Promise<CaptureSnapshot>
}

type CaptureWindow = Window & { __a26pCapture?: CaptureSeam }

function layerOrder(geometry: ViewerGeometry): LayerId[] {
  return [
    ...wallRenderOrder.map((key) => `shell:${key}` as LayerId),
    ...orderedContextKeys(geometry).map((key) => `context:${key}` as LayerId),
    ...orderedDiagnosticKeys(geometry).map((key) => `diagnostic:${key}` as LayerId),
  ]
}

function layerGeometry(geometry: ViewerGeometry, layer?: LayerViewState): ShellGeometry | undefined {
  if (!layer) return undefined
  if (layer.group === 'wall') return geometry.shells[layer.geometryKey as ShellKey]
  if (layer.group === 'context') return geometry.context?.[layer.geometryKey as ContextKey]
  return geometry.diagnostics?.[layer.geometryKey as DiagnosticKey]
}

function sourceToThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y)
}

const noRaycast = () => null

function sourceBounds(geometry: ViewerGeometry): THREE.Box3 {
  const box = new THREE.Box3()
  wallRenderOrder.forEach((key) => {
    const positions = geometry.shells[key].positions
    for (let index = 0; index < positions.length; index += 3) {
      box.expandByPoint(new THREE.Vector3(positions[index], positions[index + 1], positions[index + 2]))
    }
  })
  return box
}

function threeBounds(geometry: ViewerGeometry): THREE.Box3 {
  const box = new THREE.Box3()
  wallRenderOrder.forEach((key) => {
    const positions = geometry.shells[key].positions
    for (let index = 0; index < positions.length; index += 3) {
      box.expandByPoint(sourceToThree(positions[index], positions[index + 1], positions[index + 2]))
    }
  })
  return box
}

function wallThreePoints(geometry: ViewerGeometry): Float32Array {
  const points = new Float32Array(wallRenderOrder.reduce((total, key) => total + geometry.shells[key].positions.length, 0))
  let offset = 0
  wallRenderOrder.forEach((key) => {
    const positions = geometry.shells[key].positions
    for (let index = 0; index < positions.length; index += 3) {
      points[offset++] = positions[index]
      points[offset++] = positions[index + 2]
      points[offset++] = -positions[index + 1]
    }
  })
  return points
}

function shellThreeBounds(geometry: ViewerGeometry, key: ShellKey): THREE.Box3 {
  const box = new THREE.Box3()
  const positions = geometry.shells[key].positions
  for (let index = 0; index < positions.length; index += 3) {
    box.expandByPoint(sourceToThree(positions[index], positions[index + 1], positions[index + 2]))
  }
  return box
}

function toCaptureVector(vector: THREE.Vector3): CaptureVector {
  return [vector.x, vector.y, vector.z]
}

function captureLongAxis(geometry: ViewerGeometry): THREE.Vector3 {
  const apex = geometry.landmarks.apex
  const base = geometry.landmarks.base
  if (apex && base) {
    const axis = sourceToThree(base[0], base[1], base[2])
      .sub(sourceToThree(apex[0], apex[1], apex[2]))
    if (axis.lengthSq() > 1e-12) return axis.normalize()
  }
  const size = threeBounds(geometry).getSize(new THREE.Vector3())
  if (size.y >= size.x && size.y >= size.z) return new THREE.Vector3(0, 1, 0)
  if (size.x >= size.z) return new THREE.Vector3(1, 0, 0)
  return new THREE.Vector3(0, 0, 1)
}

function captureSurfaceNormal(surface: ShellGeometry, fallback: THREE.Vector3): THREE.Vector3 {
  const normal = new THREE.Vector3()
  const edge1 = new THREE.Vector3()
  const edge2 = new THREE.Vector3()
  for (let index = 0; index < surface.faces.length; index += 3) {
    const aOffset = surface.faces[index] * 3
    const bOffset = surface.faces[index + 1] * 3
    const cOffset = surface.faces[index + 2] * 3
    const a = sourceToThree(
      surface.positions[aOffset],
      surface.positions[aOffset + 1],
      surface.positions[aOffset + 2],
    )
    const b = sourceToThree(
      surface.positions[bOffset],
      surface.positions[bOffset + 1],
      surface.positions[bOffset + 2],
    )
    const c = sourceToThree(
      surface.positions[cOffset],
      surface.positions[cOffset + 1],
      surface.positions[cOffset + 2],
    )
    edge1.subVectors(b, a)
    edge2.subVectors(c, a)
    normal.add(edge1.cross(edge2))
  }
  return normal.lengthSq() > 1e-12 ? normal.normalize() : fallback.clone().normalize()
}

function pointsFromFlat(line: LineGeometry): THREE.Vector3[] {
  const points: THREE.Vector3[] = []
  for (let index = 0; index < line.positions.length; index += 3) {
    points.push(new THREE.Vector3(line.positions[index], line.positions[index + 1], line.positions[index + 2]))
  }
  if (line.closed && points.length > 1) points.push(points[0].clone())
  return points
}

function partitionAwareRaycast(
  partition: PartitionRuntime,
  shell: ShellKey,
): THREE.Mesh['raycast'] {
  return function raycast(this: THREE.Mesh, raycaster, intersections) {
    const candidates: THREE.Intersection[] = []
    acceleratedRaycast.call(this, raycaster, candidates)
    const state = useAtlasStore.getState()
    const regionIsolation = state.isolation?.kind === 'region' ? state.isolation.ids : null
    const clipPlane = state.cuttingMode ? planeToThree(state.cutPlane) : null
    candidates.forEach((hit) => {
      const resolution = resolveRegionPick(partition, shell, hit.faceIndex)
      if (!resolution || !isPartitionFaceEffectivelyVisible(
        resolution,
        regionIsolation,
        state.hiddenRegionIds,
      )) return
      if (!isKeptByCut(hit.point, clipPlane)) return
      intersections.push(hit)
    })
  }
}

function clipAwareRaycast(this: THREE.Mesh, raycaster: THREE.Raycaster, intersections: THREE.Intersection[]) {
  const candidates: THREE.Intersection[] = []
  acceleratedRaycast.call(this, raycaster, candidates)
  const state = useAtlasStore.getState()
  const clipPlane = state.cuttingMode ? planeToThree(state.cutPlane) : null
  candidates.forEach((hit) => { if (isKeptByCut(hit.point, clipPlane)) intersections.push(hit) })
}

function LayerSurface({ layerId, surface, order, syntheticParcelSpike, parcelPalette, dictionarySlots }: {
  layerId: LayerId
  surface: ShellGeometry
  order: number
  syntheticParcelSpike: boolean
  parcelPalette?: THREE.DataTexture
  dictionarySlots?: ReadonlyMap<number, number>
}) {
  const view = useAtlasStore((state) => state.layers[layerId])
  const partition = useAtlasStore((state) => state.partition)
  const isolation = useAtlasStore((state) => state.isolation)
  const selection = useAtlasStore((state) => state.selection)
  const hoveredRegionId = useAtlasStore((state) => state.hoveredRegionId)
  const selectLayer = useAtlasStore((state) => state.selectLayer)
  const selectRegion = useAtlasStore((state) => state.selectRegion)
  const setHoveredRegion = useAtlasStore((state) => state.setHoveredRegion)
  const openContextMenu = useAtlasStore((state) => state.openContextMenu)
  const hiddenRegionIds = useAtlasStore((state) => state.hiddenRegionIds)
  const auditOverlayVisible = useAtlasStore((state) => state.auditOverlayVisible)
  const reviewFaces = useAtlasStore((state) => state.reviewFaces)
  const reviewFaceVisibility = useAtlasStore((state) => state.reviewFaceVisibility)
  const xray = useAtlasStore((state) => state.xray)
  const xraySelection = useAtlasStore((state) => state.xraySelection)
  const clipThisSurface = useAtlasStore(
    (state) => state.cuttingMode && isClippedWallLayer(layerId),
  )
  const smoothThisSurface = useAtlasStore((state) => {
    const currentView = state.layers[layerId]
    if (currentView?.group === 'wall') return wallSmoothingEnabled(state)
    if (currentView?.group !== 'context') return false
    const kind = currentView.provenanceKind
    return state.smoothSurface && (kind === 'cavity' || kind === 'lumen')
      ? contextSmoothingByKind[kind]
      : false
  })

  const shell = view?.group === 'wall' ? view.geometryKey as ShellKey : undefined
  const realParcelEnabled = partition !== null && shell !== undefined
    && dictionarySlots !== undefined && parcelPalette !== undefined
  const syntheticParcelEnabled = !realParcelEnabled && syntheticParcelSpike
    && view?.group === 'wall' && parcelPalette !== undefined
  const parcelEnabled = realParcelEnabled || syntheticParcelEnabled
  const faceRegionIds = useMemo(
    () => realParcelEnabled && partition && shell
      ? partition.faceRegionId[shell]
      : syntheticParcelEnabled ? buildSyntheticFaceRegionIds(surface.faces.length / 3) : undefined,
    [partition, realParcelEnabled, shell, surface.faces.length, syntheticParcelEnabled],
  )
  const faceRegionSlots = useMemo(
    () => realParcelEnabled && partition && shell && faceRegionIds && dictionarySlots
      ? buildFaceRegionSlots(partition, shell, faceRegionIds, dictionarySlots)
      : undefined,
    [dictionarySlots, faceRegionIds, partition, realParcelEnabled, shell],
  )
  const geometry = useMemo(() => acquireWallRenderGeometry(
    surface,
    smoothThisSurface,
    faceRegionSlots
      ? { faceRegionSlots }
      : faceRegionIds ? { faceRegionIds, regionSlotById: SYNTHETIC_REGION_SLOT_BY_ID } : undefined,
  ), [faceRegionIds, faceRegionSlots, smoothThisSurface, surface])
  const scopedXrayRegionIds = xray && xraySelection?.kind === 'region'
    ? xraySelection.ids
    : emptyRegionIds
  const xrayFaceIds = useMemo(() => {
    if (!realParcelEnabled || !faceRegionIds || scopedXrayRegionIds.size === 0) return []
    const ids: number[] = []
    for (let faceIndex = 0; faceIndex < faceRegionIds.length; faceIndex += 1) {
      if (scopedXrayRegionIds.has(faceRegionIds[faceIndex])) ids.push(faceIndex)
    }
    return ids
  }, [faceRegionIds, realParcelEnabled, scopedXrayRegionIds])
  const xrayRegionGeometry = useMemo(
    () => faceRegionIds && xrayFaceIds.length > 0
      ? buildReviewFacesOverlayGeometry(geometry, xrayFaceIds, faceRegionIds, '#22D3EE')
      : undefined,
    [faceRegionIds, geometry, xrayFaceIds],
  )
  const regionIsolation = isolation?.kind === 'region' ? isolation.ids : null
  const auditGeometry = useMemo(() => {
    if (!auditOverlayVisible || !realParcelEnabled || !partition?.audit || !shell || !faceRegionIds) return undefined
    return buildAuditOverlayGeometry(geometry, partition.audit[shell], (faceIndex) => {
      const id = faceRegionIds[faceIndex]
      return classifyRegionFace(partition, shell, id) === 'normal'
        && !hiddenRegionIds.has(id)
        && (regionIsolation === null || regionIsolation.has(id))
    })
  }, [auditOverlayVisible, faceRegionIds, geometry, hiddenRegionIds, partition, realParcelEnabled, regionIsolation, shell])
  const reviewLayers = useMemo(
    () => shell
      ? reviewFaces?.layers.filter((layer) => (
        layer.shell === shell && reviewFaceVisibility[layer.id] === true
      )) ?? []
      : [],
    [reviewFaceVisibility, reviewFaces, shell],
  )
  const reviewOverlays = useMemo(
    () => faceRegionIds ? reviewLayers.map((layer) => ({
      layer,
      geometry: buildReviewFacesOverlayGeometry(
        geometry, layer.faceIds, faceRegionIds, layer.color,
      ),
    })) : [],
    [faceRegionIds, geometry, reviewLayers],
  )
  const selectedRegionIds = selection.kind === 'region' ? selection.ids : emptyRegionIds
  useLayoutEffect(() => {
    reviewOverlays.forEach((overlay) => updateReviewFacesOverlayGeometry(overlay.geometry, {
      selectedRegionIds,
      hoveredRegionId,
      isolation: regionIsolation,
      hiddenRegionIds,
    }))
  }, [hiddenRegionIds, hoveredRegionId, regionIsolation, reviewOverlays, selectedRegionIds])
  useLayoutEffect(() => {
    if (!xrayRegionGeometry) return
    updateReviewFacesOverlayGeometry(xrayRegionGeometry, {
      selectedRegionIds: scopedXrayRegionIds,
      hoveredRegionId: null,
      isolation: regionIsolation,
      hiddenRegionIds,
    })
  }, [hiddenRegionIds, regionIsolation, scopedXrayRegionIds, xrayRegionGeometry])
  const opaqueRegionIds = useMemo(
    () => selectedOpaqueRegions(xray,xraySelection,layerId,selection,faceRegionIds,partition?.dictionary),
    [xray,xraySelection,layerId,selection,faceRegionIds,partition],
  )
  const splitPalettes = useMemo(() => realParcelEnabled && partition && dictionarySlots && opaqueRegionIds.size
    ? createSelectedSurfacePalettes(partition,dictionarySlots,{
      selectedRegionIds,hoveredRegionId,isolation:regionIsolation,hiddenRegionIds,
    },opaqueRegionIds) : undefined,
  [realParcelEnabled,partition,dictionarySlots,opaqueRegionIds,selectedRegionIds,hoveredRegionId,regionIsolation,hiddenRegionIds])
  useEffect(()=>()=>{splitPalettes?.background.dispose();splitPalettes?.selected.dispose()},[splitPalettes])
  const selectedUniformsRef = useRef<WallParcelUniforms | null>(null)
  if(splitPalettes) {
    selectedUniformsRef.current ??= createWallParcelUniforms(splitPalettes.selected)
    selectedUniformsRef.current.wallRegionPalette.value = splitPalettes.selected
  }
  const selectedShaderVariant = useMemo(()=>wallMaterialShaderVariant(clipThisSurface,selectedUniformsRef),[clipThisSurface])
  const parcelUniformsRef = useRef<WallParcelUniforms | null>(null)
  if (parcelEnabled && parcelPalette) {
    if (!parcelUniformsRef.current) parcelUniformsRef.current = createWallParcelUniforms(parcelPalette)
    parcelUniformsRef.current.wallRegionPalette.value = splitPalettes?.background ?? parcelPalette
  } else {
    parcelUniformsRef.current = null
  }
  const shaderVariant = useMemo(
    () => wallMaterialShaderVariant(clipThisSurface, parcelEnabled ? parcelUniformsRef : undefined),
    [clipThisSurface, parcelEnabled],
  )

  useEffect(() => () => auditGeometry?.dispose(), [auditGeometry])
  useEffect(() => () => xrayRegionGeometry?.dispose(), [xrayRegionGeometry])
  useEffect(() => () => reviewOverlays.forEach((overlay) => overlay.geometry.dispose()), [reviewOverlays])

  if (!view) return null
  const effectiveVisible = view.visible && layerIsEffectivelyVisible(layerId, isolation)
  if (!effectiveVisible) return null

  const selected = selection.kind === 'layer' && selection.ids.has(layerId)
  const { transparent: xrayThisSurface, depthTest: xrayDepthTest } = surfaceXray(xray, xraySelection, layerId)
  const isAuxiliary = view.group !== 'wall'
  const isDiagnostic = view.group === 'diagnostic'
  const clippingPlanes = clipPlanesForLayer(layerId, clipThisSurface, sharedWallClipPlane)

  const baseOpacity = xrayThisSurface ? Math.min(view.opacity, 0.3) : view.opacity
  const finalOpacity = selected && !xrayThisSurface ? 1 : baseOpacity
  return (
    <>
      {clipThisSurface && (
        <mesh geometry={geometry} renderOrder={order - 0.5} raycast={noRaycast}>
          <meshStandardMaterial
            color={parcelEnabled ? '#64748B' : view.color}
            transparent
            opacity={0.12}
            depthWrite={false}
            depthTest
            side={THREE.DoubleSide}
            emissive={view.color}
            emissiveIntensity={0.04}
            roughness={0.75}
            metalness={0.01}
            clippingPlanes={[sharedFarWallClipPlane]}
          />
        </mesh>
      )}
      <mesh
        geometry={geometry}
        renderOrder={order}
        userData={{ annotationLayerId: layerId, annotationOccluder: !isAuxiliary }}
        raycast={isAuxiliary
          ? noRaycast
          : realParcelEnabled && partition && shell
            ? partitionAwareRaycast(partition, shell)
            : clipThisSurface ? clipAwareRaycast : acceleratedRaycast}
        onClick={(event) => {
          event.stopPropagation()
          if (performance.now() < useAnnotationStore.getState().quietClicksUntil) return
          const markup = useAnnotationStore.getState()
          if (isMarking(markup)) {
            if (markup.tool !== 'point' || !shell || !markup.bindings || event.faceIndex == null || event.delta > 4) return
            markup.notePointer(event.nativeEvent.clientX, event.nativeEvent.clientY)
            markup.addSurfaceVertex(surfaceLocationFromPick(
              geometry,
              surface,
              shell,
              markup.bindings.shells[shell],
              event.faceIndex,
              event.object.worldToLocal(event.point.clone()),
            ))
            return
          }
          const resolution = realParcelEnabled && partition && shell
            ? resolveRegionPick(partition, shell, event.faceIndex)
            : undefined
          if (resolution?.entry) {
            selectRegion(resolution.id, event.nativeEvent.shiftKey ? 'toggle' : 'replace')
            return
          }
          const regionId = syntheticParcelEnabled && faceRegionIds
            ? regionIdForFaceIndex(faceRegionIds, event.faceIndex) : undefined
          if (regionId !== undefined && syntheticParcelEnabled) {
            console.info(`[parcel-spike] layer=${layerId} faceIndex=${event.faceIndex} regionId=${regionId}`)
          }
          const mouse = event.nativeEvent
          selectLayer(
            layerId,
            mouse.shiftKey ? 'toggle' : 'replace',
          )
        }}
        onPointerDown={(event) => {
          const markup = useAnnotationStore.getState()
          if (!isDrawingTool(markup) || event.button !== 0 || !shell || !markup.bindings || event.faceIndex == null) return
          event.stopPropagation()
          markup.notePointer(event.nativeEvent.clientX, event.nativeEvent.clientY)
          markup.beginStroke({
            kind: 'surface',
            points: [surfaceLocationFromPick(geometry, surface, shell, markup.bindings.shells[shell], event.faceIndex,
              event.object.worldToLocal(event.point.clone()))],
          })
          const finish = () => { window.removeEventListener('pointerup', finish); finishSurfaceStroke() }
          window.addEventListener('pointerup', finish)
        }}
        onPointerMove={(event) => {
          const markup = useAnnotationStore.getState()
          if (markup.drag && shell && markup.bindings && event.faceIndex != null) {
            event.stopPropagation()
            markup.setDragPreview(surfaceDragPreview(surfaceLocationFromPick(geometry, surface, shell,
              markup.bindings.shells[shell], event.faceIndex, event.object.worldToLocal(event.point.clone()))))
            return
          }
          if (markup.stroking && markup.draft?.kind === 'surface' && shell && markup.bindings && event.faceIndex != null) {

            event.stopPropagation()
            const location = surfaceLocationFromPick(geometry, surface, shell, markup.bindings.shells[shell], event.faceIndex,
              event.object.worldToLocal(event.point.clone()))
            const last = markup.draft.points[markup.draft.points.length - 1].ras
            const step = Math.hypot(location.ras[0] - last[0], location.ras[1] - last[1], location.ras[2] - last[2])

            if (step >= STROKE_MIN_STEP_MM && step <= STROKE_MAX_STEP_MM) {
              markup.extendStroke(location)
            }
            return
          }
          if (!realParcelEnabled || !partition || !shell) return
          const resolution = resolveRegionPick(partition, shell, event.faceIndex)
          setHoveredRegion(resolution?.entry?.id ?? null)
        }}
        onPointerOut={() => {
          if (realParcelEnabled) setHoveredRegion(null)
        }}
        onContextMenu={(event) => {
          event.stopPropagation()
          event.nativeEvent.preventDefault()
          const resolution = realParcelEnabled && partition && shell
            ? resolveRegionPick(partition, shell, event.faceIndex)
            : undefined
          if (resolution?.entry) {
            selectRegion(resolution.id, 'replace')
            openContextMenu({
              x: Math.min(event.nativeEvent.clientX, window.innerWidth - 204),
              y: Math.min(event.nativeEvent.clientY, window.innerHeight - 170),
              target: { kind: 'region', id: resolution.id },
            })
            return
          }
          if (!selected) selectLayer(layerId, 'replace')
          openContextMenu({
            x: Math.min(event.nativeEvent.clientX, window.innerWidth - 204),
            y: Math.min(event.nativeEvent.clientY, window.innerHeight - 170),
            target: { kind: 'layer', id: layerId },
          })
        }}
      >
        <meshStandardMaterial
          key={shaderVariant.key}
          color={view.color}
          transparent={finalOpacity < 1 || isDiagnostic}
          opacity={finalOpacity}
          depthWrite={!xrayThisSurface && finalOpacity >= 0.98 && !isDiagnostic}
          depthTest={xrayDepthTest}
          side={THREE.DoubleSide}
          emissive={selected ? '#22D3EE' : view.color}
          emissiveIntensity={selected ? 0.5 : 0.08}
          roughness={0.7}
          metalness={0.01}
          polygonOffset={isDiagnostic}
          polygonOffsetFactor={isDiagnostic ? -3 : 0}
          polygonOffsetUnits={isDiagnostic ? -3 : 0}
          clippingPlanes={clippingPlanes.length > 0 ? clippingPlanes : null}
          onBeforeCompile={shaderVariant.onBeforeCompile}
          customProgramCacheKey={shaderVariant.customProgramCacheKey}
        />
        {selected && <Edges threshold={12} color="#A5F3FC" scale={1.002} />}
      </mesh>
      {splitPalettes && (
        <mesh geometry={geometry} renderOrder={order} raycast={noRaycast}>
          <meshStandardMaterial
            key={selectedShaderVariant.key}
            color={view.color}
            opacity={1}
            transparent={false}
            depthWrite
            depthTest
            side={THREE.DoubleSide}
            emissive={view.color}
            emissiveIntensity={0.08}
            roughness={0.7}
            metalness={0.01}
            clippingPlanes={clippingPlanes.length > 0 ? clippingPlanes : null}
            onBeforeCompile={selectedShaderVariant.onBeforeCompile}
            customProgramCacheKey={selectedShaderVariant.customProgramCacheKey}
          />
        </mesh>
      )}
      {xrayRegionGeometry && (
        <mesh geometry={xrayRegionGeometry} renderOrder={order + 0.2} raycast={noRaycast}>
          <meshStandardMaterial
            vertexColors
            transparent
            opacity={0.3}
            depthWrite={false}
            depthTest={false}
            side={THREE.DoubleSide}
            emissive="#22D3EE"
            emissiveIntensity={0.22}
            roughness={0.72}
            metalness={0.01}
            clippingPlanes={clippingPlanes.length > 0 ? clippingPlanes : null}
          />
        </mesh>
      )}
      {auditGeometry && (
        <mesh geometry={auditGeometry} renderOrder={order + 0.25} raycast={noRaycast}>
          <meshBasicMaterial
            vertexColors
            transparent
            opacity={0.82}
            depthWrite={false}
            depthTest
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2}
            clippingPlanes={clippingPlanes.length > 0 ? clippingPlanes : null}
          />
        </mesh>
      )}
      {reviewOverlays.map((overlay, overlayIndex) => (
        <mesh
          key={overlay.layer.id}
          geometry={overlay.geometry}
          renderOrder={order + 0.35 + overlayIndex * 0.01}
          raycast={noRaycast}
        >
          <meshBasicMaterial
            vertexColors
            transparent
            opacity={0.9}
            depthWrite={false}
            depthTest={xrayDepthTest}
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2.5}
            polygonOffsetUnits={-2.5}
            clippingPlanes={clippingPlanes.length > 0 ? clippingPlanes : null}
          />
        </mesh>
      ))}
    </>
  )
}

function CutPlaneController() {
  const geometry = useAtlasStore((state) => state.geometry)
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => {
    const syncPlane = () => {
      updateSharedClipPlane(sharedWallClipPlane, useAtlasStore.getState().cutPlane)
      sharedFarWallClipPlane.copy(sharedWallClipPlane).negate()
      invalidate()
    }
    syncPlane()
    if (!cuttingMode) return
    return useAtlasStore.subscribe(
      (state) => state.cutOffset,
      () => syncPlane(),
    )
  }, [cuttingMode, geometry, invalidate])

  return null
}

function SectionContour({ source, sectionKey, context = false, surface, color, order }: {
  source: SharedSectionSource
  sectionKey: ShellKey | SectionContextKey | DiagnosticKey
  context?: boolean
  surface: ShellGeometry
  color: string
  order: number
}) {
  const invalidate = useThree((state) => state.invalidate)
  const size = useThree((state) => state.size)
  const renderData = useMemo(() => {

    const capacity = Math.max(1, surface.faces.length / 3)
    const positions = new Float32Array(capacity * 6)
    const lineGeometry = new LineSegmentsGeometry()
    lineGeometry.setPositions(positions)
    lineGeometry.instanceCount = 0
    const material = new LineMaterial({
      color,
      linewidth: context ? 1.6 : 3.2,
      transparent: true,
      opacity: context ? 0.42 : 0.98,
      depthTest: true,
      depthWrite: false,
    })

    material.clippingPlanes = []
    const line = new LineSegments2(lineGeometry, material)
    line.renderOrder = order
    line.frustumCulled = false
    line.raycast = noRaycast
    return { capacity, positions, lineGeometry, material, line }
  }, [color, context, order, surface.faces.length])

  useEffect(() => {
    renderData.material.resolution.set(size.width, size.height)
  }, [renderData, size.height, size.width])

  useEffect(() => {
    const refill = (snapshot: SectionSnapshot) => {
      const { plane } = snapshot
      const contours = context
        ? snapshot.contextContours[sectionKey as SectionContextKey]
        : sectionKey in snapshot.contours
          ? snapshot.contours[sectionKey as ShellKey]
          : snapshot.diagnosticContours[sectionKey as DiagnosticKey]
      const offsetX = plane.n.x * contourRenderOffsetMm
      const offsetY = plane.n.y * contourRenderOffsetMm
      const offsetZ = plane.n.z * contourRenderOffsetMm
      let segmentCount = 0

      const writeSegment = (start: THREE.Vector3, end: THREE.Vector3) => {
        if (segmentCount >= renderData.capacity) {
          throw new Error('Contour render buffer capacity exceeded the source triangle count')
        }
        const base = segmentCount * 6
        renderData.positions[base] = start.x + offsetX
        renderData.positions[base + 1] = start.y + offsetY
        renderData.positions[base + 2] = start.z + offsetZ
        renderData.positions[base + 3] = end.x + offsetX
        renderData.positions[base + 4] = end.y + offsetY
        renderData.positions[base + 5] = end.z + offsetZ
        segmentCount += 1
      }

      for (const polyline of contours?.polylines ?? []) {
        for (let index = 1; index < polyline.pointsW.length; index += 1) {
          writeSegment(polyline.pointsW[index - 1], polyline.pointsW[index])
        }
        if (polyline.closed && polyline.pointsW.length > 2) {
          writeSegment(polyline.pointsW.at(-1)!, polyline.pointsW[0])
        }
      }

      renderData.lineGeometry.instanceCount = segmentCount
      const startAttribute = renderData.lineGeometry.getAttribute(
        'instanceStart',
      ) as THREE.InterleavedBufferAttribute
      startAttribute.data.needsUpdate = true
      invalidate()
    }

    return source.subscribe(refill)
  }, [context, invalidate, renderData, sectionKey, source])

  useEffect(() => () => {
    renderData.lineGeometry.dispose()
    renderData.material.dispose()
  }, [renderData])

  return <primitive object={renderData.line} />
}

function SectionContours({ geometry, source }: {
  geometry: ViewerGeometry
  source: SharedSectionSource
}) {
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const layers = useAtlasStore((state) => state.layers)
  const isolation = useAtlasStore((state) => state.isolation)
  const contextSectionsVisible = useAtlasStore((state) => state.contextSectionsVisible)
  if (!cuttingMode) return null

  return (
    <>
      {contextSectionsVisible && sectionContextOrder.map((key, index) => {
        const layerId = `context:${key}` as LayerId
        const layer = layers[layerId]
        const surface = geometry.context?.[key]
        const visible = layer?.visible && layerIsEffectivelyVisible(layerId, isolation)
        return visible && surface && (
          <SectionContour
            key={key}
            source={source}
            sectionKey={key}
            context
            surface={surface}
            color={sectionContextColors[key]}
            order={16 + index}
          />
        )
      })}
      {wallRenderOrder.map((key, index) => {
        const layerId = `shell:${key}` as LayerId
        const layer = layers[layerId]
        const visible = layer?.visible && layerIsEffectivelyVisible(layerId, isolation)
        return visible && (
          <SectionContour
            key={key}
            source={source}
            sectionKey={key}
            surface={geometry.shells[key]}
            color={sectionShellColors[key]}
            order={20 + index}
          />
        )
      })}
      {sectionDiagnosticOrder.map((key, index) => {
        const layerId = `diagnostic:${key}` as LayerId
        const layer = layers[layerId]
        const surface = geometry.diagnostics?.[key]
        const visible = layer?.visible && layerIsEffectivelyVisible(layerId, isolation)
        return visible && surface && (
          <SectionContour
            key={key}
            source={source}
            sectionKey={key}
            surface={surface}
            color={sectionDiagnosticColors[key]}
            order={24 + index}
          />
        )
      })}
    </>
  )
}

function CutPlaneWidget({ geometry }: { geometry: ViewerGeometry }) {
  const groupRef = useRef<THREE.Group>(null)
  const size = useMemo(() => sourceBounds(geometry).getSize(new THREE.Vector3()).length() * 1.08, [geometry])

  useEffect(() => {
    const sync = () => {
      const group = groupRef.current
      if (!group) return
      const plane = useAtlasStore.getState().cutPlane
      const basis = new THREE.Matrix4().makeBasis(plane.u, plane.v, plane.n)
      group.position.copy(plane.origin)
      group.quaternion.setFromRotationMatrix(basis)
    }
    sync()
    return useAtlasStore.subscribe((state) => state.cutOffset, sync)
  }, [geometry])

  return (
    <group ref={groupRef} renderOrder={15}>
      <mesh raycast={noRaycast}>
        <planeGeometry args={[size, size]} />
        <meshBasicMaterial
          color="#22D3EE"
          transparent
          opacity={0.075}
          depthWrite={false}
          side={THREE.DoubleSide}
          clippingPlanes={[]}
        />
        <Edges color="#67E8F9" threshold={1} />
      </mesh>
    </group>
  )
}

function AnatomicalLines({ geometry }: { geometry: ViewerGeometry }) {
  const overlays = useAtlasStore((state) => state.overlays)
  const xray = useAtlasStore((state) => state.xray)
  const xraySelection = useAtlasStore((state) => state.xraySelection)
  const globalXray = xray && xraySelection === null

  return (
    <>
      {overlays.annuli && Object.entries(annulusMetadata).map(([name, metadata]) => {
        const line = geometry.annuli[name]
        if (!line) return null
        const points = pointsFromFlat(line)

        if (points.length < 2) return null
        const anchor = points.slice(0, line.closed ? -1 : undefined).reduce(
          (sum, point) => sum.add(point),
          new THREE.Vector3(),
        ).divideScalar(Math.max(1, points.length - (line.closed ? 1 : 0)))
        return (
          <group key={name}>
            <Line points={points} color={metadata.color} lineWidth={2.1} depthTest={!globalXray}
              transparent opacity={0.94} renderOrder={10} />
            <Html position={anchor} center zIndexRange={[28, 8]}>
              <span className="valve-label" style={{ '--valve-color': metadata.color } as React.CSSProperties}>{metadata.label}</span>
            </Html>
          </group>
        )
      })}
      {overlays.rails && Object.entries(railMetadata).map(([name, metadata]) => {
        const line = geometry.rails[name]
        return line && line.positions.length >= 6 && (
          <Line key={name} points={pointsFromFlat(line)} color={metadata.color}
            lineWidth={1.7} depthTest={!globalXray} transparent opacity={0.84} renderOrder={11} />
        )
      })}
      {overlays.landmarks && Object.entries(geometry.landmarks).map(([name, point]) => point && (
        <mesh key={name} position={point} renderOrder={12}>
          <sphereGeometry args={[2.25, 18, 18]} />
          <meshBasicMaterial color={name.toLowerCase().includes('apex') ? '#F8FAFC' : '#22D3EE'} depthTest={!globalXray} />
        </mesh>
      ))}
    </>
  )
}

function StudyPoints() {
  const points = useAtlasStore((state) => state.studyPoints)
  return (
    <>
      {points.map((point) => (
        <group key={point.id} position={point.position}>
          <mesh renderOrder={point.muted ? 12 : 13}>
            <sphereGeometry args={[point.muted ? 1.6 : 2.8, 18, 18]} />
            <meshBasicMaterial color={point.color} depthTest={false} transparent opacity={point.muted ? 0.35 : 0.95} />
          </mesh>
          <Html center zIndexRange={point.muted ? [20, 10] : [30, 21]}>
            <span className={`study-point-label${point.muted ? ' study-point-label--muted' : ''}`} style={{ '--point-color': point.color } as React.CSSProperties}>{point.label}</span>
          </Html>
        </group>
      ))}
    </>
  )
}

function SurfaceAnnotationLabel({
  annotation,
  registerElement,
  learn,
}: {
  annotation: WallSurfaceAnnotation
  registerElement: (element: HTMLDivElement | null) => void
  learn: boolean
}) {
  const compact = annotation.kind !== 'shell'

  return (
    <Html position={annotation.position} center transform={false} zIndexRange={[30, 10]}>
      <div
        ref={registerElement}
        className={`surface-annotation${compact ? ' surface-annotation--segment' : ''}${learn ? ' surface-annotation--learn' : ''}`}
        data-annotation-kind={annotation.kind}
        data-annotation-label={annotation.label}
        data-annotation-visible="false"
        data-region-id={annotation.regionId}
        aria-hidden="true"
        style={{
          '--annotation-color': annotation.color,
          ...(compact ? { '--annotation-text-color': annotationTextColor(annotation.color) } : {}),
          visibility: 'hidden',
        } as React.CSSProperties}
      >
        <i />
        <span>
          <strong>{annotation.label}</strong>
          {annotation.detail && <small>{annotation.detail}</small>}
        </span>
      </div>
    </Html>
  )
}

function SurfaceAnnotations({ geometry, learn = false }: { geometry: ViewerGeometry; learn?: boolean }) {
  const visible = useAtlasStore((state) => state.overlays.annotations)
  const layers = useAtlasStore((state) => state.layers)
  const partition = useAtlasStore((state) => state.partition)
  const isolation = useAtlasStore((state) => state.isolation)
  const hiddenRegionIds = useAtlasStore((state) => state.hiddenRegionIds)
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const cutOffset = useAtlasStore((state) => state.cutOffset)
  const smoothSurface = useAtlasStore((state) => state.smoothSurface)
  const wallAnnotations = useMemo(
    () => buildWallSurfaceAnnotations(geometry, partition, layers),
    [geometry, layers, partition],
  )
  const visibleWallAnnotations = useMemo(
    () => shownSurfaceAnnotations(wallAnnotations, layers, isolation, hiddenRegionIds, learn),
    [hiddenRegionIds, isolation, layers, learn, wallAnnotations],
  )
  const annotationElements = useRef(new Map<string, HTMLDivElement>())
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const lastCheckSeconds = useRef(-Infinity)
  const lastCameraState = useRef<number[]>([])
  const lastVisibilityState = useRef('')
  const visibilityState = `${visible}:${cuttingMode}:${cutOffset}:${smoothSurface}:${visibleWallAnnotations.map(({ key }) => key).join(',')}`

  useFrame(({ camera, clock, scene }) => {
    if (!visible || clock.elapsedTime - lastCheckSeconds.current < 0.08) return
    lastCheckSeconds.current = clock.elapsedTime
    camera.updateMatrixWorld()
    const cameraState = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements]
    const cameraChanged = cameraState.length !== lastCameraState.current.length
      || cameraState.some((value, index) => Math.abs(value - lastCameraState.current[index]) > 1e-7)
    if (!cameraChanged && visibilityState === lastVisibilityState.current) return
    lastCameraState.current = cameraState
    lastVisibilityState.current = visibilityState
    scene.updateMatrixWorld(true)
    const occluders: THREE.Mesh[] = []
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh && object.userData.annotationOccluder === true) {
        occluders.push(object)
      }
    })
    visibleWallAnnotations.forEach((annotation) => {
      const element = annotationElements.current.get(annotation.key)
      if (!element) return
      const nextVisible = isAnnotationSurfaceVisible(annotation, camera, occluders, raycaster)
      element.style.visibility = nextVisible ? 'visible' : 'hidden'
      element.dataset.annotationVisible = String(nextVisible)
      element.setAttribute('aria-hidden', String(!nextVisible))
    })
  })

  if (!visible) return null

  return (
    visibleWallAnnotations.map((annotation) => (
      <SurfaceAnnotationLabel
        key={annotation.key}
        annotation={annotation}
        learn={learn}
        registerElement={(element) => {
          if (element) annotationElements.current.set(annotation.key, element)
          else annotationElements.current.delete(annotation.key)
        }}
      />
    ))
  )
}

function BoundsCage({ geometry }: { geometry: ViewerGeometry }) {
  const visible = useAtlasStore((state) => state.overlays.cage)
  const bounds = useMemo(() => {
    const box = sourceBounds(geometry)
    return { center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) }
  }, [geometry])
  if (!visible) return null
  return (
    <mesh position={bounds.center}>
      <boxGeometry args={[bounds.size.x, bounds.size.y, bounds.size.z]} />
      <meshBasicMaterial visible={false} />
      <Edges color="#3B4452" threshold={1} />
    </mesh>
  )
}

function AxisArrow({ origin, direction, length, color, label }: {
  origin: THREE.Vector3
  direction: THREE.Vector3
  length: number
  color: string
  label: string
}) {
  const end = origin.clone().add(direction.clone().multiplyScalar(length))
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
  return (
    <group>
      <Line points={[origin, end]} color={color} lineWidth={2.2} />
      <mesh position={end} quaternion={quaternion}>
        <coneGeometry args={[length * 0.045, length * 0.13, 14]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <Html position={end} center zIndexRange={[25, 5]}>
        <span className="axis-label" style={{ '--axis-color': color } as React.CSSProperties}>{label}</span>
      </Html>
    </group>
  )
}

function CoordinateAxes({ geometry }: { geometry: ViewerGeometry }) {
  const visible = useAtlasStore((state) => state.overlays.axes)
  const axes = useMemo(() => {
    const box = sourceBounds(geometry)
    const size = box.getSize(new THREE.Vector3())
    const diagonal = size.length()
    const origin = new THREE.Vector3(box.min.x - diagonal * 0.04, box.min.y - diagonal * 0.04, box.min.z - diagonal * 0.04)
    return { origin, length: diagonal * 0.18 }
  }, [geometry])
  if (!visible) return null
  return (
    <group>
      <AxisArrow origin={axes.origin} direction={new THREE.Vector3(1, 0, 0)} length={axes.length} color="#F87171" label="x" />
      <AxisArrow origin={axes.origin} direction={new THREE.Vector3(0, 1, 0)} length={axes.length} color="#4ADE80" label="y" />
      <AxisArrow origin={axes.origin} direction={new THREE.Vector3(0, 0, 1)} length={axes.length} color="#60A5FA" label="z" />
      <Html position={axes.origin} center zIndexRange={[25, 5]}><span className="axis-origin">O</span></Html>
    </group>
  )
}

interface CameraView {
  position: THREE.Vector3
  target: THREE.Vector3
  up: THREE.Vector3
  zoom: number
}

interface CameraViewTransition {
  elapsed: number
  duration: number
  from: CameraView
  to: CameraView
  upRotation: THREE.Quaternion
}

const CUT_CAMERA_TRANSITION_SECONDS = 0.5

function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - ((-2 * value + 2) ** 3) / 2
}

function learnDefaultView(
  controls: React.ElementRef<typeof CameraControls>,
  camera: THREE.Camera,
  turntable: TurntableProfile | undefined,
  invalidate: () => void,
) {
  return turntable !== undefined && camera instanceof THREE.PerspectiveCamera
    && teachingDefaultView(controls, camera, turntable, invalidate)
}

function CameraRig({ geometry, teachingMotion }: { geometry: ViewerGeometry; teachingMotion?: TeachingMotion }) {
  const controlsRef = useRef<React.ElementRef<typeof CameraControls>>(null)
  const savedViewRef = useRef<CameraView | undefined>(undefined)
  const transitionRef = useRef<CameraViewTransition | undefined>(undefined)
  const previousCuttingRef = useRef(false)
  const projection = useAtlasStore((state) => state.projection)
  const geometryLoadNonce = useAtlasStore((state) => state.geometryLoadNonce)
  const fitNonce = useAtlasStore((state) => state.fitNonce)
  const defaultViewNonce = useAtlasStore((state) => state.defaultViewNonce)
  const faceRegionRequest = useAtlasStore((state) => state.faceRegionRequest)
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const focusedFace = useAtlasStore((state) => state.focusedFace)
  const bounds = useMemo(() => threeBounds(geometry), [geometry])
  const teaching = teachingMotion !== undefined
  const camera = useThree((state) => state.camera)
  const invalidate = useThree((state) => state.invalidate)

  const turntable = useMemo(() => teaching ? turntableProfile(wallThreePoints(geometry), bounds) : undefined, [bounds, geometry, teaching])
  const loadFitCoordinator = useMemo(() => new CameraLoadFitCoordinator({
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (handle) => window.cancelAnimationFrame(handle),
  }), [])
  const handledFitNonceRef = useRef(fitNonce)
  const handledDefaultViewRef = useRef({ nonce: defaultViewNonce, projection })
  const handledFaceRegionRef = useRef(faceRegionRequest?.nonce ?? 0)
  const animationScratch = useMemo(() => ({
    position: new THREE.Vector3(),
    target: new THREE.Vector3(),
    upQuaternion: new THREE.Quaternion(),
  }), [])
  const drawing = useAnnotationStore(leftDragIsAnnotation)
  const controlSettings = useMemo(() => viewerCameraControls(drawing, projection), [drawing, projection])

  useEffect(() => {
    if (!captureSeamEnabled) return
    const controls = controlsRef.current
    if (!controls) return
    const captureWindow = window as CaptureWindow
    const longAxis = captureLongAxis(geometry)
    const ivsFaceNormal = captureSurfaceNormal(geometry.shells.ivs, longAxis)

    const snapshot = (): CaptureSnapshot => {
      const center = bounds.getCenter(new THREE.Vector3())
      const size = bounds.getSize(new THREE.Vector3())
      const state = useAtlasStore.getState()
      return {
        fileName: state.fileName,
        bounds: {
          center: toCaptureVector(center),
          size: toCaptureVector(size),
        },
        camera: {
          position: toCaptureVector(controls.getPosition(new THREE.Vector3())),
          target: toCaptureVector(controls.getTarget(new THREE.Vector3())),
          up: toCaptureVector(camera.up.clone().normalize()),
          zoom: camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera
            ? camera.zoom
            : 1,
          projection,
        },
        longAxis: toCaptureVector(longAxis),
        ivsFaceNormal: toCaptureVector(ivsFaceNormal),
        shells: {
          lvfw: {
            vertices: geometry.shells.lvfw.positions.length / 3,
            faces: geometry.shells.lvfw.faces.length / 3,
          },
          rvfw: {
            vertices: geometry.shells.rvfw.positions.length / 3,
            faces: geometry.shells.rvfw.faces.length / 3,
          },
          ivs: {
            vertices: geometry.shells.ivs.positions.length / 3,
            faces: geometry.shells.ivs.faces.length / 3,
          },
        },
      }
    }

    const seam: CaptureSeam = {
      version: 1,
      snapshot,
      setView: async ({ direction: directionTuple, up: upTuple, fitShell = 'all' }) => {
        const direction = new THREE.Vector3(...directionTuple)
        const up = new THREE.Vector3(...upTuple)
        if (direction.lengthSq() <= 1e-12 || up.lengthSq() <= 1e-12) {
          throw new Error('Capture direction and up vectors must be finite and nonzero')
        }
        direction.normalize()
        up.normalize()
        if (Math.abs(direction.dot(up)) >= 0.98) {
          throw new Error('Capture direction and up vectors must not be parallel')
        }
        const fitBounds = fitShell === 'all' ? bounds : shellThreeBounds(geometry, fitShell)
        const center = fitBounds.getCenter(new THREE.Vector3())
        const diagonal = fitBounds.getSize(new THREE.Vector3()).length()
        if (!Number.isFinite(diagonal) || diagonal <= 0) {
          throw new Error(`Capture bounds are invalid for ${fitShell}`)
        }

        const position = center.clone().addScaledVector(direction, diagonal * 1.85)
        camera.up.copy(up)
        controls.updateCameraUp()
        await controls.setLookAt(
          position.x,
          position.y,
          position.z,
          center.x,
          center.y,
          center.z,
          false,
        )
        controls.update(0)
        invalidate()
        await new Promise<void>((resolveFrame) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolveFrame()))
        })
        return snapshot()
      },
    }
    captureWindow.__a26pCapture = seam
    return () => {
      if (captureWindow.__a26pCapture === seam) delete captureWindow.__a26pCapture
    }
  }, [bounds, camera, geometry, invalidate, projection])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    loadFitCoordinator.schedule(geometryLoadNonce, bounds, (validBounds) => {
      if (!learnDefaultView(controls, camera, turntable, invalidate)) fitCameraToBounds(controls, validBounds, invalidate)
    })
    return () => loadFitCoordinator.cancel(geometryLoadNonce)
  }, [bounds, camera, geometryLoadNonce, invalidate, loadFitCoordinator, turntable])

  useEffect(() => () => loadFitCoordinator.dispose(), [loadFitCoordinator])

  useEffect(() => {
    const previous = handledDefaultViewRef.current
    const requested = previous.nonce !== defaultViewNonce || previous.projection !== projection
    handledDefaultViewRef.current = { nonce: defaultViewNonce, projection }
    if (!requested) return
    const controls = controlsRef.current
    if (!controls) return
    if (!learnDefaultView(controls, camera, turntable, invalidate)) fitCameraToBounds(controls, bounds, invalidate)
  }, [bounds, camera, defaultViewNonce, invalidate, projection, turntable])

  useEffect(() => {
    if (!faceRegionRequest || handledFaceRegionRef.current === faceRegionRequest.nonce) return
    handledFaceRegionRef.current = faceRegionRequest.nonce
    const controls = controlsRef.current
    if (!controls) return
    const center = turntable?.center ?? bounds.getCenter(new THREE.Vector3())

    const position = faceRegionCameraPosition(faceRegionRequest, center, camera.position.distanceTo(center))
    if (!position) return
    void controls.setLookAt(position.x, position.y, position.z, center.x, center.y, center.z, true)
    invalidate()
  }, [bounds, camera, faceRegionRequest, invalidate, turntable])

  useEffect(() => {
    if (handledFitNonceRef.current === fitNonce) return
    handledFitNonceRef.current = fitNonce
    const controls = controlsRef.current
    if (!controls) return
    const diagonal = bounds.getSize(new THREE.Vector3()).length()
    if (!Number.isFinite(diagonal) || diagonal <= 0) return
    void controls.fitToBox(bounds, true, { paddingTop: 0.16, paddingBottom: 0.16, paddingLeft: 0.16, paddingRight: 0.16 })
  }, [bounds, fitNonce])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls || !focusedFace) return
    const surface = geometry.shells[focusedFace.shell]
    const offset = focusedFace.faceIndex * 3
    if (offset < 0 || offset + 2 >= surface.faces.length) return
    const target = new THREE.Vector3()
    for (let corner = 0; corner < 3; corner += 1) {
      const vertex = surface.faces[offset + corner]
      target.x += surface.positions[vertex * 3]
      target.y += surface.positions[vertex * 3 + 1]
      target.z += surface.positions[vertex * 3 + 2]
    }
    target.divideScalar(3).applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
    void controls.setTarget(target.x, target.y, target.z, true)
  }, [focusedFace, geometry])

  useFrame((_state, delta) => {
    const controls = controlsRef.current
    const transition = transitionRef.current
    if (controls && teachingMotion?.active && !transition) {
      const position = controls.getPosition(animationScratch.position)
      const target = controls.getTarget(animationScratch.target)
      orbitTeachingCamera(position, target, delta)
      void controls.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false)
    }
    if (!controls || !transition) return
    transition.elapsed = Math.min(transition.duration, transition.elapsed + delta)
    const progress = transition.elapsed / transition.duration
    const eased = easeInOutCubic(progress)
    animationScratch.position.lerpVectors(
      transition.from.position,
      transition.to.position,
      eased,
    )
    animationScratch.target.lerpVectors(
      transition.from.target,
      transition.to.target,
      eased,
    )
    animationScratch.upQuaternion.identity().slerp(transition.upRotation, eased)
    camera.up.copy(transition.from.up)
      .applyQuaternion(animationScratch.upQuaternion)
      .normalize()
    controls.updateCameraUp()
    void controls.setLookAt(
      animationScratch.position.x,
      animationScratch.position.y,
      animationScratch.position.z,
      animationScratch.target.x,
      animationScratch.target.y,
      animationScratch.target.z,
      false,
    )
    void controls.zoomTo(
      THREE.MathUtils.lerp(transition.from.zoom, transition.to.zoom, eased),
      false,
    )
    if (progress === 1) transitionRef.current = undefined
  })

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls || previousCuttingRef.current === cuttingMode) return
    previousCuttingRef.current = cuttingMode
    const currentView: CameraView = {
      position: controls.getPosition(new THREE.Vector3()),
      target: controls.getTarget(new THREE.Vector3()),
      up: camera.up.clone().normalize(),
      zoom: camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera
        ? camera.zoom
        : 1,
    }

    if (cuttingMode) {
      savedViewRef.current = currentView
      const center = bounds.getCenter(new THREE.Vector3())
      const size = bounds.getSize(new THREE.Vector3())
      const diagonal = size.length()
      if (!Number.isFinite(diagonal) || diagonal <= 0) return

      let distance = diagonal * 1.35
      if (camera instanceof THREE.PerspectiveCamera) {
        const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
        const verticalDistance = size.z / 2 / tanHalfFov
        const horizontalDistance = size.x / 2 / (tanHalfFov * camera.aspect)
        distance = (Math.max(verticalDistance, horizontalDistance) + size.y / 2) * 1.16
      }
      const position = center.clone().add(new THREE.Vector3(0, -distance, 0))
      let zoom = currentView.zoom
      if (camera instanceof THREE.OrthographicCamera) {
        zoom = Math.min(
          ((camera.right - camera.left) * 0.84) / Math.max(size.x, 1e-6),
          ((camera.top - camera.bottom) * 0.84) / Math.max(size.z, 1e-6),
        )
      }
      const to: CameraView = {
        position,
        target: center,
        up: new THREE.Vector3(0, 0, -1),
        zoom,
      }
      transitionRef.current = {
        elapsed: 0,
        duration: CUT_CAMERA_TRANSITION_SECONDS,
        from: currentView,
        to,
        upRotation: new THREE.Quaternion().setFromUnitVectors(currentView.up, to.up),
      }
    } else {
      const saved = savedViewRef.current
      if (!saved) return
      transitionRef.current = {
        elapsed: 0,
        duration: CUT_CAMERA_TRANSITION_SECONDS,
        from: currentView,
        to: saved,
        upRotation: new THREE.Quaternion().setFromUnitVectors(currentView.up, saved.up),
      }
      savedViewRef.current = undefined
    }
  }, [bounds, camera, cuttingMode])

  return (
    <>
      {projection === 'perspective' ? (
        <PerspectiveCamera makeDefault position={[150, 115, -145]} fov={37} near={0.1} far={2500} />
      ) : (
        <OrthographicCamera makeDefault position={[150, 115, -145]} zoom={4.2} near={0.1} far={2500} />
      )}
      <CameraControls ref={controlsRef} makeDefault {...controlSettings}
        onControlStart={() => loadFitCoordinator.markUserInteraction()} />
    </>
  )
}

function SceneContent({ sectionSource, syntheticParcelSpike, teachingMotion, onPresented }: {
  teachingMotion?: TeachingMotion
  onPresented?: () => void
  sectionSource?: SharedSectionSource
  syntheticParcelSpike: boolean
}) {
  const geometry = useAtlasStore((state) => state.geometry)
  const partition = useAtlasStore((state) => state.partition)
  const layers = useAtlasStore((state) => state.layers)
  const selection = useAtlasStore((state) => state.selection)
  const isolation = useAtlasStore((state) => state.isolation)
  const hiddenRegionIds = useAtlasStore((state) => state.hiddenRegionIds)
  const hoveredRegionId = useAtlasStore((state) => state.hoveredRegionId)
  const xray = useAtlasStore((state) => state.xray)
  const xraySelection = useAtlasStore((state) => state.xraySelection)
  const dictionarySlots = useMemo(
    () => partition ? assignDictionarySlots(partition.dictionary) : undefined,
    [partition],
  )
  const selectedRegionIds = selection.kind === 'region' ? selection.ids : emptyRegionIds
  const xrayRegionIds = xray && xraySelection?.kind === 'region' ? xraySelection.ids : emptyRegionIds
  const isolatedRegionIds = isolation?.kind === 'region' ? isolation.ids : null
  const realParcelPalette = useMemo(
    () => partition && dictionarySlots
      ? createPartitionPaletteTexture(partition, dictionarySlots, {
        selectedRegionIds,
        xrayRegionIds,
        hoveredRegionId,
        isolation: isolatedRegionIds,
        hiddenRegionIds,
      })
      : undefined,
    [dictionarySlots, hiddenRegionIds, hoveredRegionId, isolatedRegionIds, partition, selectedRegionIds, xrayRegionIds],
  )
  const syntheticEnabled = syntheticParcelSpike && partition === null
  const syntheticPalette = useMemo(
    () => syntheticEnabled ? createSyntheticWallRegionPaletteTexture() : undefined,
    [syntheticEnabled],
  )
  const parcelPalette = realParcelPalette ?? syntheticPalette
  useEffect(() => () => parcelPalette?.dispose(), [parcelPalette])
  useEffect(() => {
    if (syntheticEnabled) {
      console.info('[parcel-spike] enabled on PHI-free demonstration geometry')
    }
  }, [syntheticEnabled])
  return (
    <>
      <CameraRig geometry={geometry} teachingMotion={teachingMotion} />
      {onPresented && <ScenePresented geometry={geometry} onPresented={onPresented} />}
      <CutPlaneController />
      <ambientLight intensity={1.05} />
      <directionalLight position={[110, 160, -120]} intensity={2.1} />
      <directionalLight position={[-90, -30, 80]} intensity={0.7} color="#BEE8FF" />
      <group rotation-x={-Math.PI / 2}>
        {layerOrder(geometry).map((id, index) => {
          const layer = layers[id]
          const surface = layerGeometry(geometry, layer)
          return surface && (
            <LayerSurface
              key={id}
              layerId={id}
              surface={surface}
              order={index + 1}
              syntheticParcelSpike={syntheticEnabled}
              parcelPalette={parcelPalette}
              dictionarySlots={dictionarySlots}
            />
          )
        })}
        {sectionSource && <CutPlaneWidget geometry={geometry} />}
        {sectionSource && <SectionContours geometry={geometry} source={sectionSource} />}
        <AnatomicalLines geometry={geometry} />
        <StudyPoints />
        <SurfaceAnnotations geometry={geometry} learn={teachingMotion !== undefined} />
        <AnnotationLayer geometry={geometry} />
        <BoundsCage geometry={geometry} />
        <CoordinateAxes geometry={geometry} />
      </group>
    </>
  )
}

function ThumbnailCapture({ request, onCapture }: {
  request: ThumbnailRequest | null
  onCapture: (id: string, thumbnail: string) => void
}) {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  const pending = useRef<{ id: string; attemptAt: number; attemptsLeft: number } | null>(null)
  useEffect(() => {
    pending.current = request
      ? {
        id: request.id,
        attemptAt: performance.now() + THUMBNAIL_FIRST_ATTEMPT_MS,
        attemptsLeft: THUMBNAIL_MAX_ATTEMPTS,
      }
      : null
  }, [request])
  useFrame(() => {
    const job = pending.current
    if (!job) return
    const now = performance.now()
    if (now < job.attemptAt) return
    gl.render(scene, camera)
    const thumbnail = captureThumbnail(gl.domElement)
    if (thumbnail) { pending.current = null; onCapture(job.id, thumbnail); return }
    job.attemptsLeft -= 1
    if (job.attemptsLeft <= 0) { pending.current = null; return }
    job.attemptAt = now + THUMBNAIL_RETRY_MS
  })
  return null
}

function ScenePresented({geometry,onPresented}:{geometry:ViewerGeometry;onPresented:()=>void}) {
  const shown=useRef<{geometry:ViewerGeometry;onPresented:()=>void}|null>(null),frame=useRef<number|undefined>(undefined)
  useEffect(()=>()=>{if(frame.current!==undefined)cancelAnimationFrame(frame.current)},[])
  useFrame(()=>{

    if(shown.current?.geometry===geometry&&shown.current.onPresented===onPresented)return
    shown.current={geometry,onPresented}
    if(frame.current!==undefined)cancelAnimationFrame(frame.current)
    frame.current=requestAnimationFrame(()=>onPresented())
  })
  return null
}

export function AtlasScene({ sectionSource, syntheticParcelSpike = false, thumbnailRequest = null, onThumbnail, teachingMotion, onBackgroundClick, onPresented }: {
  teachingMotion?: TeachingMotion
  onPresented?: () => void

  onBackgroundClick?: () => void
  sectionSource?: SharedSectionSource
  syntheticParcelSpike?: boolean
  thumbnailRequest?: ThumbnailRequest | null
  onThumbnail?: (id: string, thumbnail: string) => void
}) {
  const clearSelection = useAtlasStore((state) => state.clearSelection)
  return (
    <>
      <Canvas dpr={[1, 1.75]} gl={{ antialias: true, alpha: false }}
        onCreated={({ gl }) => { gl.localClippingEnabled = true }}
        onPointerMissed={(event) => {
          if (useAnnotationStore.getState().stroking || performance.now() < useAnnotationStore.getState().quietClicksUntil) return
          clearSelection()
          useAnnotationStore.getState().select(null)
          if (event.type === 'click') onBackgroundClick?.()
        }}
        onContextMenu={(event) => event.preventDefault()} style={{ background: '#0B0D10' }}>
        <color attach="background" args={['#0B0D10']} />
        <SceneContent sectionSource={sectionSource} syntheticParcelSpike={syntheticParcelSpike} teachingMotion={teachingMotion} onPresented={onPresented} />
        {onThumbnail && <ThumbnailCapture request={thumbnailRequest} onCapture={onThumbnail} />}
      </Canvas>
    </>
  )
}
