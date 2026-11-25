import { contextMetadata } from './contextRegistry.generated'
import { diagnosticMetadata } from './diagnosticRegistry'
import type {
  AuditSliceDescriptor,
  ContextKey,
  DiagnosticKey,
  FieldAvailableDescriptor,
  JsonValue,
  RegionAuditDescriptor,
  RegionsAvailableDescriptor,
  ShellKey,
  ViewerGeometry,
} from '../types'

export const READER_VERSION = 2

const MAX_ABS_COORD = 1e6
const MAX_VERTICES_PER_SHELL = 4_000_000
const MAX_FACES_PER_SHELL = 8_000_000
const MAX_VERTICES_PER_CONTEXT = 4_000_000
const MAX_FACES_PER_CONTEXT = 8_000_000
export const MAX_FIELD_BYTES = 128 * 1024 * 1024
export const MAX_REGIONS_BYTES = 64 * 1024 * 1024
export const MAX_AUDIT_BYTES = 32 * 1024 * 1024
export const SHELL_KEYS = ['lvfw', 'ivs', 'rvfw'] as const satisfies readonly ShellKey[]

export const annulusKeys = ['MV', 'AV', 'TV', 'PV'] as const
const railKeys = ['line1', 'line2'] as const
const digestPattern = /^sha256:[0-9a-f]{64}$/
const colorPattern = /^#[0-9A-F]{6}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertPositiveSafeInteger(value: unknown, label: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) <= 0) {
    throw new Error(`${label} must be a positive safe integer.`)
  }
}

function assertNonNegativeSafeInteger(value: unknown, label: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new Error(`${label} must be a non-negative safe integer.`)
  }
}

function assertDigest(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !digestPattern.test(value)) {
    throw new Error(`${label} must be a lowercase sha256: digest.`)
  }
}

function assertNonEmptyString(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string.`)
  }
}

function assertExactObjectKeys(value: Record<string, unknown>, expected: readonly string[], label: string) {
  const actual = Object.keys(value).sort()
  const canonical = [...expected].sort()
  if (JSON.stringify(actual) !== JSON.stringify(canonical)) {
    throw new Error(`${label} does not contain the exact v1 member set.`)
  }
}

function assertFiniteNumber(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} must be finite.`)
}

function assertUnitCuts(value: unknown, label: string): asserts value is number[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must be a non-empty cut array.`)
  let previous = -Infinity
  value.forEach((cut, index) => {
    assertFiniteNumber(cut, `${label}[${index}]`)
    if (cut < 0 || cut > 1 || cut <= previous) throw new Error(`${label} must be strictly increasing within [0,1].`)
    previous = cut
  })
}

function assertFiniteTriples(value: unknown, label: string, allowEmpty = false): asserts value is number[] {
  if (!Array.isArray(value) || value.length % 3 !== 0 || (!allowEmpty && value.length === 0)) {
    throw new Error(`${label} must be a ${allowEmpty ? '' : 'non-empty '}flat xyz array.`)
  }
  if (!value.every((item) => (
    typeof item === 'number'
    && Number.isFinite(item)
    && Number.isFinite(Math.fround(item))
    && Math.abs(item) <= MAX_ABS_COORD
  ))) {
    throw new Error(`${label} contains a non-finite or out-of-range coordinate.`)
  }
}

function assertLineCollection(value: unknown, label: string, trustedKeys: readonly string[]) {
  if (!isRecord(value)) throw new Error(`${label} must be an object.`)
  trustedKeys.forEach((name) => {
    const line = value[name]
    if (line === undefined) return
    if (!isRecord(line)) throw new Error(`${label}.${name} must be an object.`)
    assertFiniteTriples(line.positions, `${label}.${name}.positions`, true)
  })
}

function assertJsonValue(value: unknown, label: string, seen = new Set<object>()): asserts value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${label} contains a non-finite JSON number.`)
    return
  }
  if (typeof value !== 'object') throw new Error(`${label} is not an RFC 8785 JSON value.`)
  if (seen.has(value)) throw new Error(`${label} contains a JSON cycle.`)
  seen.add(value)
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonValue(item, `${label}[${index}]`, seen))
  } else {
    Object.entries(value as Record<string, unknown>).forEach(([key, item]) => {
      assertUnicodeScalarString(key, `${label} object key`)
      assertJsonValue(item, `${label}.${key}`, seen)
    })
  }
  seen.delete(value)
}

function assertUnicodeScalarString(value: string, label: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) throw new Error(`${label} contains an unpaired surrogate.`)
      const next = value.charCodeAt(index + 1)
      if (next < 0xdc00 || next > 0xdfff) throw new Error(`${label} contains an unpaired surrogate.`)
      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new Error(`${label} contains an unpaired surrogate.`)
    }
  }
}

