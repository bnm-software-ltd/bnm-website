import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import type { ReactNode } from 'react'

import { markSizes, shareAlt, shareSize } from '@/lib/brand-images'
import { palette } from '@/lib/palette'
import { site } from '@/lib/site'

import '@/styles/tokens.css'
import '@/styles/base.css'

// One variable family with weight and width axes. The width axis is what
// the opening headline animates along.
const archivo = localFont({
  src: '../fonts/archivo-variable-latin.woff2',
  variable: '--font-archivo',
  display: 'swap',
  weight: '100 900',
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
})

const title = `${site.name}. ${site.tagline}`

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: title,
    template: `%s | ${site.name}`,
  },
  description: site.description,
  alternates: { canonical: '/' },
  icons: {
    icon: [{ url: '/mark.png', type: 'image/png', sizes: `${markSizes.icon}x${markSizes.icon}` }],
    apple: [
      { url: '/mark-180.png', type: 'image/png', sizes: `${markSizes.apple}x${markSizes.apple}` },
    ],
  },
  openGraph: {
    type: 'website',
    siteName: site.name,
    locale: 'en_GB',
    url: '/',
    title,
    description: site.description,
    images: [{ url: '/share.png', type: 'image/png', alt: shareAlt, ...shareSize }],
  },
  twitter: { card: 'summary_large_image' },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: palette.paper },
    { media: '(prefers-color-scheme: dark)', color: palette.night },
  ],
}

const organisation = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: site.name,
  legalName: site.legalName,
  url: site.url,
  email: site.email,
  founder: { '@type': 'Person', name: site.founder },
  address: {
    '@type': 'PostalAddress',
    addressLocality: site.city,
    addressCountry: 'GB',
  },
  sameAs: [site.social.github],
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB" className={archivo.variable}>
      <body>
        {children}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organisation) }}
        />
      </body>
    </html>
  )
}
