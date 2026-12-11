import type { Metadata } from 'next';

export const SITE_URL = 'https://frontend-nine-tau-65.vercel.app';
export const BRAND_NAME = 'ASHVANCE TECH';
export const PRODUCT_NAME = 'Smart Interview AI';
export const DEFAULT_TITLE = 'ASHVANCE TECH | AI Online Interview Practice & Mock Interviews';
export const DEFAULT_DESCRIPTION =
  'Practice technical and HR interviews online with ASHVANCE TECH Smart Interview AI. Experience AI-powered mock interviews, resume-based questions, real-time voice interaction, and personalized performance reports.';

export interface PageSeoInput {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  type?: 'website' | 'article';
}

export function buildPageMetadata({
  title,
  description,
  path,
  keywords = [],
  type = 'website',
}: PageSeoInput): Metadata {
  const canonicalUrl = path === '/' ? SITE_URL : `${SITE_URL}${path}`;
  return {
    title,
    description,
    keywords: [
      'ASHVANCE TECH',
      'Smart Interview AI',
      'Online Interview Practice',
      'AI Interview Practice',
      'AI Mock Interview',
      ...keywords,
    ],
    alternates: {
      canonical: canonicalUrl,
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
      type,
      siteName: `${BRAND_NAME} — ${PRODUCT_NAME}`,
      title,
      description,
      url: canonicalUrl,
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
      title,
      description,
      images: [`${SITE_URL}/ashvance_logo.png`],
    },
  };
}

export function getOrganizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: BRAND_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/ashvance_logo.png`,
    description:
      'ASHVANCE TECH builds Smart Interview AI, an online AI mock interview and technical interview practice platform.',
  };
}

export function getWebSiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: `${BRAND_NAME} — ${PRODUCT_NAME}`,
    alternateName: 'ASHVANCE TECH Online Interview Practice',
    url: SITE_URL,
    inLanguage: 'en',
  };
}

export function getSoftwareApplicationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: `${BRAND_NAME} ${PRODUCT_NAME}`,
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web Browser',
    url: SITE_URL,
    description: DEFAULT_DESCRIPTION,
    creator: {
      '@type': 'Organization',
      name: BRAND_NAME,
      url: SITE_URL,
    },
    featureList: [
      'Resume-based interview question generation',
      'Real-time conversational AI voice and video interview',
      'Adaptive technical and HR interview stages',
      'Automated candidate evaluation and PDF scorecard',
    ],
  };
}

export function getBreadcrumbSchema(items: Array<{ name: string; path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.path === '/' ? SITE_URL : `${SITE_URL}${item.path}`,
    })),
  };
}
