import type { ContextKey } from './geometry/contextRegistry.generated'
import type { DiagnosticKey, DiagnosticKind } from './geometry/diagnosticRegistry'

export type { ContextKey } from './geometry/contextRegistry.generated'
export type { DiagnosticKey, DiagnosticKind } from './geometry/diagnosticRegistry'

export type ShellKey = 'lvfw' | 'ivs' | 'rvfw'
export type LayerId = `shell:${ShellKey}` | `context:${ContextKey}` | `diagnostic:${DiagnosticKey}`
export type LayerGroup = 'wall' | 'context' | 'diagnostic'
export type RegionLevel = 'base' | 'mid' | 'apical'
export type RegionWallGroup = 'lv' | 'septum' | 'rv'
export type RegionRole = 'trueApex' | 'outflowEntry'

export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }

export interface ShellGeometry {
  positions: number[]
  faces: number[]
  vertexCount?: number
  faceCount?: number
  positionBufferSha256?: string
  faceIndexBufferSha256?: string
  viewerBindingSha256?: string
}

export interface ContextSurface extends ShellGeometry {
  provenanceKind: 'cavity' | 'lumen'
  measuredWall: false
  label: string
}

export interface DiagnosticSurface extends ShellGeometry {
  provenanceKind: DiagnosticKind
  measuredWall: true
  label: string
}

export interface LineGeometry {
  positions: number[]
  closed?: boolean
}

export interface RegionDictionaryEntry {
  id: number
  name: string
  level: RegionLevel
  wallGroup: RegionWallGroup
  shell: ShellKey
  color: string
  excluded: boolean
  role?: RegionRole
}

export interface FieldSliceDescriptor {
  shell: ShellKey
  vertexCount: number
  valueOffset: number
  valueCount: number
  byteOffset: number
  byteLength: number
  parameterizationId: string | null
  channelSemantics: [string, string]
  viewerBindingSha256: string
}

export interface FieldAvailableDescriptor {
  available: true
  version: 1
  entry: 'viewer/field.f32'
  elementType: 'float32'
  endianness: 'LE'
  layout: 'shell-major.vertex-major.interleaved'
  componentOrder: ['longitudinal', 'transverse']
  sentinel: -1
  byteLength: number
  sha256: string
  shellOrder: ShellKey[]
  fieldScope?: ShellKey[]
  slices: FieldSliceDescriptor[]
}

export interface FieldUnavailableDescriptor {
  available: false
  u?: number[] | null
  v?: number[] | null
}

export type FieldDescriptor = FieldAvailableDescriptor | FieldUnavailableDescriptor

export interface ParcellationSemanticEntry {
  id: number
  level: RegionLevel
  name: string
  wallGroup: RegionWallGroup
  role?: RegionRole
}

export interface ParcellationBoundaryNotice {
  code: 'RV_BRA_NECK_PROVISIONAL'
    | 'RV_LEVELS_IMPOSED'
    | 'SEPTUM_EXTENDED_TO_BASE_BFINAL'
    | 'RV_LEVELS_INFLOW_AXIS_THIRDS_PROVISIONAL'
  message: string
}

export interface ParcellationBoundaryProvenance {
  status: 'provisional'
  sourceLabelsSha256: string
  notices: ParcellationBoundaryNotice[]
}

export interface LvParameterizationSpec {
  id: 'lv_harmonic_longitudinal_transverse.v1'
  longitudinalCuts: number[]
  transverseCutsByLevel: Record<RegionLevel, number[]>
  transverseOrientation: string[]
}

export interface IvsParameterizationSpec {
  id: 'ivs_harmonic_longitudinal_planar.v1'
  baseThresholdNormalized: number
  baseThresholdRawMm: number
  longitudinalCuts: number[]
  midThresholdNormalized: number
  midThresholdRawMm: number
  planarDirection: string
  rawMaxMm: number
  rawMinMm: number
  thresholdOrigin: string
}

