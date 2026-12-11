import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';
import { PREP_ARTICLES } from '@/data/articles';

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const staticRoutes: Array<{
    path: string;
    changeFrequency: 'daily' | 'weekly' | 'monthly';
    priority: number;
  }> = [
    { path: '/', changeFrequency: 'weekly', priority: 1.0 },
    { path: '/online-interview-practice', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/ai-mock-interview', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/technical-interview-preparation', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/interview-preparation', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/how-it-works', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/about-us', changeFrequency: 'monthly', priority: 0.7 },
    { path: '/contact-us', changeFrequency: 'monthly', priority: 0.6 },
    { path: '/privacy-policy', changeFrequency: 'monthly', priority: 0.4 },
    { path: '/terms', changeFrequency: 'monthly', priority: 0.4 },
  ];

  const articleRoutes = PREP_ARTICLES.map((article) => ({
    url: `${SITE_URL}/interview-preparation/${article.slug}`,
    lastModified: now,
    changeFrequency: 'monthly' as const,
    priority: 0.75,
  }));

  return [
    ...staticRoutes.map((r) => ({
      url: r.path === '/' ? SITE_URL : `${SITE_URL}${r.path}`,
      lastModified: now,
      changeFrequency: r.changeFrequency,
      priority: r.priority,
    })),
    ...articleRoutes,
  ];
}
