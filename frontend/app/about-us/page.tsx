import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, getBreadcrumbSchema } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'About ASHVANCE TECH | Smart Interview AI',
  description:
    'Learn about ASHVANCE TECH and Smart Interview AI—our mission to make realistic, resume-personalized AI technical and HR interview practice accessible worldwide.',
  path: '/about-us',
  keywords: ['ASHVANCE TECH', 'About ASHVANCE TECH', 'Smart Interview AI'],
});

export default function AboutUsPage() {
  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-10">
      <JsonLd
        data={getBreadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'About Us', path: '/about-us' },
        ])}
      />

      <header className="flex flex-col sm:flex-row sm:items-center gap-6">
        <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm w-fit shrink-0">
          <Image
            src="/ashvance_logo.png"
            alt="ASHVANCE TECH Official Logo"
            width={160}
            height={48}
            className="object-contain h-10 w-auto"
          />
        </div>
        <div className="space-y-2">
          <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
            COMPANY &amp; PRODUCT
          </span>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-[var(--text-primary)]">
            About ASHVANCE TECH
          </h1>
        </div>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">Who We Are</h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            <strong>ASHVANCE TECH</strong> builds intelligent hiring and interview readiness technology. Our flagship product, <strong>Smart Interview AI</strong>, helps candidates practice realistic technical and behavioral interviews online while delivering structured candidate assessments.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">Our Mission</h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Great engineers often struggle in interviews simply because they lack realistic, interactive practice. Our mission—<em>Intelligent Hiring. Smarter Interviews.</em>—is to make conversational, resume-grounded interview preparation accessible anytime.
          </p>
        </div>

        <div className="glass-card p-6 border border-[var(--border)] space-y-3 md:col-span-2">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">Technology &amp; Innovation</h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Smart Interview AI combines PDF/DOCX resume parsing, adaptive conversational LLMs, neural talking-head WebRTC video, natural voice synthesis, hands-free voice activity detection, and multi-dimensional evaluation into one seamless browser studio.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/#start-interview-form" className="btn-primary px-5 py-3 rounded-xl text-xs font-bold">
              Start AI Interview ➔
            </Link>
            <Link href="/how-it-works" className="btn-secondary px-5 py-3 rounded-xl text-xs font-bold">
              Explore Platform Workflow
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
