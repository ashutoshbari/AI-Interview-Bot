'use client';

import { useEffect, useRef, useState } from 'react';
import type { AvatarVisemeFrame } from '@/lib/api';

export type AvatarAIState =
  | 'idle'
  | 'preparing'
  | 'speaking'
  | 'listening'
  | 'transcribing'
  | 'evaluating'
  | 'thinking'
  | 'recovering'
  | 'completed'
  | 'error';

interface FemaleInterviewerAvatarProps {
  aiState: AvatarAIState;
  visemeFrame: AvatarVisemeFrame | null;
  stage?: string;
  interviewerName?: string;
  userAudioLevel?: number;
  isUserSpeaking?: boolean;
  statusDetail?: string;
}

const STATE_BADGE: Record<AvatarAIState, { label: string; dot: string; ring: string; statusText: string }> = {
  preparing: {
    label: 'Preparing',
    dot: 'bg-cyan-400 animate-pulse',
    ring: 'ring-cyan-400/50 shadow-cyan-500/20',
    statusText: 'Preparing your interviewer...',
  },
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
  transcribing: {
    label: 'Transcribing',
    dot: 'bg-sky-400 animate-pulse',
    ring: 'ring-sky-400/50 shadow-sky-500/20',
    statusText: 'Transcribing your response...',
  },
  evaluating: {
    label: 'Evaluating',
    dot: 'bg-indigo-400 animate-spin',
    ring: 'ring-indigo-400/50 shadow-indigo-500/20',
    statusText: 'Evaluating your answer...',
  },
  thinking: {
    label: 'Thinking',
    dot: 'bg-amber-400 animate-pulse',
    ring: 'ring-amber-400/50 shadow-amber-500/20',
    statusText: 'Generating next question...',
  },
  recovering: {
    label: 'Reconnecting',
    dot: 'bg-amber-400 animate-pulse',
    ring: 'ring-amber-400/50 shadow-amber-500/20',
    statusText: 'Reconnecting audio session...',
  },
  completed: {
    label: 'Completed',
    dot: 'bg-emerald-400',
    ring: 'ring-emerald-400/50 shadow-emerald-500/20',
    statusText: 'Interview completed',
  },
  error: {
    label: 'Fallback',
    dot: 'bg-red-400',
    ring: 'ring-red-400/40 shadow-red-500/15',
    statusText: 'Text interaction active',
  },
  idle: {
    label: 'Ready',
    dot: 'bg-emerald-400',
    ring: 'ring-slate-400/30 shadow-slate-900/20',
    statusText: 'AI Interviewer Ready',
  },
};

const STATE_PILLS: Array<{ key: 'speaking' | 'listening' | 'thinking' | 'evaluating'; label: string; icon: string }> = [
  { key: 'speaking', label: 'Speaking', icon: '🗣️' },
  { key: 'listening', label: 'Listening', icon: '🎙️' },
  { key: 'thinking', label: 'Thinking', icon: '✨' },
  { key: 'evaluating', label: 'Processing', icon: '⚙️' },
];

// Measured exact normalized landmarks for /interviewer_avatar.png (1024x1024)
const LANDMARKS = {
  leftEyeX: 0.448,
  rightEyeX: 0.560,
  eyeY: 0.305,
  mouthCenterX: 0.502,
  lipLeftX: 0.448,
  lipRightX: 0.556,
  lipSeamY: 0.411,
  lowerLipBottomY: 0.431,
  chinY: 0.483,
};

/**
 * Photorealistic Female AI Interviewer Avatar ("Ananya Sharma") driven at 60fps by
 * neural WordBoundary visemes + decoded 10ms PCM audio envelope on an HTML5 Canvas.
 */
