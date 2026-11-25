import { useEffect, useState } from 'react'
import { ChevronRight, FileBox, Folder, FolderOpen, RefreshCw, Unplug } from 'lucide-react'
import { listDirectory, readPermission, requestRead, reopenFile } from '../localFiles/catalog'
import type { DirectoryHandle, FileHandle, OpenSource } from '../localFiles/catalog'

type Entries = (DirectoryHandle | FileHandle)[]
interface Props {
  root: DirectoryHandle
  onOpen: (source: OpenSource) => void
  onDisconnect: () => void
}

function FolderContents({ folder, onOpen }: { folder: DirectoryHandle; onOpen: Props['onOpen'] }) {
  const [entries, setEntries] = useState<Entries | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    void listDirectory(folder).then(
      value => { if (live) setEntries(value) },
      () => { if (live) setError(true) },
    )
    return () => { live = false }
  }, [folder])
  if (error) return <p className="library-message" role="status">This folder is unavailable. Reconnect it or choose it again.</p>
  if (!entries) return <p className="library-message" role="status">Reading folder…</p>
  if (!entries.length) return <p className="library-message">No Atlas26 models in this folder.</p>
  return (
    <ul className="library-tree">
      {entries.map(entry => entry.kind === 'directory'
        ? <FolderRow key={`folder:${entry.name}`} folder={entry} onOpen={onOpen} />
        : <li key={`file:${entry.name}`}>
            <button type="button" className="library-row library-row--file" onClick={() => onOpen(() => reopenFile(entry))} title={entry.name}>
              <FileBox aria-hidden="true" /><span>{entry.name}</span><span className="library-row__action">Open</span>
            </button>
          </li>)}
    </ul>
  )
}
function FolderRow({ folder, onOpen }: { folder: DirectoryHandle; onOpen: Props['onOpen'] }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <li>
      <button type="button" className="library-row" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} title={folder.name}>
        <ChevronRight className={expanded ? 'library-chevron is-expanded' : 'library-chevron'} aria-hidden="true" />
        {expanded ? <FolderOpen aria-hidden="true" /> : <Folder aria-hidden="true" />}<span>{folder.name}</span>
      </button>
      {expanded && <div className="library-children"><FolderContents folder={folder} onOpen={onOpen} /></div>}
    </li>
  )
}
export function LocalLibrary({ root, onOpen, onDisconnect }: Props) {
  const [connected, setConnected] = useState(false)
  const [checked, setChecked] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void readPermission(root).then(state => {
      if (live) { setConnected(state === 'granted'); setChecked(true) }
    }, () => { if (live) setChecked(true) })
    return () => { live = false }
  }, [root])
  const reconnect = async () => {
    setError('')
    try { await requestRead(root); setConnected(true); setRevision(n => n + 1) }
    catch { setError('Folder access was not granted. Your files are unchanged.') }
  }
  return (
    <section className="local-library" aria-label="Local library">
      <header className="home-section-heading">
        <div><h2>Library</h2><p title={root.name}><Folder size={14} aria-hidden="true" />{root.name}</p></div>
        <div className="home-inline-actions">
          <button type="button" className="home-icon-button" aria-label="Refresh library" title="Refresh library" onClick={() => void reconnect()}><RefreshCw /></button>
          <button type="button" className="home-icon-button" aria-label="Disconnect library" title="Disconnect folder" onClick={onDisconnect}><Unplug /></button>
        </div>
      </header>
      {checked && !connected && <div className="library-reconnect"><p>Allow access to browse this folder again.</p><button type="button" className="home-small-button" onClick={() => void reconnect()}>Reconnect folder</button></div>}
      {!checked && <p className="library-message" role="status">Checking folder access…</p>}
      {error && <p className="library-message" role="status">{error}</p>}
      {connected && <div className="library-browser" key={revision}><FolderContents folder={root} onOpen={onOpen} /></div>}
    </section>
  )
}