function assertCanonicalShellOrder(value: unknown, label: string): asserts value is ShellKey[] {
  if (!Array.isArray(value) || value.length !== SHELL_KEYS.length
    || !SHELL_KEYS.every((shell, index) => value[index] === shell)) {
    throw new Error(`${label} must use canonical shell order lvfw, ivs, rvfw.`)
  }
}

function assertCompiledScope(value: unknown, label: string): asserts value is ShellKey[] {
  if (!Array.isArray(value) || value.some((shell) => !SHELL_KEYS.includes(shell as ShellKey))) {
    throw new Error(`${label} must contain only canonical shell keys.`)
  }
  if (new Set(value).size !== value.length) throw new Error(`${label} contains duplicate shells.`)
  const positions = value.map((shell) => SHELL_KEYS.indexOf(shell as ShellKey))
  if (positions.some((position, index) => index > 0 && position <= positions[index - 1])) {
    throw new Error(`${label} must follow canonical shell order.`)
  }
}

export function assertContext(candidate: Partial<ViewerGeometry>) {
  if (candidate.context === undefined) return
  if (!isRecord(candidate.context)) throw new Error('context must be an object.')
  Object.entries(candidate.context).forEach(([key, value]) => {
    if (!Object.hasOwn(contextMetadata, key)) return
    const expectedKind = contextMetadata[key as ContextKey].kind
    if (!isRecord(value)) throw new Error(`context.${key} must be an object.`)
    assertFiniteTriples(value.positions, `context.${key}.positions`)
    const vertexCount = value.positions.length / 3
    if (vertexCount > MAX_VERTICES_PER_CONTEXT) {
      throw new Error(`context.${key} exceeds this reader's vertex budget.`)
    }
    const faces = value.faces
    if (!Array.isArray(faces) || faces.length === 0 || faces.length % 3 !== 0) {
      throw new Error(`context.${key}.faces must be a non-empty triangle index array.`)
    }
    if (faces.length / 3 > MAX_FACES_PER_CONTEXT) {
      throw new Error(`context.${key} exceeds this reader's face budget.`)
    }
    for (let index = 0; index < faces.length; index += 3) {
      const triangle = faces.slice(index, index + 3)
      if (!triangle.every((item) => Number.isInteger(item) && item >= 0 && item < vertexCount)) {
        throw new Error(`context.${key}.faces contains an out-of-range index.`)
      }
      if (new Set(triangle).size !== 3) throw new Error(`context.${key}.faces contains a degenerate triangle.`)
    }
    if (value.vertexCount !== undefined && value.vertexCount !== vertexCount) {
      throw new Error(`context.${key}.vertexCount does not match positions.`)
    }
    if (value.faceCount !== undefined && value.faceCount !== faces.length / 3) {
      throw new Error(`context.${key}.faceCount does not match faces.`)
    }
    if (value.provenanceKind !== expectedKind) {
      throw new Error(`context.${key}.provenanceKind must be ${expectedKind}.`)
    }
    if (value.measuredWall !== false) throw new Error(`context.${key}.measuredWall must be false.`)
    assertNonEmptyString(value.label, `context.${key}.label`)
  })
}

export function assertDiagnostics(candidate: Partial<ViewerGeometry>) {
  if (candidate.diagnostics === undefined) return
  if (!isRecord(candidate.diagnostics)) throw new Error('diagnostics must be an object.')
  Object.entries(candidate.diagnostics).forEach(([key, value]) => {
    if (!Object.hasOwn(diagnosticMetadata, key)) {
      throw new Error(`Unknown diagnostic surface: ${key}.`)
    }
    const metadata = diagnosticMetadata[key as DiagnosticKey]
    if (!isRecord(value)) throw new Error(`diagnostics.${key} must be an object.`)
    assertFiniteTriples(value.positions, `diagnostics.${key}.positions`)
    const vertexCount = value.positions.length / 3
    if (vertexCount > MAX_VERTICES_PER_CONTEXT) {
      throw new Error(`diagnostics.${key} exceeds this reader's vertex budget.`)
    }
    const faces = value.faces
    if (!Array.isArray(faces) || faces.length === 0 || faces.length % 3 !== 0) {
      throw new Error(`diagnostics.${key}.faces must be a non-empty triangle index array.`)
    }
    if (faces.length / 3 > MAX_FACES_PER_CONTEXT) {
      throw new Error(`diagnostics.${key} exceeds this reader's face budget.`)
    }
    for (let index = 0; index < faces.length; index += 3) {
      const triangle = faces.slice(index, index + 3)
      if (!triangle.every((item) => Number.isInteger(item) && item >= 0 && item < vertexCount)) {
        throw new Error(`diagnostics.${key}.faces contains an out-of-range index.`)
      }
      if (new Set(triangle).size !== 3) {
        throw new Error(`diagnostics.${key}.faces contains a degenerate triangle.`)
      }
    }
    if (value.vertexCount !== undefined && value.vertexCount !== vertexCount) {
      throw new Error(`diagnostics.${key}.vertexCount does not match positions.`)
    }
    if (value.faceCount !== undefined && value.faceCount !== faces.length / 3) {
      throw new Error(`diagnostics.${key}.faceCount does not match faces.`)
    }
    if (value.provenanceKind !== metadata.kind) {
      throw new Error(`diagnostics.${key}.provenanceKind must be ${metadata.kind}.`)
    }
    if (value.measuredWall !== metadata.measuredWall) {
      throw new Error(`diagnostics.${key}.measuredWall must be ${metadata.measuredWall}.`)
    }
    if (value.label !== metadata.displayName) {
      throw new Error(`diagnostics.${key}.label must match the trusted diagnostic registry.`)
    }
  })
}

