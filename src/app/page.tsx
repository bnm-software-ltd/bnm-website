import { Brand } from '@/components/Brand'
import { LegalLine } from '@/components/LegalLine'
import { site } from '@/lib/site'

import styles from './page.module.css'

/**
 * Holding page, live while the full site is built. The copy is a draft.
 */
export default function HoldingPage() {
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <span className={styles.wordmark}>
          <Brand />
        </span>
        <span className={styles.place}>
          {site.city}, {site.country}
        </span>
      </header>

      <main className={styles.main}>
        <h1 className={styles.statement}>
          <span>Websites,</span> <span>apps and</span> <span>games.</span>
        </h1>

        <div className={styles.intro}>
          <p>
            I&rsquo;m {site.founder}, a software developer in {site.city}. <Brand /> is my studio,
            and the full site is being built.
          </p>
          <p>
            Until it&rsquo;s up, email is the best way to reach me:{' '}
            <a href={`mailto:${site.email}`}>{site.email}</a>
          </p>
        </div>
      </main>

      <footer className={styles.legal}>
        <LegalLine />
      </footer>
    </div>
  )
}
