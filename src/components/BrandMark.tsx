import { useId } from 'react'

interface BrandMarkProps {
  showTitle?: boolean
  variant?: 'toolbar' | 'hero' | 'veil'
  animated?: boolean
}

const rows = [
  { y: 5, count: 4, x: 7, width: 12.5 },
  { y: 16, count: 6, x: 4, width: 9.35 },
  { y: 27, count: 6, x: 4, width: 9.35 },
  { y: 38, count: 5, x: 7, width: 10 },
  { y: 49, count: 3, x: 18, width: 10 },
  { y: 60, count: 2, x: 24, width: 10 },
]

export function BrandMark({ showTitle = true, variant = 'toolbar', animated = false }: BrandMarkProps) {
  const clipId = `heart-26-clip-${useId()}`
  let region = 0
  return (
    <div className={`brand-lockup brand-lockup--${variant} ${animated ? 'is-animated' : ''}`} aria-label="Atlas26">
      <svg viewBox="0 0 64 72" role="img" aria-label="Heart divided into 26 regions">
        <defs>
          <clipPath id={clipId}>
            <path d="M32 70C27 62 6 49 4 27C2 13 11 4 22 5C28 5 31 9 32 13C34 9 38 5 44 5C55 4 63 13 60 28C57 47 38 62 32 70Z" />
          </clipPath>
        </defs>
        <g>
          {rows.flatMap((row, rowIndex) =>
            Array.from({ length: row.count }, (_, index) => {
              const id = region
              region += 1
              const center = row.x + index * row.width + row.width / 2
              const isLeft = center < 32
              const palette = isLeft
                ? ['#581C87', '#6B21A8', '#7E22CE', '#9333EA', '#A855F7']
                : ['#7F1D1D', '#991B1B', '#B91C1C', '#DC2626', '#EF4444']
              return (
                <rect
                  key={`${rowIndex}-${index}`}
                  className="brand-region"
                  clipPath={`url(#${clipId})`}
                  x={row.x + index * row.width}
                  y={row.y}
                  width={row.width}
                  height="11"
                  fill={palette[(id + rowIndex) % palette.length]}
                  stroke="#0B0D10"
                  strokeWidth="1.25"
                  style={{
                    '--region-index': id,
                    '--scatter-x': `${(center - 32) * 0.55}px`,
                    '--scatter-y': `${(row.y + 5.5 - 36) * 0.55}px`,
                    '--settle-x': `${(center - 32) * -0.08}px`,
                    '--settle-y': `${(row.y + 5.5 - 36) * -0.08}px`,
                    '--scatter-r': `${((id % 5) - 2) * 3}deg`,
                  } as React.CSSProperties}
                />
              )
            }),
          )}
        </g>
        <path
          className="brand-outline"
          d="M32 70C27 62 6 49 4 27C2 13 11 4 22 5C28 5 31 9 32 13C34 9 38 5 44 5C55 4 63 13 60 28C57 47 38 62 32 70Z"
          fill="none"
          stroke="rgba(230,233,239,0.82)"
          strokeWidth="1.4"
        />
      </svg>
      {showTitle && <span className="brand-lockup__title">Atlas<b>26</b></span>}
    </div>
  )
}
