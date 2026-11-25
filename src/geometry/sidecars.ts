import type { FileEntry } from '@zip.js/zip.js'
import type {
  JsonValue,
  FieldSliceDescriptor,
  ParcellationSpec,
  RegionDictionaryEntry,
  RegionsAvailableDescriptor,
  ShellKey,
  ViewerGeometry,
} from '../types'
import {
  computeCompiledFrom,
  computePartitionId,
  computeShellBufferIdentity,
  sha256Hex,
  type ShellBufferIdentity,
} from './hash'
import {
  assertFieldDescriptor,
  assertRegionsDescriptor,
  SHELL_KEYS,
} from './validation'

const KNOWN_AUDIT_MASK = 0x07

export interface PartitionRuntimeHashes {
  fieldSha256: string
  regionsSha256: string
  auditSha256: string | null
  shellBuffers: Record<ShellKey, Omit<ShellBufferIdentity, 'positionBytes' | 'faceBytes'>>
}

export interface PartitionRuntime {
  dictionary: readonly RegionDictionaryEntry[]
  dictionaryById: ReadonlyMap<number, RegionDictionaryEntry>
  spec: ParcellationSpec
  compiledScope: readonly ShellKey[]
  faceRegionId: Record<ShellKey, Uint16Array>
  field: Record<ShellKey, Float32Array>
  audit: Record<ShellKey, Uint8Array> | null
  dictionaryVersion: string
  compilerVersion: string
  compiledFrom: string
  partitionId: string
  sourceGeometryHash: string
  hashes: PartitionRuntimeHashes
  disposed: boolean
  dispose: () => void
}

export interface PartitionReadResult {
  partition: PartitionRuntime
  warnings: string[]
}

function prefixedDigest(hex: string) {
  return `sha256:${hex}`
}

async function readExactSidecar(
  entries: ReadonlyMap<string, FileEntry>,
  entryName: string,
  expectedByteLength: number,
  expectedSha256: string,
): Promise<Uint8Array> {
  const entry = entries.get(entryName)
  if (!entry) throw new Error(`Missing declared sidecar ${entryName}.`)
  if (entry.uncompressedSize !== expectedByteLength) {
    throw new Error(`${entryName} declared byte length does not match its ZIP uncompressed size.`)
  }
  const bytes = new Uint8Array(await entry.arrayBuffer())
  if (bytes.byteLength !== expectedByteLength) {
    throw new Error(`${entryName} decoded byte length does not match its descriptor.`)
  }
  const actualSha256 = prefixedDigest(await sha256Hex(bytes))
  if (actualSha256 !== expectedSha256) throw new Error(`${entryName} raw SHA-256 mismatch.`)
  return bytes
}

function decodeFloat32Le(bytes: Uint8Array): Float32Array {
  const output = new Float32Array(bytes.byteLength / 4)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let index = 0; index < output.length; index += 1) output[index] = view.getFloat32(index * 4, true)
  return output
}

function decodeUint16Le(bytes: Uint8Array): Uint16Array {
  const output = new Uint16Array(bytes.byteLength / 2)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let index = 0; index < output.length; index += 1) output[index] = view.getUint16(index * 2, true)
  return output
}

function sliceFloat32(
  values: Float32Array,
  descriptor: Pick<FieldSliceDescriptor, 'valueOffset' | 'valueCount'>,
) {
  return values.slice(descriptor.valueOffset, descriptor.valueOffset + descriptor.valueCount)
}

function sourceHashMatches(geometryHash: string | undefined, specHash: string) {
  if (!geometryHash) return false
  const normalizedGeometryHash = geometryHash.startsWith('sha256:') ? geometryHash : `sha256:${geometryHash}`
  return normalizedGeometryHash === specHash
}

