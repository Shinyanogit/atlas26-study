import { lazy, Suspense, useEffect, useMemo } from 'react'
import { SharedSectionSource } from '../cut/sectionSource'
import type { ThumbnailRequest } from '../scene/thumbnail'
import { useAtlasStore } from '../store'
import { CuttingControl } from './CuttingControl'
import { LoadingScreen } from './LoadingScreen'
import { ReadingViewLayout } from './ReadingViewLayout'
import { SectionPanel } from './SectionPanel'

const AtlasScene = lazy(() => (
  import('../scene/AtlasScene').then((module) => ({ default: module.AtlasScene }))
))

export function ModelWorkspace({ syntheticParcelSpike = false, thumbnailRequest = null, onThumbnail }: {
  syntheticParcelSpike?: boolean
  thumbnailRequest?: ThumbnailRequest | null
  onThumbnail?: (id: string, thumbnail: string) => void
}) {
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const geometry = useAtlasStore((state) => state.geometry)
  const sectionSource = useMemo(() => (
    cuttingMode
      ? new SharedSectionSource(
        geometry,
        useAtlasStore.getState().cutPlane,
        useAtlasStore.getState().contextSectionsVisible,
      )
      : undefined
  ), [cuttingMode, geometry])

  useEffect(() => {
    if (!sectionSource) return
    const unsubscribeOffset = useAtlasStore.subscribe(
      (state) => state.cutOffset,
      () => {
        const state = useAtlasStore.getState()
        sectionSource.update(state.cutPlane, state.contextSectionsVisible)
      },
    )
    const unsubscribeContext = useAtlasStore.subscribe(
      (state) => state.contextSectionsVisible,
      (visible) => sectionSource.update(useAtlasStore.getState().cutPlane, visible),
    )
    return () => {
      unsubscribeOffset()
      unsubscribeContext()
    }
  }, [sectionSource])

  return (
    <ReadingViewLayout
      cuttingMode={cuttingMode}
      scene={(
        <Suspense fallback={<LoadingScreen />}>
          <AtlasScene sectionSource={sectionSource} syntheticParcelSpike={syntheticParcelSpike}
            thumbnailRequest={thumbnailRequest} onThumbnail={onThumbnail} />
        </Suspense>
      )}
      controls={<CuttingControl />}
      panel={sectionSource ? <SectionPanel source={sectionSource} /> : undefined}
    />
  )
}
