import { markPath, markSize } from '@/lib/mark'

type Props = {
  className?: string
}

/** The logo mark, flat. Decorative: the name is always printed nearby. */
export function Mark({ className }: Props) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${markSize.width} ${markSize.height}`}
      aria-hidden="true"
      focusable="false"
    >
      <path d={markPath} fill="currentColor" fillRule="evenodd" />
    </svg>
  )
}
