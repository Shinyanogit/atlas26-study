import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { BrandMark } from './BrandMark'

const VEIL_MARK_PX = 128
const HOLD_MS = 1500
const FLY_MS = 560

export function HomeIntro({ onFinished }: { onFinished: () => void }) {
  const [phase, setPhase] = useState<'hidden' | 'visible' | 'leaving'>('hidden')
  const [destination, setDestination] = useState<CSSProperties>({})
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { onFinished(); return }
    const mark = document.querySelector('.brand-home-button svg')?.getBoundingClientRect()
    if (!mark) { onFinished(); return }
    setDestination({
      '--intro-x': `${mark.x + mark.width / 2 - window.innerWidth / 2}px`,
      '--intro-y': `${mark.y + mark.height / 2 - window.innerHeight / 2}px`,
      '--intro-scale': `${mark.width / VEIL_MARK_PX}`,
    } as CSSProperties)
    setPhase('visible')
    const leave = window.setTimeout(() => setPhase('leaving'), HOLD_MS)
    const done = window.setTimeout(() => { setPhase('hidden'); onFinished() }, HOLD_MS + FLY_MS)
    return () => { window.clearTimeout(leave); window.clearTimeout(done) }
  }, [onFinished])
  if (phase === 'hidden') return null
  return (
    <div className={`brand-veil brand-veil--intro ${phase === 'leaving' ? 'is-leaving' : ''}`} style={destination} aria-hidden="true">
      <div className="brand-veil__mark">
        <BrandMark variant="veil" showTitle={false} animated />
      </div>
    </div>
  )
}
