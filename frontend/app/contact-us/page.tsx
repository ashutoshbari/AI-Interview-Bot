import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Contact ASHVANCE TECH | Smart Interview AI',
  description:
    'Contact ASHVANCE TECH regarding Smart Interview AI, online interview practice, technical support, or candidate assessment inquiries.',
  path: '/contact-us',
  keywords: ['Contact ASHVANCE TECH', 'ASHVANCE TECH Support', 'Smart Interview AI'],
});

export default function ContactUsPage() {
  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-10">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Contact Us', path: '/contact-us' },
        ])}
      />

      <header className="space-y-3">
        <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
          GET IN TOUCH
        </span>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-[var(--text-primary)]">
          Contact ASHVANCE TECH
        </h1>
        <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
          Have questions about ASHVANCE TECH Smart Interview AI, candidate verification, or technical interview practice? Reach us directly through our verified email channel below.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Official Email</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            For platform support, interview link help, or product inquiries:
          </p>
          <a
            href="mailto:Ashutoshbariofficial@gmail.com"
            className="inline-block text-sm font-mono font-bold text-[var(--secondary)] hover:underline break-all"
          >
            Ashutoshbariofficial@gmail.com
          </a>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Platform Links</h2>
          <ul className="space-y-2 text-sm">
            <li>
              <Link href="/#start-interview-form" className="font-semibold text-[var(--secondary)] hover:underline">
                Start AI Interview Practice ➔
              </Link>
            </li>
            <li>
              <Link href="/how-it-works" className="font-semibold text-[var(--secondary)] hover:underline">
                How Smart Interview AI Works ➔
              </Link>
            </li>
            <li>
              <Link href="/privacy-policy" className="font-semibold text-[var(--secondary)] hover:underline">
                Privacy Policy ➔
              </Link>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