export function assertGeometryJson(value: unknown): asserts value is ViewerGeometry {
  if (!isRecord(value)) throw new Error('Geometry is not a JSON object.')
  const schemaVersion = value.schemaVersion
  assertPositiveSafeInteger(schemaVersion, 'schemaVersion')
  const minReaderVersion = value.minReaderVersion ?? 1
  assertPositiveSafeInteger(minReaderVersion, 'minReaderVersion')
  if (minReaderVersion > schemaVersion || minReaderVersion > READER_VERSION) {
    throw new Error(`Unsupported geometry schema. This viewer reads schema version ${READER_VERSION}.`)
  }
  if (value.diagnostics !== undefined && (schemaVersion < 2 || minReaderVersion < 2)) {
    throw new Error('Diagnostic surfaces require geometry schema and minimum reader version 2.')
  }
  if (value.coordinateSystem !== 'RAS_mm') {
    throw new Error(`Unsupported coordinate system: ${String(value.coordinateSystem ?? 'missing')}. Expected RAS_mm.`)
  }
  if (value.faceIndexBase !== 0) throw new Error('Unsupported face index base. Expected zero-based triangle indices.')
  if (!isRecord(value.shells)) throw new Error('The geometry must contain lvfw, ivs, and rvfw shells.')
  const shells = value.shells
  SHELL_KEYS.forEach((key) => {
    const shell = shells[key]
    if (!isRecord(shell)) throw new Error(`Missing shell: ${key}.`)
    assertFiniteTriples(shell.positions, `shells.${key}.positions`)
    const vertexCount = shell.positions.length / 3
    if (vertexCount > MAX_VERTICES_PER_SHELL) throw new Error(`shells.${key} exceeds this reader's vertex budget.`)
    const faces = shell.faces
    if (!Array.isArray(faces) || faces.length === 0 || faces.length % 3 !== 0) {
      throw new Error(`shells.${key}.faces must be a non-empty triangle index array.`)
    }
    if (faces.length / 3 > MAX_FACES_PER_SHELL) throw new Error(`shells.${key} exceeds this reader's face budget.`)
    for (let index = 0; index < faces.length; index += 3) {
      const triangle = faces.slice(index, index + 3)
      if (!triangle.every((item) => Number.isInteger(item) && item >= 0 && item < vertexCount)) {
        throw new Error(`shells.${key}.faces contains an out-of-range index.`)
      }
      if (new Set(triangle).size !== 3) throw new Error(`shells.${key}.faces contains a degenerate triangle.`)
    }
    if (shell.vertexCount !== undefined && shell.vertexCount !== vertexCount) {
      throw new Error(`shells.${key}.vertexCount does not match positions.`)
    }
    if (shell.faceCount !== undefined && shell.faceCount !== faces.length / 3) {
      throw new Error(`shells.${key}.faceCount does not match faces.`)
    }
  })
  assertLineCollection(value.annuli, 'annuli', annulusKeys)
  assertLineCollection(value.rails, 'rails', railKeys)
  if (!isRecord(value.landmarks)) throw new Error('landmarks must be an object.')
  Object.entries(value.landmarks).forEach(([name, point]) => {
    if (point === null) return
    assertFiniteTriples(point, `landmarks.${name}`)
    if (point.length !== 3) throw new Error(`landmarks.${name} must contain exactly one xyz point.`)
  })
  assertContext(value as Partial<ViewerGeometry>)
  assertDiagnostics(value as Partial<ViewerGeometry>)
}