function validateFieldValues(
  field: Record<ShellKey, Float32Array>,
  compiledScope: ReadonlySet<ShellKey>,
) {
  SHELL_KEYS.forEach((shell) => {
    const values = field[shell]
    for (let index = 0; index < values.length; index += 2) {
      const first = values[index]
      const second = values[index + 1]
      if (compiledScope.has(shell)) {
        if (!Number.isFinite(first) || !Number.isFinite(second)
          || first < 0 || first > 1 || second < 0 || second > 1) {
          throw new Error(`viewer/field.f32 contains an invalid ${shell} field pair.`)
        }
      } else if (first !== -1 || second !== -1) {
        throw new Error(`viewer/field.f32 pending shell ${shell} must use the -1 sentinel pair.`)
      }
    }
  })
}

function validateRegionValues(
  regions: Record<ShellKey, Uint16Array>,
  compiledScope: ReadonlySet<ShellKey>,
  dictionaryById: ReadonlyMap<number, RegionDictionaryEntry>,
  spec: ParcellationSpec,
) {
  const reassignment = spec.semanticReassignment

  const allowedByShell = new Map<ShellKey, Map<number, { expected: number; actual: number }>>()
  reassignment?.allowed.forEach((allowance) => {
    const byId = allowedByShell.get(allowance.shell) ?? new Map()
    allowance.regionIds.forEach((id) => byId.set(id, { expected: allowance.faceCount, actual: 0 }))
    allowedByShell.set(allowance.shell, byId)
  })
  SHELL_KEYS.forEach((shell) => {
    regions[shell].forEach((id) => {
      if (!compiledScope.has(shell)) {
        if (id !== 0) throw new Error(`viewer/regions.u16 pending shell ${shell} must contain zero ids.`)
        return
      }
      if (id === 0 || id === 65535) return
      const entry = dictionaryById.get(id)
      if (!entry) {
        throw new Error(`viewer/regions.u16 contains unknown or wrong-shell region id ${id}.`)
      }
      if (entry.shell === shell) return
      const allowance = allowedByShell.get(shell)?.get(id)
      if (!allowance) throw new Error(`viewer/regions.u16 contains unknown or wrong-shell region id ${id}.`)
      allowance.actual += 1
    })
  })
  allowedByShell.forEach((byId, shell) => {
    const expected = new Set([...byId.values()].map((value) => value.expected))
    const actual = [...byId.values()].reduce((total, value) => total + value.actual, 0)
    if (expected.size !== 1 || actual !== [...expected][0]) {
      throw new Error(`viewer/regions.u16 semantic reassignment face count mismatch on ${shell}.`)
    }
  })
}

function validateAuditExclusions(
  regions: Record<ShellKey, Uint16Array>,
  audit: Record<ShellKey, Uint8Array>,
  compiledScope: ReadonlySet<ShellKey>,
) {
  SHELL_KEYS.forEach((shell) => {
    if (!compiledScope.has(shell)) {
      if (audit[shell].some((value) => value !== 0)) {
        throw new Error(`viewer/region_audit.u8 pending shell ${shell} must contain zero bytes.`)
      }
      return
    }
    for (let index = 0; index < regions[shell].length; index += 1) {
      const excludedId = regions[shell][index] === 65535
      const excludedBit = (audit[shell][index] & 0x04) !== 0
      if (excludedId !== excludedBit) {
        throw new Error(`viewer/region_audit.u8 exclusion bit disagrees with ${shell} region id.`)
      }
    }
  })
}

