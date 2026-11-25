import { create } from 'zustand'
import { disposeRenderGeometries, isRenderGeometryRetained } from './scene/renderGeometryCache'
import { subscribeWithSelector } from 'zustand/middleware'
import * as THREE from 'three'
import { cutPlaneFromNormal, translateAlongNormal, type CutPlane } from './cut/plane'
import { contextKeyOrder, contextMetadata } from './geometry/contextRegistry.generated'
import { diagnosticKeyOrder, diagnosticMetadata } from './geometry/diagnosticRegistry'
import { mockGeometry } from './geometry/mockGeometry'
import type { ReviewFacesRuntime } from './geometry/reviewFaces'
import type { PartitionRuntime } from './geometry/sidecars'
import {
  classifyRegionFace,
  firstRegionIssueFace,
  type RegionFaceClassification,
} from './parcel/partitionDisplay'
import { WALL_DISPLAY_COLORS } from './parcel/wallDisplayColors'
import type {
  ContextKey,
  DiagnosticKey,
  LayerId,
  LayerViewState,
  OverlayKey,
  ProjectionMode,
  ShellKey,
  ViewerGeometry,
} from './types'
import type { VolumeModel } from './volume'

const wallKeys: ShellKey[] = ['lvfw', 'ivs', 'rvfw']
const defaultCutNormal = new THREE.Vector3(0, 0, 1)

export { contextKeyOrder, contextMetadata }
export { diagnosticKeyOrder, diagnosticMetadata }

export { classifyRegionFace, type RegionFaceClassification }

export type Selection =
  | { kind: 'layer'; ids: Set<LayerId> }
  | { kind: 'region'; ids: Set<number> }
export type Isolation = Selection

function nonEmptySelection(selection: Selection): Selection | null {
  if (selection.ids.size === 0) return null
  return selection.kind === 'layer'
    ? { kind: 'layer', ids: new Set(selection.ids) }
    : { kind: 'region', ids: new Set(selection.ids) }
}

function shellMeanNormal(shell: { positions: number[]; faces: number[] }, base: number): number[] | null {
  const { positions, faces } = shell, n = [0, 0, 0]
  for (let face = 0; face + 2 < faces.length; face += 3) {
    const a = (faces[face] - base) * 3, b = (faces[face + 1] - base) * 3, c = (faces[face + 2] - base) * 3
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2]
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2]
    n[0] += uy * vz - uz * vy; n[1] += uz * vx - ux * vz; n[2] += ux * vy - uy * vx
  }
  const length = Math.hypot(n[0], n[1], n[2])
  return length > 1e-9 ? n.map((v) => v / length) : null
}

function shellCentroid(shell: { positions: number[] }): number[] {
  const { positions } = shell, sum = [0, 0, 0], count = positions.length / 3
  for (let i = 0; i < positions.length; i += 3) { sum[0] += positions[i]; sum[1] += positions[i + 1]; sum[2] += positions[i + 2] }
  return count ? sum.map((v) => v / count) : sum
}

function sameSelection(left: Selection | null, right: Selection | null) {
  if (left === null || right === null) return left === right
  if (left.kind !== right.kind || left.ids.size !== right.ids.size) return false
  if (left.kind === 'layer' && right.kind === 'layer') {
    return [...left.ids].every((id) => right.ids.has(id))
  }
  if (left.kind === 'region' && right.kind === 'region') {
    return [...left.ids].every((id) => right.ids.has(id))
  }
  return false
}

export type ContextMenuTarget =
  | { kind: 'layer'; id: LayerId }
  | { kind: 'region'; id: number }

export interface StudyPoint { id: string; label: string; color: string; position: [number, number, number]; muted?: boolean }
export interface FocusedFace {
  shell: ShellKey
  faceIndex: number
  nonce: number
}

export function layerIsEffectivelyVisible(layerId: LayerId, isolation: Isolation | null) {
  return isolation === null || isolation.kind === 'region' || isolation.ids.has(layerId)
}

const wallMetadata: Record<ShellKey, Pick<LayerViewState, 'name' | 'shortName' | 'detail' | 'color'>> = {
  lvfw: {
    name: 'LV free wall',
    shortName: 'LVFW',
    detail: '12 regions · awaiting compile',
    color: WALL_DISPLAY_COLORS.lvfw,
  },
  ivs: {
    name: 'Interventricular septum',
    shortName: 'IVS',
    detail: '5 regions · awaiting compile',
    color: WALL_DISPLAY_COLORS.ivs,
  },
  rvfw: {
    name: 'RV free wall',
    shortName: 'RVFW',
    detail: '9 regions · awaiting compile',
    color: WALL_DISPLAY_COLORS.rvfw,
  },
}

