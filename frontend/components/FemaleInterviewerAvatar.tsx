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

const STATE_BADGE: Record<AvatarAIState, { label: string; dot: string; ring: string }> = {
  speaking:   { label: 'Speaking',   dot: 'bg-purple-400 animate-pulse', ring: 'ring-purple-500/60 shadow-purple-500/25' },
  listening:  { label: 'Listening',  dot: 'bg-cyan-400 animate-ping',    ring: 'ring-cyan-400/60 shadow-cyan-500/20' },
  thinking:   { label: 'Thinking',   dot: 'bg-amber-400 animate-pulse',  ring: 'ring-amber-400/50 shadow-amber-500/20' },
  processing: { label: 'Evaluating', dot: 'bg-indigo-400 animate-spin',  ring: 'ring-indigo-400/50 shadow-indigo-500/20' },
  idle:       { label: 'Ready',      dot: 'bg-emerald-400',              ring: 'ring-slate-400/30 shadow-slate-900/20' },
};

/**
 * Photorealistic Female AI Interviewer Avatar driven by real-time
 * phoneme/viseme timelines and Web Audio amplitude on an HTML5 Canvas.
 * Falls back gracefully to a static portrait if canvas/image fails.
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

  // Smoothly interpolated animation state refs (60fps without React re-renders)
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
    let nextBlinkAt = performance.now() + 2600;
    let blinkProgress = 0; // 0 = open, 1 = closed

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const render = (now: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const { aiState: st, stage: stg } = stateRef.current;

      // Smoothly interpolate mouth/viseme parameters
      const tgt = targetRef.current;
      const cur = currentRef.current;
      const smooth = st === 'speaking' ? 0.36 : 0.22;
      cur.jawOpen = lerp(cur.jawOpen, tgt.jawOpen, smooth);
      cur.lipWidth = lerp(cur.lipWidth, tgt.lipWidth, smooth);
      cur.lipRound = lerp(cur.lipRound, tgt.lipRound, smooth);
      cur.lipPress = lerp(cur.lipPress, tgt.lipPress, smooth);
      cur.teethVisible = lerp(cur.teethVisible, tgt.teethVisible, smooth);
      cur.amplitude = lerp(cur.amplitude, tgt.amplitude, 0.3);

      // Natural blinking cycle every 3-5 seconds
      if (now >= nextBlinkAt) {
        const dt = now - nextBlinkAt;
        if (dt < 160) {
          blinkProgress = Math.sin((dt / 160) * Math.PI);
        } else {
          blinkProgress = 0;
          nextBlinkAt = now + 2800 + Math.random() * 2400;
        }
      } else {
        blinkProgress = 0;
      }

      // Subtle natural head breathing & conversational micro-motion
      const breathY = Math.sin(now / 1500) * 1.4;
      const speakTilt =
        st === 'speaking'
          ? Math.sin(now / 520) * 0.008 * (0.4 + cur.amplitude)
          : st === 'listening'
          ? Math.sin(now / 2100) * 0.005
          : 0;
      const speakNodY =
        st === 'speaking' ? Math.sin(now / 360) * 1.8 * (0.3 + cur.amplitude) : 0;

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2 + breathY + speakNodY);
      ctx.rotate(speakTilt);
      ctx.scale(1.015, 1.015);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);

      // Face coordinates in normalized [0..1] space of 1024x1024 portrait
      const mx = 0; // relative to center (0.5 * w)
      const my = (0.412 - 0.5) * h; // ~0.412 * h
      const mouthBaseW = w * 0.112;
      const jawDropPx = cur.jawOpen * h * 0.036;

      // 1. Jaw-drop lower chin slice (authentic skin/chin displacement)
      if (jawDropPx > 0.4) {
        const sx = img.width * 0.41;
        const sy = img.height * 0.415;
        const sw = img.width * 0.18;
        const sh = img.height * 0.085;
        const dx = -w * 0.09;
        const dy = my + jawDropPx * 0.65;
        const dw = w * 0.18;
        const dh = h * 0.085;

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(mx, dy + dh * 0.42, dw * 0.48, dh * 0.5, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
        ctx.restore();
      }

      // 2. Interior mouth cavity, teeth, and articulated lips when speaking
      if (cur.jawOpen > 0.03 || cur.lipPress > 0.1) {
        const lipW = mouthBaseW * cur.lipWidth * (1 - cur.lipRound * 0.25);
        const openH = Math.max(1.5, jawDropPx * 0.92);

        ctx.save();
        // Oral cavity
        ctx.beginPath();
        ctx.ellipse(mx, my + openH * 0.38, lipW * 0.42, openH * 0.52, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(38, 12, 16, ${Math.min(0.95, 0.35 + cur.jawOpen * 0.75)})`;
        ctx.fill();

        // Subtle upper teeth hint for dental/open visemes (FF, SS, E, ih, aa)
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
        ctx.strokeStyle = 'rgba(155, 88, 86, 0.78)';
        ctx.lineWidth = Math.max(2, w * 0.0055);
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
        const leftEyeX = (0.435 - 0.5) * w;
        const rightEyeX = (0.562 - 0.5) * w;
        const eyeY = (0.305 - 0.5) * h;
        const eyeRx = w * 0.029;
        const eyeRy = h * 0.015 * blinkProgress;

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
    <div className="glass-card p-4 sm:p-5 flex flex-col gap-3 border border-[var(--border)]">
      {/* Avatar Video Frame */}
      <div
        className={`relative w-full aspect-square max-h-[380px] mx-auto rounded-2xl overflow-hidden ring-2 shadow-2xl transition-all duration-300 bg-slate-900 ${badge.ring}`}
      >
        {!imageFailed ? (
          <canvas
            ref={canvasRef}
            width={512}
            height={512}
            className="w-full h-full object-cover block"
          />
        ) : (
          <img
            src="/interviewer_avatar.png"
            alt={`${interviewerName} — ASHVANCE TECH AI Interviewer`}
            className="w-full h-full object-cover block"
          />
        )}

        {/* Top-left Live Status Badge */}
        <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15">
          <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
          <span className="text-[11px] font-bold tracking-wide text-white uppercase">
            {badge.label}
          </span>
        </div>

        {/* Bottom Identity & Audio-Driven Waveform Overlay */}
        <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent flex items-end justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold text-white leading-tight">{interviewerName}</p>
            <p className="text-[11px] text-cyan-300 font-medium">
              ASHVANCE TECH • AI Technical Interviewer
            </p>
          </div>

          <div className="flex items-end gap-1 h-6 shrink-0" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const barH =
                aiState === 'speaking' || (aiState === 'listening' && isUserSpeaking)
                  ? Math.max(5, Math.round(6 + amp * 18 * (0.5 + 0.5 * Math.sin(i * 1.3 + amp * 8))))
                  : 4;
              return (
                <span
                  key={i}
                  className={`w-1 rounded-full transition-all duration-75 ${
                    aiState === 'speaking'
                      ? 'bg-purple-400'
                      : aiState === 'listening'
                      ? 'bg-cyan-400'
                      : 'bg-slate-400/50'
                  }`}
                  style={{ height: `${barH}px` }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