function assertFieldSlice(value: unknown, geometry: ViewerGeometry, index: number) {
  const label = `field.slices[${index}]`
  if (!isRecord(value)) throw new Error(`${label} must be an object.`)
  const shell = SHELL_KEYS[index]
  if (value.shell !== shell) throw new Error(`${label}.shell violates canonical shell order.`)
  const actualVertexCount = geometry.shells[shell].positions.length / 3
  for (const key of ['vertexCount', 'valueOffset', 'valueCount', 'byteOffset', 'byteLength'] as const) {
    assertNonNegativeSafeInteger(value[key], `${label}.${key}`)
  }
  if (value.vertexCount !== actualVertexCount) throw new Error(`${label}.vertexCount does not match geometry.`)
  if (value.valueCount !== 2 * actualVertexCount) throw new Error(`${label}.valueCount must equal twice vertexCount.`)
  if (value.byteLength !== value.valueCount * 4) throw new Error(`${label}.byteLength does not match float32 values.`)
  if (value.parameterizationId !== null) assertNonEmptyString(value.parameterizationId, `${label}.parameterizationId`)
  if (!Array.isArray(value.channelSemantics) || value.channelSemantics.length !== 2) {
    throw new Error(`${label}.channelSemantics must contain two strings.`)
  }
  value.channelSemantics.forEach((item, itemIndex) => assertNonEmptyString(item, `${label}.channelSemantics[${itemIndex}]`))
  assertDigest(value.viewerBindingSha256, `${label}.viewerBindingSha256`)
}

export function assertFieldDescriptor(
  value: unknown,
  geometry: ViewerGeometry,
): asserts value is FieldAvailableDescriptor {
  if (!isRecord(value) || value.available !== true) throw new Error('field must be an available descriptor object.')
  if (value.version !== 1) throw new Error('field.version must equal 1.')
  if (value.entry !== 'viewer/field.f32' || value.elementType !== 'float32'
    || value.endianness !== 'LE' || value.layout !== 'shell-major.vertex-major.interleaved') {
    throw new Error('field declares an unsupported entry, element type, endianness, or layout.')
  }
  if (!Array.isArray(value.componentOrder) || value.componentOrder[0] !== 'longitudinal'
    || value.componentOrder[1] !== 'transverse' || value.componentOrder.length !== 2 || value.sentinel !== -1) {
    throw new Error('field component order or sentinel does not match the v1 contract.')
  }
  assertNonNegativeSafeInteger(value.byteLength, 'field.byteLength')
  if (value.byteLength > MAX_FIELD_BYTES) throw new Error('field exceeds this reader\'s byte budget.')
  assertDigest(value.sha256, 'field.sha256')
  assertCanonicalShellOrder(value.shellOrder, 'field.shellOrder')
  if (value.fieldScope !== undefined) assertCompiledScope(value.fieldScope, 'field.fieldScope')
  if (!Array.isArray(value.slices) || value.slices.length !== SHELL_KEYS.length) {
    throw new Error('field.slices must contain exactly three shell slices.')
  }
  value.slices.forEach((slice, index) => assertFieldSlice(slice, geometry, index))
  let valueOffset = 0
  let byteOffset = 0
  value.slices.forEach((slice, index) => {
    const typed = slice as unknown as FieldAvailableDescriptor['slices'][number]
    if (typed.valueOffset !== valueOffset || typed.byteOffset !== byteOffset) {
      throw new Error(`field.slices[${index}] is not contiguous.`)
    }
    valueOffset += typed.valueCount
    byteOffset += typed.byteLength
  })
  if (byteOffset !== value.byteLength) throw new Error('field.slices do not cover the complete sidecar.')
}

function assertRegionSlice(value: unknown, geometry: ViewerGeometry, index: number) {
  const label = `regions.slices[${index}]`
  if (!isRecord(value)) throw new Error(`${label} must be an object.`)
  const shell = SHELL_KEYS[index]
  if (value.shell !== shell) throw new Error(`${label}.shell violates canonical shell order.`)
  const actualFaceCount = geometry.shells[shell].faces.length / 3
  for (const key of ['faceOffset', 'faceCount', 'byteOffset', 'byteLength'] as const) {
    assertNonNegativeSafeInteger(value[key], `${label}.${key}`)
  }
  if (value.faceCount !== actualFaceCount) throw new Error(`${label}.faceCount does not match geometry.`)
  if (value.byteLength !== value.faceCount * 2) throw new Error(`${label}.byteLength does not match uint16 values.`)
  assertDigest(value.faceIndexBufferSha256, `${label}.faceIndexBufferSha256`)
  assertDigest(value.viewerBindingSha256, `${label}.viewerBindingSha256`)
}

