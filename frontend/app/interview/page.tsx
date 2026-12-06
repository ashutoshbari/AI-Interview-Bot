'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import {
  getQuestions,
  submitAnswer,
  recordWarning,
  clarifyQuestion,
  finishInterview,
  speakWithTTS,
  AvatarVisemeFrame,
  TTSVisemePayload,
  Question,
} from '@/lib/api';
import { startVoiceSession, VoiceSessionController } from '@/lib/voice';
import { LipSyncEngine } from '@/lib/LipSyncEngine';
import { AvatarAnimationController } from '@/lib/AvatarAnimationController';
import { AudioPlaybackController } from '@/lib/AudioPlaybackController';
import { type InterviewState, toAvatarAIState } from '@/lib/InterviewStateManager';
import FemaleInterviewerAvatar from '@/components/FemaleInterviewerAvatar';
import LoadingState from '@/components/LoadingState';

// ── Multi-Stage State Machine Map ─────────────────────────────────────────────
const STAGE_META: Record<string, { label: string; icon: string; color: string }> = {
  greeting:            { label: 'Introduction',            icon: '👋', color: 'text-indigo-400' },
  background:          { label: 'Background & Journey',    icon: '📋', color: 'text-blue-400' },
  project_deep_dive:   { label: 'Project Deep Dive',       icon: '🏗️', color: 'text-purple-400' },
  technical:           { label: 'Technical Architecture',  icon: '⚙️', color: 'text-cyan-400' },
  problem_solving:     { label: 'Problem Solving',         icon: '🧠', color: 'text-amber-400' },
  behavioral:          { label: 'Behavioral & Leadership', icon: '🤝', color: 'text-emerald-400' },
  candidate_questions: { label: 'Candidate Questions',     icon: '💬', color: 'text-violet-400' },
  closing:             { label: 'Closing Assessment',      icon: '🎯', color: 'text-teal-400' },
};

const STAGE_ORDER = [
  'greeting',
  'background',
  'project_deep_dive',
  'technical',
  'problem_solving',
  'behavioral',
  'candidate_questions',
];

const RESPONSE_SECONDS = 60;
const SILENCE_TIMEOUT_MS = 2400; // 2.4s natural silence detection
const MIN_SPEECH_LENGTH = 12;

