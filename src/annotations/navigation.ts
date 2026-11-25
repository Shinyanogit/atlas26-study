import { useAtlasStore } from '../store'
import type { ShellKey } from '../types'
import type { Annotation, AnnotationAnchor } from './schema'
import { useAnnotationStore } from './store'
import { offsetForFrame } from './surface'

export function goToAnnotation(annotation: Annotation): string | null {
  const atlas = useAtlasStore.getState()
  const anchor = annotation.anchor
  switch (anchor.type) {
    case 'surfacePoint':
      atlas.focusFace(anchor.point.shell, anchor.point.faceIndex)
      return null
    case 'surfacePath':
      atlas.focusFace(anchor.points[0].shell, anchor.points[0].faceIndex)
      return null
    case 'cutPlanePoint':
    case 'cutPlanePath': {
      const offset = offsetForFrame(anchor.frame, atlas.cutPlaneAtCenter)
      if (offset === null) return 'This section was drawn on a plane orientation this viewer cannot show.'
      if (!atlas.cuttingMode) atlas.toggleCuttingMode()
      const state = useAtlasStore.getState()
      state.setCutOffset(offset)
      return offset < state.cutOffsetMin - 1e-6 || offset > state.cutOffsetMax + 1e-6
        ? 'This section lies outside the wall range; the cut stopped at the nearest end.'
        : null
    }
    case 'object':
      if (anchor.objectKind === 'region') atlas.selectRegion(anchor.regionId, 'replace')
      else atlas.selectLayer(`shell:${anchor.shell}`, 'replace')
      return null
  }
}

export function anchorForSelection(): AnnotationAnchor | null {
  const atlas = useAtlasStore.getState()
  const bindings = useAnnotationStore.getState().bindings
  if (!bindings || atlas.selection.ids.size !== 1) return null
  if (atlas.selection.kind === 'region') {
    const [regionId] = atlas.selection.ids
    if (!atlas.partition || !bindings.partition || !atlas.partition.dictionaryById.has(regionId)) return null
    return { type: 'object', objectKind: 'region', regionId, partitionBinding: bindings.partition }
  }
  const [layerId] = atlas.selection.ids
  if (!layerId.startsWith('shell:')) return null
  const shell = layerId.slice('shell:'.length) as ShellKey
  return { type: 'object', objectKind: 'shell', shell, shellBinding: bindings.shells[shell] }
}

export function objectDisplayName(anchor: AnnotationAnchor): string | null {
  if (anchor.type !== 'object') return null
  if (anchor.objectKind === 'region') {
    return useAtlasStore.getState().partition?.dictionaryById.get(anchor.regionId)?.name ?? `Region ${anchor.regionId}`
  }
  return useAtlasStore.getState().layers[`shell:${anchor.shell}`]?.name ?? anchor.shell.toUpperCase()
}

function sameObject(anchor: AnnotationAnchor, target: AnnotationAnchor) {
  if (anchor.type !== 'object' || target.type !== 'object' || anchor.objectKind !== target.objectKind) return false
  if (anchor.objectKind === 'region' && target.objectKind === 'region') {
    return anchor.regionId === target.regionId && anchor.partitionBinding === target.partitionBinding
  }
  return anchor.objectKind === 'shell' && target.objectKind === 'shell'
    && anchor.shell === target.shell && anchor.shellBinding === target.shellBinding
}

export function toggleComments() {
  const annotations = useAnnotationStore.getState()
  if (annotations.commentMode) { annotations.setCommentMode(false); return }
  const anchor = anchorForSelection()
  if (anchor) {
    const existing = annotations.document.annotations.find((annotation) => sameObject(annotation.anchor, anchor))
    if (existing) annotations.openThread(existing.id)
    else annotations.createAnnotation(anchor, objectDisplayName(anchor) ?? '')
    return
  }
  annotations.setCommentMode(true)
}
