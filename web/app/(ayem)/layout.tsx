import type { Metadata, Viewport } from 'next'
import { DM_Sans, Manrope } from 'next/font/google'
import './ayem-living.css'

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans' })
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' })

export const metadata: Metadata = {
  title: 'Ayem Living — Moov Assist 2.0',
  description: 'Prototype interactif Moov Assist 2.0 : une interface vivante pour les services Moov Africa Gabon. Données et opérations entièrement fictives.',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f7f8f5', colorScheme: 'light' }

export default function AyemLivingLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body className={`${dmSans.variable} ${manrope.variable} antialiased`}>{children}</body>
    </html>
  )
}