function assertAuditSlice(value: unknown, geometry: ViewerGeometry, index: number) {
  const label = `regions.audit.slices[${index}]`
  if (!isRecord(value)) throw new Error(`${label} must be an object.`)
  const shell = SHELL_KEYS[index]
  if (value.shell !== shell) throw new Error(`${label}.shell violates canonical shell order.`)
  const actualFaceCount = geometry.shells[shell].faces.length / 3
  for (const key of ['faceOffset', 'faceCount', 'byteOffset', 'byteLength'] as const) {
    assertNonNegativeSafeInteger(value[key], `${label}.${key}`)
  }
  if (value.faceCount !== actualFaceCount || value.byteLength !== actualFaceCount) {
    throw new Error(`${label} must contain one byte per geometry face.`)
  }
}

function assertContiguousFaceSlices(
  slices: readonly (AuditSliceDescriptor | RegionsAvailableDescriptor['slices'][number])[],
  totalByteLength: number,
  label: string,
) {
  let faceOffset = 0
  let byteOffset = 0
  slices.forEach((slice, index) => {
    if (slice.faceOffset !== faceOffset || slice.byteOffset !== byteOffset) {
      throw new Error(`${label}[${index}] is not contiguous.`)
    }
    faceOffset += slice.faceCount
    byteOffset += slice.byteLength
  })
  if (byteOffset !== totalByteLength) throw new Error(`${label} do not cover the complete sidecar.`)
}

function assertAuditDescriptor(value: unknown, geometry: ViewerGeometry): asserts value is RegionAuditDescriptor {
  if (!isRecord(value)) throw new Error('regions.audit must be an object.')
  if (value.entry !== 'viewer/region_audit.u8' || value.elementType !== 'uint8'
    || value.endianness !== 'LE' || value.layout !== 'shell-major.face-major') {
    throw new Error('regions.audit declares an unsupported entry, element type, endianness, or layout.')
  }
  assertNonNegativeSafeInteger(value.byteLength, 'regions.audit.byteLength')
  if (value.byteLength > MAX_AUDIT_BYTES) throw new Error('regions.audit exceeds this reader\'s byte budget.')
  assertDigest(value.sha256, 'regions.audit.sha256')
  if (!isRecord(value.bits)) throw new Error('regions.audit.bits must be an object.')
  const bits = value.bits
  const requiredBits = { VERTEX_STRADDLE: 1, POSTPROCESS_REASSIGNED: 2, INTENTIONALLY_EXCLUDED: 4 }
  Object.entries(requiredBits).forEach(([key, mask]) => {
    if (bits[key] !== mask) throw new Error(`regions.audit.bits.${key} must equal ${mask}.`)
  })
  Object.entries(bits).forEach(([key, mask]) => {
    if (!Number.isSafeInteger(mask) || (mask as number) <= 0 || (mask as number) > 255) {
      throw new Error(`regions.audit.bits.${key} must be an 8-bit positive mask.`)
    }
  })
  if (!Array.isArray(value.slices) || value.slices.length !== SHELL_KEYS.length) {
    throw new Error('regions.audit.slices must contain exactly three shell slices.')
  }
  value.slices.forEach((slice, index) => assertAuditSlice(slice, geometry, index))
  assertContiguousFaceSlices(value.slices as AuditSliceDescriptor[], value.byteLength, 'regions.audit.slices')
}

function assertDictionary(value: unknown): asserts value is RegionsAvailableDescriptor['dictionary'] {
  if (!Array.isArray(value) || value.length === 0) throw new Error('regions.dictionary must be a non-empty array.')
  let previousId = 0
  value.forEach((entry, index) => {
    const label = `regions.dictionary[${index}]`
    if (!isRecord(entry)) throw new Error(`${label} must be an object.`)
    assertPositiveSafeInteger(entry.id, `${label}.id`)
    if (entry.id >= 65535 || entry.id <= previousId) throw new Error('regions.dictionary ids must be unique, ascending, and below 65535.')
    previousId = entry.id
    assertNonEmptyString(entry.name, `${label}.name`)
    if (!['base', 'mid', 'apical'].includes(entry.level as string)) throw new Error(`${label}.level is unsupported.`)
    if (!['lv', 'septum', 'rv'].includes(entry.wallGroup as string)) throw new Error(`${label}.wallGroup is unsupported.`)
    if (!SHELL_KEYS.includes(entry.shell as ShellKey)) throw new Error(`${label}.shell is unsupported.`)
    const expectedShell = { lv: 'lvfw', septum: 'ivs', rv: 'rvfw' }[entry.wallGroup as string]
    if (entry.shell !== expectedShell) throw new Error(`${label}.shell does not match wallGroup.`)
    if (typeof entry.color !== 'string' || !colorPattern.test(entry.color)) throw new Error(`${label}.color must be uppercase #RRGGBB.`)
    if (entry.excluded !== false) throw new Error(`${label}.excluded must be false in v1.`)
    if (entry.id === 141) {
      if (entry.role !== 'trueApex') throw new Error(`${label}.role must be trueApex for id 141.`)
    } else if (entry.id === 214) {
      if (entry.role !== 'outflowEntry') throw new Error(`${label}.role must be outflowEntry for id 214.`)
    } else if (entry.role !== undefined) {
      throw new Error(`${label}.role is reserved for ids 141 and 214.`)
    }
  })
}

