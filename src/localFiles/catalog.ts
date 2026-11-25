export interface FileHandle {
  kind: 'file'
  name: string
  getFile(): Promise<File>
  isSameEntry(other: FileHandle): Promise<boolean>
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>
}
export interface DirectoryHandle {
  kind: 'directory'
  name: string
  values(): AsyncIterableIterator<FileHandle | DirectoryHandle>
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>
}
export interface RecentFile {
  id: string
  name: string
  size: number
  lastOpened: number
  handle?: FileHandle

  thumbnail?: string
}
export interface Catalog {
  recents: RecentFile[]
  library: DirectoryHandle | null
  persistent: boolean
}
export interface OpenedFile { file: File; handle?: FileHandle }
export type OpenSource = () => Promise<OpenedFile | null>

export const MAX_RECENTS = 16

export const MAX_THUMBNAIL_CHARS = 120_000
const DB_NAME = 'atlas26-local-files'
let memory: Catalog = { recents: [], library: null, persistent: true }
let queue: Promise<unknown> = Promise.resolve()

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation, operation)
  queue = result.catch(() => undefined)
  return result
}
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Storage unavailable')); return }
    const request = indexedDB.open(DB_NAME, 1)
    let settled = false
    const fail = () => { settled = true; reject(new Error('Local history is unavailable')) }
    request.onupgradeneeded = () => request.result.createObjectStore('catalog')
    request.onerror = fail
    request.onblocked = fail
    request.onsuccess = () => {
      if (settled) { request.result.close(); return }
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
  })
}

const THUMBNAIL_PREFIX = 'data:image/jpeg;base64,/9j/'
export function isStorableThumbnail(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_THUMBNAIL_CHARS) return false
  if (!value.startsWith(THUMBNAIL_PREFIX)) return false
  const body = value.slice('data:image/jpeg;base64,'.length)
  return body.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(body)
}
function validRecent(value: unknown): value is RecentFile {
  if (!value || typeof value !== 'object') return false
  const item = value as RecentFile
  return typeof item.id === 'string' && typeof item.name === 'string'
    && Number.isFinite(item.size) && item.size >= 0
    && Number.isFinite(item.lastOpened) && Math.abs(item.lastOpened) <= 8.64e15
    && (!item.handle || (item.handle.kind === 'file' && typeof item.handle.getFile === 'function'))
    && (item.thumbnail === undefined || isStorableThumbnail(item.thumbnail))
}
async function readCatalog(): Promise<Catalog> {
  if (!memory.persistent) return memory
  let db: IDBDatabase | undefined
  try {
    db = await openDatabase()
    const stored = await new Promise<{ recents?: unknown; library?: DirectoryHandle } | undefined>((resolve, reject) => {
      const tx = db!.transaction('catalog', 'readonly')
      const request = tx.objectStore('catalog').get('state')
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
    memory = {
      recents: Array.isArray(stored?.recents) ? stored.recents.filter(validRecent).slice(0, MAX_RECENTS) : [],
      library: stored?.library?.kind === 'directory' && typeof stored.library.values === 'function' ? stored.library : null,
      persistent: true,
    }
  } catch { memory = { ...memory, persistent: false } }
  finally { db?.close() }
  return memory
}
async function writeCatalog(next: Catalog): Promise<Catalog> {
  memory = next
  if (!next.persistent) return memory
  let db: IDBDatabase | undefined
  try {
    db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction('catalog', 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error)

      tx.objectStore('catalog').put({
        recents: next.recents.map(({ id, name, size, lastOpened, handle, thumbnail }) => ({ id, name, size, lastOpened, handle, thumbnail })),
        library: next.library,
      }, 'state')
    })
  } catch { memory = { ...next, persistent: false } }
  finally { db?.close() }
  return memory
}
export function loadCatalog(): Promise<Catalog> { return serialized(readCatalog) }
export async function prependRecent(recents: RecentFile[], incoming: RecentFile): Promise<RecentFile[]> {
  let entry = incoming
  const kept: RecentFile[] = []
  for (const old of recents) {
    let same = false
    if (entry.handle && old.handle) {
      try { same = await entry.handle.isSameEntry(old.handle) } catch {  }
    }
    if (same) { if (!entry.thumbnail && old.thumbnail) entry = { ...entry, thumbnail: old.thumbnail } }
    else kept.push(old)
  }
  return [entry, ...kept].slice(0, MAX_RECENTS)
}
export function rememberFile(file: File, handle?: FileHandle, id: string = crypto.randomUUID()): Promise<Catalog> {
  const entry: RecentFile = { id, name: file.name, size: file.size, lastOpened: Date.now(), handle }
  return serialized(async () => {
    const state = await readCatalog()
    return writeCatalog({ ...state, recents: await prependRecent(state.recents, entry) })
  })
}

