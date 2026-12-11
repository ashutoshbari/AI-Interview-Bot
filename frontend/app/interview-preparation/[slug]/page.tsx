import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import JsonLd from '@/components/JsonLd';
import { PREP_ARTICLES, getArticleBySlug } from '@/data/articles';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export function generateStaticParams() {
  return PREP_ARTICLES.map((article) => ({
    slug: article.slug,
  }));
}

export function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Metadata {
  const article = getArticleBySlug(params.slug);
  if (!article) {
    return buildPageMetadata({
      title: 'Article Not Found | ASHVANCE TECH',
      description: 'Interview preparation guide not found.',
      path: '/interview-preparation',
    });
  }
  return buildPageMetadata({
    title: article.seoTitle,
    description: article.description,
    path: `/interview-preparation/${article.slug}`,
    keywords: article.keywords,
    type: 'article',
  });
}

export default function PrepArticlePage({
  params,
}: {
  params: { slug: string };
}) {
  const article = getArticleBySlug(params.slug);
  if (!article) {
    notFound();
  }

  return (
    <article className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-10">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Interview Preparation', path: '/interview-preparation' },
          { name: article.title, path: `/interview-preparation/${article.slug}` },
        ])}
      />

      <header className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--secondary)] font-bold">
          <Link href="/interview-preparation" className="hover:underline">
            Interview Preparation
          </Link>
          <span>/</span>
          <span>{article.category}</span>
          <span>•</span>
          <span>{article.readTime}</span>
        </div>
        <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-[var(--text-primary)] leading-tight">
          {article.title}
        </h1>
        <p className="text-base text-[var(--text-secondary)] leading-relaxed">
          {article.summary}
        </p>
      </header>

      <div className="space-y-8">
        {article.sections.map((section) => (
          <section
            key={section.heading}
            className="glass-card p-6 sm:p-8 border border-[var(--border)] space-y-5"
          >
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
              {section.heading}
            </h2>
            {section.intro && (
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {section.intro}
              </p>
            )}
            {section.paragraphs?.map((p, i) => (
              <p key={i} className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {p}
              </p>
            ))}
            {section.items && (
              <div className="space-y-3.5">
                {section.items.map((item) => (
                  <div
                    key={item.title}
                    className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1.5"
                  >
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      <section className="glass-card p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Practice These Questions Live with Smart Interview AI
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Upload your resume on ASHVANCE TECH and test your spoken answers in real time.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          {article.relatedLinks.map((lnk) => (
            <Link
              key={lnk.href}
              href={lnk.href}
              className="btn-primary px-4 py-2.5 rounded-xl text-xs font-bold"
            >
              {lnk.label} ➔
            </Link>
          ))}
        </div>
      </section>
    </article>
  );
}
