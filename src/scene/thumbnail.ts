import { isStorableThumbnail } from '../localFiles/catalog'

export interface ThumbnailRequest { id: string; nonce: number }

export const THUMBNAIL_FIRST_ATTEMPT_MS = 500
export const THUMBNAIL_RETRY_MS = 350

export const THUMBNAIL_MAX_ATTEMPTS = 80
export const THUMBNAIL_SIZE = 320

export const MIN_CONTENT_RATIO = 0.01

interface CanvasSource { width: number; height: number }

function backgroundLike(r: number, g: number, b: number): boolean {

  return Math.abs(r - 0x0b) <= 6 && Math.abs(g - 0x0d) <= 6 && Math.abs(b - 0x10) <= 6
}

export function contentRatio(pixels: Uint8ClampedArray): number {
  let drawn = 0
  const total = pixels.length / 4
  for (let i = 0; i < pixels.length; i += 4) {
    if (!backgroundLike(pixels[i], pixels[i + 1], pixels[i + 2])) drawn += 1
  }
  return total === 0 ? 0 : drawn / total
}

export function captureThumbnail(
  source: CanvasImageSource & CanvasSource,
  size = THUMBNAIL_SIZE,
): string | null {
  if (!source.width || !source.height) return null
  const side = Math.min(source.width, source.height)
  const target = document.createElement('canvas')
  target.width = size
  target.height = size
  const context = target.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(
    source,
    (source.width - side) / 2, (source.height - side) / 2, side, side,
    0, 0, size, size,
  )
  let ratio = 0
  try { ratio = contentRatio(context.getImageData(0, 0, size, size).data) }
  catch { return null }
  if (ratio < MIN_CONTENT_RATIO) return null
  const encoded = target.toDataURL('image/jpeg', 0.72)
  return isStorableThumbnail(encoded) ? encoded : null
}
