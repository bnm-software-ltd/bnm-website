import { Brand } from '@/components/Brand'
import { site } from '@/lib/site'

import styles from './SiteHeader.module.css'

export function SiteHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.name}>
        <Brand />
      </p>
      <a className={styles.contact} href={`mailto:${site.email}`}>
        Get in touch
      </a>
    </header>
  )
}
