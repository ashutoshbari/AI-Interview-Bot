'use client';

import React, { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as MonacoType from 'monaco-editor';

export interface CodeEditorComponentProps {
    language: string;
    monacoLanguage: string;
    value: string;
    theme: 'vs-dark' | 'vs';
    readOnly?: boolean;
    errorText?: string;
    onChange: (value: string) => void;
    onFormatRegister?: (formatFn: () => void) => void;
}

function extractErrorLine(errorText?: string): number | null {
    if (!errorText) return null;
    // Matches Python "line 4", Java/C/C++/Go/TS/JS ":4:" or "line 4"
    const m1 = errorText.match(/line\s+(\d+)/i);
    if (m1) return Math.max(1, parseInt(m1[1], 10));
    const m2 = errorText.match(/:(\d+):(?:\d+:)?\s*(?:error|warning)/i);
    if (m2) return Math.max(1, parseInt(m2[1], 10));
    return null;
}

export default function CodeEditorComponent({
    language,
    monacoLanguage,
    value,
    theme,
    readOnly = false,
    errorText,
    onChange,
    onFormatRegister,
}: CodeEditorComponentProps) {
    const editorRef = useRef<MonacoType.editor.IStandaloneCodeEditor | null>(null);
    const monacoRef = useRef<typeof MonacoType | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);

    const handleMount: OnMount = (editor, monaco) => {
        editorRef.current = editor;
        monacoRef.current = monaco;
        if (onFormatRegister) {
            onFormatRegister(() => {
                const action = editor.getAction('editor.action.formatDocument');
                if (action) {
                    void action.run();
                }
            });
        }
    };

    // Highlight compilation/runtime error line inside Monaco
    useEffect(() => {
        const editor = editorRef.current;
        const monaco = monacoRef.current;
        if (!editor || !monaco) return;
        const model = editor.getModel();
        if (!model) return;

        const errLine = extractErrorLine(errorText);
        if (!errorText || !errLine) {
            monaco.editor.setModelMarkers(model, 'ashvance-sandbox', []);
            return;
        }
        const safeLine = Math.min(errLine, model.getLineCount());
        monaco.editor.setModelMarkers(model, 'ashvance-sandbox', [
            {
                severity: monaco.MarkerSeverity.Error,
                message: errorText.split('\n')[0].slice(0, 200),
                startLineNumber: safeLine,
                startColumn: 1,
                endLineNumber: safeLine,
                endColumn: model.getLineMaxColumn(safeLine),
            },
        ]);
    }, [errorText, value, language]);

    if (loadFailed) {
        return (
            <textarea
                aria-label="Code editor"
                value={value}
                readOnly={readOnly}
                onChange={(e) => onChange(e.target.value)}
                spellCheck={false}
                className={`w-full h-full min-h-[260px] p-4 font-mono text-xs sm:text-sm resize-none focus:outline-none ${
                    theme === 'vs-dark'
                        ? 'bg-[#1e1e1e] text-slate-100'
                        : 'bg-white text-slate-900'
                } ${readOnly ? 'opacity-75 cursor-not-allowed' : ''}`}
            />
        );
    }

    return (
        <div className="w-full h-full min-h-[260px] relative">
            <Editor
                height="100%"
                language={monacoLanguage || language}
                value={value}
                theme={theme}
                onMount={handleMount}
                onChange={(val: string | undefined) => {
                    if (!readOnly) onChange(val ?? '');
                }}
                loading={
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
                        <div className="h-6 w-6 rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin" />
                        <span>Loading Monaco Code Editor...</span>
                        <button
                            type="button"
                            onClick={() => setLoadFailed(true)}
                            className="text-[11px] text-cyan-400 hover:underline mt-1"
                        >
                            Use lightweight editor fallback
                        </button>
                    </div>
                }
                options={{
                    readOnly,
                    minimap: { enabled: false },
                    fontSize: 13,
                    lineNumbers: 'on',
                    automaticLayout: true,
                    autoIndent: 'full',
                    tabSize: 4,
                    insertSpaces: true,
                    scrollBeyondLastLine: false,
                    wordWrap: 'on',
                    formatOnPaste: true,
                    formatOnType: true,
                    renderLineHighlight: 'all',
                    padding: { top: 12, bottom: 12 },
                }}
            />
        </div>
    );
}