function InterviewContent() {
  const router = useRouter();
  const params = useSearchParams();
  const candidateId = Number(params.get('candidateId'));
  const candidateName = decodeURIComponent(params.get('name') || 'Candidate');
  const totalQuestions = Number(params.get('total') || 12);

  // ── Core State ───────────────────────────────────────────────────────────────
  const [question, setQuestion] = useState<Question | null>(null);
  const [questionNum, setQuestionNum] = useState(1);
  const [answer, setAnswer] = useState('');
  const [interviewState, setInterviewState] = useState<InterviewState>('PREPARING');
  const aiState = toAvatarAIState(interviewState);
  const isListening = interviewState === 'LISTENING';
  const isTranscribing = interviewState === 'TRANSCRIBING';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isComplete, setIsComplete] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);

  // ── Timer State ──────────────────────────────────────────────────────────────
  const [timeLeft, setTimeLeft] = useState(RESPONSE_SECONDS);
  const [timerActive, setTimerActive] = useState(false);
  const [silencePromptShown, setSilencePromptShown] = useState(false);

  // ── Voice & Audio State ──────────────────────────────────────────────────────
  const [isVoiceMode, setIsVoiceMode] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [voiceModeNotice, setVoiceModeNotice] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [pauseCountdown, setPauseCountdown] = useState<number | null>(null);
  const [visemeFrame, setVisemeFrame] = useState<AvatarVisemeFrame | null>(null);
  const [avatarStatusDetail, setAvatarStatusDetail] = useState('');
  const [isPaused, setIsPaused] = useState(false);

  // ── UI Modal & Flow State ────────────────────────────────────────────────────
  const [showClarifyModal, setShowClarifyModal] = useState(false);
  const [clarifyQuery, setClarifyQuery] = useState('');
  const [clarifyResponse, setClarifyResponse] = useState('');
  const [isClarifying, setIsClarifying] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [completedStages, setCompletedStages] = useState<string[]>([]);
  const [currentStage, setCurrentStage] = useState('greeting');
  const [cheatWarning, setCheatWarning] = useState('');
  const [orbWave, setOrbWave] = useState(0);

  // ── Thread-Safe Refs ─────────────────────────────────────────────────────────
  const voiceSessionRef = useRef<VoiceSessionController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isProcessingRef = useRef(false);
  const isSubmittingVoiceRef = useRef(false);
  const isFetchingRef = useRef(false);
  const lastSpeechTimeRef = useRef<number>(0);
  const answerRef = useRef('');
  const currentQuestionRef = useRef<Question | null>(null);
  const orbAnimRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechPlaybackRef = useRef<ReturnType<typeof speakWithTTS> | null>(null);
  const lipSyncEngineRef = useRef<LipSyncEngine | null>(null);
  if (!lipSyncEngineRef.current) lipSyncEngineRef.current = new LipSyncEngine();
  const avatarAnimRef = useRef<AvatarAnimationController | null>(null);
  if (!avatarAnimRef.current) avatarAnimRef.current = new AvatarAnimationController();
  const audioCtrlRef = useRef<AudioPlaybackController | null>(null);
  if (!audioCtrlRef.current) audioCtrlRef.current = new AudioPlaybackController(lipSyncEngineRef.current);
  const currentStageRef = useRef(currentStage);
  currentStageRef.current = currentStage;
  const isVoiceModeRef = useRef(isVoiceMode);
  isVoiceModeRef.current = isVoiceMode;

  useEffect(() => {
    answerRef.current = answer;
  }, [answer]);
  useEffect(() => {
    currentQuestionRef.current = question;
  }, [question]);

  // Orb animation wave counter
  useEffect(() => {
    orbAnimRef.current = setInterval(() => {
      setOrbWave((prev) => (prev + 1) % 360);
    }, 45);
    return () => {
      if (orbAnimRef.current) clearInterval(orbAnimRef.current);
    };
  }, []);

  useEffect(() => () => {
    audioCtrlRef.current?.stop();
    speechPlaybackRef.current?.stop();
    voiceSessionRef.current?.stop();
  }, []);

  // ── TTS: Autonomous AI Speech ────────────────────────────────────────────────
  const speak = useCallback(
    (text: string, onEnd?: () => void, preloaded?: TTSVisemePayload | null) => {
      voiceSessionRef.current?.stop();
      voiceSessionRef.current = null;
      setPauseCountdown(null);
      setTimerActive(false);
      audioCtrlRef.current?.stop();
      setVisemeFrame(null);

      if (isMuted) {
        setInterviewState('READY');
        if (onEnd) onEnd();
        return;
      }

      setInterviewState(preloaded?.audio_base64 ? 'SPEAKING' : 'PREPARING');
      setAvatarStatusDetail(preloaded?.audio_base64 ? '' : 'Ananya is preparing the next question...');
      setAutoplayBlocked(false);

      audioCtrlRef.current?.play(text, {
        preloaded,
        muted: isMuted,
        onPreparing: () => {
          setInterviewState('PREPARING');
          setAvatarStatusDetail('Ananya is preparing the next question...');
        },
        onPlaybackStarted: () => {
          setAvatarStatusDetail('');
          setInterviewState('SPEAKING');
          const stageNow = currentStageRef.current;
          avatarAnimRef.current?.triggerTransient(
            stageNow === 'greeting' ? 'GREETING' : stageNow === 'closing' ? 'CLOSING' : 'EXPLAINING',
            2400
          );
        },
        onEnd: () => {
          setVisemeFrame(null);
          setAvatarStatusDetail('');
          setInterviewState('READY');
          if (onEnd) onEnd();
        },
        onAutoplayBlocked: () => {
          setAutoplayBlocked(true);
          setAvatarStatusDetail('Click Enable Audio & Microphone to begin.');
          setInterviewState('READY');
        },
      });
    },
    [isMuted]
  );

  const stopSpeaking = useCallback(() => {
    audioCtrlRef.current?.stop();
    speechPlaybackRef.current?.stop();
    speechPlaybackRef.current = null;
    setVisemeFrame(null);
    setAvatarStatusDetail('');
    setInterviewState('READY');
  }, []);

  // ── Microphone & Automatic Speech Recognition ────────────────────────────────
  const stopListening = useCallback(() => {
    voiceSessionRef.current?.stop();
    voiceSessionRef.current = null;
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    setTimerActive(false);
    setAudioLevel(0);
    setIsUserSpeaking(false);
    setPauseCountdown(null);
    setInterviewState((prev) => (prev === 'LISTENING' ? 'READY' : prev));
  }, []);

  const startListening = useCallback(async () => {
    if (isProcessingRef.current || !isVoiceModeRef.current) return;

    voiceSessionRef.current?.stop();
    voiceSessionRef.current = null;
    setLiveTranscript('');
    setAnswer('');
    answerRef.current = '';
    setVoiceModeNotice('');
    setPauseCountdown(null);
    setTimeLeft(RESPONSE_SECONDS);
    setTimerActive(true);
    lastSpeechTimeRef.current = Date.now();

    const session = await startVoiceSession({
      onTranscript: (text) => {
        setLiveTranscript(text);
        setAnswer(text);
        answerRef.current = text;
        lastSpeechTimeRef.current = Date.now();
        if (text.trim().length > 0) {
          setTimerActive(false);
        }
      },
      onAudioLevel: (level, speaking) => {
        setAudioLevel(level);
        setIsUserSpeaking(speaking);
        if (speaking) {
          setTimerActive(false);
        }
      },
      onPauseCountdown: (secs) => {
        setPauseCountdown(secs);
      },
      onAutoSilence: () => {
        if (!isProcessingRef.current) {
          handleManualVoiceSubmit();
        }
      },
      onPermissionDenied: () => {
        setMicPermission('denied');
        setIsVoiceMode(false);
        setTimerActive(false);
        setInterviewState('READY');
      },
      onFallbackMode: (reason) => {
        setVoiceModeNotice(reason);
      },
    });

    if (!session) return;
    if (!isVoiceModeRef.current) {
      session.stop();
      return;
    }

    voiceSessionRef.current = session;
    setMicPermission('granted');
    setAvatarStatusDetail('');
    setInterviewState('LISTENING');
  }, []);

  // Barge-in: Candidate interruption stops AI speaking
  useEffect(() => {
    if (isListening && aiState === 'speaking') {
      stopSpeaking();
    }
  }, [isListening, aiState, stopSpeaking]);

  // ── Response Timer with Grace Prompt ─────────────────────────────────────────
  useEffect(() => {
    if (!timerActive) return;
    if (timerRef.current) clearInterval(timerRef.current);

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current!);
          setTimerActive(false);

          if (!isProcessingRef.current) {
            if (!silencePromptShown && !answerRef.current.trim()) {
              setSilencePromptShown(true);
              stopListening();
              speak("Take your time. Whenever you're ready, go ahead.", () => {
                setTimeLeft(25);
                if (isVoiceModeRef.current && !isMuted) {
                  startListening();
                } else {
                  setTimerActive(true);
                }
              });
            } else {
              handleAutoSubmit();
            }
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current!);
    };
  }, [timerActive, silencePromptShown, isVoiceMode, isMuted, speak, startListening]);

  // ── Load First / Active Question ─────────────────────────────────────────────
  const fetchQuestion = useCallback(async () => {
    if (!candidateId || isFetchingRef.current) return;
    isFetchingRef.current = true;
    setLoading(true);
    setError('');

    const maxAttempts = 3;
    setInterviewState('PREPARING');
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const qs = await getQuestions(candidateId, true);
        if (qs && qs.length > 0) {
          const q = qs[0];
          setQuestion(q);
          setQuestionNum(q.question_order);
          setCurrentStage(q.stage || 'greeting');

          // Automatically speak question using preloaded neural TTS + WordBoundary visemes
          if (isVoiceModeRef.current) {
            speak(
              q.question,
              () => {
                if (isVoiceModeRef.current && !isMuted) startListening();
              },
              q.tts
            );
          } else {
            setInterviewState('READY');
          }
        } else {
          setInterviewState('ERROR');
          setError('The interview service returned no questions. Please retry.');
        }
        setLoading(false);
        isFetchingRef.current = false;
        return;
      } catch (e: any) {
        const status = e?.response?.status;
        const isTransient = !status || status >= 500;
        if (isTransient && attempt < maxAttempts) {
          setInterviewState('RECOVERING');
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        setInterviewState('ERROR');
        setError(e?.response?.data?.detail || "We're reconnecting your AI interviewer. Your progress is safe.");
      }
    }

    setLoading(false);
    isFetchingRef.current = false;
  }, [candidateId, speak, startListening, isMuted]);

  useEffect(() => {
    fetchQuestion();
  }, []);

  // ── Answer Processing Loop ───────────────────────────────────────────────────
  const processSubmission = useCallback(
    async (submittedAnswer: string) => {
      if (isProcessingRef.current || !currentQuestionRef.current) return;
      const trimmed = submittedAnswer.trim();

      // Handle natural repeat-question request without advancing
      const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
      if (
        trimmed &&
        wordCount <= 12 &&
        /\b(repeat( that| the question)?|say (that|it) again|didn'?t (catch|hear)|pardon)\b/i.test(trimmed)
      ) {
        stopListening();
        setAnswer('');
        setLiveTranscript('');
        speak(`Of course. Here is the question again. ${currentQuestionRef.current.question}`, () => {
          if (isVoiceModeRef.current && !isMuted) startListening();
        });
        return;
      }

      // Handle natural spoken clarification request without advancing question order
      if (
        trimmed &&
        wordCount <= 20 &&
        /\b(explain what you mean|what do you mean|clarify|elaborate on (this|the) question|don'?t understand (the|this) question|could you rephrase)\b/i.test(trimmed)
      ) {
        isProcessingRef.current = true;
        stopListening();
        setAnswer('');
        setLiveTranscript('');
        setInterviewState('THINKING');
        setAvatarStatusDetail('Ananya is clarifying the question...');
        avatarAnimRef.current?.triggerTransient('CLARIFYING', 3000);
        try {
          const res = await clarifyQuestion(candidateId, currentQuestionRef.current.question, trimmed);
          avatarAnimRef.current?.triggerTransient('CLARIFYING', 3500);
          speak(res.ai_response, () => {
            if (isVoiceModeRef.current && !isMuted) startListening();
          });
        } catch {
          speak('Let me rephrase that simply for you. Focus on your practical approach and any concrete example from your experience.', () => {
            if (isVoiceModeRef.current && !isMuted) startListening();
          });
        } finally {
          isProcessingRef.current = false;
        }
        return;
      }

      if (!trimmed) {
        submittedAnswer = '[No answer provided — response interval elapsed]';
      }

      isProcessingRef.current = true;
      stopListening();
      setTimerActive(false);
      setInterviewState('EVALUATING');
      setAvatarStatusDetail('Ananya is reviewing your answer...');
      setError('');

      try {
        const result = await submitAnswer(
          candidateId,
          currentQuestionRef.current.question_order,
          submittedAnswer,
          true
        );

        setInterviewState('THINKING');
        setAvatarStatusDetail('Ananya is preparing the next question...');

        if (result.interview_complete || !result.next_question) {
          setIsComplete(true);
          setInterviewState('COMPLETED');
          setAvatarStatusDetail('');
          avatarAnimRef.current?.triggerTransient('CLOSING', 4000);
          setCompletedStages(STAGE_ORDER);
          speak(
            "Thank you for completing your interview with ASHVANCE TECH. I will now generate your comprehensive scorecard and assessment report.",
            () => {
              setGeneratingReport(true);
              setTimeout(() => {
                router.push(
                  `/report?candidateId=${candidateId}&name=${encodeURIComponent(candidateName)}`
                );
              }, 1200);
            }
          );
        } else {
          const nextQ = result.next_question;
          setCompletedStages((prev) =>
            prev.includes(currentStage) ? prev : [...prev, currentStage]
          );

          setQuestion(nextQ);
          setQuestionNum(nextQ.question_order);
          setCurrentStage(nextQ.stage || 'technical');
          setAnswer('');
          setLiveTranscript('');
          setSilencePromptShown(false);

          // Speak preloaded neural TTS for next question (acknowledgment included) -> auto-listen
          speak(
            nextQ.question,
            () => {
              if (isVoiceModeRef.current && !isMuted) {
                startListening();
              }
            },
            nextQ.tts
          );
        }
      } catch (e: any) {
        setError("We're reconnecting your AI interviewer. Your interview progress is safe.");
        setInterviewState('RECOVERING');
      } finally {
        isProcessingRef.current = false;
      }
    },
    [
      candidateId,
      candidateName,
      currentStage,
      isVoiceMode,
      isMuted,
      speak,
      startListening,
      stopListening,
      router,
    ]
  );

  const handleAutoSubmit = useCallback(() => {
    processSubmission(answerRef.current);
  }, [processSubmission]);

  const handleTextSubmit = () => {
    if (!answer.trim() || isProcessingRef.current) return;
    processSubmission(answer.trim());
  };

  const handleManualVoiceSubmit = async () => {
    if (isProcessingRef.current || isSubmittingVoiceRef.current || isTranscribing) return;
    isSubmittingVoiceRef.current = true;
    setInterviewState('TRANSCRIBING');
    setAvatarStatusDetail('Transcribing your response...');
    try {
      let text = answerRef.current || answer;
      if (voiceSessionRef.current) {
        const transcribed = await voiceSessionRef.current.stopAndTranscribe();
        voiceSessionRef.current = null;
        if (transcribed) text = transcribed;
      } else {
        stopListening();
      }
      if (!text || !text.trim()) {
        setError('No speech detected. Please speak clearly or switch to Text Mode.');
        if (isVoiceModeRef.current && !isMuted && !isPaused) {
          await startListening();
        } else {
          setInterviewState('READY');
        }
        return;
      }
      await processSubmission(text);
    } finally {
      isSubmittingVoiceRef.current = false;
    }
  };

  // ── Candidate Clarification Mode ─────────────────────────────────────────────
  const handleAskClarification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clarifyQuery.trim() || isClarifying || !question) return;
    setIsClarifying(true);
    setClarifyResponse('');
    stopListening();

    try {
      const res = await clarifyQuestion(candidateId, question.question, clarifyQuery.trim());
      setClarifyResponse(res.ai_response);

      // AI speaks concise clarification, then re-engages listening for the main question
      speak(res.ai_response, () => {
        if (isVoiceMode && !isMuted) startListening();
      });
    } catch {
      setClarifyResponse('Feel free to proceed with standard production assumptions.');
    } finally {
      setIsClarifying(false);
      setShowClarifyModal(false);
      setClarifyQuery('');
    }
  };

  // ── Explicit Finish ──────────────────────────────────────────────────────────
  const handleConfirmFinish = async () => {
    setShowFinishConfirm(false);
    setGeneratingReport(true);
    stopListening();
    stopSpeaking();
    try {
      await finishInterview(candidateId);
    } catch {}
    router.push(`/report?candidateId=${candidateId}&name=${encodeURIComponent(candidateName)}`);
  };

  // ── Anti-Cheat Monitor ───────────────────────────────────────────────────────
  useEffect(() => {
    const onVisibilityChange = async () => {
      if (document.hidden && !isComplete && !generatingReport) {
        setCheatWarning('⚠️ Proctoring Notice: Focus maintained. Tab switching is logged for evaluation.');
        try {
          await recordWarning(candidateId, 'tab_switch');
        } catch {}
        setTimeout(() => setCheatWarning(''), 5000);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [candidateId, isComplete, generatingReport]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListening();
      if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
      if (timerRef.current) clearInterval(timerRef.current);
      if (orbAnimRef.current) clearInterval(orbAnimRef.current);
    };
  }, [stopListening]);

  // ── Computed Progress & State ────────────────────────────────────────────────
  const progressPercent = Math.min(100, Math.round((questionNum / Math.max(totalQuestions, 10)) * 100));
  const stageMeta = STAGE_META[currentStage] || STAGE_META.technical;

  if (generatingReport) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4">
        <LoadingState
          title="Synthesizing ASHVANCE TECH Scorecard"
          messages={[
            'Evaluating architectural and technical depth...',
            'Analyzing verbal clarity and problem decomposition...',
            'Applying corporate assessment rubrics...',
            'Compiling official executive report...',
          ]}
        />
      </div>
    );
  }

  if (loading && !question) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4">
        <LoadingState
          title="Preparing Your Interviewer"
          messages={[
            'Preparing your interviewer...',
            'Generating your question...',
            'Starting the voice session...',
            'AI interviewer ready...',
          ]}
        />
      </div>
    );
  }

  return (
    <div className="min-h-[88vh] flex flex-col justify-between max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-6">
      
      {/* ── INTERVIEW HEADER BAR ── */}
      <div className="glass-panel rounded-2xl px-6 py-4 flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] shadow-md">
        
        {/* Left: Brand Identity & Candidate */}
        <div className="flex items-center gap-3">
          <div className="bg-white p-1 rounded-lg shadow-sm border border-slate-200 dark:border-white/10 shrink-0">
            <Image
              src="/ashvance_logo.png"
              alt="ASHVANCE TECH"
              width={90}
              height={26}
              className="object-contain h-6 w-auto"
            />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-black tracking-tight text-[var(--text-primary)]">
              Smart Interview AI
            </span>
            <span className="text-[11px] text-[var(--text-secondary)] font-medium">
              Candidate: <strong className="text-[var(--text-primary)]">{candidateName}</strong>
            </span>
          </div>
        </div>

        {/* Center: Stage Badge & Question Progress */}
        <div className="flex items-center gap-3">
          <span className={`text-xs font-bold px-3 py-1 rounded-full border bg-[var(--surface-hover)] border-[var(--border)] ${stageMeta.color}`}>
            {stageMeta.icon} {stageMeta.label}
          </span>
          <span className="font-mono text-xs font-bold text-[var(--text-secondary)]">
            Question {questionNum} / {totalQuestions}
          </span>
        </div>

        {/* Right: End Interview Action */}
        <button
          onClick={() => setShowFinishConfirm(true)}
          className="px-3.5 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-500 text-xs font-bold transition-all flex items-center gap-1.5"
        >
          <span>🏁 Finish Interview</span>
        </button>
      </div>

      {/* ── PROGRESS TIMELINE BAR ── */}
      <div className="w-full">
        <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)] mb-1">
          <span>INTERVIEW PROGRESS</span>
          <span>{progressPercent}%</span>
        </div>
        <div className="w-full bg-[var(--surface-secondary)] rounded-full h-1.5 overflow-hidden border border-[var(--border)]">
          <div
            className="h-full rounded-full transition-all duration-700 bg-gradient-to-r from-purple-600 via-indigo-500 to-cyan-400"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* ── MAIN INTERACTIVE STUDIO (2-COLUMN) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch flex-1">
        
        {/* Left: AI Orb & Current Question Card */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-6">
          
          {cheatWarning && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 text-amber-500 text-xs font-medium animate-fade-in">
              {cheatWarning}
            </div>
          )}

          {error && (
            <div className="bg-blue-500/10 border border-blue-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-blue-400 text-xs">
              <span>{error}</span>
              <div className="flex items-center gap-3 shrink-0">
                {!question && (
                  <button
                    onClick={fetchQuestion}
                    disabled={loading}
                    className="font-bold underline disabled:opacity-50"
                  >
                    {loading ? 'Retrying…' : 'Retry'}
                  </button>
                )}
                <button onClick={() => setError('')} className="font-bold">✕</button>
              </div>
            </div>
          )}

          {autoplayBlocked && question && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-amber-500 text-xs">
              <span>Browser blocked automatic audio playback. Click to hear the AI interviewer.</span>
              <button
                onClick={() =>
                  speak(
                    question.question,
                    () => {
                      if (isVoiceModeRef.current && !isMuted) startListening();
                    },
                    question.tts
                  )
                }
                className="px-3 py-1 rounded-full bg-amber-500 text-white font-bold shrink-0"
              >
                🔊 Enable Audio &amp; Microphone
              </button>
            </div>
          )}

          {/* 3D Female AI Interviewer Avatar (Three.js WebGL + Synchronized Lip-Sync) */}
          <FemaleInterviewerAvatar
            aiState={aiState}
            visemeFrame={visemeFrame}
            stage={currentStage}
            userAudioLevel={audioLevel}
            isUserSpeaking={isUserSpeaking}
            statusDetail={avatarStatusDetail}
            lipSyncEngine={lipSyncEngineRef.current}
            animationController={avatarAnimRef.current}
          />

          {/* Question Text Box */}
          {question && (
            <div className="glass-card p-6 sm:p-8 space-y-3 flex-1 flex flex-col justify-center border border-[var(--border)]">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold tracking-widest text-[var(--secondary)] uppercase">
                  QUESTION {questionNum}
                </span>
                <span className={`text-xs px-2.5 py-0.5 rounded-full border bg-[var(--surface-hover)] border-[var(--border)] ${stageMeta.color}`}>
                  {stageMeta.label}
                </span>
              </div>

              <p className="text-lg sm:text-xl font-medium leading-relaxed text-[var(--text-primary)]">
                {question.question}
              </p>

              {/* Replay speech & Barge-in Interruption */}
              <div className="pt-2 flex flex-wrap items-center gap-4">
                <button
                  onClick={() => speak(question.question, undefined, question.tts)}
                  disabled={aiState === 'speaking'}
                  className="text-xs text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors inline-flex items-center gap-1.5 font-medium disabled:opacity-40"
                >
                  <span>🔁 Replay question voice</span>
                </button>
                {aiState === 'speaking' && isVoiceMode && (
                  <button
                    onClick={() => {
                      stopSpeaking();
                      startListening();
                    }}
                    className="text-xs text-amber-500 hover:text-amber-400 transition-colors inline-flex items-center gap-1.5 font-bold"
                  >
                    <span>✋ Interrupt &amp; Speak</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Response Studio, Live Transcript & Controls */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          
          {/* Response Container */}
          <div className="glass-card p-6 flex flex-col gap-4 flex-1 border border-[var(--border)]">
            
            {/* Top: Synchronized Interview State & Response Timer */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-full ${isUserSpeaking ? 'bg-emerald-400 animate-ping' : isListening ? 'bg-cyan-400 animate-pulse' : interviewState === 'SPEAKING' ? 'bg-purple-400 animate-pulse' : 'bg-slate-400'}`} />
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {isUserSpeaking
                    ? '🎙️ Catching Your Voice...'
                    : interviewState === 'LISTENING'
                    ? '🎙️ Listening — Speak Freely'
                    : interviewState === 'SPEAKING'
                    ? '🔊 Ananya is Speaking...'
                    : interviewState === 'TRANSCRIBING'
                    ? '📝 Processing Your Answer...'
                    : interviewState === 'EVALUATING' || interviewState === 'THINKING' || interviewState === 'PREPARING'
                    ? '⏳ Preparing Next Step...'
                    : autoplayBlocked
                    ? '🔊 Enable Audio to Start'
                    : '🎙️ Candidate Response'}
                </span>
              </div>

              {isListening && (
                <div className="flex items-center gap-2">
                  {pauseCountdown !== null ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 font-mono text-[11px] font-bold text-amber-500">
                      Submitting in {pauseCountdown}s
                    </span>
                  ) : isUserSpeaking || liveTranscript.trim() ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-medium text-emerald-500">
                      Speaking freely (no limit)
                    </span>
                  ) : timerActive ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 font-mono text-[11px] font-medium text-cyan-400">
                      Ready · 00:{String(timeLeft).padStart(2, '0')}
                    </span>
                  ) : null}
                </div>
              )}
            </div>

            {/* Live Voice Catch Waveform */}
            {isVoiceMode && isListening && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)]">
                <div className="flex items-center gap-1 h-6 flex-1">
                  {[...Array(18)].map((_, idx) => {
                    const wave = Math.abs(Math.sin((orbWave * 1.6 + idx * 28) * (Math.PI / 180)));
                    const barHeight = isUserSpeaking
                      ? Math.max(6, Math.round(6 + audioLevel * 18 * (0.45 + 0.55 * wave)))
                      : Math.max(4, Math.round(4 + wave * 4));
                    return (
                      <div
                        key={idx}
                        className={`flex-1 rounded-full transition-all duration-75 ${
                          isUserSpeaking ? 'bg-emerald-400' : 'bg-cyan-400/40'
                        }`}
                        style={{ height: `${barHeight}px` }}
                      />
                    );
                  })}
                </div>
                <span className={`text-[10px] font-mono font-bold uppercase shrink-0 ${isUserSpeaking ? 'text-emerald-400' : 'text-[var(--text-muted)]'}`}>
                  {isUserSpeaking ? 'Voice Caught' : 'Waiting…'}
                </span>
              </div>
            )}

            {/* Live Transcript / Input Panel */}
            {isVoiceMode ? (
              <div className="flex-1 min-h-[140px] p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm leading-relaxed text-[var(--text-primary)] flex flex-col justify-between">
                {liveTranscript || answer ? (
                  <p className="whitespace-pre-wrap">{liveTranscript || answer}</p>
                ) : (
                  <p className="text-[var(--text-muted)] italic text-xs">
                    {aiState === 'speaking'
                      ? 'AI is speaking question. Listening will start automatically...'
                      : voiceModeNotice || 'Speak into your microphone. Your answer will be transcribed and submitted automatically upon pause.'}
                  </p>
                )}

                {isListening && (
                  <div className="pt-3 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>{voiceModeNotice ? '🎙️ Recording audio (15s pause submits)' : '⚡ Moves to next question 15s after you stop'}</span>
                    <button
                      onClick={handleManualVoiceSubmit}
                      disabled={isTranscribing}
                      className="text-xs font-bold text-[var(--primary)] hover:underline disabled:opacity-50"
                    >
                      {isTranscribing ? 'Transcribing…' : 'Stop & Submit ➔'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-3">
                <textarea
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Type your structured technical response here..."
                  rows={8}
                  className="w-full bg-[var(--surface-secondary)] border border-[var(--border)] rounded-xl text-[var(--text-primary)] text-sm p-4 resize-none focus:outline-none focus:border-[var(--border-focus)] leading-relaxed flex-1"
                  disabled={isProcessingRef.current}
                />
                <button
                  onClick={handleTextSubmit}
                  disabled={!answer.trim() || isProcessingRef.current}
                  className="btn-primary w-full py-3 text-xs font-bold shadow-md"
                >
                  {isProcessingRef.current ? 'Evaluating Answer...' : 'Submit Answer ➔'}
                </button>
              </div>
            )}

            {/* Stage Progress Checklist */}
            <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
              <span className="text-[10px] font-mono font-bold tracking-widest text-[var(--text-muted)] uppercase block">
                STAGE TIMELINE
              </span>
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                {STAGE_ORDER.map((s) => {
                  const meta = STAGE_META[s];
                  const done = completedStages.includes(s);
                  const active = s === currentStage;

                  return (
                    <div
                      key={s}
                      className={`flex items-center gap-1.5 truncate ${
                        done
                          ? 'text-emerald-500 font-semibold'
                          : active
                          ? 'text-[var(--text-primary)] font-bold'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <span>{done ? '✓' : active ? '●' : '○'}</span>
                      <span className="truncate">{meta.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Secondary Controls Bar */}
          <div className="glass-panel rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 border border-[var(--border)]">
            {/* Mute AI Audio */}
            <button
              onClick={() => {
                setIsMuted((m) => !m);
                if (!isMuted) stopSpeaking();
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                isMuted
                  ? 'bg-red-500/15 border-red-500/30 text-red-500'
                  : 'bg-[var(--surface-hover)] border-[var(--border)] text-[var(--text-secondary)]'
              }`}
              title={isMuted ? 'Unmute AI voice' : 'Mute AI voice'}
            >
              {isMuted ? '🔇 Muted' : '🔊 Voice On'}
            </button>

            {/* Pause / Resume Listening */}
            <button
              onClick={() => {
                if (isPaused) {
                  setIsPaused(false);
                  if (isVoiceModeRef.current && !isMuted) startListening();
                } else {
                  setIsPaused(true);
                  stopSpeaking();
                  stopListening();
                }
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                isPaused
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-500'
                  : 'bg-[var(--surface-hover)] border-[var(--border)] text-[var(--text-secondary)]'
              }`}
            >
              {isPaused ? '▶ Resume' : '⏸ Pause'}
            </button>

            {/* Repeat Question */}
            <button
              onClick={() => {
                if (!question) return;
                stopListening();
                speak(question.question, () => {
                  if (isVoiceModeRef.current && !isMuted && !isPaused) startListening();
                });
              }}
              disabled={!question || aiState === 'speaking'}
              className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-hover)] text-[var(--text-secondary)] disabled:opacity-40"
            >
              🔁 Repeat
            </button>

            {/* Text / Voice Switch */}
            <button
              onClick={() => {
                const nextVoiceMode = !isVoiceMode;
                isVoiceModeRef.current = nextVoiceMode;
                setIsVoiceMode(nextVoiceMode);
                stopListening();
                if (!nextVoiceMode) {
                  stopSpeaking();
                  setTimerActive(false);
                } else if (!isPaused) {
                  startListening();
                }
              }}
              className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-hover)] text-[var(--text-secondary)]"
            >
              {isVoiceMode ? '⌨️ Text' : '🎙️ Voice'}
            </button>

            {/* Clarification Button */}
            <button
              onClick={() => {
                setShowClarifyModal(true);
                setClarifyResponse('');
              }}
              className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-hover)] text-[var(--secondary)]"
            >
              💬 Clarify
            </button>
          </div>

        </div>

      </div>

      {/* ── CLARIFICATION MODAL ── */}
      {showClarifyModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card max-w-lg w-full p-6 space-y-4 border border-[var(--border)]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Ask AI Interviewer for Clarification
              </h3>
              <button onClick={() => setShowClarifyModal(false)} className="text-[var(--text-muted)] text-sm">✕</button>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              Ask a question about scope, requirements, or architecture assumptions without affecting your evaluation score.
            </p>

            <form onSubmit={handleAskClarification} className="space-y-3">
              <input
                type="text"
                value={clarifyQuery}
                onChange={(e) => setClarifyQuery(e.target.value)}
                placeholder="e.g. Can you clarify what you mean by optimization?"
                className="input-field text-sm"
                autoFocus
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowClarifyModal(false)}
                  className="btn-secondary text-xs px-4 py-2"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!clarifyQuery.trim() || isClarifying}
                  className="btn-primary text-xs px-4 py-2"
                >
                  {isClarifying ? 'Asking AI...' : 'Ask Clarification ➔'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── FINISH CONFIRMATION MODAL ── */}
      {showFinishConfirm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card max-w-md w-full p-6 space-y-4 border border-[var(--border)] text-center">
            <span className="text-4xl block">🏁</span>
            <h3 className="text-lg font-black text-[var(--text-primary)]">
              Conclude AI Technical Interview?
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Your answered questions will be synthesized into the official ASHVANCE TECH Scorecard and Executive PDF report.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                onClick={() => setShowFinishConfirm(false)}
                className="btn-secondary text-xs px-5 py-2.5"
              >
                Continue Interview
              </button>
              <button
                onClick={handleConfirmFinish}
                className="btn-primary text-xs px-5 py-2.5"
              >
                Conclude &amp; Generate Scorecard
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default function InterviewPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-[var(--secondary)] border-t-transparent animate-spin" />
        </div>
      }
    >
      <InterviewContent />
    </Suspense>
  );
}
