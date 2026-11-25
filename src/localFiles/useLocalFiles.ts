import { useCallback, useEffect, useRef, useState } from 'react'
import { loadCatalog, rememberFile, forgetRecent, saveLibrary, clearCatalog, attachThumbnail } from './catalog'
import type { Catalog, FileHandle, DirectoryHandle } from './catalog'

export function useLocalFiles() {
  const [catalog, setCatalog] = useState<Catalog>({ recents: [], library: null, persistent: true })
  const [ready, setReady] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    void loadCatalog().then(state => { if (mounted.current) { setCatalog(state); setReady(true) } })
    return () => { mounted.current = false }
  }, [])
  const apply = useCallback(async (operation: Promise<Catalog>) => {
    const next = await operation
    if (mounted.current) setCatalog(next)
  }, [])
  const remember = useCallback(async (file: File, handle?: FileHandle) => {
    const id = crypto.randomUUID()
    await apply(rememberFile(file, handle, id))
    return id
  }, [apply])
  const attach = useCallback((id: string, thumbnail: string) => apply(attachThumbnail(id, thumbnail)), [apply])
  return {
    ...catalog, ready, remember, attachThumbnail: attach,
    forget: (id: string) => apply(forgetRecent(id)),
    connect: (handle: DirectoryHandle | null) => apply(saveLibrary(handle)),
    clear: () => apply(clearCatalog()),
  }
}
export type LocalFilesState = ReturnType<typeof useLocalFiles>