export function orderedContextKeys(geometry: ViewerGeometry): ContextKey[] {
  if (!geometry.context) return []
  return contextKeyOrder.filter((key) => geometry.context?.[key] !== undefined)
}

export function orderedDiagnosticKeys(geometry: ViewerGeometry): DiagnosticKey[] {
  if (!geometry.diagnostics) return []
  return diagnosticKeyOrder.filter((key) => geometry.diagnostics?.[key] !== undefined)
}

export function buildLayers(geometry: ViewerGeometry): Record<LayerId, LayerViewState> {
  const layers = {} as Record<LayerId, LayerViewState>
  wallKeys.forEach((geometryKey) => {
    const id = `shell:${geometryKey}` as LayerId
    layers[id] = {
      group: 'wall',
      geometryKey,
      ...wallMetadata[geometryKey],
      visible: true,
      opacity: 1,
    }
  })
  orderedContextKeys(geometry).forEach((geometryKey) => {
    const surface = geometry.context?.[geometryKey]
    if (!surface) return
    const metadata = contextMetadata[geometryKey]
    const id = `context:${geometryKey}` as LayerId
    layers[id] = {
      group: 'context',
      geometryKey,
      name: metadata.displayName,
      shortName: metadata.shortName,
      detail: metadata.kind,
      color: metadata.color,

      visible: true,
      opacity: 0.1,
      provenanceKind: metadata.kind,
    }
  })
  orderedDiagnosticKeys(geometry).forEach((geometryKey) => {
    const surface = geometry.diagnostics?.[geometryKey]
    if (!surface) return
    const metadata = diagnosticMetadata[geometryKey]
    const id = `diagnostic:${geometryKey}` as LayerId
    layers[id] = {
      group: 'diagnostic',
      geometryKey,
      name: metadata.displayName,
      shortName: metadata.shortName,
      detail: metadata.detail,
      color: metadata.color,
      visible: true,
      opacity: metadata.defaultOpacity,
      provenanceKind: metadata.kind,
    }
  })
  return layers
}

function cuttingStateForGeometry(geometry: ViewerGeometry) {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  wallKeys.forEach((key) => {
    const positions = geometry.shells[key].positions
    for (let index = 0; index < positions.length; index += 3) {
      const x = positions[index]
      const y = positions[index + 1]
      const z = positions[index + 2]
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      minZ = Math.min(minZ, z)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
      maxZ = Math.max(maxZ, z)
    }
  })
  const center = new THREE.Vector3(
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
  )
  const extent = (maxZ - minZ) / 2
  const cutPlaneAtCenter = cutPlaneFromNormal(defaultCutNormal, center)
  return {
    cuttingMode: false,
    cutOffset: 0,
    cutOffsetMin: -extent,
    cutOffsetMax: extent,
    cutPlaneAtCenter,
    cutPlane: translateAlongNormal(cutPlaneAtCenter, 0),
  }
}

export interface AtlasState {
  geometry: ViewerGeometry
  partition: PartitionRuntime | null
  reviewFaces: ReviewFacesRuntime | null
  reviewFaceVisibility: Record<string, boolean>
  packageWarnings: string[]
  volume: VolumeModel | null
  volumeOverlayVisible: boolean
  volumeWindowLevel: { level: number; width: number }
  fileName: string
  dockOpen: boolean
  editMode: boolean
  projection: ProjectionMode
  xray: boolean
  xraySelection: Selection | null
  smoothSurface: boolean
  cuttingMode: boolean
  contextSectionsVisible: boolean
  cutOffset: number
  cutOffsetMin: number
  cutOffsetMax: number
  cutPlaneAtCenter: CutPlane
  cutPlane: CutPlane
  geometryLoadNonce: number
  fitNonce: number
  defaultViewNonce: number

  faceRegionRequest: { nonce: number; point?: [number, number, number]; direction?: [number, number, number] } | null

  studyPoints: StudyPoint[]
  selection: Selection
  isolation: Isolation | null
  hiddenRegionIds: Set<number>
  hoveredRegionId: number | null
  auditOverlayVisible: boolean
  focusedFace: FocusedFace | null
  contextMenu: { x: number; y: number; target: ContextMenuTarget } | null
  layers: Record<LayerId, LayerViewState>
  overlays: Record<OverlayKey, boolean>
  setGeometry: (
    geometry: ViewerGeometry,
    fileName: string,
    volume?: VolumeModel | null,
    partition?: PartitionRuntime | null,
    warnings?: string[],
    reviewFaces?: ReviewFacesRuntime | null,
  ) => void
  resetGeometry: () => void
  setDockOpen: (open: boolean) => void
  toggleEditMode: () => void
  toggleProjection: () => void
  toggleXray: () => void