function makeRuntime(
  descriptor: RegionsAvailableDescriptor,
  faceRegionId: Record<ShellKey, Uint16Array>,
  field: Record<ShellKey, Float32Array>,
  audit: Record<ShellKey, Uint8Array> | null,
  hashes: PartitionRuntimeHashes,
): PartitionRuntime {
  const dictionaryById = new Map(descriptor.dictionary.map((entry) => [entry.id, entry]))
  const runtime: PartitionRuntime = {
    dictionary: descriptor.dictionary,
    dictionaryById,
    spec: descriptor.spec,
    compiledScope: descriptor.compiledScope,
    faceRegionId,
    field,
    audit,
    dictionaryVersion: descriptor.dictionaryVersion,
    compilerVersion: descriptor.compilerVersion,
    compiledFrom: descriptor.compiledFrom,
    partitionId: descriptor.partitionId,
    sourceGeometryHash: descriptor.spec.sourceGeometryHash,
    hashes,
    disposed: false,
    dispose: () => {
      if (runtime.disposed) return
      SHELL_KEYS.forEach((shell) => {
        runtime.faceRegionId[shell] = new Uint16Array()
        runtime.field[shell] = new Float32Array()
        if (runtime.audit) runtime.audit[shell] = new Uint8Array()
      })
      runtime.disposed = true
    },
  }
  return runtime
}

