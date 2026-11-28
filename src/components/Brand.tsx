import { site } from '@/lib/site'

type Props = {
  /** Which form of the name to print. Defaults to the trading name. */
  form?: 'name' | 'legal' | 'short'
}

/**
 * Prints the business name from site.config.ts. Copy and components use
 * this, never the name as text, so a rename only touches the config.
 */
export function Brand({ form = 'name' }: Props) {
  if (form === 'legal') return <>{site.legalName}</>
  if (form === 'short') return <>{site.shortName}</>
  return <>{site.name}</>
}
