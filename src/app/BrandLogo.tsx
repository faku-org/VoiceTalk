import { BRANDS, type Brand } from './brandMarks'

/** The original mark of a brand, in the text colour. Decorative: the name always sits next to it. */
export function BrandLogo({
  brand,
  className = 'size-4',
}: {
  brand: Brand
  className?: string
}) {
  const mark = BRANDS[brand]
  return (
    <svg
      viewBox={mark.viewBox}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <g transform={mark.transform}>
        {mark.paths.map((d) => (
          <path key={d.slice(0, 24)} d={d} />
        ))}
      </g>
    </svg>
  )
}
