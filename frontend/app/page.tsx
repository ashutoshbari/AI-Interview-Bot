import type { Metadata } from 'next';
import Link from 'next/link';
import HomeRegistrationClient from '@/components/HomeRegistrationClient';
import { buildPageMetadata } from '@/lib/seo';
import { PREP_ARTICLES } from '@/data/articles';

export const metadata: Metadata = buildPageMetadata({
  title: 'ASHVANCE TECH | AI Online Interview Practice & Mock Interviews',
  description:
    'Practice technical and HR interviews online with ASHVANCE TECH Smart Interview AI. Experience AI-powered mock interviews, resume-based questions, real-time voice interaction, and personalized performance reports.',
  path: '/',
  keywords: [
    'Ashvance Tech',
    'Ashvance Tech Online Interview',
    'Ashvance Tech Interview Practice',
    'Online Mock Interview Platform',
    'Free AI Interview Practice',
    'Resume Based AI Interview',
  ],
});

export default function HomePage() {
  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-14 space-y-16">
      {/* Interactive Hero & Candidate Registration */}
      <HomeRegistrationClient />

      {/* Platform Capabilities & Pipeline Overview */}
      <section className="space-y-6 pt-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
              END-TO-END ASSESSMENT PIPELINE
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)] tracking-tight mt-1">
              Inside the ASHVANCE TECH Smart Interview AI Studio
            </h2>
          </div>
          <Link
            href="/how-it-works"
            className="text-xs font-bold text-[var(--secondary)] hover:underline"
          >
            Explore full workflow ➔
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              step: '01',
              title: 'Resume Intelligence',
              desc: 'Extracts skills, experience, and flagship projects from PDF/DOCX resumes to personalize every interview question.',
              accent: 'from-purple-500/20 to-indigo-500/10 border-purple-500/25',
            },
            {
              step: '02',
              title: '6-Digit OTP Security',
              desc: 'Identity-verified candidate onboarding via automated email OTP verification and secure interview sessions.',
              accent: 'from-cyan-500/20 to-sky-500/10 border-cyan-500/25',
            },
            {
              step: '03',
              title: 'Live AI Voice & Video Interview',
              desc: 'Ananya Sharma conducts a 7-stage conversational interview with adaptive follow-up questions and smart pause detection.',
              accent: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/25',
            },
            {
              step: '04',
              title: 'Executive Scorecard & PDF',
              desc: 'Instant weighted scoring across technical depth, clarity, problem solving, and communication with downloadable PDF export.',
              accent: 'from-amber-500/20 to-orange-500/10 border-amber-500/25',
            },
          ].map((card) => (
            <div
              key={card.step}
              className={`glass-card p-5 border bg-gradient-to-br ${card.accent} space-y-2.5`}
            >
              <span className="text-xs font-mono font-black text-[var(--secondary)]">
                STEP {card.step}
              </span>
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {card.title}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {card.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* SEO Hub: Core Practice Tracks */}
      <section className="space-y-6">
        <div className="space-y-2">
          <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
            INTERVIEW PRACTICE PLATFORM
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)] tracking-tight">
            Practice Technical, Coding &amp; HR Interviews Online
          </h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-3xl leading-relaxed">
            Whether you are preparing for software engineering, Python, Java, SQL, AI/ML, or behavioral rounds, ASHVANCE TECH helps you rehearse realistic conversations and measure improvement.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              title: 'Online Interview Practice',
              desc: 'Learn how resume-grounded AI interviews help candidates build confidence across technical and HR rounds.',
              href: '/online-interview-practice',
              cta: 'Explore Online Practice',
            },
            {
              title: 'AI Mock Interview',
              desc: 'Experience live conversational follow-ups, real-time voice interaction, and objective multi-metric scoring.',
              href: '/ai-mock-interview',
              cta: 'Try AI Mock Interview',
            },
            {
              title: 'Technical Interview Preparation',
              desc: 'Review sample questions and concepts for Python, Java, SQL, backend, frontend, and AI/ML interviews.',
              href: '/technical-interview-preparation',
              cta: 'Browse Tech Tracks',
            },
          ].map((track) => (
            <Link
              key={track.href}
              href={track.href}
              className="glass-card p-6 border border-[var(--border)] hover:border-[var(--border-focus)] transition-all flex flex-col justify-between gap-4 group"
            >
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-cyan)] transition-colors">
                  {track.title}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {track.desc}
                </p>
              </div>
              <span className="text-xs font-bold text-[var(--secondary)]">
                {track.cta} ➔
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured Interview Preparation Articles */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
              INTERVIEW PREPARATION GUIDES
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)] tracking-tight mt-1">
              Original Study Guides &amp; Top Interview Questions
            </h2>
          </div>
          <Link
            href="/interview-preparation"
            className="text-xs font-bold text-[var(--secondary)] hover:underline"
          >
            View all 8 guides ➔
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PREP_ARTICLES.slice(0, 4).map((article) => (
            <Link
              key={article.slug}
              href={`/interview-preparation/${article.slug}`}
              className="glass-card p-5 border border-[var(--border)] hover:border-[var(--border-focus)] transition-all flex flex-col justify-between gap-3 group"
            >
              <div className="space-y-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--secondary)]">
                  {article.category} • {article.readTime}
                </span>
                <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-cyan)] transition-colors leading-snug">
                  {article.title}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] line-clamp-3 leading-relaxed">
                  {article.summary}
                </p>
              </div>
              <span className="text-[11px] font-bold text-[var(--secondary)]">
                Read guide ➔
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