function assertBoundaryProvenance(value: unknown) {
  if (!isRecord(value)) throw new Error('regions.spec.boundaryProvenance must be an object.')
  assertExactObjectKeys(value, ['notices', 'sourceLabelsSha256', 'status'], 'regions.spec.boundaryProvenance')
  if (value.status !== 'provisional') {
    throw new Error('regions.spec.boundaryProvenance.status must be provisional.')
  }
  assertDigest(value.sourceLabelsSha256, 'regions.spec.boundaryProvenance.sourceLabelsSha256')
  if (!Array.isArray(value.notices) || value.notices.length !== 2) {
    throw new Error('regions.spec.boundaryProvenance.notices must contain both provisional RV notices.')
  }
  const supportedCodePairs = [
    ['RV_BRA_NECK_PROVISIONAL', 'RV_LEVELS_IMPOSED'],
    ['SEPTUM_EXTENDED_TO_BASE_BFINAL', 'RV_LEVELS_INFLOW_AXIS_THIRDS_PROVISIONAL'],
  ]
  const actualCodes = value.notices.map((notice) => isRecord(notice) ? notice.code : undefined)
  if (!supportedCodePairs.some((pair) => JSON.stringify(pair) === JSON.stringify(actualCodes))) {
    throw new Error('regions.spec.boundaryProvenance.notices use an unsupported code pair or order.')
  }
  value.notices.forEach((notice, index) => {
    if (!isRecord(notice)) throw new Error(`regions.spec.boundaryProvenance.notices[${index}] must be an object.`)
    assertExactObjectKeys(notice, ['code', 'message'], `regions.spec.boundaryProvenance.notices[${index}]`)
    assertNonEmptyString(notice.message, `regions.spec.boundaryProvenance.notices[${index}].message`)
  })
}

function assertSemanticReassignment(
  value: unknown,
  dictionary: RegionsAvailableDescriptor['dictionary'],
) {
  if (!isRecord(value)) throw new Error('regions.spec.semanticReassignment must be an object.')
  assertExactObjectKeys(value, ['allowed', 'fromPartitionId', 'note', 'schema'], 'regions.spec.semanticReassignment')
  if (value.schema !== 'a26.semantic_reassignment.v1') {
    throw new Error('regions.spec.semanticReassignment.schema is unsupported.')
  }

  assertDigest(value.fromPartitionId, 'regions.spec.semanticReassignment.fromPartitionId')
  assertNonEmptyString(value.note, 'regions.spec.semanticReassignment.note')
  if (!Array.isArray(value.allowed) || value.allowed.length !== 1) {
    throw new Error('regions.spec.semanticReassignment.allowed must contain exactly one allowance.')
  }
  const allowance = value.allowed[0]
  if (!isRecord(allowance)) throw new Error('regions.spec.semanticReassignment.allowed[0] must be an object.')
  assertExactObjectKeys(allowance, ['faceCount', 'regionIds', 'shell'], 'regions.spec.semanticReassignment.allowed[0]')
  if (allowance.shell !== 'lvfw') {
    throw new Error('regions.spec.semanticReassignment allowances are restricted to lvfw.')
  }
  assertPositiveSafeInteger(allowance.faceCount, 'regions.spec.semanticReassignment.allowed[0].faceCount')
  if (!Array.isArray(allowance.regionIds) || allowance.regionIds.length === 0) {
    throw new Error('regions.spec.semanticReassignment.allowed[0].regionIds must be non-empty.')
  }
  let previousId = 0
  allowance.regionIds.forEach((id, index) => {
    assertPositiveSafeInteger(id, `regions.spec.semanticReassignment.allowed[0].regionIds[${index}]`)
    if (id <= previousId) throw new Error('regions.spec.semanticReassignment region ids must be unique and ascending.')
    previousId = id
    const entry = dictionary.find((candidate) => candidate.id === id)
    if (!entry || entry.wallGroup !== 'septum' || entry.shell !== 'ivs') {
      throw new Error('regions.spec.semanticReassignment ids must name septum dictionary entries.')
    }
  })
}

