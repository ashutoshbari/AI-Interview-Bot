import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Online Interview Practice with AI | ASHVANCE TECH',
  description:
    'Practice technical and HR interviews online with ASHVANCE TECH Smart Interview AI. Get resume-based questions, real-time voice interaction, and detailed performance reports.',
  path: '/online-interview-practice',
  keywords: [
    'Online Interview Practice',
    'AI Interview Practice',
    'Resume Based Interview Questions',
    'HR Interview Practice',
    'ASHVANCE TECH Online Interview',
  ],
});

export default function OnlineInterviewPracticePage() {
  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-12">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Online Interview Practice', path: '/online-interview-practice' },
        ])}
      />

      <header className="space-y-5">
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-widest bg-cyan-500/10 text-cyan-400 border border-cyan-500/25">
          ASHVANCE TECH • Smart Interview AI
        </span>
        <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[var(--text-primary)] leading-tight">
          Online Interview Practice with AI
        </h1>
        <p className="text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed max-w-3xl">
          Prepare for real engineering and HR interviews through structured, voice-first online interview practice. Upload your resume and speak naturally with Ananya Sharma—our AI technical interviewer—while receiving instant, structured feedback.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/#start-interview-form" className="btn-primary px-6 py-3.5 rounded-xl text-sm font-bold">
            Start AI Interview ➔
          </Link>
          <Link href="/how-it-works" className="btn-secondary px-6 py-3.5 rounded-xl text-sm font-bold">
            See How It Works
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            How Online Interview Practice Works
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Register with your target role and resume, verify your email with a 6-digit OTP, and enter a live browser-based interview room. No software downloads are required—your microphone and browser deliver a realistic conversational session.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Benefits of Practising with AI
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Practising with AI removes scheduling friction, lets you rehearse technical explanations aloud anytime, and highlights gaps in clarity, architectural depth, and communication before you face human hiring panels.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Resume-Based Interview Questions
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Smart Interview AI parses your PDF or DOCX resume to ask personalized questions about your listed languages, frameworks, databases, and engineering projects—just like a real senior interviewer.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            Technical &amp; HR Interview Practice
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Every session moves smoothly through greeting, background, project deep dive, technical fundamentals, problem solving, behavioral scenarios, and closing questions.
          </p>
        </div>
      </section>

      <section className="glass-card p-7 border border-[var(--border)] space-y-4">
        <h2 className="text-2xl font-bold text-[var(--text-primary)]">
          Interview Feedback &amp; Performance Reports
        </h2>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
          After completing your session, ASHVANCE TECH generates an executive scorecard breaking down your Technical Accuracy, Clarity, Depth, and Communication scores alongside strengths, growth areas, and a downloadable PDF report.
        </p>
        <div className="flex flex-wrap gap-4 pt-2 text-xs font-bold">
          <Link href="/ai-mock-interview" className="text-[var(--secondary)] hover:underline">
            Explore AI Mock Interviews ➔
          </Link>
          <Link href="/technical-interview-preparation" className="text-[var(--secondary)] hover:underline">
            Technical Interview Preparation ➔
          </Link>
          <Link href="/interview-preparation" className="text-[var(--secondary)] hover:underline">
            Read Interview Prep Guides ➔
          </Link>
        </div>
      </section>
    </div>
  );
}
