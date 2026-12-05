'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import api, { getPdfUrl } from '@/lib/api';

interface CandidateItem {
  id: number;
  name: string;
  email?: string;
  mobile?: string;
  position?: string;
  status: string;
  total_score?: number | null;
  secure_token?: string | null;
  created_at: string;
}

interface HealthSummary {
  server?: string;
  ai?: string;
  email?: string;
  sms?: string;
  database?: string;
}

const STATUS_STYLE: Record<string, string> = {
  COMPLETED: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
  IN_PROGRESS: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30',
  FAILED: 'bg-red-500/15 text-red-500 border-red-500/30',
  NOT_STARTED: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
};

export default function DashboardPage() {
  const [candidates, setCandidates] = useState<CandidateItem[]>([]);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [emailHealth, setEmailHealth] = useState<{ status?: string; smtp_connection?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadDashboard = async () => {
      setLoading(true);
      setError('');
      try {
        const [candRes, healthRes, emailRes] = await Promise.allSettled([
          api.get<CandidateItem[]>('/api/admin/candidates?limit=30'),
          api.get<HealthSummary>('/api/health'),
          api.get<{ status?: string; smtp_connection?: string }>('/api/email-health'),
        ]);

        if (candRes.status === 'fulfilled') {
          setCandidates(candRes.value.data || []);
        } else {
          setError('Unable to load candidate records from the backend.');
        }
        if (healthRes.status === 'fulfilled') setHealth(healthRes.value.data);
        if (emailRes.status === 'fulfilled') setEmailHealth(emailRes.value.data);
      } finally {
        setLoading(false);
      }
    };
    loadDashboard();
  }, []);

  const completedCount = candidates.filter((c) => c.status === 'COMPLETED').length;
  const scored = candidates.filter((c) => typeof c.total_score === 'number');
  const avgScore = scored.length
    ? Math.round(scored.reduce((acc, c) => acc + (c.total_score || 0), 0) / scored.length)
    : null;

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 relative z-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
            ASHVANCE TECH • Smart Interview AI
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)] tracking-tight mt-1">
            Candidate &amp; Operations Dashboard
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Live database interview records, scorecards, PDF reports, and system health.
          </p>
        </div>

        <Link
          href="/"
          className="btn-primary px-5 py-2.5 text-xs font-bold rounded-full shadow-lg"
        >
          + New Candidate Interview
        </Link>
      </div>

      {/* Summary & System Health Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-5 border border-[var(--border)]">
          <span className="text-xs font-mono text-[var(--text-muted)] uppercase">Total Candidates</span>
          <p className="text-3xl font-black text-[var(--text-primary)] mt-1">{candidates.length}</p>
        </div>
        <div className="glass-card p-5 border border-[var(--border)]">
          <span className="text-xs font-mono text-[var(--text-muted)] uppercase">Completed</span>
          <p className="text-3xl font-black text-emerald-500 mt-1">{completedCount}</p>
        </div>
        <div className="glass-card p-5 border border-[var(--border)]">
          <span className="text-xs font-mono text-[var(--text-muted)] uppercase">Average Score</span>
          <p className="text-3xl font-black text-[var(--secondary)] mt-1">
            {avgScore !== null ? `${avgScore}/100` : '—'}
          </p>
        </div>
        <div className="glass-card p-5 border border-[var(--border)] space-y-1.5">
          <span className="text-xs font-mono text-[var(--text-muted)] uppercase">Platform Health</span>
          <div className="text-xs space-y-1 text-[var(--text-secondary)]">
            <div className="flex justify-between">
              <span>API / AI</span>
              <span className="font-bold text-emerald-500">
                {health?.server === 'ok' && health?.ai === 'ok' ? 'Ready' : health?.server || 'Checking'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Email Service</span>
              <span className="font-bold text-[var(--text-primary)]">
                {emailHealth?.status === 'ready' ? 'Ready' : health?.email || 'Checking'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-sm text-red-500">
          {error}
        </div>
      )}

      {/* Candidate Table */}
      <div className="glass-card border border-[var(--border)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-hover)] text-[11px] font-mono uppercase text-[var(--text-muted)]">
                <th className="py-3.5 px-4">Candidate</th>
                <th className="py-3.5 px-4">Position</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Score</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--text-muted)] text-xs">
                    Loading candidate records...
                  </td>
                </tr>
              ) : candidates.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--text-muted)] text-xs">
                    No candidate records found yet.
                  </td>
                </tr>
              ) : (
                candidates.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[var(--text-primary)]">{c.name}</div>
                      {c.email && (
                        <div className="text-xs text-[var(--text-muted)]">{c.email}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      {c.position || 'Software Engineer'}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          STATUS_STYLE[c.status] || STATUS_STYLE.NOT_STARTED
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[var(--text-primary)]">
                      {typeof c.total_score === 'number' ? `${Math.round(c.total_score)}/100` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--text-muted)]">
                      {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {c.status === 'COMPLETED' ? (
                          <>
                            <Link
                              href={`/report?candidateId=${c.id}&name=${encodeURIComponent(c.name)}`}
                              className="px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-400 text-xs font-bold hover:bg-indigo-500/25"
                            >
                              Scorecard
                            </Link>
                            <a
                              href={getPdfUrl(c.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-500 text-xs font-bold hover:bg-emerald-500/25"
                            >
                              PDF
                            </a>
                          </>
                        ) : c.secure_token ? (
                          <Link
                            href={`/interview/${c.secure_token}`}
                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-500 text-xs font-bold hover:bg-cyan-500/25"
                          >
                            Resume Link
                          </Link>
                        ) : (
                          <Link
                            href={`/interview?candidateId=${c.id}&name=${encodeURIComponent(c.name)}`}
                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-500 text-xs font-bold hover:bg-cyan-500/25"
                          >
                            Open
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
