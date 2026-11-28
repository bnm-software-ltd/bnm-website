import type { Metadata } from 'next'
import Link from 'next/link'

import styles from './not-found.module.css'

export const metadata: Metadata = {
  title: 'Page not found',
}

export default function NotFound() {
  return (
    <main className={styles.page}>
      <h1 className={styles.heading}>Nothing lives at this address.</h1>
      <p>
        <Link href="/">Go to the front page</Link>
      </p>
    </main>
  )
}
