'use client';

import { useEffect, useRef, useState } from 'react';
import type { AvatarVisemeFrame } from '@/lib/api';

export type AvatarAIState = 'speaking' | 'listening' | 'thinking' | 'processing' | 'idle';

interface FemaleInterviewerAvatarProps {
  aiState: AvatarAIState;
  visemeFrame: AvatarVisemeFrame | null;
  stage?: string;
  interviewerName?: string;
  userAudioLevel?: number;
  isUserSpeaking?: boolean;
}

const STATE_BADGE: Record<AvatarAIState, { label: string; dot: string; ring: string; statusText: string }> = {
  speaking: {
    label: 'Speaking',
    dot: 'bg-purple-400 animate-pulse',
    ring: 'ring-purple-500/60 shadow-purple-500/25',
    statusText: 'AI Interviewer is speaking...',
  },
  listening: {
    label: 'Listening',
    dot: 'bg-cyan-400 animate-ping',
    ring: 'ring-cyan-400/60 shadow-cyan-500/20',
    statusText: 'Listening to your response...',
  },
  thinking: {
    label: 'Thinking',
    dot: 'bg-amber-400 animate-pulse',
    ring: 'ring-amber-400/50 shadow-amber-500/20',
    statusText: 'Preparing next question...',
  },
  processing: {
    label: 'Processing',
    dot: 'bg-indigo-400 animate-spin',
    ring: 'ring-indigo-400/50 shadow-indigo-500/20',
    statusText: 'Evaluating your answer...',
  },
  idle: {
    label: 'Ready',
    dot: 'bg-emerald-400',
    ring: 'ring-slate-400/30 shadow-slate-900/20',
    statusText: 'AI Interviewer Ready',
  },
};

const STATE_PILLS: Array<{ key: AvatarAIState; label: string; icon: string }> = [
  { key: 'speaking', label: 'Speaking', icon: '🗣️' },
  { key: 'listening', label: 'Listening', icon: '🎙️' },
  { key: 'thinking', label: 'Thinking', icon: '✨' },
  { key: 'processing', label: 'Processing', icon: '⚙️' },
];

/**
 * Photorealistic Female AI Interviewer Avatar ("Ananya Sharma") driven at 60fps by
 * neural WordBoundary phoneme/viseme timelines and Web Audio amplitude on an HTML5 Canvas.
 */
