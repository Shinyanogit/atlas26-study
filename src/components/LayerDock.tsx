import { useState } from 'react'
import {
  Blend,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Eye,
  EyeOff,
  Focus,
  LandPlot,
  LockKeyhole,
  Move3d,
  Route,
  ScanEye,
  ScanLine,
  Tags,
  ToggleLeft,
  ToggleRight,
  Waves,
} from 'lucide-react'
import { annulusKeys } from '../geometry/validation'
import { useAtlasStore, wallSmoothingEnabled } from '../store'
import type { LayerGroup, LayerId, OverlayKey } from '../types'
import { RegionPanel } from './RegionPanel'

const overlayRows: Array<{
  key: OverlayKey
  name: string
  detail: string
  icon: typeof CircleDot
  disabled?: boolean
}> = [
  { key: 'annuli', name: 'Valve annuli', detail: 'MV · AV · TV · PV', icon: CircleDot },
  { key: 'rails', name: 'Insertion rails', detail: '2 curves', icon: Route },
  { key: 'landmarks', name: 'Landmarks', detail: 'apex · RV termination', icon: LandPlot },
  { key: 'annotations', name: 'Surface annotations', detail: 'surface identity', icon: Tags },
  { key: 'cage', name: 'Geometry cage', detail: 'Model bounds', icon: ScanLine },
  { key: 'axes', name: 'Coordinate axes', detail: 'Mathematical x · y · z', icon: Move3d },
]

