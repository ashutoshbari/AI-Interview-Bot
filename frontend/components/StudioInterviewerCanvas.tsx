'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { InterviewFSMState } from '@/lib/InterviewFSM';

export interface VisemeTargetFrame {
    jawOpen: number;
    lipWidth: number;
    lipRound: number;
    lipPress: number;
    teethVisible: number;
    amplitude: number;
    viseme?: string;
}

export const VISEME_SHAPES: Record<string, Omit<VisemeTargetFrame, 'amplitude'> & { amp: number }> = {
    sil: { jawOpen: 0.0, lipWidth: 1.0, lipRound: 0.0, lipPress: 0.0, teethVisible: 0.0, amp: 0.04 },
    PP:  { jawOpen: 0.02, lipWidth: 0.92, lipRound: 0.05, lipPress: 0.95, teethVisible: 0.0, amp: 0.25 },
    FF:  { jawOpen: 0.16, lipWidth: 1.04, lipRound: 0.0, lipPress: 0.25, teethVisible: 0.72, amp: 0.38 },
    TH:  { jawOpen: 0.24, lipWidth: 1.02, lipRound: 0.0, lipPress: 0.05, teethVisible: 0.65, amp: 0.42 },
    DD:  { jawOpen: 0.28, lipWidth: 1.0, lipRound: 0.04, lipPress: 0.05, teethVisible: 0.48, amp: 0.48 },
    kk:  { jawOpen: 0.34, lipWidth: 0.98, lipRound: 0.08, lipPress: 0.0, teethVisible: 0.32, amp: 0.50 },
    CH:  { jawOpen: 0.32, lipWidth: 0.90, lipRound: 0.38, lipPress: 0.0, teethVisible: 0.52, amp: 0.58 },
    SS:  { jawOpen: 0.20, lipWidth: 1.08, lipRound: 0.0, lipPress: 0.05, teethVisible: 0.78, amp: 0.44 },
    nn:  { jawOpen: 0.22, lipWidth: 0.98, lipRound: 0.04, lipPress: 0.12, teethVisible: 0.36, amp: 0.38 },
    RR:  { jawOpen: 0.30, lipWidth: 0.92, lipRound: 0.28, lipPress: 0.0, teethVisible: 0.30, amp: 0.46 },
    ih:  { jawOpen: 0.42, lipWidth: 1.12, lipRound: 0.0, lipPress: 0.0, teethVisible: 0.66, amp: 0.68 },
    E:   { jawOpen: 0.56, lipWidth: 1.14, lipRound: 0.02, lipPress: 0.0, teethVisible: 0.72, amp: 0.76 },
    oh:  { jawOpen: 0.64, lipWidth: 0.78, lipRound: 0.85, lipPress: 0.0, teethVisible: 0.24, amp: 0.84 },
    ou:  { jawOpen: 0.48, lipWidth: 0.72, lipRound: 0.95, lipPress: 0.0, teethVisible: 0.14, amp: 0.78 },
    aa:  { jawOpen: 0.84, lipWidth: 1.06, lipRound: 0.14, lipPress: 0.0, teethVisible: 0.60, amp: 0.96 },
};

// Exact sprite coordinates on 1024x1024 /interviewer_avatar.png
const MOUTH_RECT = { x: 380 / 1024, y: 368 / 1024, w: 256 / 1024, h: 156 / 1024 };
const EYE_RECT = { x: 388 / 1024, y: 278 / 1024, w: 240 / 1024, h: 64 / 1024 };

interface PoseWeights {
    wSpeak: number;
    wWide: number;
    wRound: number;
    amplitude: number;
}