export default function FemaleInterviewerAvatar({
  aiState,
  visemeFrame,
  stage = 'greeting',
  interviewerName = 'Ananya Sharma',
  userAudioLevel = 0,
  isUserSpeaking = false,
}: FemaleInterviewerAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const targetRef = useRef({
    jawOpen: 0,
    lipWidth: 1,
    lipRound: 0,
    lipPress: 0,
    teethVisible: 0,
    amplitude: 0,
  });
  const currentRef = useRef({ ...targetRef.current });
  const stateRef = useRef({ aiState, stage, userAudioLevel, isUserSpeaking });
  stateRef.current = { aiState, stage, userAudioLevel, isUserSpeaking };

  useEffect(() => {
    if (aiState === 'speaking' && visemeFrame) {
      targetRef.current = {
        jawOpen: visemeFrame.jawOpen,
        lipWidth: visemeFrame.lipWidth,
        lipRound: visemeFrame.lipRound,
        lipPress: visemeFrame.lipPress,
        teethVisible: visemeFrame.teethVisible,
        amplitude: visemeFrame.audioAmplitude,
      };
    } else {
      targetRef.current = {
        jawOpen: 0,
        lipWidth: 1,
        lipRound: 0,
        lipPress: 0,
        teethVisible: 0,
        amplitude: 0,
      };
    }
  }, [aiState, visemeFrame]);

  useEffect(() => {
    const img = new Image();
    img.src = '/interviewer_avatar.png';
    img.onload = () => {
      imgRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      setImageFailed(true);
    };
  }, []);

  useEffect(() => {
    if (!imageReady || imageFailed) return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let nextBlinkAt = performance.now() + 2500;
    let blinkProgress = 0;

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const render = (now: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const { aiState: st, stage: stg, isUserSpeaking: userTalk } = stateRef.current;

      const tgt = targetRef.current;
      const cur = currentRef.current;
      const smooth = st === 'speaking' ? 0.42 : 0.22;
      cur.jawOpen = lerp(cur.jawOpen, tgt.jawOpen, smooth);
      cur.lipWidth = lerp(cur.lipWidth, tgt.lipWidth, smooth);
      cur.lipRound = lerp(cur.lipRound, tgt.lipRound, smooth);
      cur.lipPress = lerp(cur.lipPress, tgt.lipPress, smooth);
      cur.teethVisible = lerp(cur.teethVisible, tgt.teethVisible, smooth);
      cur.amplitude = lerp(cur.amplitude, tgt.amplitude, 0.32);

      // Natural blinking cycle every 2.8-5.2s
      if (now >= nextBlinkAt) {
        const dt = now - nextBlinkAt;
        if (dt < 165) {
          blinkProgress = Math.sin((dt / 165) * Math.PI);
        } else {
          blinkProgress = 0;
          nextBlinkAt = now + 2800 + Math.random() * 2400;
        }
      } else {
        blinkProgress = 0;
      }

      // Conversational head breathing, speaking emphasis, and attentive listening nod
      const breathY = Math.sin(now / 1550) * 1.3;
      const speakTilt =
        st === 'speaking'
          ? Math.sin(now / 540) * 0.008 * (0.35 + cur.amplitude)
          : st === 'listening'
          ? Math.sin(now / 2200) * 0.004
          : 0;
      const headNodY =
        st === 'speaking'
          ? Math.sin(now / 380) * 1.7 * (0.25 + cur.amplitude)
          : st === 'listening' && userTalk
          ? Math.sin(now / 700) * 1.4
          : 0;

      // Draw 1024x1024 portrait with cover framing inside 640x480 canvas (4:3)
      // Slight upward bias (srcY=0..860) keeps head, shoulders, and blazer perfectly framed
      const srcSize = img.width;
      const aspect = w / h;
      const cropW = srcSize;
      const cropH = srcSize / aspect;
      const cropY = Math.max(0, (srcSize - cropH) * 0.22);

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2 + breathY + headNodY);
      ctx.rotate(speakTilt);
      ctx.scale(1.015, 1.015);
      ctx.drawImage(img, 0, cropY, cropW, cropH, -w / 2, -h / 2, w, h);

      // Map normalized [0..1] portrait coordinates into cropped canvas coordinates
      const toCanvasX = (nx: number) => (nx - 0.5) * w;
      const toCanvasY = (ny: number) => ((ny * srcSize - cropY) / cropH - 0.5) * h;

      const mx = toCanvasX(0.5);
      const my = toCanvasY(0.412);
      const mouthBaseW = w * 0.112;
      const jawDropPx = cur.jawOpen * h * 0.044;

      // 1. Jaw-drop lower chin slice (authentic chin/jaw motion)
      if (jawDropPx > 0.4) {
        const sx = img.width * 0.41;
        const sy = img.height * 0.415;
        const sw = img.width * 0.18;
        const sh = img.height * 0.085;
        const dx = -w * 0.09;
        const dy = my + jawDropPx * 0.65;
        const dw = w * 0.18;
        const dh = (sh / cropH) * h;

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(mx, dy + dh * 0.42, dw * 0.48, dh * 0.5, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
        ctx.restore();
      }

      // 2. Interior oral cavity, teeth, tongue hint, and articulated lips
      if (cur.jawOpen > 0.03 || cur.lipPress > 0.1) {
        const lipW = mouthBaseW * cur.lipWidth * (1 - cur.lipRound * 0.26);
        const openH = Math.max(1.5, jawDropPx * 0.94);

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(mx, my + openH * 0.38, lipW * 0.42, openH * 0.52, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(38, 12, 16, ${Math.min(0.95, 0.35 + cur.jawOpen * 0.78)})`;
        ctx.fill();

        // Subtle tongue hint for open vowels
        if (cur.jawOpen > 0.35 && openH > 5) {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = 'rgba(165, 76, 82, 0.62)';
          ctx.beginPath();
          ctx.ellipse(mx, my + openH * 0.72, lipW * 0.28, openH * 0.28, 0, Math.PI, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Upper teeth for dental/open visemes
        if (cur.teethVisible > 0.15 && openH > 3.5) {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = `rgba(245, 240, 235, ${Math.min(0.88, cur.teethVisible * 0.85)})`;
          ctx.beginPath();
          ctx.ellipse(mx, my + openH * 0.06, lipW * 0.34, openH * 0.28, 0, 0, Math.PI);
          ctx.fill();
          ctx.restore();
        }

        // Upper & lower natural lip contour
        ctx.strokeStyle = 'rgba(155, 88, 86, 0.82)';
        ctx.lineWidth = Math.max(2, w * 0.0052);
        ctx.beginPath();
        ctx.ellipse(mx, my + openH * 0.38, lipW * 0.45, openH * 0.54, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (stg === 'greeting' || st === 'listening') {
        // Subtle warm smile highlight at lip corners
        ctx.save();
        ctx.strokeStyle = 'rgba(130, 72, 70, 0.25)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(mx - mouthBaseW * 0.46, my - 1);
        ctx.quadraticCurveTo(mx, my + 3.5, mx + mouthBaseW * 0.46, my - 1);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Natural eyelid blinking
      if (blinkProgress > 0.05) {
        const leftEyeX = toCanvasX(0.435);
        const rightEyeX = toCanvasX(0.562);
        const eyeY = toCanvasY(0.305);
        const eyeRx = w * 0.029;
        const eyeRy = h * 0.019 * blinkProgress;

        ctx.save();
        ctx.fillStyle = 'rgba(182, 134, 102, 0.94)';
        for (const ex of [leftEyeX, rightEyeX]) {
          ctx.beginPath();
          ctx.ellipse(ex, eyeY, eyeRx, eyeRy, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(42, 26, 20, 0.65)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(ex - eyeRx * 0.9, eyeY + eyeRy * 0.2);
          ctx.quadraticCurveTo(ex, eyeY + eyeRy * 0.85, ex + eyeRx * 0.9, eyeY + eyeRy * 0.2);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [imageReady, imageFailed]);

  const badge = STATE_BADGE[aiState];
  const amp = aiState === 'speaking' ? (visemeFrame?.audioAmplitude ?? 0.4) : isUserSpeaking ? userAudioLevel : 0.1;

  return (
    <div className="glass-card p-3 sm:p-4 flex flex-col gap-3 border border-[var(--border)]">
      {/* Corporate Video-Call Avatar Frame */}
      <div
        className={`relative w-full aspect-[4/3] max-h-[420px] mx-auto rounded-2xl overflow-hidden ring-2 shadow-2xl transition-all duration-300 bg-slate-950 ${badge.ring}`}
      >
        {!imageFailed ? (
          <canvas
            ref={canvasRef}
            width={640}
            height={480}
            className="w-full h-full object-cover block"
          />
        ) : (
          <img
            src="/interviewer_avatar.png"
            alt={`${interviewerName} — AI Interviewer`}
            className="w-full h-full object-cover object-top block"
          />
        )}

        {/* Top-left Live Interview Pill */}
        <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-[11px] font-bold tracking-wide text-white">Live Interview</span>
        </div>

        {/* Top-right AI Transparency Label */}
        <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-slate-950/65 backdrop-blur-md border border-white/10">
          <span className="text-[10px] font-semibold text-cyan-200">
            AI Interviewer — {interviewerName}
          </span>
        </div>

        {/* Bottom-center Speaking / Listening Status & Live Waveform Overlay */}
        <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent flex flex-col items-center gap-2.5">
          <div className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full bg-slate-950/80 backdrop-blur-md border border-cyan-400/30 shadow-lg">
            <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
            <span className="text-xs font-semibold text-white">{badge.statusText}</span>
            <div className="flex items-center gap-0.5 h-4" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => {
                const barH =
                  aiState === 'speaking' || (aiState === 'listening' && isUserSpeaking)
                    ? Math.max(4, Math.round(4 + amp * 12 * (0.45 + 0.55 * Math.sin(i * 1.4 + amp * 9))))
                    : 3;
                return (
                  <span
                    key={i}
                    className={`w-0.5 rounded-full transition-all duration-75 ${
                      aiState === 'speaking' ? 'bg-purple-400' : 'bg-cyan-400'
                    }`}
                    style={{ height: `${barH}px` }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Four Avatar State Pills (Speaking | Listening | Thinking | Processing) */}
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {STATE_PILLS.map((pill) => {
          const active = aiState === pill.key;
          return (
            <div
              key={pill.key}
              className={`px-2 py-1.5 rounded-xl border text-center text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all ${
                active
                  ? 'bg-gradient-to-r from-indigo-600/25 to-cyan-500/20 border-cyan-400/50 text-[var(--text-primary)] shadow-sm'
                  : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-muted)] opacity-70'
              }`}
            >
              <span>{pill.icon}</span>
              <span className="truncate">{pill.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
