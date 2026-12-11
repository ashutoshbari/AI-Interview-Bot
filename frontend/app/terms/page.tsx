import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Terms of Service | ASHVANCE TECH Smart Interview AI',
  description:
    'Review the Terms of Service for using ASHVANCE TECH Smart Interview AI, including acceptable use, candidate integrity, and AI-assisted evaluation.',
  path: '/terms',
  keywords: ['ASHVANCE TECH Terms of Service', 'Smart Interview AI Terms'],
});

export default function TermsPage() {
  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-8">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Terms of Service', path: '/terms' },
        ])}
      />

      <header className="space-y-2">
        <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
          LEGAL &amp; TERMS
        </span>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-[var(--text-primary)]">
          Terms of Service
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          ASHVANCE TECH — Smart Interview AI
        </p>
      </header>

      <div className="glass-card p-6 sm:p-8 border border-[var(--border)] space-y-6 text-sm text-[var(--text-secondary)] leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">1. Platform Purpose</h2>
          <p>
            ASHVANCE TECH Smart Interview AI provides AI-powered mock interviews, online technical and HR interview practice, and structured candidate assessment scorecards.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">2. Acceptable Use &amp; Integrity</h2>
          <p>
            Users must provide accurate registration details and authentic resumes, and must not attempt to abuse API endpoints, bypass OTP verification, or disrupt platform availability. During proctored sessions, tab-switch notices may be logged.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">3. AI-Generated Feedback</h2>
          <p>
            Interview questions, scores, and coaching suggestions are generated using automated AI models for practice and assessment support. They are intended as structured guidance rather than a guarantee of employment.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">4. Questions</h2>
          <p>
            For questions regarding these terms, see our{' '}
            <Link href="/contact-us" className="text-[var(--secondary)] font-semibold hover:underline">
              Contact Us
            </Link>{' '}
            page.
          </p>
        </section>
      </div>
    </div>
  );
}
