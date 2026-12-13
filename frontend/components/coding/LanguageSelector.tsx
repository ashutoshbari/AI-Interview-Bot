'use client';

import React from 'react';
import { Code2 } from 'lucide-react';
import type { CodingLanguageMeta } from '@/lib/api';

const DEFAULT_LABELS: Record<string, string> = {
    python: 'Python 3',
    java: 'Java 17',
    c: 'C (GCC)',
    cpp: 'C++ (GCC)',
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    csharp: 'C#',
    go: 'Go',
    php: 'PHP',
    sql: 'SQL (SQLite)',
};

export interface LanguageSelectorProps {
    languages: string[];
    languageMetadata?: Record<string, CodingLanguageMeta>;
    selectedLanguage: string;
    disabled?: boolean;
    onChange: (lang: string) => void;
}

export default function LanguageSelector({
    languages,
    languageMetadata,
    selectedLanguage,
    disabled = false,
    onChange,
}: LanguageSelectorProps) {
    return (
        <div className="flex items-center gap-2 min-w-0">
            <Code2 className="w-4 h-4 text-cyan-400 shrink-0" />
            <label htmlFor="coding-lang-select" className="sr-only">
                Programming Language
            </label>
            <select
                id="coding-lang-select"
                aria-label="Programming Language"
                value={selectedLanguage}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                className="bg-[var(--surface-secondary)] border border-[var(--border)] rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:border-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed max-w-[180px]"
            >
                {languages.map((lang) => (
                    <option key={lang} value={lang}>
                        {languageMetadata?.[lang]?.label || DEFAULT_LABELS[lang] || lang.toUpperCase()}
                    </option>
                ))}
            </select>
        </div>
    );
}
