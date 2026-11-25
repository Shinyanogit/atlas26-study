import type { PlanePoint } from './plane'
import type { SectionPolyline } from './contours'

export const SECTION_VIEW_MARGIN_PX = 28

export const SECTION_SCREEN_CONVENTION = {
  uSign: -1,
  vSign: -1,
  positiveU: 'left',
  positiveV: 'up',
} as const

export interface SectionViewFit {
  scalePxPerMm: number
  offsetX: number
  offsetY: number
  width: number
  height: number
  margin: number
}

export interface SectionViewTransform {
  zoom: number
  panX: number
  panY: number
}

function finitePositive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be finite and positive`)
}

export function fitSectionPoints(
  points: readonly PlanePoint[],
  width: number,
  height: number,
  margin = SECTION_VIEW_MARGIN_PX,
): SectionViewFit {
  finitePositive(width, 'Section view width')
  finitePositive(height, 'Section view height')
  if (!Number.isFinite(margin) || margin < 0 || margin * 2 >= Math.min(width, height)) {
    throw new Error('Section view margin must fit inside the viewport')
  }

  if (points.length === 0) {
    return {
      scalePxPerMm: 1,
      offsetX: width / 2,
      offsetY: height / 2,
      width,
      height,
      margin,
    }
  }

  let minU = Infinity
  let maxU = -Infinity
  let minV = Infinity
  let maxV = -Infinity
  points.forEach(({ u, v }) => {
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      throw new Error('Section point coordinates must be finite')
    }
    minU = Math.min(minU, u)
    maxU = Math.max(maxU, u)
    minV = Math.min(minV, v)
    maxV = Math.max(maxV, v)
  })

  const usableWidth = width - margin * 2
  const usableHeight = height - margin * 2
  const extentU = maxU - minU
  const extentV = maxV - minV
  const scaleU = extentU > 0 ? usableWidth / extentU : Infinity
  const scaleV = extentV > 0 ? usableHeight / extentV : Infinity
  const finiteScales = [scaleU, scaleV].filter(Number.isFinite)
  const scalePxPerMm = finiteScales.length > 0 ? Math.min(...finiteScales) : 1
  const centerU = (minU + maxU) / 2
  const centerV = (minV + maxV) / 2

  return {
    scalePxPerMm,
    offsetX: width / 2 - SECTION_SCREEN_CONVENTION.uSign * centerU * scalePxPerMm,
    offsetY: height / 2 - SECTION_SCREEN_CONVENTION.vSign * centerV * scalePxPerMm,
    width,
    height,
    margin,
  }
}

export function sectionPointToScreen(point: PlanePoint, fit: SectionViewFit) {
  return {
    x: SECTION_SCREEN_CONVENTION.uSign * point.u * fit.scalePxPerMm + fit.offsetX,
    y: SECTION_SCREEN_CONVENTION.vSign * point.v * fit.scalePxPerMm + fit.offsetY,
  }
}

export function screenToSectionPoint(
  point: { x: number; y: number },
  fit: SectionViewFit,
): PlanePoint {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error('Section screen coordinates must be finite')
  }
  finitePositive(fit.scalePxPerMm, 'Section view scale')
  return {
    u: (point.x - fit.offsetX) / (SECTION_SCREEN_CONVENTION.uSign * fit.scalePxPerMm),
    v: (point.y - fit.offsetY) / (SECTION_SCREEN_CONVENTION.vSign * fit.scalePxPerMm),
  }
}

export function transformSectionFit(
  base: SectionViewFit,
  { zoom, panX, panY }: SectionViewTransform,
): SectionViewFit {
  finitePositive(zoom, 'Section view zoom')
  if (!Number.isFinite(panX) || !Number.isFinite(panY)) {
    throw new Error('Section view pan must be finite')
  }
  return {
    ...base,
    scalePxPerMm: base.scalePxPerMm * zoom,
    offsetX: base.width / 2 + (base.offsetX - base.width / 2) * zoom + panX,
    offsetY: base.height / 2 + (base.offsetY - base.height / 2) * zoom + panY,
  }
}

export function sectionPolylineToPath(polyline: SectionPolyline, fit: SectionViewFit) {
  const commands = polyline.pointsUV.map((point, index) => {
    const screen = sectionPointToScreen(point, fit)
    return `${index === 0 ? 'M' : 'L'}${screen.x.toFixed(2)} ${screen.y.toFixed(2)}`
  })
  if (polyline.closed && polyline.pointsUV.length > 2) commands.push('Z')
  return commands.join(' ')
}

export function chooseGridSpacingMm(scalePxPerMm: number) {
  finitePositive(scalePxPerMm, 'Section view scale')
  const targetMm = 42 / scalePxPerMm
  const magnitude = 10 ** Math.floor(Math.log10(targetMm))
  const normalized = targetMm / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * magnitude
}
