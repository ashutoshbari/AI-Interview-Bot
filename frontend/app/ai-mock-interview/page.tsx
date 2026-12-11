import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'AI Mock Interview Online | ASHVANCE TECH',
  description:
    'Take an AI mock interview online with ASHVANCE TECH Smart Interview AI. Experience natural voice conversation, dynamic follow-up questions, and structured scoring.',
  path: '/ai-mock-interview',
  keywords: [
    'AI Mock Interview',
    'AI Mock Interview Online',
    'Online Mock Interview Platform',
    'AI Interview Platform',
  ],
});

export default function AiMockInterviewPage() {
  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-12">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'AI Mock Interview', path: '/ai-mock-interview' },
        ])}
      />

      <header className="space-y-5">
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-widest bg-purple-500/10 text-purple-400 border border-purple-500/25">
          REAL-TIME VOICE &amp; VIDEO MOCK INTERVIEWS
        </span>
        <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[var(--text-primary)] leading-tight">
          AI Mock Interview Online
        </h1>
        <p className="text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed max-w-3xl">
          Go beyond static question banks. ASHVANCE TECH delivers live, conversational AI mock interviews that listen to your answers, ask context-aware follow-ups, and evaluate your readiness across engineering and communication dimensions.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/#start-interview-form" className="btn-primary px-6 py-3.5 rounded-xl text-sm font-bold">
            Launch Mock Interview ➔
          </Link>
          <Link href="/technical-interview-preparation" className="btn-secondary px-6 py-3.5 rounded-xl text-sm font-bold">
            View Technical Tracks
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="glass-card p-6 border border-[var(--border)] space-y-2.5">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Conversational Interview Experience
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Built with neural talking-head video, natural Indian-English neural voice synthesis, and hands-free microphone listening with smart pause detection so you can think naturally without getting cut off.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-2.5">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Dynamic Follow-Up Questions
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Each prompt responds to what you actually said—mirroring key architectural details you mentioned and probing trade-offs, scalability, or edge cases just like a live technical round.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-2.5">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Technical Interview Preparation
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Calibrated for Software Engineers, Frontend, Backend, Full Stack, Data Science, and DevOps &amp; Cloud roles—grounded directly in your uploaded resume.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-2.5">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Candidate Performance Assessment
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Receive weighted scoring out of 100 across Technical Depth, Clarity, Problem Solving, and Communication, paired with an actionable coaching roadmap and PDF scorecard.
          </p>
        </div>
      </section>

      <section className="glass-card p-7 border border-[var(--border)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Ready to test your interview skills?
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Upload your resume on the homepage and start your AI mock interview in minutes.
          </p>
        </div>
        <Link href="/#start-interview-form" className="btn-primary px-6 py-3 rounded-xl text-xs font-bold shrink-0">
          Start Free Practice ➔
        </Link>
      </section>
    </div>
  );
}