  setXray: (xray: boolean, selection: Selection | null) => void
  toggleSmoothSurface: () => void
  toggleCuttingMode: () => void
  toggleContextSections: () => void
  toggleVolumeOverlay: () => void
  setVolumeWindowLevel: (window: { level?: number; width?: number }) => void
  setCutOffset: (offset: number) => void
  requestFit: () => void
  requestDefaultView: () => void
  requestFaceRegion: (id: number) => void

  requestFacePoint: (point: [number, number, number]) => void
  setStudyPoints: (points: StudyPoint[]) => void
  selectLayer: (id: LayerId | null, mode?: 'replace' | 'toggle' | 'add') => void
  selectRegion: (id: number | null, mode?: 'replace' | 'toggle' | 'add') => void
  clearSelection: () => void
  openContextMenu: (menu: { x: number; y: number; target: ContextMenuTarget }) => void
  closeContextMenu: () => void
  toggleLayer: (id: LayerId) => void
  setLayerOpacity: (id: LayerId, opacity: number) => void
  isolateLayer: (id: LayerId) => void
  isolateSelection: () => void
  hideSelection: () => void
  isolateRegions: (ids: ReadonlySet<number>) => void
  hideRegions: (ids: ReadonlySet<number>) => void
  showRegions: (ids: ReadonlySet<number>) => void
  toggleRegionVisibility: (id: number) => void
  setHoveredRegion: (id: number | null) => void
  toggleAuditOverlay: () => void
  jumpToRegionIssue: (kind: 'orphan' | 'unknown') => void
  focusFace: (shell: ShellKey, faceIndex: number) => void
  clearIsolation: () => void
  toggleOverlay: (key: OverlayKey) => void
  toggleReviewFaceLayer: (id: string) => void
}

export function wallSmoothingEnabled(state: Pick<AtlasState, 'smoothSurface' | 'cuttingMode'>) {
  return state.smoothSurface && !state.cuttingMode
}

const initialCuttingState = cuttingStateForGeometry(mockGeometry)

function initialReviewFaceVisibility(reviewFaces: ReviewFacesRuntime | null) {
  return Object.fromEntries(reviewFaces?.layers.map((layer) => [layer.id, true]) ?? [])
}