function computeTargetPoseWeights(fsm: InterviewFSMState, frame: VisemeTargetFrame | null): PoseWeights {
    if (fsm !== 'AI_SPEAKING' || !frame) {
        return { wSpeak: 0, wWide: 0, wRound: 0, amplitude: 0 };
    }

    const amp = Math.max(0, Math.min(1, frame.amplitude));
    const vis = frame.viseme || '';

    // Bilabial closure / silence -> relax toward closed lips
    if (vis === 'sil' || vis === 'PP' || frame.lipPress > 0.65) {
        return { wSpeak: 0.04, wWide: 0.0, wRound: 0.0, amplitude: amp * 0.25 };
    }

    // Rounded vowels / lip protrusion (oh, ou, RR, CH)
    if (vis === 'oh' || vis === 'ou' || frame.lipRound > 0.45) {
        const roundIntensity = Math.min(1, 0.55 + amp * 0.45);
        return {
            wSpeak: 0.15 * (1 - roundIntensity),
            wWide: 0.0,
            wRound: roundIntensity,
            amplitude: amp,
        };
    }

    if (vis === 'RR' || vis === 'CH') {
        return {
            wSpeak: 0.42,
            wWide: 0.08,
            wRound: Math.min(0.75, 0.35 + amp * 0.4),
            amplitude: amp,
        };
    }

    // Wide open vowels (aa, kk)
    if (vis === 'aa' || frame.jawOpen > 0.68) {
        const wideIntensity = Math.min(1, 0.48 + amp * 0.52);
        return {
            wSpeak: 0.28 * (1 - wideIntensity * 0.5),
            wWide: wideIntensity,
            wRound: 0.0,
            amplitude: amp,
        };
    }

    if (vis === 'kk' || vis === 'E') {
        const wideMix = Math.min(0.65, 0.22 + amp * 0.42);
        const speakMix = Math.min(0.95, 0.58 + amp * 0.35);
        return {
            wSpeak: speakMix,
            wWide: wideMix,
            wRound: 0.0,
            amplitude: amp,
        };
    }

    // Conversational dental / front vowels / consonants (FF, TH, SS, DD, nn, ih)
    const speakIntensity = Math.min(1, 0.42 + frame.jawOpen * 0.45 + amp * 0.42);
    return {
        wSpeak: speakIntensity,
        wWide: amp > 0.72 ? (amp - 0.72) * 0.85 : 0.0,
        wRound: 0.0,
        amplitude: amp,
    };
}

interface StudioInterviewerCanvasProps {
    fsm: InterviewFSMState;
    stage: string;
    visemeFrame: VisemeTargetFrame | null;
    isUserSpeaking?: boolean;
}

/**
 * Photorealistic 60fps Talking-Head Canvas Renderer for Ananya Sharma:
 * - Zero synthetic painted ovals or geometric teeth
 * - Blends aligned real photographic mouth/jaw/cheek & blink sprites
 * - Natural webcam-like head micro-motion, breathing, speaking emphasis, and listening nods
 */
