import { anchorStatus } from './bindings'
import { anchorLabel, type PlaneFrame, type PlaneLocation } from './schema'
import type { AnnotationState } from './store'
import { uvShiftForFrame } from './surface'
import type { CutPlane, PlanePoint } from '../cut/plane'
import { sectionPointToScreen, type SectionViewFit } from '../cut/sectionView'
import type { ViewerGeometry } from '../types'

export const SECTION_MATCH_TOLERANCE_MM = 0.5
const SVG = 'http://www.w3.org/2000/svg'

export function frameMatchesPlane(frame: PlaneFrame, plane: CutPlane) {
  const same = (a: readonly number[], b: { x: number; y: number; z: number }) => Math.hypot(a[0] - b.x, a[1] - b.y, a[2] - b.z) <= 1e-6
  if (!same(frame.n, plane.n) || !same(frame.u, plane.u) || !same(frame.v, plane.v)) return false
  const along = (frame.origin[0] - plane.origin.x) * plane.n.x
    + (frame.origin[1] - plane.origin.y) * plane.n.y
    + (frame.origin[2] - plane.origin.z) * plane.n.z
  return Math.abs(along) <= SECTION_MATCH_TOLERANCE_MM
}

function toPlanePoints(frame: PlaneFrame, plane: CutPlane, points: readonly PlaneLocation[]): PlanePoint[] {
  const [du, dv] = uvShiftForFrame(frame, plane)
  return points.map((point) => ({ u: point.uv[0] + du, v: point.uv[1] + dv }))
}

function element<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string>) {
  const node = document.createElementNS(SVG, name)
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value))
  return node
}

function drawShape(
  group: SVGGElement,
  points: PlanePoint[],
  closed: boolean,
  fit: SectionViewFit,
  modifier: '' | 'is-selected' | 'is-draft',
  annotationId: string | null,
  label: string | null,
) {
  const screen = points.map((point) => sectionPointToScreen(point, fit))
  const data: Record<string, string> = annotationId ? { 'data-annotation-id': annotationId } : {}
  if (screen.length > 1) {
    const coordinates = screen.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
    group.append(element(closed ? 'polygon' : 'polyline', { points: coordinates, class: `section-annotation section-annotation__shape ${modifier}`, ...data }))
  }

  screen.slice(0, 1).forEach((point, index) => {
    group.append(element('circle', {
      cx: point.x.toFixed(1),
      cy: point.y.toFixed(1),
      r: index === 0 ? '4.5' : '3',
      class: `section-annotation section-annotation__point ${modifier}`,
      ...data,
    }))
  })

  if (modifier === 'is-selected' && !closed && screen.length > 1 && annotationId) {
    ([['start', screen[0]], ['end', screen[screen.length - 1]]] as const).forEach(([handle, point]) => {
      group.append(element('circle', {
        cx: point.x.toFixed(1), cy: point.y.toFixed(1), r: '6',
        class: 'section-annotation__handle', 'data-annotation-id': annotationId, 'data-handle': handle,
      }))
    })
  }
  if (label && screen.length > 0) {
    const text = element('text', { x: (screen[0].x + 8).toFixed(1), y: (screen[0].y - 8).toFixed(1), class: `section-annotation section-annotation__label ${modifier}`, ...data })
    text.textContent = label
    group.append(text)
  }
}

export function drawSectionAnnotations(
  group: SVGGElement | null,
  plane: CutPlane,
  fit: SectionViewFit,
  state: Pick<AnnotationState, 'document' | 'bindings' | 'draft' | 'selectedId' | 'drag' | 'dragPreview'>,
  geometry: ViewerGeometry,
) {
  if (!group) return
  group.replaceChildren()
  state.document.annotations.forEach((annotation) => {
    const anchor = state.drag?.id === annotation.id && state.dragPreview ? state.dragPreview : annotation.anchor
    if (anchor.type !== 'cutPlanePoint' && anchor.type !== 'cutPlanePath') return
    if (!frameMatchesPlane(anchor.frame, plane)) return
    if (anchorStatus(anchor, state.bindings, geometry).state !== 'bound') return
    const selected = annotation.id === state.selectedId
    const points = anchor.type === 'cutPlanePoint' ? [anchor.point] : anchor.points
    const label = annotation.name || anchorLabel(anchor)
    drawShape(
      group,
      toPlanePoints(anchor.frame, plane, points),
      anchor.type === 'cutPlanePath' && anchor.closed,
      fit,
      selected ? 'is-selected' : '',
      annotation.id,
      label,
    )
  })
  const draft = state.draft
  if (draft?.kind === 'plane' && frameMatchesPlane(draft.frame, plane)) {
    drawShape(group, toPlanePoints(draft.frame, plane, draft.points), false, fit, 'is-draft', null, null)
  }
}
