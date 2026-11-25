import type { FileEntry } from '@zip.js/zip.js'
import { parseJsonStrict } from '../geometry/strictJson'
import {
  ANNOTATION_ENTRY,
  ANNOTATION_LIMITS,
  parseAnnotationDocument,
  serializeAnnotationDocument,
  type AnnotationDocument,
} from './schema'
import type { EmbeddedAnnotations } from './store'

export const ANNOTATION_FILE_SUFFIX = '.a26n.json'

export function isAnnotationFileName(name: string) {
  return name.toLowerCase().endsWith(ANNOTATION_FILE_SUFFIX)
}

export function parseAnnotationText(source: string): AnnotationDocument {
  if (new TextEncoder().encode(source).byteLength > ANNOTATION_LIMITS.maxBytes) throw new Error('The annotation file is too large.')
  return parseAnnotationDocument(parseJsonStrict(source))
}

export async function readEmbeddedAnnotations(
  entries: ReadonlyMap<string, FileEntry>,
  TextWriter: typeof import('@zip.js/zip.js').TextWriter,
): Promise<EmbeddedAnnotations | null> {
  const entry = entries.get(ANNOTATION_ENTRY)
  if (!entry) return null
  try {
    if (entry.uncompressedSize > ANNOTATION_LIMITS.maxBytes) throw new Error('the entry is too large')
    return { document: parseAnnotationText(await entry.getData(new TextWriter())), error: null }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown validation failure'
    return { document: null, error: `Embedded annotations were not loaded (${detail}). The model itself opened normally.` }
  }
}

export function annotationBaseName(fileName: string) {
  return fileName.replace(/\.(a26p|json)$/i, '').replace(/\.annotated$/i, '')
}

export function serializeForWrite(document: AnnotationDocument): string {
  const text = serializeAnnotationDocument(document)
  parseAnnotationText(text)
  return text
}

export function annotationSidecarBlob(document: AnnotationDocument) {
  return new Blob([serializeForWrite(document)], { type: 'application/json' })
}

export async function exportAnnotatedPackage(source: File, document: AnnotationDocument): Promise<Uint8Array> {
  const {
    BlobReader,
    Uint8ArrayReader,
    Uint8ArrayWriter,
    ZipReader,
    ZipWriter,
  } = await import('@zip.js/zip.js')
  const reader = new ZipReader(new BlobReader(source))
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  try {
    const entries = await reader.getEntries()
    for (const entry of entries) {
      if (entry.directory || entry.filename === ANNOTATION_ENTRY) continue
      const raw = await (entry as FileEntry).getData(new Uint8ArrayWriter(), { passThrough: true })
      await writer.add(entry.filename, new Uint8ArrayReader(raw), {
        passThrough: true,
        compressionMethod: entry.compressionMethod,
        uncompressedSize: entry.uncompressedSize,
        signature: entry.signature,
        lastModDate: entry.lastModDate,
        dataDescriptor: false,
      })
    }
    const annotationBytes = new TextEncoder().encode(serializeForWrite(document))
    await writer.add(ANNOTATION_ENTRY, new Uint8ArrayReader(annotationBytes), { level: 6 })
    return await writer.close()
  } finally {
    await reader.close()
  }
}

type Writable = { write: (data: Blob) => Promise<void>; close: () => Promise<void> }
type SavePicker = (options: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle>

export type SaveResult = { saved: false } | { saved: true; handle: FileSystemFileHandle | null }

export async function saveBlob(
  blob: Blob,
  suggestedName: string,
  description: string,
  extension: string,
  handle: FileSystemFileHandle | null = null,
): Promise<SaveResult> {
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  if (handle || picker) {
    try {
      const target = handle ?? await picker!({ suggestedName, types: [{ description, accept: { 'application/octet-stream': [extension] } }] })
      const writable = await (target as unknown as { createWritable: () => Promise<Writable> }).createWritable()
      await writable.write(blob)
      await writable.close()
      return { saved: true, handle: target }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return { saved: false }
      throw error
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = suggestedName
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { saved: true, handle: null }
}

type WritableHandle = {
  name?: string
  getFile: () => Promise<File>
  createWritable?: () => Promise<Writable>
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
}

export class PackageChangedOnDiskError extends Error {}

export async function writePackageInPlace(handle: unknown, opened: File, bytes: Uint8Array): Promise<File> {
  const target = handle as WritableHandle
  if (typeof target?.createWritable !== 'function') throw new Error('This browser cannot write back to the opened file.')
  const current = await target.getFile()
  if (current.lastModified !== opened.lastModified || current.size !== opened.size) {
    throw new PackageChangedOnDiskError(`${opened.name} changed on disk after it was opened. Use Save as.`)
  }
  if (target.requestPermission && (await target.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
    if (await target.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Permission to write the file was not given.')
  }
  const writable = await target.createWritable()
  await writable.write(new Blob([Uint8Array.from(bytes)], { type: 'application/octet-stream' }))
  await writable.close()
  return target.getFile()
}

export async function fileFromHandle(handle: unknown): Promise<File | null> {
  const target = handle as WritableHandle | null
  return typeof target?.getFile === 'function' ? target.getFile() : null
}
