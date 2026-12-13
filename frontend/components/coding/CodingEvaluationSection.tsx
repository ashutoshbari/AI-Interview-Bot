'use client';

import React from 'react';
import { Code2, CheckCircle2, XCircle, Clock, Cpu, Sparkles } from 'lucide-react';
import type { CodingEvaluationItem } from '@/lib/api';

export default function CodingEvaluationSection({
    evaluations,
}: {
    evaluations?: CodingEvaluationItem[];
}) {
    if (!evaluations || evaluations.length === 0) return null;

    return (
        <section className="space-y-4">
            <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-400">
                    <Code2 className="w-5 h-5" />
                </div>
                <div>
                    <h2 className="text-xl font-black text-[var(--text-primary)] tracking-tight">
                        Coding &amp; Problem-Solving Evaluation
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                        Sandboxed execution outcomes, algorithmic correctness, and complexity review
                    </p>
                </div>
            </div>

            {evaluations.map((item, idx) => (
                <div
                    key={`${item.problem_id || idx}`}
                    className="glass-card p-6 border border-cyan-500/25 space-y-5"
                >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                        <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-lg font-bold text-[var(--text-primary)]">
                                    {item.problem_title}
                                </h3>
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-400/30 uppercase">
                                    {item.language}
                                </span>
                            </div>
                            {item.problem_statement && (
                                <p className="text-xs text-[var(--text-secondary)] max-w-3xl">
                                    {item.problem_statement}
                                </p>
                            )}
                        </div>

                        <div className="flex items-center gap-3">
                            <div className="px-4 py-2 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] text-center">
                                <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                                    Coding Score
                                </div>
                                <div className="text-xl font-black font-mono text-cyan-400">
                                    {item.score != null ? `${Math.round(item.score)}/100` : 'N/A'}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Metrics Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                            <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                                Test Cases Passed
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-emerald-400">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>
                                    {item.passed_cases} / {item.total_cases}
                                </span>
                            </div>
                        </div>
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25">
                            <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                                Failed Cases
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-rose-400">
                                <XCircle className="w-4 h-4" />
                                <span>{item.failed_cases}</span>
                            </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
                            <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                                Time Complexity
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold font-mono text-[var(--text-primary)]">
                                <Clock className="w-4 h-4 text-cyan-400" />
                                <span>{item.time_complexity || 'N/A'}</span>
                            </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
                            <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                                Space Complexity
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold font-mono text-[var(--text-primary)]">
                                <Cpu className="w-4 h-4 text-purple-400" />
                                <span>{item.space_complexity || 'N/A'}</span>
                            </div>
                        </div>
                    </div>

                    {/* Correctness, Quality & Approach */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-2">
                            <div className="font-bold text-[var(--text-primary)]">Algorithm Correctness &amp; Quality</div>
                            <p className="text-[var(--text-secondary)] leading-relaxed">{item.algorithm_correctness}</p>
                            {item.code_quality && (
                                <p className="text-[var(--text-secondary)] leading-relaxed">
                                    <strong className="text-[var(--text-primary)]">Code Quality: </strong>
                                    {item.code_quality}
                                </p>
                            )}
                            {item.expected_approach && (
                                <p className="text-[var(--text-secondary)] leading-relaxed">
                                    <strong className="text-cyan-400">Expected Approach: </strong>
                                    {item.expected_approach}
                                </p>
                            )}
                        </div>

                        <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-2.5">
                            {item.strengths?.length > 0 && (
                                <div>
                                    <div className="font-bold text-emerald-400 mb-1">Strengths</div>
                                    <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
                                        {item.strengths.map((s, i) => (
                                            <li key={i}>{s}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {item.mistakes_and_missing_edge_cases?.length > 0 && (
                                <div>
                                    <div className="font-bold text-amber-400 mb-1">Mistakes &amp; Missing Edge Cases</div>
                                    <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
                                        {item.mistakes_and_missing_edge_cases.map((m, i) => (
                                            <li key={i}>{m}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {(item.compile_error || item.stderr) && (
                                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 font-mono text-[11px] whitespace-pre-wrap">
                                    {item.compile_error || item.stderr}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Submitted Source Code & Suggested Optimized Solution */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div className="space-y-1.5">
                            <div className="font-bold text-[var(--text-primary)]">Candidate&apos;s Submitted Code</div>
                            <pre className="p-3.5 rounded-xl bg-[#0b1120] text-slate-100 border border-white/10 font-mono text-[11px] overflow-x-auto max-h-56">
                                <code>{item.source_code}</code>
                            </pre>
                        </div>
                        {item.optimized_solution && (
                            <div className="space-y-1.5">
                                <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>Suggested Optimized Solution</span>
                                </div>
                                <pre className="p-3.5 rounded-xl bg-[#0b1120] text-emerald-200 border border-emerald-500/20 font-mono text-[11px] overflow-x-auto max-h-56">
                                    <code>{item.optimized_solution}</code>
                                </pre>
                            </div>
                        )}
                    </div>

                    {item.recommended_practice_questions?.length > 0 && (
                        <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-[var(--text-secondary)]">Recommended Practice:</span>
                            {item.recommended_practice_questions.map((q, i) => (
                                <span
                                    key={i}
                                    className="px-2.5 py-1 rounded-full bg-purple-500/10 border border-purple-500/25 text-purple-300 text-[11px] font-medium"
                                >
                                    {q}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            ))}
        </section>
    );
}
