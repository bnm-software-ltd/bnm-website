import { LegalLine } from '@/components/LegalLine'
import { site } from '@/lib/site'

import styles from './SiteFooter.module.css'

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <p className={styles.lead}>Have something you want built?</p>
      <a className={styles.email} href={`mailto:${site.email}`}>
        {site.email}
      </a>

      <div className={styles.small}>
        <LegalLine />
        <p>
          {site.city}, {site.country}
        </p>
        <a href={site.social.github}>GitHub</a>
      </div>
    </footer>
  )
}