export function attachThumbnail(id: string, thumbnail: string): Promise<Catalog> {
  return serialized(async () => {
    const state = await readCatalog()
    if (!isStorableThumbnail(thumbnail) || !state.recents.some(item => item.id === id)) return state
    return writeCatalog({
      ...state,
      recents: state.recents.map(item => (item.id === id ? { ...item, thumbnail } : item)),
    })
  })
}
export function forgetRecent(id: string): Promise<Catalog> {
  return serialized(async () => {
    const state = await readCatalog()
    return writeCatalog({ ...state, recents: state.recents.filter(item => item.id !== id) })
  })
}
export function saveLibrary(library: DirectoryHandle | null): Promise<Catalog> {
  return serialized(async () => writeCatalog({ ...await readCatalog(), library }))
}
export function clearCatalog(): Promise<Catalog> {
  return serialized(async () => {
    const state = await readCatalog()
    return writeCatalog({ recents: [], library: null, persistent: state.persistent })
  })
}

type PickerWindow = Window & {
  showOpenFilePicker?: (options: object) => Promise<FileHandle[]>
  showDirectoryPicker?: (options: object) => Promise<DirectoryHandle>
}
export function supportsFilePicker(): boolean { return typeof (window as PickerWindow).showOpenFilePicker === 'function' }
export function supportsDirectoryPicker(): boolean { return typeof (window as PickerWindow).showDirectoryPicker === 'function' }
export async function pickFile(): Promise<OpenedFile | null> {
  const [handle] = await (window as PickerWindow).showOpenFilePicker!({
    multiple: false,
    types: [{ description: 'Atlas26 model', accept: { 'application/octet-stream': ['.a26p'], 'application/json': ['.json'] } }],
  })
  return handle ? { file: await handle.getFile(), handle } : null
}
export function pickDirectory(): Promise<DirectoryHandle> {
  return (window as PickerWindow).showDirectoryPicker!({ mode: 'read' })
}
export async function readPermission(handle: FileHandle | DirectoryHandle): Promise<PermissionState> {
  return handle.queryPermission ? handle.queryPermission({ mode: 'read' }) : 'granted'
}

export async function requestRead(handle: FileHandle | DirectoryHandle): Promise<void> {
  if (await readPermission(handle) === 'granted') return
  if (!handle.requestPermission || await handle.requestPermission({ mode: 'read' }) !== 'granted') {
    throw new Error('Access was not granted. Open the file again or reconnect its folder.')
  }
}
export async function reopenFile(handle: FileHandle): Promise<OpenedFile> {
  await requestRead(handle)
  try { return { file: await handle.getFile(), handle } }
  catch { throw new Error('This file is no longer available here. Open it again to update Recent models.') }
}
export function isModelName(name: string): boolean { return /\.(a26p|json)$/i.test(name) }

export function captureDrop(data: DataTransfer): Promise<OpenedFile | null> {
  const item = Array.from(data.items).find(item => item.kind === 'file') as
    (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileHandle | DirectoryHandle | null> }) | undefined
  const file = data.files[0] ?? item?.getAsFile() ?? null
  const fallback = file ? { file } : null
  try {
    const pending = item?.getAsFileSystemHandle?.()
    if (!pending) return Promise.resolve(fallback)
    return pending.then(async handle => {
      if (handle?.kind === 'directory') throw new Error('Use Choose a library folder to browse a folder.')
      if (!handle) return fallback
      return { file: await handle.getFile(), handle }
    }, () => fallback)
  } catch { return Promise.resolve(fallback) }
}

export function isHiddenName(name: string): boolean { return name.startsWith('.') }
export async function listDirectory(handle: DirectoryHandle): Promise<(FileHandle | DirectoryHandle)[]> {
  const entries: (FileHandle | DirectoryHandle)[] = []
  for await (const entry of handle.values()) {
    if (isHiddenName(entry.name)) continue
    if (entry.kind === 'directory' || isModelName(entry.name)) entries.push(entry)
  }
  return entries.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'directory' ? -1 : 1)
    || a.name.localeCompare(b.name, undefined, { numeric: true }))
}
