'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Play,
    RotateCcw,
    CheckCircle2,
    AlertCircle,
    Terminal,
    Sparkles,
    Sun,
    Moon,
    Wand2,
    Lock,
    ChevronDown,
    ChevronUp,
    Clock,
    Cpu,
    Send,
    WifiOff,
} from 'lucide-react';
import {
    runCodingCode,
    saveCodeDraft,
    submitCodingSolution,
    type CodeRunResponse,
    type CodeSubmitResponse,
    type CodingRoundBootstrap,
} from '@/lib/api';
import LanguageSelector from './LanguageSelector';
import CodeEditorComponent from './CodeEditorComponent';

export interface CodingWorkspaceProps {
    candidateId?: number;
    secureToken?: string;
    codingRound: CodingRoundBootstrap;
    onSubmitted: (result: CodeSubmitResponse) => void;
    onFallbackSkip?: () => void;
}

export default function CodingWorkspace({
    candidateId,
    secureToken,
    codingRound,
    onSubmitted,
    onFallbackSkip,
}: CodingWorkspaceProps) {
    const problem = codingRound.problem;
    const languages = useMemo(
        () =>
            codingRound.supported_languages?.length
                ? codingRound.supported_languages
                : ['python', 'java', 'c', 'cpp', 'javascript', 'typescript', 'csharp', 'go', 'php', 'sql'],
        [codingRound.supported_languages]
    );

    const [language, setLanguage] = useState<string>(codingRound.language || 'python');
    const [sourceCode, setSourceCode] = useState<string>(
        codingRound.source_code || problem.starter_code?.[codingRound.language || 'python'] || ''
    );
    const [locked, setLocked] = useState<boolean>(Boolean(codingRound.locked));
    const [editorTheme, setEditorTheme] = useState<'vs-dark' | 'vs'>('vs-dark');
    const [problemCollapsed, setProblemCollapsed] = useState(false);

    const [consoleTab, setConsoleTab] = useState<'tests' | 'custom' | 'output'>('tests');
    const [customInput, setCustomInput] = useState<string>(
        problem.sample_test_cases?.[0]?.input || ''
    );
    const [running, setRunning] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [runResult, setRunResult] = useState<CodeRunResponse | null>(null);
    const [submitResult, setSubmitResult] = useState<CodeSubmitResponse | null>(null);
    const [errorBanner, setErrorBanner] = useState<string | null>(null);
    const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
    const [isOffline, setIsOffline] = useState(false);

    const codeByLanguageRef = useRef<Record<string, string>>({
        [codingRound.language || 'python']:
            codingRound.source_code || problem.starter_code?.[codingRound.language || 'python'] || '',
    });
    const formatFnRef = useRef<(() => void) | null>(null);
    const submittingRef = useRef(false);
    const idempotencyKeyRef = useRef(
        `code-${candidateId || secureToken || 'anon'}-${problem.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Sync initial theme with document dark/light class
    useEffect(() => {
        if (typeof document !== 'undefined') {
            setEditorTheme(document.documentElement.classList.contains('light') ? 'vs' : 'vs-dark');
        }
    }, []);

    // Track browser online/offline state for resilient error messaging
    useEffect(() => {
        const updateOnline = () => setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
        updateOnline();
        window.addEventListener('online', updateOnline);
        window.addEventListener('offline', updateOnline);
        return () => {
            window.removeEventListener('online', updateOnline);
            window.removeEventListener('offline', updateOnline);
        };
    }, []);

    // Restore if codingRound prop updates (e.g. bootstrap refresh)
    useEffect(() => {
        if (codingRound.locked) setLocked(true);
    }, [codingRound.locked]);

    // Debounced auto-save draft to backend so page refresh preserves code
    useEffect(() => {
        if (locked) return;
        if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
        draftTimerRef.current = setTimeout(() => {
            setDraftStatus('saving');
            void saveCodeDraft({
                candidateId,
                secureToken,
                problemId: problem.id,
                language,
                sourceCode,
            })
                .then(() => setDraftStatus('saved'))
                .catch(() => setDraftStatus('idle'));
        }, 900);
        return () => {
            if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
        };
    }, [candidateId, language, locked, problem.id, secureToken, sourceCode]);

    const handleLanguageChange = useCallback(
        (nextLang: string) => {
            if (locked || submitting) return;
            codeByLanguageRef.current[language] = sourceCode;
            const nextCode =
                codeByLanguageRef.current[nextLang] ??
                problem.starter_code?.[nextLang] ??
                '';
            setLanguage(nextLang);
            setSourceCode(nextCode);
            setRunResult(null);
            setErrorBanner(null);

            void saveCodeDraft({
                candidateId,
                secureToken,
                problemId: problem.id,
                language: nextLang,
                sourceCode: nextCode,
            }).catch(() => {});
        },
        [candidateId, language, locked, problem.id, problem.starter_code, secureToken, sourceCode, submitting]
    );

    const handleCodeChange = useCallback(
        (nextVal: string) => {
            if (locked) return;
            codeByLanguageRef.current[language] = nextVal;
            setSourceCode(nextVal);
            if (errorBanner) setErrorBanner(null);
        },
        [errorBanner, language, locked]
    );

    const handleResetCode = useCallback(() => {
        if (locked || running || submitting) return;
        const starter = problem.starter_code?.[language] || '';
        codeByLanguageRef.current[language] = starter;
        setSourceCode(starter);
        setRunResult(null);
        setErrorBanner(null);
    }, [language, locked, problem.starter_code, running, submitting]);

    const handleRunCode = useCallback(
        async (useCustomInput: boolean = false) => {
            if (locked || running || submitting) return;
            if (!sourceCode.trim()) {
                setErrorBanner('Please write some code before clicking Run Code.');
                return;
            }
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
                setErrorBanner('You appear to be offline. Reconnect to the internet and try running again.');
                return;
            }

            setRunning(true);
            setErrorBanner(null);
            try {
                const res = await runCodingCode({
                    candidateId,
                    secureToken,
                    problemId: problem.id,
                    language,
                    sourceCode,
                    stdin: useCustomInput ? customInput : '',
                    customInputMode: useCustomInput,
                });
                setRunResult(res);
                if (!res.sandbox_available) {
                    setErrorBanner(
                        res.stderr ||
                            'Code execution sandbox is temporarily unreachable. Your code is safely saved — please retry in a moment.'
                    );
                    setConsoleTab('output');
                } else if (res.compile_error || res.stderr) {
                    setConsoleTab('output');
                } else if (useCustomInput) {
                    setConsoleTab('output');
                } else {
                    setConsoleTab('tests');
                }
            } catch (err: unknown) {
                const axiosErr = err as { response?: { status?: number; data?: { detail?: string } }; message?: string };
                const msg =
                    axiosErr?.response?.data?.detail ||
                    axiosErr?.message ||
                    'Failed to reach code execution service. Check your connection and retry.';
                setErrorBanner(msg);
            } finally {
                setRunning(false);
            }
        },
        [candidateId, customInput, language, locked, problem.id, running, secureToken, sourceCode, submitting]
    );

    const handleDoneAndSubmit = useCallback(async () => {
        if (locked || submittingRef.current) return;
        if (!sourceCode.trim()) {
            setErrorBanner('Please write your coding solution before clicking Done & Submit.');
            return;
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setErrorBanner('Internet connection lost. Reconnect to submit your solution — your code is preserved.');
            return;
        }

        submittingRef.current = true;
        setSubmitting(true);
        setErrorBanner(null);

        try {
            const res = await submitCodingSolution({
                candidateId,
                secureToken,
                problemId: problem.id,
                language,
                sourceCode,
                idempotencyKey: idempotencyKeyRef.current,
            });
            setSubmitResult(res);
            setLocked(true);
            onSubmitted(res);
        } catch (err: unknown) {
            submittingRef.current = false;
            const axiosErr = err as { response?: { data?: { detail?: string } }; message?: string };
            setErrorBanner(
                axiosErr?.response?.data?.detail ||
                    axiosErr?.message ||
                    'Submission failed due to a network issue. Your code is safe — please click Done & Submit again.'
            );
        } finally {
            setSubmitting(false);
        }
    }, [candidateId, language, locked, onSubmitted, problem.id, secureToken, sourceCode]);

    const monacoLang = codingRound.language_metadata?.[language]?.monaco || (language === 'cpp' ? 'cpp' : language);
    const activeErrorText = runResult?.compile_error || runResult?.stderr || '';

    return (
        <div className="glass-card border border-[var(--border)] flex flex-col h-full min-h-[540px] max-h-[82vh] lg:max-h-[760px] overflow-hidden shadow-2xl min-w-0">
            {/* Top Header: Problem Title + Controls */}
            <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-secondary)]/70 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-400/30 shrink-0">
                        LIVE CODING
                    </span>
                    <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {problem.title}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-400/30 shrink-0">
                        {problem.difficulty}
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    {locked ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            <Lock className="w-3 h-3" />
                            Submitted &amp; Locked
                        </span>
                    ) : (
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                            {draftStatus === 'saving' ? 'Saving...' : draftStatus === 'saved' ? 'Draft saved' : ''}
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={() => setProblemCollapsed((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--surface-card)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        {problemCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                        <span>{problemCollapsed ? 'Show Problem' : 'Hide Problem'}</span>
                    </button>
                </div>
            </div>

            {/* Collapsible Problem Description */}
            {!problemCollapsed && (
                <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-card)]/60 max-h-44 overflow-y-auto space-y-2 text-xs">
                    <p className="text-[var(--text-primary)] leading-relaxed">{problem.statement}</p>
                    <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-secondary)]">
                        <div>
                            <span className="font-semibold text-cyan-400">Sample Input: </span>
                            <code className="font-mono bg-[var(--surface-secondary)] px-1.5 py-0.5 rounded">
                                {problem.sample_input}
                            </code>
                        </div>
                        <div>
                            <span className="font-semibold text-emerald-400">Expected Output: </span>
                            <code className="font-mono bg-[var(--surface-secondary)] px-1.5 py-0.5 rounded">
                                {problem.sample_output}
                            </code>
                        </div>
                    </div>
                    {problem.constraints?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {problem.constraints.map((c, idx) => (
                                <span
                                    key={idx}
                                    className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[10px] text-[var(--text-muted)] font-mono"
                                >
                                    {c}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Editor Toolbar */}
            <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--surface-secondary)]/40 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    <LanguageSelector
                        languages={languages}
                        languageMetadata={codingRound.language_metadata}
                        selectedLanguage={language}
                        disabled={locked || submitting}
                        onChange={handleLanguageChange}
                    />
                    <button
                        type="button"
                        onClick={() => setEditorTheme((t) => (t === 'vs-dark' ? 'vs' : 'vs-dark'))}
                        title={editorTheme === 'vs-dark' ? 'Switch to Light Editor' : 'Switch to Dark Editor'}
                        aria-label="Toggle editor theme"
                        className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
                    >
                        {editorTheme === 'vs-dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    </button>
                    <button
                        type="button"
                        disabled={locked}
                        onClick={() => formatFnRef.current?.()}
                        title="Format Code"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-card)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                        <Wand2 className="w-3 h-3" />
                        <span className="hidden sm:inline">Format</span>
                    </button>
                    <button
                        type="button"
                        disabled={locked || running || submitting}
                        onClick={handleResetCode}
                        title="Reset Starter Code"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-card)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        disabled={locked || running || submitting}
                        onClick={() => void handleRunCode(consoleTab === 'custom')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[var(--surface-card)] border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        <Play className="w-3.5 h-3.5" />
                        <span>{running ? 'Running...' : 'Run Code'}</span>
                    </button>

                    <button
                        type="button"
                        disabled={locked || submitting}
                        onClick={() => void handleDoneAndSubmit()}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 text-white shadow-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        <Send className="w-3.5 h-3.5" />
                        <span>{submitting ? 'Submitting...' : locked ? 'Submitted' : 'Done & Submit'}</span>
                    </button>
                </div>
            </div>

            {/* Confirmation / Offline / Error Banners */}
            {submitResult && (
                <div className="px-4 py-2.5 bg-emerald-500/15 border-b border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span>{submitResult.message}</span>
                </div>
            )}

            {(isOffline || errorBanner) && (
                <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        {isOffline ? <WifiOff className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                        <span className="truncate">{isOffline ? 'No internet connection detected. Your draft is saved locally.' : errorBanner}</span>
                    </div>
                    {onFallbackSkip && !locked && (
                        <button
                            type="button"
                            onClick={onFallbackSkip}
                            className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white"
                        >
                            Skip Coding
                        </button>
                    )}
                </div>
            )}

            {/* Monaco Editor Canvas */}
            <div className="flex-1 min-h-[240px] overflow-hidden border-b border-[var(--border)]">
                <CodeEditorComponent
                    language={language}
                    monacoLanguage={monacoLang}
                    value={sourceCode}
                    theme={editorTheme}
                    readOnly={locked}
                    errorText={activeErrorText}
                    onChange={handleCodeChange}
                    onFormatRegister={(fn) => {
                        formatFnRef.current = fn;
                    }}
                />
            </div>

            {/* Bottom Console: Test Cases / Custom Input / Output & Errors */}
            <div className="h-44 sm:h-48 flex flex-col bg-[var(--surface-secondary)]/30 shrink-0">
                <div className="px-3 py-1.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => setConsoleTab('tests')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                                consoleTab === 'tests'
                                    ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-400/30'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            Test Cases ({problem.sample_test_cases?.length || 0} + {problem.hidden_test_count || 0} hidden)
                        </button>
                        <button
                            type="button"
                            onClick={() => setConsoleTab('custom')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                                consoleTab === 'custom'
                                    ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-400/30'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            Custom Input
                        </button>
                        <button
                            type="button"
                            onClick={() => setConsoleTab('output')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                                consoleTab === 'output'
                                    ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-400/30'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            <Terminal className="w-3 h-3" />
                            <span>Console</span>
                        </button>
                    </div>

                    {runResult && (
                        <div className="flex items-center gap-2 text-[10px] font-mono">
                            <span
                                className={`px-2 py-0.5 rounded-full font-bold ${
                                    runResult.status === 'accepted'
                                        ? 'bg-emerald-500/15 text-emerald-400'
                                        : 'bg-rose-500/15 text-rose-400'
                                }`}
                            >
                                {runResult.status.replace(/_/g, ' ').toUpperCase()}
                            </span>
                            {(runResult.execution_time_ms ?? runResult.time_ms) != null && (
                                <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                                    <Clock className="w-3 h-3" />
                                    {runResult.execution_time_ms ?? runResult.time_ms} ms
                                </span>
                            )}
                            {(runResult.memory_used_kb ?? runResult.memory_kb) != null && (
                                <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                                    <Cpu className="w-3 h-3" />
                                    {Math.round(((runResult.memory_used_kb ?? runResult.memory_kb) || 0) / 1024)} MB
                                </span>
                            )}
                        </div>
                    )}
                </div>

                <div className="flex-1 overflow-y-auto p-3 text-xs space-y-2">
                    {consoleTab === 'tests' && (
                        <>
                            {runResult?.test_results?.length ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {runResult.test_results.map((tc) => (
                                        <div
                                            key={tc.case_index}
                                            className={`p-2.5 rounded-xl border text-[11px] font-mono space-y-1 ${
                                                tc.passed
                                                    ? 'bg-emerald-500/10 border-emerald-500/30'
                                                    : 'bg-rose-500/10 border-rose-500/30'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between font-bold">
                                                <span>
                                                    Case #{tc.case_index} {tc.hidden ? '(Hidden)' : ''}
                                                </span>
                                                <span className={tc.passed ? 'text-emerald-400' : 'text-rose-400'}>
                                                    {tc.passed ? 'PASSED' : tc.status.replace(/_/g, ' ').toUpperCase()}
                                                </span>
                                            </div>
                                            {!tc.hidden && (
                                                <>
                                                    <div className="text-[var(--text-secondary)] truncate">
                                                        In: {tc.input.replace(/\n/g, ' | ')}
                                                    </div>
                                                    <div className="text-emerald-400 truncate">Expected: {tc.expected}</div>
                                                    <div className="text-[var(--text-primary)] truncate">
                                                        Actual: {tc.actual || '(empty)'}
                                                    </div>
                                                </>
                                            )}
                                            {tc.error && (
                                                <div className="text-rose-300 whitespace-pre-wrap break-words">
                                                    {tc.error}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {(problem.sample_test_cases || []).map((tc, i) => (
                                        <div
                                            key={i}
                                            className="p-2.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border)] text-[11px] font-mono space-y-1"
                                        >
                                            <div className="font-bold text-[var(--text-primary)]">Sample Case #{i + 1}</div>
                                            <div className="text-[var(--text-secondary)] truncate">
                                                Input: {tc.input.replace(/\n/g, ' | ')}
                                            </div>
                                            <div className="text-emerald-400 truncate">Expected: {tc.expected}</div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </>
                    )}

                    {consoleTab === 'custom' && (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <label htmlFor="custom-stdin-input" className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                    Custom Stdin Input
                                </label>
                                <button
                                    type="button"
                                    disabled={locked || running}
                                    onClick={() => void handleRunCode(true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-400/30 text-[11px] font-semibold disabled:opacity-40"
                                >
                                    <Sparkles className="w-3 h-3" />
                                    Run Custom Input
                                </button>
                            </div>
                            <textarea
                                id="custom-stdin-input"
                                value={customInput}
                                onChange={(e) => setCustomInput(e.target.value)}
                                rows={3}
                                disabled={locked}
                                placeholder="Enter custom stdin lines..."
                                className="w-full rounded-xl bg-[var(--surface-card)] border border-[var(--border)] p-2 font-mono text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
                            />
                        </div>
                    )}

                    {consoleTab === 'output' && (
                        <div className="space-y-2 font-mono text-[11px]">
                            {runResult?.compile_error && (
                                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 whitespace-pre-wrap break-words">
                                    <strong>Compilation Error:</strong>
                                    {'\n'}
                                    {runResult.compile_error}
                                </div>
                            )}
                            {runResult?.stderr && (
                                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 whitespace-pre-wrap break-words">
                                    <strong>Runtime Error:</strong>
                                    {'\n'}
                                    {runResult.stderr}
                                </div>
                            )}
                            {runResult?.stdout ? (
                                <div className="p-2.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border)] text-[var(--text-primary)] whitespace-pre-wrap break-words">
                                    <strong className="text-emerald-400">Stdout:</strong>
                                    {'\n'}
                                    {runResult.stdout}
                                </div>
                            ) : !runResult?.compile_error && !runResult?.stderr ? (
                                <p className="text-[var(--text-muted)]">
                                    Click <strong>Run Code</strong> to execute your solution inside the sandboxed runner.
                                </p>
                            ) : null}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
