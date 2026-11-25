import {
  Blend,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Focus,
  SlidersHorizontal,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  computeRegionMetrics,
  regionIdsForLevel,
  regionIdsForWall,
} from '../parcel/partitionDisplay'
import { isIndependentOutflow, regionLevelRows } from '../parcel/regionTable'
import { regionEntryDisplayColor, WALL_DISPLAY_COLORS } from '../parcel/wallDisplayColors'
import { useAtlasStore } from '../store'
import type { RegionDictionaryEntry, RegionLevel, RegionWallGroup } from '../types'

const levelLabels: Record<RegionLevel, string> = {
  base: 'Base',
  mid: 'Mid',
  apical: 'Apical',
}

function sameIds(left: ReadonlySet<number>, right: ReadonlySet<number>) {
  return left.size === right.size && [...left].every((id) => right.has(id))
}

function formatArea(areaMm2: number) {
  return `${areaMm2.toLocaleString(undefined, { maximumFractionDigits: 1 })} mm²`
}

export function RegionPanel() {
  const geometry = useAtlasStore((state) => state.geometry)
  const partition = useAtlasStore((state) => state.partition)
  const layers = useAtlasStore((state) => state.layers)
  const selection = useAtlasStore((state) => state.selection)
  const isolation = useAtlasStore((state) => state.isolation)
  const hiddenRegionIds = useAtlasStore((state) => state.hiddenRegionIds)
  const selectRegion = useAtlasStore((state) => state.selectRegion)
  const isolateRegions = useAtlasStore((state) => state.isolateRegions)
  const hideRegions = useAtlasStore((state) => state.hideRegions)
  const showRegions = useAtlasStore((state) => state.showRegions)
  const toggleRegionVisibility = useAtlasStore((state) => state.toggleRegionVisibility)
  const toggleLayer = useAtlasStore((state) => state.toggleLayer)
  const setLayerOpacity = useAtlasStore((state) => state.setLayerOpacity)
  const isolateLayer = useAtlasStore((state) => state.isolateLayer)
  const setHoveredRegion = useAtlasStore((state) => state.setHoveredRegion)
  const [expandedWalls, setExpandedWalls] = useState<Set<RegionWallGroup>>(new Set())
  const [filtersOpen, setFiltersOpen] = useState(false)
  const metrics = useMemo(
    () => partition ? computeRegionMetrics(geometry, partition) : new Map(),
    [geometry, partition],
  )

  if (!partition) return null
  const selectedId = selection.kind === 'region'
    ? selection.ids.values().next().value as number | undefined
    : undefined
  const selectedEntry = selectedId === undefined ? undefined : partition.dictionaryById.get(selectedId)
  const selectedMetric = selectedId === undefined ? undefined : metrics.get(selectedId)

  const toggleWallExpansion = (wallGroup: RegionWallGroup) => {
    setExpandedWalls((current) => {
      const next = new Set(current)
      if (next.has(wallGroup)) next.delete(wallGroup)
      else next.add(wallGroup)
      return next
    })
  }

  const renderFilter = (label: string, ids: Set<number>) => {
    const isolated = isolation?.kind === 'region' && sameIds(isolation.ids, ids)
    const allHidden = [...ids].every((id) => hiddenRegionIds.has(id))
    return (
      <div className="region-filter" key={label}>
        <span>{label}</span>
        <button type="button" className={isolated ? 'is-active' : ''} onClick={() => isolateRegions(ids)}>
          <Focus />{isolated ? 'All' : 'Solo'}
        </button>
        <button type="button" onClick={() => allHidden ? showRegions(ids) : hideRegions(ids)}>
          {allHidden ? <Eye /> : <EyeOff />}{allHidden ? 'Show' : 'Hide'}
        </button>
      </div>
    )
  }

  const renderRegionCell = (entry: RegionDictionaryEntry) => {
    const metric = metrics.get(entry.id)
    const selected = selection.kind === 'region' && selection.ids.has(entry.id)
    const isolated = isolation?.kind === 'region' && isolation.ids.size === 1 && isolation.ids.has(entry.id)
    const hidden = hiddenRegionIds.has(entry.id)
    const displayColor = regionEntryDisplayColor(entry)
    return (
      <div
        className={`region-cell ${selected ? 'is-selected' : ''} ${hidden ? 'is-hidden' : ''}`}
        key={entry.id}
        data-region-id={entry.id}
        data-region-name={entry.name}
        data-region-color={displayColor}
        onMouseEnter={() => setHoveredRegion(entry.id)}
        onMouseLeave={() => setHoveredRegion(null)}
      >
        <button
          type="button"
          className="region-cell__select"
          aria-pressed={selected}
          title={`${entry.name} · ${formatArea(metric?.sourceAreaMm2 ?? 0)}`}
          onClick={(event) => selectRegion(entry.id, event.shiftKey ? 'toggle' : 'replace')}
        >
          <i style={{ '--region-color': displayColor } as React.CSSProperties} />
          <strong>{entry.name}</strong>
          <span className="region-cell__metric">
            <small>{formatArea(metric?.sourceAreaMm2 ?? 0)}</small>
          </span>
        </button>
        <div className="region-cell__actions">
          <button type="button" className="visibility-button" title={`${hidden ? 'Show' : 'Hide'} ${entry.name}`} aria-label={`${hidden ? 'Show' : 'Hide'} ${entry.name}`} onClick={() => toggleRegionVisibility(entry.id)}>
            {hidden ? <EyeOff /> : <Eye />}
          </button>
          <button type="button" className={`solo-button ${isolated ? 'is-active' : ''}`} title={`Isolate ${entry.name}`} aria-label={`Isolate ${entry.name}`} onClick={() => isolateRegions(new Set([entry.id]))}>
            <Focus />
          </button>
        </div>
      </div>
    )
  }

  const renderCompiledWall = (
    wallGroup: RegionWallGroup,
    label: string,
    color: string,
  ) => {
    const ids = regionIdsForWall(partition.dictionary, wallGroup)
    const rows = regionLevelRows(partition.dictionary, wallGroup)
    const layerId = wallGroup === 'lv'
      ? 'shell:lvfw'
      : wallGroup === 'septum' ? 'shell:ivs' : 'shell:rvfw'
    const wallLayer = layers[layerId]
    const entryCount = rows.reduce((count, row) => count + row.entries.length, 0)
    const expanded = expandedWalls.has(wallGroup)
    const isolated = isolation?.kind === 'region' && sameIds(isolation.ids, ids)
    const allHidden = [...ids].every((id) => hiddenRegionIds.has(id))
    return (
      <div className="region-wall" data-region-wall={wallGroup} key={wallGroup}>
        <div className="region-wall__header">
          <button type="button" className="region-wall__expand" aria-expanded={expanded} onClick={() => toggleWallExpansion(wallGroup)}>
            {expanded ? <ChevronDown /> : <ChevronRight />}
            <i style={{ '--wall-color': color } as React.CSSProperties} />
            <span><strong>{label}</strong><small>{entryCount} segments</small></span>
          </button>
          <button type="button" className="visibility-button" title={`${allHidden ? 'Show' : 'Hide'} ${label}`} onClick={() => allHidden ? showRegions(ids) : hideRegions(ids)}>
            {allHidden ? <EyeOff /> : <Eye />}
          </button>
          <button type="button" className={`solo-button ${isolated ? 'is-active' : ''}`} title={`Isolate ${label}`} onClick={() => isolateRegions(ids)}>
            <Focus />
          </button>
        </div>
        <label className="opacity-row region-wall__opacity">
          <Blend className="opacity-icon" />
          <input
            type="range"
            min="0.08"
            max="1"
            step="0.01"
            value={wallLayer.opacity}
            aria-label={`${label} opacity`}
            title={`${label} opacity`}
            onChange={(event) => setLayerOpacity(layerId, Number(event.target.value))}
          />
        </label>
        {expanded && (
          <div className="region-level-table">
            {rows.map((row) => (
              <div className="region-level-row" data-region-level={row.key} key={row.key}>
                <strong className="region-level-row__label">{row.label}</strong>
                <div className="region-level-row__cells" data-cell-count={row.entries.length}>
                  {row.entries.map(renderRegionCell)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  const rvLayer = layers['shell:rvfw']
  const rvIsolated = isolation?.kind === 'layer'
    && isolation.ids.size === 1 && isolation.ids.has('shell:rvfw')
  const rvCompiled = partition.compiledScope.includes('rvfw')

  return (
    <div className="region-panel" data-region-count={partition.dictionary.length}>
      <div className="region-panel__summary">
        <span>{partition.dictionary.length} regions · read-only</span>
      </div>

      {selectedEntry && selectedMetric && (
        <div className="region-inspector" data-selected-region={selectedEntry.name}>
          <i style={{ '--region-color': regionEntryDisplayColor(selectedEntry) } as React.CSSProperties} />
          <span>
            <strong>{selectedEntry.name}</strong>
            <small>{isIndependentOutflow(selectedEntry) ? 'outflow' : selectedEntry.level} · {selectedEntry.wallGroup}</small>
            <small>{formatArea(selectedMetric.sourceAreaMm2)}</small>
          </span>
        </div>
      )}

      <div className="region-walls">
        {renderCompiledWall('lv', 'LV free wall', WALL_DISPLAY_COLORS.lvfw)}
        {renderCompiledWall('septum', 'Septum', WALL_DISPLAY_COLORS.ivs)}
        {rvCompiled ? renderCompiledWall('rv', 'RV free wall', WALL_DISPLAY_COLORS.rvfw) : (
        <div className="region-wall" data-region-wall="rv" data-pending="true">
          <div className="region-wall__header">
            <div className="region-wall__expand region-wall__expand--static" aria-label="RV free wall pending">
              <span className="region-wall__spacer" />
              <i style={{ '--wall-color': WALL_DISPLAY_COLORS.rvfw } as React.CSSProperties} />
              <span><strong>RV free wall</strong><small>Pending · solid purple</small></span>
            </div>
            <button type="button" className="visibility-button" title={`${rvLayer.visible ? 'Hide' : 'Show'} RV free wall`} onClick={() => toggleLayer('shell:rvfw')}>
              {rvLayer.visible ? <Eye /> : <EyeOff />}
            </button>
            <button type="button" className={`solo-button ${rvIsolated ? 'is-active' : ''}`} title="Isolate RV free wall" onClick={() => isolateLayer('shell:rvfw')}>
              <Focus />
            </button>
          </div>
          <label className="opacity-row region-wall__opacity">
            <Blend className="opacity-icon" />
            <input
              type="range"
              min="0.08"
              max="1"
              step="0.01"
              value={rvLayer.opacity}
              aria-label="RV free wall opacity"
              title="RV free wall opacity"
              onChange={(event) => setLayerOpacity('shell:rvfw', Number(event.target.value))}
            />
          </label>
        </div>
        )}
      </div>

      <button type="button" className="region-disclosure" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
        <SlidersHorizontal /><span>Level filters</span>{filtersOpen ? <ChevronDown /> : <ChevronRight />}
      </button>
      {filtersOpen && (
        <div className="region-filter-grid">
          {(['base', 'mid', 'apical'] as const).map((level) => (
            renderFilter(levelLabels[level], regionIdsForLevel(partition.dictionary, level))
          ))}
          {partition.dictionary.some(isIndependentOutflow) && renderFilter(
            partition.dictionary.find(isIndependentOutflow)!.name,
            new Set(partition.dictionary.filter(isIndependentOutflow).map((entry) => entry.id)))}
        </div>
      )}

    </div>
  )
}