export function LayerDock() {
  const dockOpen = useAtlasStore((state) => state.dockOpen)
  const editMode = useAtlasStore((state) => state.editMode)
  const layers = useAtlasStore((state) => state.layers)
  const partition = useAtlasStore((state) => state.partition)
  const reviewFaces = useAtlasStore((state) => state.reviewFaces)
  const reviewFaceVisibility = useAtlasStore((state) => state.reviewFaceVisibility)
  const overlays = useAtlasStore((state) => state.overlays)
  const geometry = useAtlasStore((state) => state.geometry)
  const isolation = useAtlasStore((state) => state.isolation)
  const selection = useAtlasStore((state) => state.selection)
  const smoothSurface = useAtlasStore((state) => state.smoothSurface)
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const wallSmoothing = wallSmoothingEnabled({ smoothSurface, cuttingMode })
  const xray = useAtlasStore((state) => state.xray)
  const selectLayer = useAtlasStore((state) => state.selectLayer)
  const toggleLayer = useAtlasStore((state) => state.toggleLayer)
  const setLayerOpacity = useAtlasStore((state) => state.setLayerOpacity)
  const isolateLayer = useAtlasStore((state) => state.isolateLayer)
  const toggleOverlay = useAtlasStore((state) => state.toggleOverlay)
  const toggleReviewFaceLayer = useAtlasStore((state) => state.toggleReviewFaceLayer)
  const toggleSmoothSurface = useAtlasStore((state) => state.toggleSmoothSurface)
  const toggleXray = useAtlasStore((state) => state.toggleXray)

  const [collapsedGroups, setCollapsedGroups] = useState<Partial<Record<LayerGroup, boolean>>>({ context: true })
  const toggleGroup = (group: LayerGroup) =>
    setCollapsedGroups((current) => ({ ...current, [group]: !current[group] }))

  const layerIds = Object.keys(layers) as LayerId[]
  const layerGroups: Array<{
    group: LayerGroup
    title: string
    note?: string
  }> = [
    { group: 'wall', title: 'Ventricular walls' },
    {
      group: 'context',
      title: 'Context — cavities & vessels',
      note: 'Not measured myocardial wall.',
    },
    {
      group: 'diagnostic',
      title: 'P1 diagnostic — reference & mismatch',
      note: 'Display-only overlays. Red/pink = placement; orange/yellow = coverage; cyan = Omega.',
    },
  ]

  return (
    <aside id="layer-dock" className={`layer-dock ${dockOpen ? 'is-open' : ''}`} aria-hidden={!dockOpen} inert={!dockOpen}>
      <div className="layer-dock__header">
        <div className="layer-dock__title">
          <strong>{editMode ? 'Edit' : 'Layers'}</strong>
        </div>
      </div>

      <div className="layer-dock__content">
        {layerGroups.map(({ group, title, note }) => {
          const ids = layerIds.filter((id) => layers[id].group === group)
          if (ids.length === 0) return null
          return (
            <section className={`dock-group layer-group layer-group--${group}`} key={group}>
              <button
                type="button"
                className="section-heading section-heading--toggle"
                aria-expanded={!collapsedGroups[group]}
                onClick={() => toggleGroup(group)}
              >
                {collapsedGroups[group] ? <ChevronRight className="section-chevron" /> : <ChevronDown className="section-chevron" />}
                <strong>{title}</strong>
                <span>{ids.length}</span>
              </button>
              {!collapsedGroups[group] && (
                <>
                  {note && <p className="layer-group__note">{note}</p>}
                  {group === 'wall' && partition ? (
                    <RegionPanel key={partition.partitionId} />
                  ) : <div className="layer-list">
                {ids.map((id) => {
                  const layer = layers[id]
                  const isSelected = selection.kind === 'layer' && selection.ids.has(id)
                  const isIsolated = isolation?.kind === 'layer' && isolation.ids.has(id)
                  return (
                    <div className={`layer-card ${isSelected ? 'is-selected' : ''}`} key={id}>
                      <div className="layer-row">
                        <button
                          type="button"
                          className="visibility-button"
                          title={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                          aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                          onClick={() => toggleLayer(id)}
                        >
                          {layer.visible ? <Eye /> : <EyeOff />}
                        </button>
                        <button
                          type="button"
                          className="layer-row__select"
                          title="Select · Shift-click add/remove"
                          aria-pressed={isSelected}
                          onClick={(event) => selectLayer(
                            id,
                            event.shiftKey ? 'toggle' : 'replace',
                          )}
                        >
                          <span className="layer-swatch" style={{ '--swatch': layer.color } as React.CSSProperties} />
                          <span>
                            <strong>{layer.name}</strong>
                            {group !== 'wall' && <span>{layer.detail}</span>}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`solo-button ${isIsolated ? 'is-active' : ''}`}
                          title={`${isIsolated ? 'Clear isolation' : 'Isolate'} ${layer.name}`}
                          aria-label={`${isIsolated ? 'Clear isolation' : 'Isolate'} ${layer.name}`}
                          aria-pressed={isIsolated}
                          onClick={() => isolateLayer(id)}
                        >
                          <Focus />
                        </button>
                      </div>
                      <label className="opacity-row">
                        <Blend className="opacity-icon" />
                        <input
                          type="range"
                          min="0.08"
                          max="1"
                          step="0.01"
                          value={layer.opacity}
                          aria-label={`${layer.name} opacity`}
                          title="Surface opacity"
                          onChange={(event) => setLayerOpacity(id, Number(event.target.value))}
                        />
                      </label>
                    </div>
                  )
                })}
                  </div>}
                </>
              )}
            </section>
          )
        })}

        {reviewFaces && (
          <section className="dock-group layer-group layer-group--review">
            <div className="section-heading">
              <ScanEye className="section-chevron" />
              <strong>Review faces — display-only</strong>
              <span>{reviewFaces.layers.length}</span>
            </div>
            <p className="layer-group__note">Candidate overlay only. Not accepted. Physical shell unchanged.</p>
            <div className="layer-list">
              {reviewFaces.layers.map((layer) => {
                const visible = reviewFaceVisibility[layer.id] === true
                return (
                  <div className="layer-card" key={layer.id}>
                    <div className="layer-row">
                      <button
                        type="button"
                        className="visibility-button"
                        title={`${visible ? 'Hide' : 'Show'} ${layer.label}`}
                        aria-label={`${visible ? 'Hide' : 'Show'} ${layer.label}`}
                        onClick={() => toggleReviewFaceLayer(layer.id)}
                      >
                        {visible ? <Eye /> : <EyeOff />}
                      </button>
                      <div className="layer-row__select">
                        <span className="layer-swatch" style={{ '--swatch': layer.color } as React.CSSProperties} />
                        <span>
                          <strong>{layer.label}</strong>
                          <span>{layer.shell.toUpperCase()} · {layer.faceIds.length.toLocaleString()} faces</span>
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        <div className="overlay-card dock-group">
          <button type="button" className="display-toggle-row" title={cuttingMode ? 'Wall smoothing is disabled while cutting' : 'Bounded render-only smoothing; source geometry is unchanged'} aria-pressed={wallSmoothing} onClick={toggleSmoothSurface} disabled={cuttingMode}>
            <Waves className="overlay-row__icon" />
            <span><strong>Smooth surfaces</strong><small>{cuttingMode ? 'FORCED OFF · source walls' : smoothSurface ? 'ON · render copies' : 'OFF · source surfaces'}</small></span>
            {wallSmoothing ? <ToggleRight className="toggle-icon is-on" /> : <ToggleLeft className="toggle-icon" />}
          </button>
          <button type="button" className="display-toggle-row" title="Reveal internal surfaces intentionally" aria-pressed={xray} onClick={toggleXray}>
            <ScanEye className="overlay-row__icon" />
            <span><strong>X-ray</strong><small>{xray ? 'ON · internal surfaces visible' : 'OFF · solid surfaces'}</small></span>
            {xray ? <ToggleRight className="toggle-icon is-on" /> : <ToggleLeft className="toggle-icon" />}
          </button>
        </div>

        <div className="overlay-card dock-group">
          {overlayRows.map(({ key, name, detail, icon: Icon }) => {

            const absent = key === 'annuli' && !annulusKeys.some((name) => (geometry.annuli[name]?.positions.length ?? 0) >= 6)
            return (
            <div className={`overlay-row${absent ? ' is-disabled' : ''}`} title={absent ? 'This model carries no valve annulus lines' : detail} key={key} data-overlay-absent={absent || undefined}>
              <Icon className="overlay-row__icon" />
              <strong>{name}</strong>
              {key === 'annuli' && !absent && (
                <span className="annuli-key" aria-label="Mitral, aortic, tricuspid, and pulmonary valve rings">
                  <i className="annuli-key__mv">M</i><i className="annuli-key__av">A</i>
                  <i className="annuli-key__tv">T</i><i className="annuli-key__pv">P</i>
                </span>
              )}
              {absent && <small>Not in this model</small>}
              <button
                type="button"
                className="visibility-button"
                title={absent ? `${name}: not in this model` : `${overlays[key] ? 'Hide' : 'Show'} ${name}`}
                aria-label={absent ? `${name}: not in this model` : `${overlays[key] ? 'Hide' : 'Show'} ${name}`}
                disabled={absent}
                onClick={() => toggleOverlay(key)}
              >
                {overlays[key] && !absent ? <Eye /> : <EyeOff />}
              </button>
            </div>
            )
          })}
        </div>

        {editMode && (
          <div className="edit-panel">
            <div className="edit-panel__head">
              <LockKeyhole />
              <div>
                <strong>Boundary editing staged</strong>
                <p>The command seam is reserved. Geometry remains unmodified in this UI concept.</p>
              </div>
            </div>
            <label className="disabled-control">
              <span>Boundary threshold</span>
              <code>0.50</code>
              <input type="range" min="0" max="1" value="0.5" disabled readOnly />
            </label>
          </div>
        )}
      </div>
    </aside>
  )
}
