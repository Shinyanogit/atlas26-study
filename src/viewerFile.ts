import type { FileEntry } from '@zip.js/zip.js'
import { computeAnnotationBindings, computeVolumeBinding, type AnnotationBindings } from './annotations/bindings'
import { readEmbeddedAnnotations } from './annotations/packageIO'
import type { EmbeddedAnnotations } from './annotations/store'
import {
  parseReviewFacesSidecar,
  REVIEW_FACES_ENTRY,
  type ReviewFacesRuntime,
} from './geometry/reviewFaces'
import { readPartitionSidecars, type PartitionRuntime } from './geometry/sidecars'
import { parseJsonStrict } from './geometry/strictJson'
import { assertGeometryJson, READER_VERSION } from './geometry/validation'
import type { ViewerGeometry } from './types'
import { parseVolumeSidecar, type VolumeModel } from './volume'

const MAX_GEOMETRY_BYTES = 64 * 1024 * 1024
const MAX_MANIFEST_BYTES = 1024 * 1024
const MAX_REVIEW_FACES_BYTES = 4 * 1024 * 1024
const MAX_PACKAGE_BYTES = 512 * 1024 * 1024
const MAX_VOLUME_BYTES = 512 * 1024 * 1024
const MAX_ZIP_ENTRIES = 4096
const AUXILIARY_WARNING = 'AUXILIARY_GEOMETRY_OMITTED_UNBOUND_TO_SOURCE'
const P1_DIAGNOSTIC_WARNING = 'P1_DIAGNOSTIC_REJECTED_CANDIDATE'

export interface ViewerDocument {
  geometry: ViewerGeometry
  partition: PartitionRuntime | null
  reviewFaces: ReviewFacesRuntime | null
  volume: VolumeModel | null
  warnings: string[]
  annotationBindings: AnnotationBindings
  embeddedAnnotations: EmbeddedAnnotations | null
}

export type LoadedViewerFile = ViewerDocument

function forwardWarnings(geometry: ViewerGeometry) {
  return geometry.schemaVersion > READER_VERSION
    ? [`Geometry schema ${geometry.schemaVersion} is newer than reader ${READER_VERSION}; opened in forward-degraded geometry-only mode.`]
    : []
}

function hasPartitionDeclaration(geometry: ViewerGeometry) {
  const declares = (descriptor: unknown) => {
    if (descriptor === undefined) return false
    if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)) return true
    return (descriptor as Record<string, unknown>).available !== false
  }
  return declares(geometry.field) || declares(geometry.regions)
}

function parseManifestWarnings(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const manifest = value as Record<string, unknown>
  const containsCode = (candidate: unknown, code: string): boolean => {
    if (candidate === code) return true
    if (Array.isArray(candidate)) return candidate.some((item) => containsCode(item, code))
    if (candidate && typeof candidate === 'object') {
      return Object.values(candidate).some((item) => containsCode(item, code))
    }
    return false
  }
  const source = [manifest.warnings, manifest.warningCodes]
  const warnings: string[] = []
  if (source.some((item) => containsCode(item, P1_DIAGNOSTIC_WARNING))) {
    warnings.push('P1 DIAGNOSTIC — candidate remains REJECTED; overlays are display-only and do not finalize P1.')
  }
  if (source.some((item) => containsCode(item, AUXILIARY_WARNING))) {
    warnings.push(AUXILIARY_WARNING)
  }
  return warnings
}

async function readManifestWarnings(
  entries: ReadonlyMap<string, FileEntry>,
  TextWriter: typeof import('@zip.js/zip.js').TextWriter,
) {
  const entry = entries.get('manifest.json')
  if (!entry) return []
  if (entry.uncompressedSize > MAX_MANIFEST_BYTES) return ['manifest.json is too large; package warnings were not read.']
  try {
    const source = await entry.getData(new TextWriter())
    return parseManifestWarnings(parseJsonStrict(source))
  } catch {
    return ['manifest.json could not be parsed; package warnings were not read.']
  }
}

async function readVolume(
  entries: ReadonlyMap<string, FileEntry>,
  Uint8ArrayWriter: typeof import('@zip.js/zip.js').Uint8ArrayWriter,
): Promise<{ volume: VolumeModel; binding: string } | null> {
  const metadataEntry = entries.get('viewer/volume.json')
  const dataEntry = entries.get('viewer/volume.raw')
  if ((metadataEntry === undefined) !== (dataEntry === undefined)) {
    throw new Error('The optional volume sidecar must contain both viewer/volume.json and viewer/volume.raw.')
  }
  if (!metadataEntry || !dataEntry) return null
  if (metadataEntry.uncompressedSize > MAX_MANIFEST_BYTES) {
    throw new Error('viewer/volume.json is too large for this reader.')
  }
  if (dataEntry.uncompressedSize > MAX_VOLUME_BYTES) {
    throw new Error('viewer/volume.raw is too large for this reader.')
  }
  const metadataBytes = await metadataEntry.getData(new Uint8ArrayWriter())
  const metadata = parseJsonStrict(new TextDecoder().decode(metadataBytes))
  const rawBytes = await dataEntry.getData(new Uint8ArrayWriter())
  const volume = parseVolumeSidecar(metadata, rawBytes)
  return { volume, binding: await computeVolumeBinding(metadataBytes, rawBytes) }
}