export interface ParcellationSpec {
  compiledScope: ShellKey[]
  dictionaryVersion: string
  faceRule: string
  readOnly: boolean
  shellBindings: Record<ShellKey, string>
  sourceGeometryHash: string
  specVersion: string
  compilerSourceSha256?: string
  compilerVersion?: string
  connectivityRepair?: { cap: number; method: string }
  exclusionPolicy?: { intentionallyExcludedFaceCount: number; reservedId: number }
  faceAggregation?: string
  numericPrecision?: string
  parameterizations?: {
    lvfw: LvParameterizationSpec
    ivs: IvsParameterizationSpec
    rvfw: null
  }
  semanticDictionary?: ParcellationSemanticEntry[]
  semanticReassignment?: {
    schema: 'a26.semantic_reassignment.v1'

    fromPartitionId: string
    allowed: Array<{
      shell: 'lvfw'
      regionIds: number[]
      faceCount: number
    }>
    note: string
  }
  boundaryProvenance?: ParcellationBoundaryProvenance
}

export interface RegionSliceDescriptor {
  shell: ShellKey
  faceOffset: number
  faceCount: number
  byteOffset: number
  byteLength: number
  faceIndexBufferSha256: string
  viewerBindingSha256: string
}

export interface AuditSliceDescriptor {
  shell: ShellKey
  faceOffset: number
  faceCount: number
  byteOffset: number
  byteLength: number
}

export interface RegionAuditDescriptor {
  entry: 'viewer/region_audit.u8'
  elementType: 'uint8'
  endianness: 'LE'
  layout: 'shell-major.face-major'
  byteLength: number
  sha256: string
  bits: Record<string, number>
  slices: AuditSliceDescriptor[]
}

export interface RegionsAvailableDescriptor {
  available: true
  version: 1
  readOnly: true
  entry: 'viewer/regions.u16'
  elementType: 'uint16'
  endianness: 'LE'
  layout: 'shell-major.face-major'
  byteLength: number
  sha256: string
  shellOrder: ShellKey[]
  compiledScope: ShellKey[]
  dictionaryVersion: string
  dictionary: RegionDictionaryEntry[]
  spec: ParcellationSpec
  compilerVersion: string
  compiledFrom: string
  partitionId: string
  slices: RegionSliceDescriptor[]
  audit?: RegionAuditDescriptor
}

export interface RegionsUnavailableDescriptor {
  available: false
  spec?: JsonValue
  faceRegionId?: number[] | null
  compiledFrom?: string | null
}

export type RegionsDescriptor = RegionsAvailableDescriptor | RegionsUnavailableDescriptor

export interface ViewerGeometry {
  schemaVersion: number
  minReaderVersion?: number
  coordinateSystem: 'RAS_mm'
  faceIndexBase: 0
  bufferEncoding?: 'json'
  sourceGeometryHash?: string
  contextGeometryHash?: string
  policy?: {
    displayOnly?: boolean
    quantitativeUse?: boolean
    externalRelease?: boolean
  }
  shells: Record<ShellKey, ShellGeometry>
  context?: Partial<Record<ContextKey, ContextSurface>>
  diagnostics?: Partial<Record<DiagnosticKey, DiagnosticSurface>>
  annuli: Record<string, LineGeometry>
  rails: Record<string, LineGeometry>
  landmarks: Record<string, [number, number, number] | null>
  field?: FieldDescriptor
  regions?: RegionsDescriptor
}

export interface LayerViewState {
  group: LayerGroup
  geometryKey: string
  name: string
  shortName: string
  detail: string
  color: string
  visible: boolean
  opacity: number
  provenanceKind?: ContextSurface['provenanceKind'] | DiagnosticSurface['provenanceKind']
}

export type OverlayKey = 'annuli' | 'rails' | 'landmarks' | 'annotations' | 'cage' | 'axes' | 'atlas'
export type ProjectionMode = 'perspective' | 'orthographic'
