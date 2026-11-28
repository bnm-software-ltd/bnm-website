import { site } from '@/lib/site'

/**
 * The company details a UK limited company has to show on its website:
 * registered name, place of registration, company number and registered
 * office. Number and office print once they are set in site.config.ts.
 */
export function LegalLine() {
  const { legalName, legal } = site

  return (
    <p>
      {legalName} is a company registered in {legal.registeredIn}
      {legal.companyNumber ? `, number ${legal.companyNumber}` : null}.
      {legal.registeredOffice ? ` Registered office: ${legal.registeredOffice}.` : null}
    </p>
  )
}