export function assertRegionsDescriptor(
  value: unknown,
  geometry: ViewerGeometry,
): asserts value is RegionsAvailableDescriptor {
  if (!isRecord(value) || value.available !== true) throw new Error('regions must be an available descriptor object.')
  if (value.version !== 1) throw new Error('regions.version must equal 1.')
  if (value.readOnly !== true || value.entry !== 'viewer/regions.u16' || value.elementType !== 'uint16'
    || value.endianness !== 'LE' || value.layout !== 'shell-major.face-major') {
    throw new Error('regions declares an unsupported mutability, entry, element type, endianness, or layout.')
  }
  assertNonNegativeSafeInteger(value.byteLength, 'regions.byteLength')
  if (value.byteLength > MAX_REGIONS_BYTES) throw new Error('regions exceeds this reader\'s byte budget.')
  assertDigest(value.sha256, 'regions.sha256')
  assertCanonicalShellOrder(value.shellOrder, 'regions.shellOrder')
  assertCompiledScope(value.compiledScope, 'regions.compiledScope')
  assertNonEmptyString(value.dictionaryVersion, 'regions.dictionaryVersion')
  assertDictionary(value.dictionary)
  const dictionary = value.dictionary
  assertNonEmptyString(value.compilerVersion, 'regions.compilerVersion')
  assertDigest(value.compiledFrom, 'regions.compiledFrom')
  assertDigest(value.partitionId, 'regions.partitionId')
  if (!Array.isArray(value.slices) || value.slices.length !== SHELL_KEYS.length) {
    throw new Error('regions.slices must contain exactly three shell slices.')
  }
  value.slices.forEach((slice, index) => assertRegionSlice(slice, geometry, index))
  assertContiguousFaceSlices(
    value.slices as RegionsAvailableDescriptor['slices'],
    value.byteLength,
    'regions.slices',
  )
  if (!isRecord(value.spec)) throw new Error('regions.spec must be an object.')
  const spec = value.spec
  assertJsonValue(spec, 'regions.spec')
  assertCompiledScope(spec.compiledScope, 'regions.spec.compiledScope')
  if (JSON.stringify(spec.compiledScope) !== JSON.stringify(value.compiledScope)) {
    throw new Error('regions.spec.compiledScope does not match regions.compiledScope.')
  }
  if (spec.dictionaryVersion !== value.dictionaryVersion) {
    throw new Error('regions.spec.dictionaryVersion does not match regions.dictionaryVersion.')
  }
  if (spec.readOnly !== true) throw new Error('regions.spec.readOnly must be true.')
  assertNonEmptyString(spec.faceRule, 'regions.spec.faceRule')
  assertNonEmptyString(spec.specVersion, 'regions.spec.specVersion')
  assertDigest(spec.sourceGeometryHash, 'regions.spec.sourceGeometryHash')
  if (!isRecord(spec.shellBindings)) throw new Error('regions.spec.shellBindings must be an object.')
  const shellBindings = spec.shellBindings
  SHELL_KEYS.forEach((shell) => assertDigest(shellBindings[shell], `regions.spec.shellBindings.${shell}`))
  if (spec.compilerVersion !== undefined && spec.compilerVersion !== value.compilerVersion) {
    throw new Error('regions.spec.compilerVersion does not match regions.compilerVersion.')
  }
  const isFrozenHandFixture = value.compilerVersion === 'p1.hand_fixture.v1'
    && value.dictionaryVersion === 'p1.fixture.v1'
    && spec.faceRule === 'authoritative_read_only_fixture.v1'
  if (isFrozenHandFixture) {
    assertExactObjectKeys(spec, [
      'compiledScope',
      'dictionaryVersion',
      'faceRule',
      'readOnly',
      'shellBindings',
      'sourceGeometryHash',
      'specVersion',
    ], 'Frozen hand-authored regions.spec')
  } else {
    const productionSpecKeys = [
      'compiledScope',
      'compilerSourceSha256',
      'compilerVersion',
      'connectivityRepair',
      'dictionaryVersion',
      'exclusionPolicy',
      'faceAggregation',
      'faceRule',
      'numericPrecision',
      'parameterizations',
      'readOnly',
      'semanticDictionary',
      'shellBindings',
      'sourceGeometryHash',
      'specVersion',
    ]
    if (value.compiledScope.includes('rvfw')) productionSpecKeys.push('boundaryProvenance')
    if (spec.semanticReassignment !== undefined) productionSpecKeys.push('semanticReassignment')
    assertExactObjectKeys(spec, productionSpecKeys, 'Production regions.spec')
    assertDigest(spec.compilerSourceSha256, 'regions.spec.compilerSourceSha256')
    if (spec.compilerVersion !== value.compilerVersion) {
      throw new Error('Production regions.spec.compilerVersion is missing or mismatched.')
    }
    if (!isRecord(spec.connectivityRepair)) throw new Error('regions.spec.connectivityRepair must be an object.')
    assertPositiveSafeInteger(spec.connectivityRepair.cap, 'regions.spec.connectivityRepair.cap')
    assertNonEmptyString(spec.connectivityRepair.method, 'regions.spec.connectivityRepair.method')
    if (!isRecord(spec.exclusionPolicy)) throw new Error('regions.spec.exclusionPolicy must be an object.')
    assertNonNegativeSafeInteger(
      spec.exclusionPolicy.intentionallyExcludedFaceCount,
      'regions.spec.exclusionPolicy.intentionallyExcludedFaceCount',
    )
    if (spec.exclusionPolicy.reservedId !== 65535) {
      throw new Error('regions.spec.exclusionPolicy.reservedId must equal 65535.')
    }
    assertNonEmptyString(spec.faceAggregation, 'regions.spec.faceAggregation')
    assertNonEmptyString(spec.numericPrecision, 'regions.spec.numericPrecision')
    if (!isRecord(spec.parameterizations)) throw new Error('regions.spec.parameterizations must be an object.')
    const lv = spec.parameterizations.lvfw
    const ivs = spec.parameterizations.ivs
    if (!isRecord(lv) || lv.id !== 'lv_harmonic_longitudinal_transverse.v1') {
      throw new Error('regions.spec.parameterizations.lvfw is unsupported.')
    }
    assertUnitCuts(lv.longitudinalCuts, 'regions.spec.parameterizations.lvfw.longitudinalCuts')
    if (!isRecord(lv.transverseCutsByLevel)) {
      throw new Error('regions.spec.parameterizations.lvfw.transverseCutsByLevel must be an object.')
    }
    for (const level of ['base', 'mid', 'apical']) {
      assertUnitCuts(lv.transverseCutsByLevel[level], `regions.spec.parameterizations.lvfw.transverseCutsByLevel.${level}`)
    }
    if (!Array.isArray(lv.transverseOrientation)
      || lv.transverseOrientation.length !== 2
      || lv.transverseOrientation[0] !== 'J_inf'
      || lv.transverseOrientation[1] !== 'J_ant') {
      throw new Error('regions.spec.parameterizations.lvfw.transverseOrientation is unsupported.')
    }
    if (!isRecord(ivs) || ivs.id !== 'ivs_harmonic_longitudinal_planar.v1') {
      throw new Error('regions.spec.parameterizations.ivs is unsupported.')
    }
    assertUnitCuts(ivs.longitudinalCuts, 'regions.spec.parameterizations.ivs.longitudinalCuts')
    for (const key of [
      'baseThresholdNormalized',
      'baseThresholdRawMm',
      'midThresholdNormalized',
      'midThresholdRawMm',
      'rawMaxMm',
      'rawMinMm',
    ]) {
      assertFiniteNumber(ivs[key], `regions.spec.parameterizations.ivs.${key}`)
    }
    if ((ivs.baseThresholdNormalized as number) < 0 || (ivs.baseThresholdNormalized as number) > 1
      || (ivs.midThresholdNormalized as number) < 0 || (ivs.midThresholdNormalized as number) > 1
      || (ivs.rawMinMm as number) >= (ivs.rawMaxMm as number)) {
      throw new Error('regions.spec.parameterizations.ivs ranges are invalid.')
    }
    assertNonEmptyString(ivs.planarDirection, 'regions.spec.parameterizations.ivs.planarDirection')
    assertNonEmptyString(ivs.thresholdOrigin, 'regions.spec.parameterizations.ivs.thresholdOrigin')
    if (spec.parameterizations.rvfw !== null) throw new Error('regions.spec.parameterizations.rvfw must be null in v1.')
    if (value.compiledScope.includes('rvfw')) assertBoundaryProvenance(spec.boundaryProvenance)
    if (spec.semanticReassignment !== undefined) assertSemanticReassignment(spec.semanticReassignment, dictionary)
    if (!Array.isArray(spec.semanticDictionary) || spec.semanticDictionary.length !== dictionary.length) {
      throw new Error('regions.spec.semanticDictionary must match the viewer dictionary length.')
    }
    spec.semanticDictionary.forEach((semantic, index) => {
      const display = dictionary[index]
      if (!isRecord(semantic)
        || semantic.id !== display.id
        || semantic.name !== display.name
        || semantic.level !== display.level
        || semantic.wallGroup !== display.wallGroup
        || semantic.role !== display.role) {
        throw new Error(`regions.spec.semanticDictionary[${index}] does not match regions.dictionary.`)
      }
    })
  }
  if (value.audit !== undefined) assertAuditDescriptor(value.audit, geometry)
}
