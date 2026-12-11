import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'How Smart Interview AI Works | ASHVANCE TECH',
  description:
    'See how ASHVANCE TECH Smart Interview AI works from candidate registration and resume upload to OTP verification, live AI interview, evaluation, and PDF scorecard.',
  path: '/how-it-works',
  keywords: [
    'How AI Mock Interviews Work',
    'ASHVANCE TECH Smart Interview AI',
    'AI Interview Platform',
  ],
});

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Candidate Registration',
    detail: 'Enter your name, contact details, and target engineering or technical role on the onboarding form.',
  },
  {
    step: '02',
    title: 'Resume Upload & Parsing',
    detail: 'Upload a PDF, DOC, or DOCX resume. Our backend extracts your projects, stack, and experience so questions stay tailored to your background.',
  },
  {
    step: '03',
    title: 'Email OTP Verification',
    detail: 'Confirm your identity with a 6-digit verification code sent to your email before entering the live interview studio.',
  },
  {
    step: '04',
    title: 'AI-Powered Live Interview',
    detail: 'Converse in real time with Ananya Sharma across 7 structured stages—greeting, background, project deep dive, technical, problem solving, behavioral, and closing.',
  },
  {
    step: '05',
    title: 'Automated Multi-Dimensional Evaluation',
    detail: 'Each response is assessed across Technical Accuracy, Clarity, Depth, and Communication.',
  },
  {
    step: '06',
    title: 'Executive Performance Report',
    detail: 'Review your composite scorecard, strengths, growth areas, coaching roadmap, and downloadable PDF assessment report.',
  },
];

export default function HowItWorksPage() {
  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-12">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'How It Works', path: '/how-it-works' },
        ])}
      />

      <header className="space-y-4">
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-widest bg-indigo-500/10 text-indigo-400 border border-indigo-500/25">
          PLATFORM WORKFLOW
        </span>
        <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[var(--text-primary)]">
          How ASHVANCE TECH Smart Interview AI Works
        </h1>
        <p className="text-base sm:text-lg text-[var(--text-secondary)] max-w-3xl leading-relaxed">
          From resume upload to executive scorecard in six transparent steps.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {WORKFLOW_STEPS.map((item) => (
          <div key={item.step} className="glass-card p-6 border border-[var(--border)] space-y-2">
            <span className="text-xs font-mono font-black text-[var(--secondary)]">
              STEP {item.step}
            </span>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">{item.title}</h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{item.detail}</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-3">
        <Link href="/#start-interview-form" className="btn-primary px-6 py-3.5 rounded-xl text-sm font-bold">
          Start Your Interview ➔
        </Link>
        <Link href="/online-interview-practice" className="btn-secondary px-6 py-3.5 rounded-xl text-sm font-bold">
          Learn About Online Practice
        </Link>
      </div>
    </div>
  );
}