export async function readPartitionSidecars(
  geometry: ViewerGeometry,
  entries: ReadonlyMap<string, FileEntry>,
): Promise<PartitionReadResult> {
  const regionsCandidate = geometry.regions
  const fieldCandidate = geometry.field
  if (!regionsCandidate?.available || !fieldCandidate?.available) {
    throw new Error('A parcellation requires both available regions and field descriptors.')
  }
  assertRegionsDescriptor(regionsCandidate, geometry)
  assertFieldDescriptor(fieldCandidate, geometry)

  const shellIdentitiesList = await Promise.all(SHELL_KEYS.map(async (shell) => (
    [shell, await computeShellBufferIdentity(shell, geometry.shells[shell])] as const
  )))
  const shellBuffers = Object.fromEntries(shellIdentitiesList) as Record<ShellKey, ShellBufferIdentity>
  SHELL_KEYS.forEach((shell) => {
    const declaredShell = geometry.shells[shell]
    const computed = shellBuffers[shell]
    if (declaredShell.positionBufferSha256 !== computed.positionBufferSha256
      || declaredShell.faceIndexBufferSha256 !== computed.faceIndexBufferSha256
      || declaredShell.viewerBindingSha256 !== computed.viewerBindingSha256) {
      throw new Error(`shells.${shell} viewer buffer identity mismatch.`)
    }
    const regionSlice = regionsCandidate.slices.find((slice) => slice.shell === shell)
    const fieldSlice = fieldCandidate.slices.find((slice) => slice.shell === shell)
    if (regionSlice?.faceIndexBufferSha256 !== computed.faceIndexBufferSha256
      || regionSlice.viewerBindingSha256 !== computed.viewerBindingSha256
      || fieldSlice?.viewerBindingSha256 !== computed.viewerBindingSha256
      || regionsCandidate.spec.shellBindings[shell] !== computed.viewerBindingSha256) {
      throw new Error(`${shell} sidecar binding does not match parsed geometry.`)
    }
  })
  if (!sourceHashMatches(geometry.sourceGeometryHash, regionsCandidate.spec.sourceGeometryHash)) {
    throw new Error('regions.spec.sourceGeometryHash does not match geometry.sourceGeometryHash.')
  }

  const [fieldBytes, regionsBytes] = await Promise.all([
    readExactSidecar(entries, fieldCandidate.entry, fieldCandidate.byteLength, fieldCandidate.sha256),
    readExactSidecar(entries, regionsCandidate.entry, regionsCandidate.byteLength, regionsCandidate.sha256),
  ])
  const decodedField = decodeFloat32Le(fieldBytes)
  const decodedRegions = decodeUint16Le(regionsBytes)
  const field = Object.fromEntries(fieldCandidate.slices.map((slice) => [
    slice.shell,
    sliceFloat32(decodedField, slice),
  ])) as Record<ShellKey, Float32Array>
  const faceRegionId = Object.fromEntries(regionsCandidate.slices.map((slice) => [
    slice.shell,
    decodedRegions.slice(slice.faceOffset, slice.faceOffset + slice.faceCount),
  ])) as Record<ShellKey, Uint16Array>

  const compiledScope = new Set(regionsCandidate.compiledScope)
  const fieldScope = new Set(fieldCandidate.fieldScope ?? regionsCandidate.compiledScope)
  fieldScope.forEach((shell) => {
    if (!compiledScope.has(shell)) throw new Error(`field.fieldScope contains uncompiled shell ${shell}.`)
  })
  fieldCandidate.slices.forEach((slice) => {
    if (fieldScope.has(slice.shell) && slice.parameterizationId === null) {
      throw new Error(`field slice ${slice.shell} requires a parameterization id in field scope.`)
    }
    if (!fieldScope.has(slice.shell)
      && (slice.parameterizationId !== null || slice.channelSemantics.some((semantic) => semantic !== 'pending'))) {
      throw new Error(`field slice ${slice.shell} must declare pending semantics outside field scope.`)
    }
  })
  const dictionaryById = new Map(regionsCandidate.dictionary.map((entry) => [entry.id, entry]))
  validateFieldValues(field, fieldScope)
  validateRegionValues(faceRegionId, compiledScope, dictionaryById, regionsCandidate.spec)

  const { compiledFrom } = await computeCompiledFrom(
    regionsCandidate.compilerVersion,
    regionsCandidate.spec as unknown as JsonValue,
    fieldBytes,
    SHELL_KEYS.map((shell) => ({
      shell,
      faceCount: geometry.shells[shell].faces.length / 3,
      faceIndexBufferSha256: shellBuffers[shell].faceIndexBufferSha256,
    })),
  )
  if (compiledFrom !== regionsCandidate.compiledFrom) throw new Error('regions.compiledFrom identity mismatch.')
  const partitionId = await computePartitionId(compiledFrom, regionsBytes)
  if (partitionId !== regionsCandidate.partitionId) throw new Error('regions.partitionId identity mismatch.')

  const warnings: string[] = []
  let audit: Record<ShellKey, Uint8Array> | null = null
  let auditSha256: string | null = null
  if (regionsCandidate.audit) {
    const auditBytes = await readExactSidecar(
      entries,
      regionsCandidate.audit.entry,
      regionsCandidate.audit.byteLength,
      regionsCandidate.audit.sha256,
    )
    auditSha256 = prefixedDigest(await sha256Hex(auditBytes))
    const decodedAudit = Object.fromEntries(regionsCandidate.audit.slices.map((slice) => [
      slice.shell,
      auditBytes.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
    ])) as Record<ShellKey, Uint8Array>
    const knownAuditNames = new Set(['VERTEX_STRADDLE', 'POSTPROCESS_REASSIGNED', 'INTENTIONALLY_EXCLUDED'])
    const descriptorHasFutureBits = Object.entries(regionsCandidate.audit.bits)
      .some(([name, mask]) => !knownAuditNames.has(name) || (mask & ~KNOWN_AUDIT_MASK) !== 0)
    const bytesHaveFutureBits = auditBytes.some((value) => (value & ~KNOWN_AUDIT_MASK) !== 0)
    if (descriptorHasFutureBits || bytesHaveFutureBits) {
      warnings.push('Parcellation audit uses unknown future bits; the audit overlay was disabled.')
    } else {
      validateAuditExclusions(faceRegionId, decodedAudit, compiledScope)
      audit = decodedAudit
    }
  }

  return {
    partition: makeRuntime(regionsCandidate, faceRegionId, field, audit, {
      fieldSha256: prefixedDigest(await sha256Hex(fieldBytes)),
      regionsSha256: prefixedDigest(await sha256Hex(regionsBytes)),
      auditSha256,
      shellBuffers: Object.fromEntries(SHELL_KEYS.map((shell) => [shell, {
        positionBufferSha256: shellBuffers[shell].positionBufferSha256,
        faceIndexBufferSha256: shellBuffers[shell].faceIndexBufferSha256,
        viewerBindingSha256: shellBuffers[shell].viewerBindingSha256,
      }])) as PartitionRuntimeHashes['shellBuffers'],
    }),
    warnings,
  }
}
