import { ANNOTATION_LIMITS } from './schema'
import { STROKE_SPACING_MM } from './stroke'

type Vec = number[]

export const TRIM_RADIUS_MM = 2

function distance(a: Vec, b: Vec) {
  let sum = 0
  for (let axis = 0; axis < a.length; axis += 1) sum += (a[axis] - b[axis]) ** 2
  return Math.sqrt(sum)
}

export function reshapeEnd<T>(
  points: readonly T[],
  end: 'start' | 'end',
  target: Vec,
  at: (point: T) => Vec,
  make: (coordinate: Vec) => T | null,
): T[] | null {
  const ordered = end === 'end' ? [...points] : [...points].reverse()
  let nearest = -1
  let best = Infinity
  ordered.forEach((point, index) => {
    const gap = distance(at(point), target)
    if (gap < best) { best = gap; nearest = index }
  })
  let result: T[]
  if (best <= TRIM_RADIUS_MM && nearest < ordered.length - 1) {
    result = ordered.slice(0, Math.max(nearest + 1, 2))
  } else {
    const last = at(ordered[ordered.length - 1])
    const steps = Math.max(1, Math.round(distance(last, target) / STROKE_SPACING_MM))
    const added: T[] = []
    for (let step = 1; step <= steps; step += 1) {
      const made = make(last.map((value, axis) => value + (target[axis] - value) * (step / steps)))
      if (made) added.push(made)
    }
    result = [...ordered, ...added].slice(0, ANNOTATION_LIMITS.maxPoints)
  }
  if (result.length < 2) return null
  return end === 'end' ? result : result.reverse()
}

export function translate(coordinate: Vec, delta: Vec) {
  return coordinate.map((value, axis) => value + delta[axis])
}
