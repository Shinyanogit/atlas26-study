import { useState } from 'react'
import { ArrowUpRight, FileBox, FileUp, FolderPlus, X } from 'lucide-react'
import { LocalLibrary } from './LocalLibrary'
import { pickDirectory, reopenFile, supportsDirectoryPicker } from '../localFiles/catalog'
import type { OpenSource } from '../localFiles/catalog'
import type { LocalFilesState } from '../localFiles/useLocalFiles'
import './home.css'

interface HomeScreenProps {
  onStudy?: () => void
  onOpen: () => void
  onOpenSource: (source: OpenSource) => void
  local: LocalFilesState
}
function recentTime(timestamp: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`
  if (minutes < 2880) return 'Yesterday'
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
function fileSize(size: number): string {
  return size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`
}
export function HomeScreen({ onStudy, onOpen, onOpenSource, local }: HomeScreenProps) {
  const [clearConfirm, setClearConfirm] = useState(false)
  const [folderError, setFolderError] = useState('')
  const [choosingFolder, setChoosingFolder] = useState(false)
  const hasHistory = local.recents.length > 0
  const chooseFolder = async () => {
    setFolderError('')
    setChoosingFolder(true)
    try { await local.connect(await pickDirectory()) }
    catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFolderError('The folder could not be connected. Try choosing it again.')
    } finally { setChoosingFolder(false) }
  }
  return (
    <section className="model-home" aria-label="Model files">
      <div className="model-home__body">
        <button type="button" className="model-open-zone" onClick={onOpen}>
          <span className="model-open-zone__icon"><FileUp aria-hidden="true" /></span>
          <span className="model-open-zone__copy"><strong>Open an Atlas26 model</strong><span>Drop .a26p or geometry.json here, or click to browse</span></span>
          <span className="model-open-zone__action">Open file <ArrowUpRight aria-hidden="true" /></span>
        </button>

        {onStudy && <button type="button" className="study-entry" onClick={onStudy}>Study</button>}

        {hasHistory && <section className="recent-models" aria-labelledby="recent-heading">
          <header className="home-section-heading">
            <h1 id="recent-heading">Recent models</h1>
          </header>
          <div className="recent-grid">
            {local.recents.map(item => <article key={item.id} className="recent-card">
              <button type="button" className="recent-card__open" title={item.name}
                onClick={() => item.handle ? onOpenSource(() => reopenFile(item.handle!)) : onOpen()}>
                <span className="recent-card__preview" aria-hidden="true">
                  {item.thumbnail
                    ? <img src={item.thumbnail} alt="" loading="lazy" decoding="async" />
                    : <><FileBox /><span>{item.name.toLowerCase().endsWith('.a26p') ? 'A26P' : 'JSON'}</span></>}
                </span>
                <span className="recent-card__details"><strong>{item.name}</strong><span><time dateTime={new Date(item.lastOpened).toISOString()}>{recentTime(item.lastOpened)}</time><span className="recent-card__size"> · {fileSize(item.size)}</span></span>
                  {!item.handle && <small>Choose file again</small>}
                </span>
              </button>
              <button type="button" className="recent-card__forget" title="Remove from Recent (file is unchanged)" aria-label={`Forget ${item.name}`} onClick={() => void local.forget(item.id)}><X aria-hidden="true" /></button>
            </article>)}
          </div>
        </section>}

        {local.library ? <LocalLibrary root={local.library} onOpen={onOpenSource} onDisconnect={() => void local.connect(null)} />
          : supportsDirectoryPicker() && <div className="library-invitation">
            <button type="button" disabled={choosingFolder} onClick={() => void chooseFolder()}>
              <FolderPlus aria-hidden="true" /> Choose a library folder
            </button>
          </div>}
        {folderError && <p className="home-footnote" role="status">{folderError}</p>}
        {local.ready && !local.persistent && <p className="home-footnote" role="status">History is temporary in this browser. Your original files are unaffected.</p>}
      </div>
      {(hasHistory || local.library) && <footer className="model-home__footer">
        <div className="home-clear">
          {clearConfirm ? <><span>Forget history and folder? Files stay unchanged.</span><button type="button" onClick={() => setClearConfirm(false)}>Cancel</button><button type="button" onClick={() => { void local.clear(); setClearConfirm(false) }}>Clear</button></>
            : <button type="button" onClick={() => setClearConfirm(true)}>Clear local history</button>}
        </div>
      </footer>}
    </section>
  )
}
