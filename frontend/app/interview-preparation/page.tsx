import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { PREP_ARTICLES } from '@/data/articles';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Interview Preparation Guides & Questions | ASHVANCE TECH',
  description:
    'Original interview preparation guides from ASHVANCE TECH: Top 50 Python & SQL interview questions, AI/ML prep, HR tips, project storytelling, and software engineering roadmaps.',
  path: '/interview-preparation',
  keywords: [
    'Interview Preparation Online',
    'Python Interview Questions',
    'SQL Interview Questions',
    'Software Engineer Interview Preparation',
    'HR Interview Practice',
  ],
});

export default function InterviewPreparationHubPage() {
  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-12">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Interview Preparation', path: '/interview-preparation' },
        ])}
      />

      <header className="space-y-4">
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-widest bg-cyan-500/10 text-cyan-400 border border-cyan-500/25">
          ASHVANCE TECH KNOWLEDGE HUB
        </span>
        <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[var(--text-primary)]">
          Interview Preparation Guides &amp; Question Banks
        </h1>
        <p className="text-base sm:text-lg text-[var(--text-secondary)] max-w-3xl leading-relaxed">
          Study curated technical and behavioral guides, then put your answers into practice with a live AI mock interview.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {PREP_ARTICLES.map((article) => (
          <Link
            key={article.slug}
            href={`/interview-preparation/${article.slug}`}
            aria-label={article.title}
            className="glass-card p-6 border border-[var(--border)] hover:border-[var(--border-focus)] transition-all flex flex-col justify-between gap-4 group"
          >
            <div className="space-y-2.5">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--secondary)]">
                {article.category} • {article.readTime}
              </span>
              <h2 className="text-xl font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-cyan)] transition-colors">
                {article.title}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {article.summary}
              </p>
            </div>
            <span className="text-xs font-bold text-[var(--secondary)]">
              Read full article ➔
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
