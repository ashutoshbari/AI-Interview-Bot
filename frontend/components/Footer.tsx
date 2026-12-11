'use client';

import Image from 'next/image';
import Link from 'next/link';

export default function Footer() {
  return (
    <footer className="w-full relative z-10 mt-auto border-t border-[var(--border)] bg-[var(--surface)] backdrop-blur-xl py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          {/* Brand Identity & Logo */}
          <Link href="/" className="flex items-center gap-4">
            <div className="bg-white p-1.5 rounded-xl shadow-sm border border-slate-200 dark:border-white/10 flex items-center justify-center">
              <Image
                src="/ashvance_logo.png"
                alt="ASHVANCE TECH Logo"
                width={110}
                height={32}
                className="object-contain h-7 w-auto"
              />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-black tracking-tight text-[var(--text-primary)]">
                ASHVANCE TECH
              </span>
              <span className="text-xs font-semibold text-[var(--secondary)]">
                Smart Interview AI
              </span>
            </div>
          </Link>

          {/* Public SEO Navigation Links */}
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-[var(--text-secondary)]"
          >
            <Link href="/online-interview-practice" className="hover:text-[var(--text-primary)] transition">
              Online Interview Practice
            </Link>
            <Link href="/ai-mock-interview" className="hover:text-[var(--text-primary)] transition">
              AI Mock Interview
            </Link>
            <Link href="/technical-interview-preparation" className="hover:text-[var(--text-primary)] transition">
              Technical Prep
            </Link>
            <Link href="/interview-preparation" className="hover:text-[var(--text-primary)] transition">
              Prep Guides
            </Link>
            <Link href="/how-it-works" className="hover:text-[var(--text-primary)] transition">
              How It Works
            </Link>
            <Link href="/about-us" className="hover:text-[var(--text-primary)] transition">
              About Us
            </Link>
            <Link href="/contact-us" className="hover:text-[var(--text-primary)] transition">
              Contact
            </Link>
            <Link href="/privacy-policy" className="hover:text-[var(--text-primary)] transition">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[var(--text-primary)] transition">
              Terms
            </Link>
          </nav>
        </div>

        <div className="pt-6 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Innovation for the Future. • Intelligent Hiring. Smarter Interviews.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            © {new Date().getFullYear()} ASHVANCE TECH. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