export const useAtlasStore = create<AtlasState>()(
  subscribeWithSelector((set) => ({
    geometry: mockGeometry,
    partition: null,
    reviewFaces: null,
    reviewFaceVisibility: {},
    packageWarnings: [],
    volume: null,
    volumeOverlayVisible: false,
    volumeWindowLevel: { level: 0, width: 1 },
    fileName: 'Atlas26 demonstration geometry',
    dockOpen: true,
    editMode: false,
    projection: 'perspective',
    xray: false,
    xraySelection: null,
    smoothSurface: true,
    contextSectionsVisible: true,
    ...initialCuttingState,
    geometryLoadNonce: 0,
    fitNonce: 0,
    defaultViewNonce: 0,
    faceRegionRequest: null,
    studyPoints: [],
    selection: { kind: 'layer', ids: new Set<LayerId>() },
    isolation: null,
    hiddenRegionIds: new Set<number>(),
    hoveredRegionId: null,
    auditOverlayVisible: false,
    focusedFace: null,
    contextMenu: null,
    layers: buildLayers(mockGeometry),
    overlays: {
      annuli: true,
      rails: true,
      landmarks: true,
      annotations: false,
      cage: true,
      axes: true,
      atlas: false,
    },
    setGeometry: (
      geometry,
      fileName,
      volume = null,
      partition = null,
      warnings = [],
      reviewFaces = null,
    ) => set((state) => {
      if (state.partition !== partition) state.partition?.dispose()

      if (state.geometry !== geometry && !isRenderGeometryRetained(state.geometry)) disposeRenderGeometries(state.geometry)
      return {
        geometry,
        partition,
        reviewFaces,
        reviewFaceVisibility: initialReviewFaceVisibility(reviewFaces),
        packageWarnings: [...warnings],
        volume,
        volumeOverlayVisible: volume !== null,
        volumeWindowLevel: volume
          ? { level: volume.suggestedWindow.level, width: volume.suggestedWindow.width }
          : { level: 0, width: 1 },
        fileName,
        geometryLoadNonce: state.geometryLoadNonce + 1,
        dockOpen: true,
        xray: false,
        xraySelection: null,
        smoothSurface: true,
        contextSectionsVisible: true,
        ...cuttingStateForGeometry(geometry),
        selection: { kind: 'layer', ids: new Set<LayerId>() },
        isolation: null,
        hiddenRegionIds: new Set<number>(),
        hoveredRegionId: null,
        auditOverlayVisible: false,
        focusedFace: null,
        contextMenu: null,
        layers: buildLayers(geometry),
      }
    }),
    resetGeometry: () => set((state) => {
      state.partition?.dispose()
      if (!isRenderGeometryRetained(state.geometry)) disposeRenderGeometries(state.geometry)
      return {
        geometry: mockGeometry,
        partition: null,
        reviewFaces: null,
        reviewFaceVisibility: {},
        packageWarnings: [],
        volume: null,
        volumeOverlayVisible: false,
        volumeWindowLevel: { level: 0, width: 1 },
        fileName: 'Atlas26 demonstration geometry',
        xray: false,
        xraySelection: null,
        ...cuttingStateForGeometry(mockGeometry),
        contextSectionsVisible: true,
        selection: { kind: 'layer', ids: new Set<LayerId>() },
        isolation: null,
        hiddenRegionIds: new Set<number>(),
        hoveredRegionId: null,
        auditOverlayVisible: false,
        focusedFace: null,
        contextMenu: null,
        layers: buildLayers(mockGeometry),
      }
    }),
    setDockOpen: (dockOpen) => set({ dockOpen }),
    toggleEditMode: () => set((state) => ({ editMode: !state.editMode, dockOpen: true })),
    toggleProjection: () => set((state) => ({ projection: state.projection === 'perspective' ? 'orthographic' : 'perspective' })),
    setXray: (xray, selection) => set({ xray, xraySelection: xray ? selection : null }),
    toggleXray: () => set((state) => {
      const selected = nonEmptySelection(state.selection)
      if (selected) {
        if (state.xray && sameSelection(state.xraySelection, selected)) {
          return { xray: false, xraySelection: null }
        }
        return { xray: true, xraySelection: selected }
      }
      if (state.xray && state.xraySelection === null) {
        return { xray: false, xraySelection: null }
      }
      return { xray: true, xraySelection: null }
    }),
    toggleSmoothSurface: () => set((state) => (
      state.cuttingMode ? {} : { smoothSurface: !state.smoothSurface }
    )),
    toggleCuttingMode: () => set((state) => ({ cuttingMode: !state.cuttingMode })),
    toggleContextSections: () => set((state) => ({
      contextSectionsVisible: !state.contextSectionsVisible,
    })),
    toggleVolumeOverlay: () => set((state) => (
      state.volume ? { volumeOverlayVisible: !state.volumeOverlayVisible } : {}
    )),
    setVolumeWindowLevel: (window) => set((state) => {
      if (!state.volume) return {}
      const level = window.level ?? state.volumeWindowLevel.level
      const width = window.width ?? state.volumeWindowLevel.width
      if (!Number.isFinite(level) || !Number.isFinite(width) || width <= 0) {
        throw new Error('Volume window level must be finite and width must be positive')
      }
      return { volumeWindowLevel: { level, width } }
    }),
    setCutOffset: (offset) => set((state) => {
      if (!Number.isFinite(offset)) throw new Error('Cut offset must be finite')
      const cutOffset = THREE.MathUtils.clamp(offset, state.cutOffsetMin, state.cutOffsetMax)
      if (cutOffset === state.cutOffset) return {}
      return {
        cutOffset,
        cutPlane: translateAlongNormal(state.cutPlaneAtCenter, cutOffset),
      }
    }),
    requestFit: () => set((state) => ({ fitNonce: state.fitNonce + 1 })),
    requestDefaultView: () => set((state) => ({ defaultViewNonce: state.defaultViewNonce + 1 })),
    requestFacePoint: (point) => set((state) => ({ faceRegionRequest: { nonce: (state.faceRegionRequest?.nonce ?? 0) + 1, point } })),
    setStudyPoints: (studyPoints) => set({ studyPoints }),
    requestFaceRegion: (id) => set((state) => {
      const partition = state.partition
      if (!partition || partition.disposed) return {}
      const sum = [0, 0, 0]
      let count = 0
      for (const shell of partition.compiledScope) {
        const ids = partition.faceRegionId[shell], mesh = state.geometry.shells[shell]
        if (!ids || !mesh) continue
        const { positions, faces } = mesh, base = state.geometry.faceIndexBase ?? 0
        for (let face = 0; face < ids.length; face += 1) {
          if (ids[face] !== id) continue
          for (let corner = 0; corner < 3; corner += 1) {
            const vertex = (faces[face * 3 + corner] - base) * 3
            sum[0] += positions[vertex]; sum[1] += positions[vertex + 1]; sum[2] += positions[vertex + 2]
          }
          count += 3
        }
      }
      if (count === 0) return {}
      const nonce = (state.faceRegionRequest?.nonce ?? 0) + 1

      const ivsIds = partition.faceRegionId.ivs
      if (ivsIds && Array.from(ivsIds).some((regionId) => regionId === id) && state.geometry.shells.ivs && state.geometry.shells.rvfw) {
        const normal = shellMeanNormal(state.geometry.shells.ivs, state.geometry.faceIndexBase ?? 0)
        const toRv = shellCentroid(state.geometry.shells.rvfw).map((v, axis) => v - shellCentroid(state.geometry.shells.ivs)[axis])
        if (normal && normal[0] * toRv[0] + normal[1] * toRv[1] + normal[2] * toRv[2] < 0) normal.forEach((v, axis) => { normal[axis] = -v })
        if (normal) return { faceRegionRequest: { nonce, direction: normal as [number, number, number] } }
      }
      return { faceRegionRequest: { nonce, point: [sum[0] / count, sum[1] / count, sum[2] / count] } }
    }),
    selectLayer: (id, mode = 'replace') => set((state) => {
      if (id === null) return { selection: { kind: 'layer' as const, ids: new Set<LayerId>() } }
      if (!state.layers[id]) return {}
      if (mode === 'replace') return { selection: { kind: 'layer' as const, ids: new Set<LayerId>([id]) } }
      const next = state.selection.kind === 'layer' ? new Set(state.selection.ids) : new Set<LayerId>()
      if (mode === 'add') next.add(id)
      else if (next.has(id)) next.delete(id)
      else next.add(id)
      return { selection: { kind: 'layer' as const, ids: next } }
    }),
    selectRegion: (id, mode = 'replace') => set((state) => {
      if (id === null) return { selection: { kind: 'region' as const, ids: new Set<number>() } }
      if (!state.partition?.dictionaryById.has(id)) return {}
      if (mode === 'replace') return { selection: { kind: 'region' as const, ids: new Set([id]) } }
      const next = state.selection.kind === 'region' ? new Set(state.selection.ids) : new Set<number>()
      if (mode === 'add') next.add(id)
      else if (next.has(id)) next.delete(id)
      else next.add(id)
      return { selection: { kind: 'region' as const, ids: next } }
    }),
    clearSelection: () => set({ selection: { kind: 'layer', ids: new Set<LayerId>() }, contextMenu: null }),
    openContextMenu: (contextMenu) => set({ contextMenu }),
    closeContextMenu: () => set({ contextMenu: null }),
    toggleLayer: (id) => set((state) => {
      const layer = state.layers[id]
      if (!layer) return {}
      return { layers: { ...state.layers, [id]: { ...layer, visible: !layer.visible } } }
    }),
    setLayerOpacity: (id, opacity) => set((state) => {
      const layer = state.layers[id]
      if (!layer) return {}
      return { layers: { ...state.layers, [id]: { ...layer, opacity } } }
    }),
    isolateLayer: (id) => set((state) => {
      const layer = state.layers[id]
      if (!layer) return {}
      const isOnlyIsolated = state.isolation?.kind === 'layer'
        && state.isolation.ids.size === 1 && state.isolation.ids.has(id)
      if (isOnlyIsolated) return { isolation: null }
      return {
        isolation: { kind: 'layer' as const, ids: new Set<LayerId>([id]) },
        layers: { ...state.layers, [id]: { ...layer, visible: true } },
      }
    }),
    isolateSelection: () => set((state) => {
      if (state.selection.ids.size === 0) return {}
      if (state.selection.kind === 'region') {
        const selection = new Set([...state.selection.ids].filter((id) => state.partition?.dictionaryById.has(id)))
        if (selection.size === 0) return {}
        const same = state.isolation?.kind === 'region'
          && state.isolation.ids.size === selection.size
          && [...selection].every((id) => state.isolation?.kind === 'region' && state.isolation.ids.has(id))
        return { isolation: same ? null : { kind: 'region' as const, ids: selection }, contextMenu: null }
      }
      const selection = new Set([...state.selection.ids].filter((id) => state.layers[id]))
      if (selection.size === 0) return {}
      const same = state.isolation?.kind === 'layer' && state.isolation.ids.size === selection.size
        && [...selection].every((id) => state.isolation?.kind === 'layer' && state.isolation.ids.has(id))
      if (same) return { isolation: null, contextMenu: null }
      const layers = { ...state.layers }
      selection.forEach((id) => {
        layers[id] = { ...layers[id], visible: true }
      })
      return { isolation: { kind: 'layer' as const, ids: selection }, layers, contextMenu: null }
    }),
    hideSelection: () => set((state) => {
      if (state.selection.kind === 'region') {
        const hiddenRegionIds = new Set(state.hiddenRegionIds)
        state.selection.ids.forEach((id) => hiddenRegionIds.add(id))
        return {
          hiddenRegionIds,
          selection: { kind: 'region' as const, ids: new Set<number>() },
          contextMenu: null,
        }
      }
      const selection = new Set([...state.selection.ids].filter((id) => state.layers[id]))
      if (selection.size === 0) return {}
      const layers = { ...state.layers }
      selection.forEach((id) => {
        layers[id] = { ...layers[id], visible: false }
      })
      let isolation = state.isolation
      if (isolation?.kind === 'layer') {
        const remaining = new Set([...isolation.ids].filter((id) => !selection.has(id)))
        isolation = remaining.size > 0 ? { kind: 'layer', ids: remaining } : null
      }
      return {
        layers,
        isolation,
        selection: { kind: 'layer' as const, ids: new Set<LayerId>() },
        contextMenu: null,
      }
    }),
    isolateRegions: (ids) => set((state) => {
      if (!state.partition) return {}
      const next = new Set([...ids].filter((id) => state.partition?.dictionaryById.has(id)))
      if (next.size === 0) return {}
      const same = state.isolation?.kind === 'region' && state.isolation.ids.size === next.size
        && [...next].every((id) => state.isolation?.kind === 'region' && state.isolation.ids.has(id))
      return { isolation: same ? null : { kind: 'region' as const, ids: next } }
    }),
    hideRegions: (ids) => set((state) => {
      const hiddenRegionIds = new Set(state.hiddenRegionIds)
      ids.forEach((id) => {
        if (state.partition?.dictionaryById.has(id)) hiddenRegionIds.add(id)
      })
      return { hiddenRegionIds }
    }),
    showRegions: (ids) => set((state) => {
      const hiddenRegionIds = new Set(state.hiddenRegionIds)
      ids.forEach((id) => hiddenRegionIds.delete(id))
      return { hiddenRegionIds }
    }),
    toggleRegionVisibility: (id) => set((state) => {
      if (!state.partition?.dictionaryById.has(id)) return {}
      const hiddenRegionIds = new Set(state.hiddenRegionIds)
      if (hiddenRegionIds.has(id)) hiddenRegionIds.delete(id)
      else hiddenRegionIds.add(id)
      return { hiddenRegionIds }
    }),
    setHoveredRegion: (hoveredRegionId) => set({ hoveredRegionId }),
    toggleAuditOverlay: () => set((state) => (
      state.partition?.audit ? { auditOverlayVisible: !state.auditOverlayVisible } : {}
    )),
    jumpToRegionIssue: (kind) => set((state) => {
      if (!state.partition) return {}
      const issue = firstRegionIssueFace(state.partition, kind)
      if (!issue) return {}
      return {
        focusedFace: {
          shell: issue.shell,
          faceIndex: issue.faceIndex,
          nonce: (state.focusedFace?.nonce ?? 0) + 1,
        },
      }
    }),
    focusFace: (shell, faceIndex) => set((state) => ({
      focusedFace: { shell, faceIndex, nonce: (state.focusedFace?.nonce ?? 0) + 1 },
    })),
    clearIsolation: () => set({ isolation: null }),
    toggleOverlay: (key) => set((state) => ({ overlays: { ...state.overlays, [key]: !state.overlays[key] } })),
    toggleReviewFaceLayer: (id) => set((state) => {
      if (!state.reviewFaces?.layers.some((layer) => layer.id === id)) return {}
      return {
        reviewFaceVisibility: {
          ...state.reviewFaceVisibility,
          [id]: !state.reviewFaceVisibility[id],
        },
      }
    }),
  })),
)
