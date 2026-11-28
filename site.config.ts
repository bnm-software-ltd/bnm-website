/**
 * The one place the business name, domain and contact details live.
 *
 * Renaming the business is an edit to this file plus a domain swap.
 * `pnpm check:brand` fails if any of the names or the domain below
 * appear as text anywhere else in the repo.
 */

export type SiteConfig = {
  /** Trading name, as shown in the wordmark and page titles. */
  name: string
  /** Registered company name, used in the legal line. */
  legalName: string
  /** Short form, used for the favicon initial. */
  shortName: string
  domain: string
  url: string
  email: string
  founder: string
  city: string
  country: string
  /** One line saying what the studio makes. */
  tagline: string
  description: string
  legal: {
    registeredIn: string
    /** From Companies House. Required on the live site. */
    companyNumber: string | null
    /** From Companies House. Required on the live site. */
    registeredOffice: string | null
  }
  social: {
    github: string
  }
}

const domain = 'bnm.software'

export const site: SiteConfig = {
  name: 'BNM Software',
  legalName: 'BNM Software Ltd',
  shortName: 'BNM',
  domain,
  url: `https://${domain}`,
  email: `bradley@${domain}`,
  founder: 'Bradley Morrison',
  city: 'Dundee',
  country: 'Scotland',
  tagline: 'Websites, apps and games.',
  description:
    'The studio of Bradley Morrison, a software developer in Dundee who builds websites, apps and games.',
  legal: {
    registeredIn: 'Scotland',
    companyNumber: null,
    registeredOffice: null,
  },
  social: {
    github: 'https://github.com/bnm-software-ltd',
  },
}
