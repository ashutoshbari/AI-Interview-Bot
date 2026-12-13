'use client';

import { useEffect, useState, useCallback } from 'react';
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

interface AnalyticsSummary {
  total_candidates: number;
  verified_candidates: number;
  completed_interviews: number;
  in_progress_interviews: number;
  failed_interviews: number;
  average_score: number;
  completion_rate: number;
  position_distribution: Array<{ position: string; count: number; avg_score: number | null }>;
}

interface CandidateDetail {
  candidate: Record<string, any>;
  resume_extraction: Record<string, any> | null;
  jd_analysis: Record<string, any> | null;
  transcript: Array<Record<string, any>>;
  coding_submissions?: Array<Record<string, any>>;
  proctoring_events: Array<Record<string, any>>;
  recordings: Array<Record<string, any>>;
}

const STATUS_STYLE: Record<string, string> = {
  COMPLETED: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
  IN_PROGRESS: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30',
  FAILED: 'bg-red-500/15 text-red-500 border-red-500/30',
  PAUSED_PROCTORING: 'bg-red-500/15 text-red-500 border-red-500/30',
  NOT_STARTED: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
};

const TOKEN_KEY = 'ashvance_admin_token';

export default function DashboardPage() {
  const [token, setToken] = useState<string>('');
  const [authMode, setAuthMode] = useState<'otp' | 'password'>('otp');
  const [adminEmail, setAdminEmail] = useState('ashutoshbariofficial@gmail.com');
  const [adminPassword, setAdminPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authMsg, setAuthMsg] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [candidates, setCandidates] = useState<CandidateItem[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<CandidateDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? sessionStorage.getItem(TOKEN_KEY) || '' : '';
    if (saved) setToken(saved);
  }, []);

  const loadDashboard = useCallback(
    async (authToken: string) => {
      if (!authToken) return;
      setLoading(true);
      setError('');
      try {
        const headers = { Authorization: `Bearer ${authToken}` };
        const params = new URLSearchParams({ limit: '100' });
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (statusFilter) params.set('status', statusFilter);

        const [candRes, analyticsRes] = await Promise.all([
          api.get<CandidateItem[]>(`/api/admin/candidates?${params.toString()}`, { headers }),
          api.get<AnalyticsSummary>('/api/admin/analytics', { headers }),
        ]);
        setCandidates(candRes.data || []);
        setAnalytics(analyticsRes.data || null);
      } catch (err: any) {
        if (err?.response?.status === 401 || err?.response?.status === 403) {
          sessionStorage.removeItem(TOKEN_KEY);
          setToken('');
          setAuthMsg('Session expired. Please sign in again.');
        } else {
          setError('Unable to load candidate records from the backend.');
        }
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, statusFilter]
  );

  useEffect(() => {
    if (token) loadDashboard(token);
  }, [token, loadDashboard]);

  const handleRequestOtp = async () => {
    setAuthLoading(true);
    setAuthMsg('');
    try {
      const res = await api.post('/api/admin/request-otp', { email: adminEmail.trim() });
      setOtpSent(true);
      setAuthMsg(res.data?.message || 'Verification code sent to your admin email.');
    } catch (err: any) {
      setAuthMsg(err?.response?.data?.detail || 'Failed to send admin OTP.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthMsg('');
    try {
      const res = await api.post('/api/admin/verify-otp', {
        email: adminEmail.trim(),
        otp_code: otpCode.trim(),
      });
      const jwt = res.data?.access_token;
      if (jwt) {
        sessionStorage.setItem(TOKEN_KEY, jwt);
        setToken(jwt);
      }
    } catch (err: any) {
      setAuthMsg(err?.response?.data?.detail || 'Invalid OTP code.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthMsg('');
    try {
      const res = await api.post('/api/admin/login', {
        email: adminEmail.trim(),
        password: adminPassword,
      });
      const jwt = res.data?.access_token;
      if (jwt) {
        sessionStorage.setItem(TOKEN_KEY, jwt);
        setToken(jwt);
      }
    } catch (err: any) {
      setAuthMsg(err?.response?.data?.detail || 'Invalid administrator credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await api.get<CandidateDetail>(`/api/admin/candidates/${id}/detail`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setSelectedDetail(res.data);
    } catch {
      setError('Failed to load candidate detail.');
    }
  };

  const exportCsv = () => {
    const header = ['ID', 'Name', 'Email', 'Mobile', 'Position', 'Status', 'Score', 'Created At'];
    const rows = candidates.map((c) => [
      c.id,
      `"${(c.name || '').replace(/"/g, '""')}"`,
      c.email || '',
      c.mobile || '',
      `"${(c.position || '').replace(/"/g, '""')}"`,
      c.status,
      c.total_score ?? '',
      c.created_at,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ashvance_tech_candidates.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!token) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center px-4 py-12 relative z-10">
        <div className="glass-card max-w-md w-full p-7 sm:p-8 border border-[var(--border)] space-y-5">
          <div>
            <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[var(--accent-cyan)]">
              ASHVANCE TECH • ADMIN RBAC
            </span>
            <h1 className="text-2xl font-black text-[var(--text-primary)] mt-1">Administrator Sign In</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Restricted to authorized ASHVANCE TECH administrator ({adminEmail}).
            </p>
          </div>

          <div className="flex gap-2 p-1 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setAuthMode('otp')}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${
                authMode === 'otp' ? 'bg-indigo-600 text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              Email OTP
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('password')}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${
                authMode === 'password' ? 'bg-indigo-600 text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              Password
            </button>
          </div>

          {authMode === 'otp' ? (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div>
                <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-secondary)]">
                  Admin Email
                </label>
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="input-field text-sm mt-1"
                  required
                />
              </div>
              {!otpSent ? (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={handleRequestOtp}
                  className="btn-primary w-full py-2.5 text-sm font-bold rounded-xl"
                >
                  {authLoading ? 'Sending...' : 'Send Admin Verification Code'}
                </button>
              ) : (
                <>
                  <div>
                    <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-secondary)]">
                      6-Digit OTP Code
                    </label>
                    <input
                      type="text"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="input-field text-sm mt-1 tracking-widest font-mono"
                      placeholder="123456"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="btn-primary w-full py-2.5 text-sm font-bold rounded-xl"
                  >
                    {authLoading ? 'Verifying...' : 'Verify & Open Dashboard'}
                  </button>
                </>
              )}
            </form>
          ) : (
            <form onSubmit={handlePasswordLogin} className="space-y-3">
              <div>
                <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-secondary)]">
                  Admin Email
                </label>
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="input-field text-sm mt-1"
                  required
                />
              </div>
              <div>
                <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-secondary)]">
                  Password
                </label>
                <input
                  type="password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="input-field text-sm mt-1"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="btn-primary w-full py-2.5 text-sm font-bold rounded-xl"
              >
                {authLoading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          )}

          {authMsg && (
            <p className="text-xs font-medium text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
              {authMsg}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 relative z-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-mono font-bold uppercase tracking-widest text-[var(--secondary)]">
            ASHVANCE TECH • Admin Operations
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)] tracking-tight mt-1">
            Candidate &amp; Interview Analytics Dashboard
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="px-4 py-2 text-xs font-bold rounded-full border border-[var(--border)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)]"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem(TOKEN_KEY);
              setToken('');
            }}
            className="px-4 py-2 text-xs font-bold rounded-full border border-red-500/30 text-red-400 hover:bg-red-500/10"
          >
            Sign Out
          </button>
          <Link href="/" className="btn-primary px-5 py-2 text-xs font-bold rounded-full shadow-lg">
            + New Interview
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Candidates', val: analytics?.total_candidates ?? candidates.length },
          { label: 'Verified', val: analytics?.verified_candidates ?? 0 },
          { label: 'Completed', val: analytics?.completed_interviews ?? 0 },
          { label: 'In Progress', val: analytics?.in_progress_interviews ?? 0 },
          { label: 'Avg Score', val: analytics?.average_score ? `${analytics.average_score}/100` : '—' },
          { label: 'Completion Rate', val: `${analytics?.completion_rate ?? 0}%` },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-card p-4 border border-[var(--border)]">
            <span className="text-[10px] font-mono text-[var(--text-muted)] uppercase">{kpi.label}</span>
            <p className="text-2xl font-black text-[var(--text-primary)] mt-1">{kpi.val}</p>
          </div>
        ))}
      </div>

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3 items-center">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search candidate name, email, or mobile..."
          className="input-field text-sm flex-1 min-w-[220px]"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field text-sm w-44"
        >
          <option value="">All Statuses</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="IN_PROGRESS">IN_PROGRESS</option>
          <option value="NOT_STARTED">NOT_STARTED</option>
          <option value="FAILED">FAILED</option>
          <option value="PAUSED_PROCTORING">PAUSED_PROCTORING</option>
        </select>
        <button
          type="button"
          onClick={() => loadDashboard(token)}
          className="px-4 py-2.5 text-xs font-bold rounded-xl bg-indigo-600 text-white"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400">{error}</div>
      )}

      {/* Candidates Table */}
      <div className="glass-card border border-[var(--border)] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono uppercase">
            <tr>
              <th className="p-3">Candidate</th>
              <th className="p-3">Position</th>
              <th className="p-3">Status</th>
              <th className="p-3">Score</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {loading ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-[var(--text-muted)]">
                  Loading candidate records...
                </td>
              </tr>
            ) : candidates.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-[var(--text-muted)]">
                  No candidate records found.
                </td>
              </tr>
            ) : (
              candidates.map((c) => (
                <tr key={c.id} className="hover:bg-[var(--surface-hover)]/50">
                  <td className="p-3">
                    <div className="font-bold text-[var(--text-primary)]">{c.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {c.email || 'No email'} • {c.mobile || ''}
                    </div>
                  </td>
                  <td className="p-3 font-medium">{c.position || 'Software Engineer'}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                        STATUS_STYLE[c.status] || 'border-[var(--border)]'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="p-3 font-bold">
                    {typeof c.total_score === 'number' ? `${c.total_score}/100` : '—'}
                  </td>
                  <td className="p-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openDetail(c.id)}
                      className="px-3 py-1 rounded-lg bg-[var(--surface-hover)] border border-[var(--border)] font-semibold"
                    >
                      Inspect
                    </button>
                    {c.status === 'COMPLETED' && (
                      <a
                        href={getPdfUrl(c.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1 rounded-lg bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 font-semibold"
                      >
                        PDF
                      </a>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Candidate Detail Modal */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="glass-card max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black text-[var(--text-primary)]">
                  {selectedDetail.candidate.name}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {selectedDetail.candidate.position} • {selectedDetail.candidate.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="px-3 py-1 rounded-lg border border-[var(--border)] text-xs font-bold"
              >
                Close
              </button>
            </div>

            {selectedDetail.jd_analysis && (
              <div className="p-3 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] text-xs space-y-1">
                <div className="font-bold">
                  Resume–JD Match: {selectedDetail.jd_analysis.match_score ?? 'N/A'}%
                </div>
                <div>
                  Matching: {(selectedDetail.jd_analysis.matching_skills || []).join(', ') || 'None'}
                </div>
                <div>
                  Missing: {(selectedDetail.jd_analysis.missing_skills || []).join(', ') || 'None'}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-mono font-bold uppercase text-[var(--text-muted)]">
                Interview Transcript ({selectedDetail.transcript.length})
              </h3>
              {selectedDetail.transcript.map((t, i) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] text-xs space-y-1"
                >
                  <div className="font-bold">
                    Q{t.order}: {t.question}
                  </div>
                  <div className="text-[var(--text-secondary)]">A: {t.answer || '[Unanswered]'}</div>
                  <div className="text-[11px] text-[var(--accent-cyan)]">
                    Tech: {t.technical_score ?? '—'}/10 | Comm: {t.communication_score ?? '—'}/10
                  </div>
                </div>
              ))}
            </div>

            {selectedDetail.coding_submissions && selectedDetail.coding_submissions.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-mono font-bold uppercase text-[var(--accent-cyan)]">
                  Coding Submissions ({selectedDetail.coding_submissions.length})
                </h3>
                {selectedDetail.coding_submissions.map((cs, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-[var(--surface-hover)] border border-cyan-500/25 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                      <span>
                        {cs.problem_title} ({String(cs.language || '').toUpperCase()})
                      </span>
                      <span className="text-cyan-400">
                        {cs.passed_cases ?? 0}/{cs.total_cases ?? 0} Passed • Score: {cs.score ?? '—'}/100
                      </span>
                    </div>
                    {cs.time_complexity && (
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Complexity: {cs.time_complexity} / {cs.space_complexity || 'N/A'}
                      </div>
                    )}
                    {cs.feedback && (
                      <div className="text-[11px] text-[var(--text-secondary)]">{cs.feedback}</div>
                    )}
                    <pre className="p-2 rounded-lg bg-[#0b1120] text-slate-200 font-mono text-[10px] overflow-x-auto max-h-36">
                      <code>{cs.source_code}</code>
                    </pre>
                  </div>
                ))}
              </div>
            )}

            {selectedDetail.proctoring_events.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-xs font-mono font-bold uppercase text-amber-400">
                  Proctoring Events ({selectedDetail.proctoring_events.length})
                </h3>
                {selectedDetail.proctoring_events.map((ev, i) => (
                  <div key={i} className="text-xs text-[var(--text-secondary)]">
                    • [{ev.severity}] {ev.type} — {ev.details || 'Recorded'}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