export default function FemaleInterviewerAvatar({
  aiState,
  visemeFrame,
  stage = 'greeting',
  interviewerName = 'Ananya Sharma',
  userAudioLevel = 0,
  isUserSpeaking = false,
  statusDetail,
}: FemaleInterviewerAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const offscreenJawRef = useRef<HTMLCanvasElement | null>(null);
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
      // Pre-build feathered lower-lip + chin sprite for artifact-free jaw displacement
      try {
        const jawCanvas = document.createElement('canvas');
        const sw = Math.round(img.width * 0.24);
        const sh = Math.round(img.height * 0.115);
        jawCanvas.width = sw;
        jawCanvas.height = sh;
        const jctx = jawCanvas.getContext('2d');
        if (jctx) {
          const sx = Math.round(img.width * (LANDMARKS.mouthCenterX - 0.12));
          const sy = Math.round(img.height * LANDMARKS.lipSeamY);
          jctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

          // Soft elliptical edge feathering on left, right, and bottom (keep top lip seam sharp!)
          const imgData = jctx.getImageData(0, 0, sw, sh);
          const d = imgData.data;
          for (let y = 0; y < sh; y++) {
            const ny = y / sh;
            const bottomFade = ny > 0.65 ? Math.max(0, 1 - (ny - 0.65) / 0.35) : 1;
            const topFade = ny < 0.04 ? ny / 0.04 : 1;
            for (let x = 0; x < sw; x++) {
              const nx = Math.abs(x / sw - 0.5) * 2; // 0 center .. 1 edge
              const sideFade = nx > 0.58 ? Math.max(0, 1 - (nx - 0.58) / 0.42) : 1;
              const alpha = Math.min(1, bottomFade * topFade * sideFade);
              const idx = (y * sw + x) * 4 + 3;
              d[idx] = Math.round(d[idx] * alpha);
            }
          }
          jctx.putImageData(imgData, 0, 0);
          offscreenJawRef.current = jawCanvas;
        }
      } catch {
        offscreenJawRef.current = null;
      }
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
      const smooth = st === 'speaking' ? 0.45 : 0.24;
      cur.jawOpen = lerp(cur.jawOpen, tgt.jawOpen, smooth);
      cur.lipWidth = lerp(cur.lipWidth, tgt.lipWidth, smooth);
      cur.lipRound = lerp(cur.lipRound, tgt.lipRound, smooth);
      cur.lipPress = lerp(cur.lipPress, tgt.lipPress, smooth);
      cur.teethVisible = lerp(cur.teethVisible, tgt.teethVisible, smooth);
      cur.amplitude = lerp(cur.amplitude, tgt.amplitude, 0.34);

      // Natural blinking cycle every 2.8-5.0s
      if (now >= nextBlinkAt) {
        const dt = now - nextBlinkAt;
        if (dt < 165) {
          blinkProgress = Math.sin((dt / 165) * Math.PI);
        } else {
          blinkProgress = 0;
          nextBlinkAt = now + 2800 + Math.random() * 2200;
        }
      } else {
        blinkProgress = 0;
      }

      // Conversational head breathing, speaking emphasis, and attentive listening nod
      const breathY = Math.sin(now / 1550) * 1.3;
      const speakTilt =
        st === 'speaking'
          ? Math.sin(now / 520) * 0.008 * (0.35 + cur.amplitude)
          : st === 'listening'
          ? Math.sin(now / 2200) * 0.004
          : st === 'thinking' || st === 'evaluating'
          ? Math.sin(now / 1800) * 0.004
          : 0;
      const headNodY =
        st === 'speaking'
          ? Math.sin(now / 360) * 1.8 * (0.25 + cur.amplitude)
          : st === 'listening' && userTalk
          ? Math.sin(now / 680) * 1.6
          : 0;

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

      const toCanvasX = (nx: number) => (nx - 0.5) * w;
      const toCanvasY = (ny: number) => ((ny * srcSize - cropY) / cropH - 0.5) * h;

      const mx = toCanvasX(LANDMARKS.mouthCenterX);
      const seamY = toCanvasY(LANDMARKS.lipSeamY);
      const mouthSpan = (LANDMARKS.lipRightX - LANDMARKS.lipLeftX) * w;
      const jawDropPx = cur.jawOpen * h * 0.048;

      // 1. Real lower-lip & chin displacement + oral cavity & teeth
      if (jawDropPx > 0.6) {
        const lipW = mouthSpan * cur.lipWidth * (1 - cur.lipRound * 0.28);
        const halfW = lipW * 0.46;
        const cavityTop = seamY - 1.0;
        const cavityBottom = seamY + jawDropPx;
        const midY = (cavityTop + cavityBottom) * 0.5;

        // Draw realistic shaded oral cavity strictly inside upper/lower lip arc
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(mx - halfW, seamY);
        ctx.quadraticCurveTo(mx, seamY - Math.min(3, jawDropPx * 0.14), mx + halfW, seamY);
        ctx.quadraticCurveTo(mx, cavityBottom + Math.min(4, jawDropPx * 0.15), mx - halfW, seamY);
        ctx.closePath();

        const cavityGrad = ctx.createLinearGradient(mx, cavityTop, mx, cavityBottom);
        cavityGrad.addColorStop(0, 'rgba(34, 10, 14, 0.96)');
        cavityGrad.addColorStop(0.65, 'rgba(54, 16, 22, 0.94)');
        cavityGrad.addColorStop(1, 'rgba(84, 28, 36, 0.90)');
        ctx.fillStyle = cavityGrad;
        ctx.fill();

        // Clip teeth & tongue to the real oral cavity
        ctx.clip();

        // Upper teeth edge (visible for dental/open sounds: FF, SS, TH, E, ih, aa)
        if (cur.teethVisible > 0.12 && jawDropPx > 2.5) {
          const teethH = Math.min(jawDropPx * 0.46, h * 0.015);
          const teethGrad = ctx.createLinearGradient(mx, cavityTop, mx, cavityTop + teethH);
          teethGrad.addColorStop(0, 'rgba(205, 195, 188, 0.92)');
          teethGrad.addColorStop(0.35, `rgba(246, 241, 236, ${Math.min(0.95, cur.teethVisible * 0.95)})`);
          teethGrad.addColorStop(1, `rgba(235, 228, 220, ${Math.min(0.92, cur.teethVisible * 0.9)})`);
          ctx.fillStyle = teethGrad;
          ctx.beginPath();
          ctx.roundRect(mx - halfW * 0.78, cavityTop - 1, halfW * 1.56, teethH + 1, 3);
          ctx.fill();
        }

        // Subtle tongue tint on wide vowels
        if (cur.jawOpen > 0.32 && jawDropPx > 6) {
          ctx.fillStyle = 'rgba(156, 72, 78, 0.68)';
          ctx.beginPath();
          ctx.ellipse(mx, cavityBottom - jawDropPx * 0.12, halfW * 0.58, jawDropPx * 0.34, 0, Math.PI, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Displace her actual lower lip & chin sprite downward to match jawDropPx
        const jawSprite = offscreenJawRef.current;
        if (jawSprite) {
          const dw = w * 0.24 * (0.94 + (cur.lipWidth - 1) * 0.25);
          const dh = (img.height * 0.115 / cropH) * h;
          const dx = mx - dw / 2;
          const dy = seamY + jawDropPx * 0.72;
          ctx.drawImage(jawSprite, dx, dy, dw, dh);
        }

        // Soft upper/lower lip inner rim shadow for seamless integration
        ctx.save();
        ctx.strokeStyle = 'rgba(110, 52, 54, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(mx - halfW, seamY);
        ctx.quadraticCurveTo(mx, seamY - Math.min(3, jawDropPx * 0.14), mx + halfW, seamY);
        ctx.stroke();

        // Lip rounding shadow for O / U visemes
        if (cur.lipRound > 0.35) {
          ctx.strokeStyle = `rgba(148, 82, 82, ${cur.lipRound * 0.42})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(mx, midY + jawDropPx * 0.12, halfW * 0.92, jawDropPx * 0.68, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (cur.lipPress > 0.4) {
        // Bilabial press (P / B / M)
        ctx.save();
        ctx.strokeStyle = 'rgba(116, 62, 62, 0.55)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(mx - mouthSpan * 0.44, seamY);
        ctx.quadraticCurveTo(mx, seamY + 1.0, mx + mouthSpan * 0.44, seamY);
        ctx.stroke();
        ctx.restore();
      } else if (stg === 'greeting' || st === 'listening' || st === 'completed') {
        // Gentle warm smile lift at corners
        ctx.save();
        ctx.strokeStyle = 'rgba(128, 70, 68, 0.22)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(mx - mouthSpan * 0.47, seamY - 1.2);
        ctx.quadraticCurveTo(mx, seamY + 2.6, mx + mouthSpan * 0.47, seamY - 1.2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Natural eyelid blinking at exact measured eye landmarks
      if (blinkProgress > 0.05) {
        const leftEyeX = toCanvasX(LANDMARKS.leftEyeX);
        const rightEyeX = toCanvasX(LANDMARKS.rightEyeX);
        const eyeY = toCanvasY(LANDMARKS.eyeY);
        const eyeRx = w * 0.027;
        const eyeRy = h * 0.017 * blinkProgress;

        ctx.save();
        ctx.fillStyle = 'rgba(182, 134, 102, 0.94)';
        for (const ex of [leftEyeX, rightEyeX]) {
          ctx.beginPath();
          ctx.ellipse(ex, eyeY, eyeRx, eyeRy, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(42, 26, 20, 0.65)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(ex - eyeRx * 0.88, eyeY + eyeRy * 0.2);
          ctx.quadraticCurveTo(ex, eyeY + eyeRy * 0.85, ex + eyeRx * 0.88, eyeY + eyeRy * 0.2);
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
  const amp =
    aiState === 'speaking'
      ? visemeFrame?.audioAmplitude ?? 0.45
      : aiState === 'listening' && isUserSpeaking
      ? userAudioLevel
      : 0.08;

  const activePillKey =
    aiState === 'speaking'
      ? 'speaking'
      : aiState === 'listening'
      ? 'listening'
      : aiState === 'thinking' || aiState === 'preparing'
      ? 'thinking'
      : aiState === 'evaluating' || aiState === 'transcribing'
      ? 'evaluating'
      : null;

  return (
    <div className="glass-card p-3 sm:p-4 flex flex-col gap-3 border border-[var(--border)]">
      {/* Corporate Video-Call Avatar Frame */}
      <div
        className={`relative w-full aspect-[4/3] max-h-[430px] mx-auto rounded-2xl overflow-hidden ring-2 shadow-2xl transition-all duration-300 bg-slate-950 ${badge.ring}`}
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

        {/* Bottom-center Synchronized Status & Waveform Pill */}
        <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent flex flex-col items-center gap-2">
          <div className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full bg-slate-950/80 backdrop-blur-md border border-cyan-400/30 shadow-lg">
            <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
            <span className="text-xs font-semibold text-white">
              {statusDetail || badge.statusText}
            </span>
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
          const active = activePillKey === pill.key;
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