async function readReviewFaces(
  geometry: ViewerGeometry,
  entries: ReadonlyMap<string, FileEntry>,
  TextWriter: typeof import('@zip.js/zip.js').TextWriter,
): Promise<{ reviewFaces: ReviewFacesRuntime | null; warning: string | null }> {
  const entry = entries.get(REVIEW_FACES_ENTRY)
  if (!entry) return { reviewFaces: null, warning: null }
  try {
    if (entry.uncompressedSize > MAX_REVIEW_FACES_BYTES) {
      throw new Error(`${REVIEW_FACES_ENTRY} is too large for this reader.`)
    }
    const source = await entry.getData(new TextWriter())
    const reviewFaces = await parseReviewFacesSidecar(parseJsonStrict(source), geometry)
    return { reviewFaces, warning: reviewFaces.disclosure }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown review-faces validation failure'
    return {
      reviewFaces: null,
      warning: `REVIEW FACES REJECTED — overlay disabled; canonical model retained: ${detail}`,
    }
  }
}

export async function readViewerFile(file: File): Promise<ViewerDocument> {
  if (file.name.toLowerCase().endsWith('.json')) {
    if (file.size > MAX_GEOMETRY_BYTES) throw new Error('The geometry JSON is too large for this prototype reader.')
    const parsed = parseJsonStrict(await file.text())
    assertGeometryJson(parsed)
    const warnings = forwardWarnings(parsed)
    if (hasPartitionDeclaration(parsed)) {
      warnings.push('Parcellation sidecars are unavailable in a standalone geometry JSON; opened geometry only.')
    }
    return {
      geometry: parsed,
      partition: null,
      reviewFaces: null,
      volume: null,
      warnings,
      annotationBindings: await computeAnnotationBindings(parsed, null, null),
      embeddedAnnotations: null,
    }
  }

  if (!file.name.toLowerCase().endsWith('.a26p')) {
    throw new Error('Choose an Atlas26 .a26p package or geometry.json file.')
  }
  if (file.size > MAX_PACKAGE_BYTES) throw new Error('This .a26p package is too large for this prototype reader.')

  const {
    ZipReader,
    BlobReader,
    TextWriter,
    Uint8ArrayWriter,
  } = await import('@zip.js/zip.js')
  const reader = new ZipReader(new BlobReader(file))
  try {
    const zipEntries = await reader.getEntries()
    if (zipEntries.length > MAX_ZIP_ENTRIES) throw new Error('This .a26p package has too many entries for this reader.')
    const entries = new Map<string, FileEntry>()
    zipEntries.forEach((entry) => {
      if (entry.directory) return
      if (entries.has(entry.filename)) throw new Error(`Duplicate ZIP entry name: ${entry.filename}.`)
      entries.set(entry.filename, entry)
    })

    const geometryEntry = entries.get('viewer/geometry.json') ?? entries.get('geometry.json')
    if (!geometryEntry) throw new Error('This package does not contain viewer/geometry.json.')
    if (geometryEntry.uncompressedSize > MAX_GEOMETRY_BYTES) {
      throw new Error('viewer/geometry.json is too large for this prototype reader.')
    }
    const source = await geometryEntry.getData(new TextWriter())
    const parsed = parseJsonStrict(source)
    assertGeometryJson(parsed)

    const warnings = [
      ...forwardWarnings(parsed),
      ...await readManifestWarnings(entries, TextWriter),
    ]
    const reviewResult = await readReviewFaces(parsed, entries, TextWriter)
    if (reviewResult.warning) warnings.unshift(reviewResult.warning)
    let partition: PartitionRuntime | null = null
    if (parsed.schemaVersion <= READER_VERSION && hasPartitionDeclaration(parsed)) {
      try {
        const result = await readPartitionSidecars(parsed, entries)
        partition = result.partition
        warnings.push(...result.warnings)
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'unknown partition validation failure'
        warnings.unshift(`P1 PARCELLATION REJECTED — opened verified geometry only: ${detail}`)
      }
    }

    let volumeResult: Awaited<ReturnType<typeof readVolume>>
    let annotationBindings: AnnotationBindings
    try {
      volumeResult = await readVolume(entries, Uint8ArrayWriter)
      annotationBindings = await computeAnnotationBindings(
        parsed,
        volumeResult?.binding ?? null,
        partition?.partitionId ?? null,
        partition?.dictionary.map((entry) => entry.id) ?? null,
      )
    } catch (error) {
      partition?.dispose()
      throw error
    }
    const embeddedAnnotations = await readEmbeddedAnnotations(entries, TextWriter)
    return {
      geometry: parsed,
      partition,
      reviewFaces: reviewResult.reviewFaces,
      volume: volumeResult?.volume ?? null,
      warnings,
      annotationBindings,
      embeddedAnnotations,
    }
  } finally {
    await reader.close()
  }
}
