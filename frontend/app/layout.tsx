import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import '@/app/globals.css';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import BackgroundAI from '@/components/BackgroundAI';
import JsonLd from '@/components/JsonLd';
import {
  BRAND_NAME,
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  PRODUCT_NAME,
  SITE_URL,
  getOrganizationSchema,
  getSoftwareApplicationSchema,
  getWebSiteSchema,
} from '@/lib/seo';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#060b16' },
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: '%s',
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: `${BRAND_NAME} ${PRODUCT_NAME}`,
  authors: [{ name: BRAND_NAME, url: SITE_URL }],
  creator: BRAND_NAME,
  publisher: BRAND_NAME,
  keywords: [
    'ASHVANCE TECH',
    'ASHVANCE TECH Smart Interview AI',
    'ASHVANCE TECH Online Interview',
    'Online Interview Practice',
    'AI Interview Practice',
    'AI Mock Interview',
    'Online Mock Interview Platform',
    'Technical Interview Preparation',
    'Resume Based AI Interview',
  ],
  manifest: '/manifest.json',
  icons: {
    icon: '/ashvance_logo.png',
    shortcut: '/ashvance_logo.png',
    apple: '/ashvance_logo.png',
  },
  alternates: {
    canonical: SITE_URL,
  },
  verification: {
    google: '6M_b5jPWtREgb-InvPs1tDT8gVYhVdDruDtvN6F2fPE',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
      'max-video-preview': -1,
    },
  },
  openGraph: {
    type: 'website',
    siteName: `${BRAND_NAME} — ${PRODUCT_NAME}`,
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    url: SITE_URL,
    locale: 'en_US',
    images: [
      {
        url: `${SITE_URL}/ashvance_logo.png`,
        width: 512,
        height: 512,
        alt: 'ASHVANCE TECH Smart Interview AI Logo',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [`${SITE_URL}/ashvance_logo.png`],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`dark ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <JsonLd
          data={[
            getOrganizationSchema(),
            getWebSiteSchema(),
            getSoftwareApplicationSchema(),
          ]}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                const t = localStorage.getItem('ashvance_theme') || 
                  (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
                if (t === 'light') {
                  document.documentElement.classList.add('light');
                  document.documentElement.classList.remove('dark');
                } else {
                  document.documentElement.classList.add('dark');
                  document.documentElement.classList.remove('light');
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="font-sans antialiased min-h-screen flex flex-col relative bg-[var(--bg-primary)] text-[var(--text-primary)] transition-colors duration-300">
        <BackgroundAI />
        <Header />
        <main className="flex-1 relative z-10 w-full">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