export default function StudioInterviewerCanvas({
    fsm,
    stage,
    visemeFrame,
    isUserSpeaking = false,
}: StudioInterviewerCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const imagesRef = useRef<{
        base: HTMLImageElement | null;
        speak: HTMLImageElement | null;
        wide: HTMLImageElement | null;
        round: HTMLImageElement | null;
        blink: HTMLImageElement | null;
    }>({ base: null, speak: null, wide: null, round: null, blink: null });
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);

    const targetRef = useRef<PoseWeights>({ wSpeak: 0, wWide: 0, wRound: 0, amplitude: 0 });
    const currentRef = useRef<PoseWeights>({ wSpeak: 0, wWide: 0, wRound: 0, amplitude: 0 });
    const stateRef = useRef({ fsm, stage, isUserSpeaking });
    stateRef.current = { fsm, stage, isUserSpeaking };

    useEffect(() => {
        targetRef.current = computeTargetPoseWeights(fsm, visemeFrame);
    }, [fsm, visemeFrame]);

    useEffect(() => {
        let cancelled = false;
        const loadImg = (src: string) =>
            new Promise<HTMLImageElement>((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error(`Failed to load ${src}`));
                img.src = src;
            });

        Promise.all([
            loadImg('/interviewer_avatar.png'),
            loadImg('/avatar/mouth_speak.png'),
            loadImg('/avatar/mouth_wide_aa.png'),
            loadImg('/avatar/mouth_round_oh.png'),
            loadImg('/avatar/eyes_blink.png'),
        ])
            .then(([base, speak, wide, round, blink]) => {
                if (cancelled) return;
                imagesRef.current = { base, speak, wide, round, blink };
                setReady(true);
            })
            .catch(() => {
                if (!cancelled) setFailed(true);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!ready || failed) return;
        const canvas = canvasRef.current;
        const { base, speak, wide, round, blink } = imagesRef.current;
        if (!canvas || !base) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let rafId = 0;
        let nextBlinkAt = performance.now() + 2200;
        let blinkDurationMs = 175;

        const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

        const render = (now: number) => {
            const w = canvas.width;
            const h = canvas.height;
            const { fsm: st, isUserSpeaking: userTalk } = stateRef.current;

            const tgt = targetRef.current;
            const cur = currentRef.current;
            const smooth = st === 'AI_SPEAKING' ? 0.36 : 0.18;
            cur.wSpeak = lerp(cur.wSpeak, tgt.wSpeak, smooth);
            cur.wWide = lerp(cur.wWide, tgt.wWide, smooth);
            cur.wRound = lerp(cur.wRound, tgt.wRound, smooth);
            cur.amplitude = lerp(cur.amplitude, tgt.amplitude, 0.28);

            // Natural blinking with occasional double-blink
            let blinkAlpha = 0;
            if (now >= nextBlinkAt) {
                const dt = now - nextBlinkAt;
                if (dt < blinkDurationMs) {
                    const p = dt / blinkDurationMs;
                    blinkAlpha = Math.sin(p * Math.PI);
                } else {
                    blinkAlpha = 0;
                    const doubleBlink = Math.random() < 0.18;
                    nextBlinkAt = now + (doubleBlink ? 240 : 2800 + Math.random() * 2300);
                    blinkDurationMs = 155 + Math.random() * 35;
                }
            }

            // Organic webcam-like human micro-motion (never frozen)
            const tSec = now / 1000;
            const breathY = Math.sin(tSec * 1.45) * 1.6;
            const idleSwayX = Math.sin(tSec * 0.72) * 1.2 + Math.cos(tSec * 0.43) * 0.7;
            const idleTilt = Math.sin(tSec * 0.58) * 0.0045;

            const speakNodY =
                st === 'AI_SPEAKING'
                    ? Math.sin(tSec * 5.2) * 2.1 * (0.25 + cur.amplitude)
                    : st === 'LISTENING' && userTalk
                      ? Math.sin(tSec * 3.1) * 1.9
                      : 0;
            const speakTilt =
                st === 'AI_SPEAKING'
                    ? Math.sin(tSec * 2.6) * 0.009 * (0.3 + cur.amplitude)
                    : st === 'THINKING'
                      ? Math.sin(tSec * 1.4) * 0.007
                      : 0;

            const srcSize = base.width;
            const aspect = w / h;
            const cropW = srcSize;
            const cropH = srcSize / aspect;
            const cropY = Math.max(0, (srcSize - cropH) * 0.22);

            ctx.clearRect(0, 0, w, h);
            ctx.save();
            ctx.translate(w / 2 + idleSwayX, h / 2 + breathY + speakNodY);
            ctx.rotate(idleTilt + speakTilt);
            ctx.scale(1.022, 1.022);

            // Base portrait
            ctx.drawImage(base, 0, cropY, cropW, cropH, -w / 2, -h / 2, w, h);

            // Helper to map normalized 1024x1024 sprite coordinates onto canvas
            const mapRect = (rect: { x: number; y: number; w: number; h: number }) => {
                const dx = (rect.x - 0.5) * w;
                const dy = ((rect.y * srcSize - cropY) / cropH - 0.5) * h;
                const dw = rect.w * w;
                const dh = ((rect.h * srcSize) / cropH) * h;
                return { dx, dy, dw, dh };
            };

            // Composite aligned photographic viseme sprites (zero painted ovals/rectangles!)
            const mBox = mapRect(MOUTH_RECT);
            if (speak && cur.wSpeak > 0.015) {
                ctx.save();
                ctx.globalAlpha = Math.min(1, cur.wSpeak);
                ctx.drawImage(speak, mBox.dx, mBox.dy, mBox.dw, mBox.dh);
                ctx.restore();
            }
            if (wide && cur.wWide > 0.015) {
                ctx.save();
                ctx.globalAlpha = Math.min(1, cur.wWide);
                ctx.drawImage(wide, mBox.dx, mBox.dy, mBox.dw, mBox.dh);
                ctx.restore();
            }
            if (round && cur.wRound > 0.015) {
                ctx.save();
                ctx.globalAlpha = Math.min(1, cur.wRound);
                ctx.drawImage(round, mBox.dx, mBox.dy, mBox.dw, mBox.dh);
                ctx.restore();
            }

            // Composite aligned photographic eyelid blink sprite
            if (blink && blinkAlpha > 0.02) {
                const eBox = mapRect(EYE_RECT);
                ctx.save();
                ctx.globalAlpha = Math.min(1, blinkAlpha);
                ctx.drawImage(blink, eBox.dx, eBox.dy, eBox.dw, eBox.dh);
                ctx.restore();
            }

            ctx.restore();
            rafId = requestAnimationFrame(render);
        };

        rafId = requestAnimationFrame(render);
        return () => cancelAnimationFrame(rafId);
    }, [ready, failed]);

    if (failed) {
        return (
            <img
                src="/interviewer_avatar.png"
                alt="Ananya Sharma — Senior Technical Interviewer"
                className="w-full h-full object-cover object-top block"
            />
        );
    }

    return (
        <canvas
            ref={canvasRef}
            width={800}
            height={540}
            className="w-full h-full object-cover block"
        />
    );
}
