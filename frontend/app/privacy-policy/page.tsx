import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Privacy Policy | ASHVANCE TECH Smart Interview AI',
  description:
    'Read the ASHVANCE TECH Smart Interview AI Privacy Policy covering candidate data handling, resume processing, OTP verification, microphone permissions, and scorecards.',
  path: '/privacy-policy',
  keywords: ['ASHVANCE TECH Privacy Policy', 'Smart Interview AI Privacy'],
});

export default function PrivacyPolicyPage() {
  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-8">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Privacy Policy', path: '/privacy-policy' },
        ])}
      />

      <header className="space-y-2">
        <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
          LEGAL &amp; PRIVACY
        </span>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-[var(--text-primary)]">
          Privacy Policy
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          ASHVANCE TECH — Smart Interview AI
        </p>
      </header>

      <div className="glass-card p-6 sm:p-8 border border-[var(--border)] space-y-6 text-sm text-[var(--text-secondary)] leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">1. Information We Collect</h2>
          <p>
            When you register for an interview session on ASHVANCE TECH Smart Interview AI, we collect the information you submit on the onboarding form: your name, email address, mobile number, target role, and uploaded resume file (PDF, DOC, or DOCX).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">2. Resume Processing &amp; Interview Generation</h2>
          <p>
            Uploaded resumes are parsed solely to extract relevant technical skills, project context, and experience so the AI interviewer can generate personalized questions and evaluate responses fairly.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">3. Microphone &amp; Speech Permissions</h2>
          <p>
            Live voice interviews request browser microphone permission only when you participate in voice mode. Spoken audio is transcribed to text for interview turn-taking; you may mute your microphone or respond via text at any time.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">4. OTP Verification &amp; Session Security</h2>
          <p>
            We send a one-time 6-digit verification code to your email to verify identity before starting an interview. Private interview rooms, OTP verification pages, and candidate scorecards are excluded from search engine indexing (`noindex`).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">5. Contact</h2>
          <p>
            For privacy or data removal inquiries, please contact{' '}
            <a href="mailto:Ashutoshbariofficial@gmail.com" className="text-[var(--secondary)] font-semibold hover:underline">
              Ashutoshbariofficial@gmail.com
            </a>{' '}
            or visit our <Link href="/contact-us" className="text-[var(--secondary)] font-semibold hover:underline">Contact page</Link>.
          </p>
        </section>
      </div>
    </div>
  );
}
