import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Technical Interview Preparation | Python, Java, SQL & AI/ML | ASHVANCE TECH',
  description:
    'Prepare for Python, Java, SQL, software engineering, AI/ML, data science, backend, and frontend interviews with sample questions and AI practice at ASHVANCE TECH.',
  path: '/technical-interview-preparation',
  keywords: [
    'Technical Interview Preparation',
    'Practice Technical Interview Online',
    'Software Engineer Interview Practice',
    'Python Interview Questions',
    'SQL Interview Questions',
  ],
});

const TECH_TRACKS = [
  {
    name: 'Python Interviews',
    focus: 'Memory management, GIL, asyncio, decorators, generators, FastAPI, and pytest.',
    sampleQ: 'When would you choose asyncio over multiprocessing in a Python backend service?',
    explanation: 'Use asyncio for high-concurrency I/O-bound workloads (HTTP calls, DB queries) and multiprocessing for CPU-bound computation that needs to bypass the GIL.',
  },
  {
    name: 'Java Interviews',
    focus: 'JVM internals, garbage collection, concurrency, Spring Boot, streams, and collections.',
    sampleQ: 'How does ConcurrentHashMap achieve thread safety without locking the entire map?',
    explanation: 'Modern Java ConcurrentHashMap uses lock-free CAS operations on bucket heads and fine-grained synchronized locks per bin during updates.',
  },
  {
    name: 'SQL & Database Interviews',
    focus: 'B-Tree indexing, EXPLAIN plans, window functions, ACID isolation levels, and N+1 fixes.',
    sampleQ: 'Why might a SQL query perform a full table scan even when an index exists on the column?',
    explanation: 'Functions on indexed columns, leading wildcards (LIKE "%term"), low selectivity, or implicit type casts prevent standard B-tree index usage.',
  },
  {
    name: 'Software Engineering & System Design',
    focus: 'API design, caching, queues, rate limiting, fault tolerance, and clean architecture.',
    sampleQ: 'How do you prevent cache stampedes when a hot key expires under heavy traffic?',
    explanation: 'Use request coalescing (singleflight), probabilistic early expiration, or background refresh with stale-while-revalidate.',
  },
  {
    name: 'AI / ML & Data Science Interviews',
    focus: 'Bias-variance, evaluation metrics, feature leakage, RAG pipelines, and LLM latency.',
    sampleQ: 'How do you evaluate and reduce hallucinations in a retrieval-augmented LLM system?',
    explanation: 'Improve chunking and hybrid retrieval quality, enforce grounded citations in prompts, and measure faithfulness and context recall automatically.',
  },
  {
    name: 'Backend & Frontend Engineering',
    focus: 'REST/WebRTC APIs, React rendering, Core Web Vitals, TypeScript safety, and state machines.',
    sampleQ: 'How do you keep a real-time React UI responsive while processing 60fps streams?',
    explanation: 'Keep high-frequency updates in mutable refs or canvas/WebGL loops instead of triggering React setState on every animation frame.',
  },
];

export default function TechnicalInterviewPreparationPage() {
  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-12">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Technical Interview Preparation', path: '/technical-interview-preparation' },
        ])}
      />

      <header className="space-y-5">
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-widest bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
          ROLE-SPECIFIC INTERVIEW TRACKS
        </span>
        <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[var(--text-primary)] leading-tight">
          Technical Interview Preparation
        </h1>
        <p className="text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed max-w-3xl">
          Sharpen your engineering answers across Python, Java, SQL, backend, frontend, data science, and AI/ML interviews. Review high-signal sample questions below, then practice explaining them live with Smart Interview AI.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/#start-interview-form" className="btn-primary px-6 py-3.5 rounded-xl text-sm font-bold">
            Practice Live Now ➔
          </Link>
          <Link href="/interview-preparation" className="btn-secondary px-6 py-3.5 rounded-xl text-sm font-bold">
            Browse 8 Study Guides
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {TECH_TRACKS.map((track) => (
          <article key={track.name} className="glass-card p-6 border border-[var(--border)] space-y-3">
            <h2 className="text-xl font-bold text-[var(--text-primary)]">{track.name}</h2>
            <p className="text-xs font-medium text-[var(--secondary)]">{track.focus}</p>
            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1.5">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Sample Question: {track.sampleQ}
              </p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {track.explanation}
              </p>
            </div>
          </article>
        ))}
      </section>

      <section className="glass-card p-7 border border-[var(--border)] space-y-4">
        <h2 className="text-2xl font-bold text-[var(--text-primary)]">
          Deep-Dive Question Banks
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm font-bold">
          <Link
            href="/interview-preparation/top-50-python-interview-questions-and-answers"
            className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-[var(--border-focus)] transition"
          >
            Top 50 Python Interview Questions &amp; Answers ➔
          </Link>
          <Link
            href="/interview-preparation/top-50-sql-interview-questions-and-answers"
            className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-[var(--border-focus)] transition"
          >
            Top 50 SQL Interview Questions &amp; Answers ➔
          </Link>
        </div>
      </section>
    </div>
  );
}
