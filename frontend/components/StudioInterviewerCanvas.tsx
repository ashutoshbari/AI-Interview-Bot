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

// Measured normalized landmarks for /interviewer_avatar.png (1024x1024)
const LANDMARKS = {
    leftEyeX: 0.448,
    rightEyeX: 0.560,
    eyeY: 0.305,
    mouthCenterX: 0.502,
    lipLeftX: 0.448,
    lipRightX: 0.556,
    lipSeamY: 0.411,
};

interface StudioInterviewerCanvasProps {
    fsm: InterviewFSMState;
    stage: string;
    visemeFrame: VisemeTargetFrame | null;
    isUserSpeaking?: boolean;
}

/**
 * 60fps Photorealistic Canvas Avatar for Ananya Sharma:
 * - Feathered lower-lip & chin jaw articulation driven by phoneme visemes + audio amplitude
 * - Oral cavity shading, teeth, and bilabial/rounded lip shapes
 * - Natural eyelid blinking, breathing, speaking head tilt, and listening micro-nods
 */
export default function StudioInterviewerCanvas({
    fsm,
    stage,
    visemeFrame,
    isUserSpeaking = false,
}: StudioInterviewerCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const offscreenJawRef = useRef<HTMLCanvasElement | null>(null);
    const [imageReady, setImageReady] = useState(false);
    const [imageFailed, setImageFailed] = useState(false);

    const targetRef = useRef<VisemeTargetFrame>({
        jawOpen: 0,
        lipWidth: 1,
        lipRound: 0,
        lipPress: 0,
        teethVisible: 0,
        amplitude: 0,
    });
    const currentRef = useRef<VisemeTargetFrame>({ ...targetRef.current });
    const stateRef = useRef({ fsm, stage, isUserSpeaking });
    stateRef.current = { fsm, stage, isUserSpeaking };

    useEffect(() => {
        if (fsm === 'AI_SPEAKING' && visemeFrame) {
            targetRef.current = visemeFrame;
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
    }, [fsm, visemeFrame]);

    useEffect(() => {
        const img = new Image();
        img.src = '/interviewer_avatar.png';
        img.onload = () => {
            imgRef.current = img;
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

                    const imgData = jctx.getImageData(0, 0, sw, sh);
                    const d = imgData.data;
                    for (let y = 0; y < sh; y++) {
                        const ny = y / sh;
                        const bottomFade = ny > 0.65 ? Math.max(0, 1 - (ny - 0.65) / 0.35) : 1;
                        const topFade = ny < 0.04 ? ny / 0.04 : 1;
                        for (let x = 0; x < sw; x++) {
                            const nx = Math.abs(x / sw - 0.5) * 2;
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
        img.onerror = () => setImageFailed(true);
    }, []);

    useEffect(() => {
        if (!imageReady || imageFailed) return;
        const canvas = canvasRef.current;
        const img = imgRef.current;
        if (!canvas || !img) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let rafId = 0;
        let nextBlinkAt = performance.now() + 2400;
        let blinkProgress = 0;

        const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

        const render = (now: number) => {
            const w = canvas.width;
            const h = canvas.height;
            const { fsm: st, stage: stg, isUserSpeaking: userTalk } = stateRef.current;

            const tgt = targetRef.current;
            const cur = currentRef.current;
            const smooth = st === 'AI_SPEAKING' ? 0.46 : 0.22;
            cur.jawOpen = lerp(cur.jawOpen, tgt.jawOpen, smooth);
            cur.lipWidth = lerp(cur.lipWidth, tgt.lipWidth, smooth);
            cur.lipRound = lerp(cur.lipRound, tgt.lipRound, smooth);
            cur.lipPress = lerp(cur.lipPress, tgt.lipPress, smooth);
            cur.teethVisible = lerp(cur.teethVisible, tgt.teethVisible, smooth);
            cur.amplitude = lerp(cur.amplitude, tgt.amplitude, 0.35);

            // Natural blinking every 2.8-5.0s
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

            // Conversational breathing, speaking head articulation, and attentive listening nods
            const breathY = Math.sin(now / 1550) * 1.4;
            const speakTilt =
                st === 'AI_SPEAKING'
                    ? Math.sin(now / 520) * 0.008 * (0.35 + cur.amplitude)
                    : st === 'LISTENING'
                      ? Math.sin(now / 2200) * 0.004
                      : st === 'THINKING'
                        ? Math.sin(now / 1700) * 0.005
                        : 0;
            const headNodY =
                st === 'AI_SPEAKING'
                    ? Math.sin(now / 360) * 2.0 * (0.25 + cur.amplitude)
                    : st === 'LISTENING' && userTalk
                      ? Math.sin(now / 650) * 1.8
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
            ctx.scale(1.018, 1.018);
            ctx.drawImage(img, 0, cropY, cropW, cropH, -w / 2, -h / 2, w, h);

            const toCanvasX = (nx: number) => (nx - 0.5) * w;
            const toCanvasY = (ny: number) => ((ny * srcSize - cropY) / cropH - 0.5) * h;

            const mx = toCanvasX(LANDMARKS.mouthCenterX);
            const seamY = toCanvasY(LANDMARKS.lipSeamY);
            const mouthSpan = (LANDMARKS.lipRightX - LANDMARKS.lipLeftX) * w;
            const jawDropPx = cur.jawOpen * h * 0.052;

            // 1. Lower-lip & chin displacement + oral cavity & teeth
            if (jawDropPx > 0.6) {
                const lipW = mouthSpan * cur.lipWidth * (1 - cur.lipRound * 0.28);
                const halfW = lipW * 0.46;
                const cavityTop = seamY - 1.0;
                const cavityBottom = seamY + jawDropPx;
                const midY = (cavityTop + cavityBottom) * 0.5;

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
                ctx.clip();

                if (cur.teethVisible > 0.12 && jawDropPx > 2.4) {
                    const teethH = Math.min(jawDropPx * 0.46, h * 0.016);
                    const teethGrad = ctx.createLinearGradient(mx, cavityTop, mx, cavityTop + teethH);
                    teethGrad.addColorStop(0, 'rgba(205, 195, 188, 0.92)');
                    teethGrad.addColorStop(0.35, `rgba(246, 241, 236, ${Math.min(0.95, cur.teethVisible * 0.95)})`);
                    teethGrad.addColorStop(1, `rgba(235, 228, 220, ${Math.min(0.92, cur.teethVisible * 0.9)})`);
                    ctx.fillStyle = teethGrad;
                    ctx.beginPath();
                    ctx.roundRect(mx - halfW * 0.78, cavityTop - 1, halfW * 1.56, teethH + 1, 3);
                    ctx.fill();
                }

                if (cur.jawOpen > 0.32 && jawDropPx > 6) {
                    ctx.fillStyle = 'rgba(156, 72, 78, 0.68)';
                    ctx.beginPath();
                    ctx.ellipse(
                        mx,
                        cavityBottom - jawDropPx * 0.12,
                        halfW * 0.58,
                        jawDropPx * 0.34,
                        0,
                        Math.PI,
                        Math.PI * 2
                    );
                    ctx.fill();
                }
                ctx.restore();

                const jawSprite = offscreenJawRef.current;
                if (jawSprite) {
                    const dw = w * 0.24 * (0.94 + (cur.lipWidth - 1) * 0.25);
                    const dh = ((img.height * 0.115) / cropH) * h;
                    const dx = mx - dw / 2;
                    const dy = seamY + jawDropPx * 0.72;
                    ctx.drawImage(jawSprite, dx, dy, dw, dh);
                }

                ctx.save();
                ctx.strokeStyle = 'rgba(110, 52, 54, 0.45)';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(mx - halfW, seamY);
                ctx.quadraticCurveTo(mx, seamY - Math.min(3, jawDropPx * 0.14), mx + halfW, seamY);
                ctx.stroke();

                if (cur.lipRound > 0.35) {
                    ctx.strokeStyle = `rgba(148, 82, 82, ${cur.lipRound * 0.42})`;
                    ctx.lineWidth = 2.2;
                    ctx.beginPath();
                    ctx.ellipse(
                        mx,
                        midY + jawDropPx * 0.12,
                        halfW * 0.92,
                        jawDropPx * 0.68,
                        0,
                        0,
                        Math.PI * 2
                    );
                    ctx.stroke();
                }
                ctx.restore();
            } else if (cur.lipPress > 0.4) {
                ctx.save();
                ctx.strokeStyle = 'rgba(116, 62, 62, 0.55)';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(mx - mouthSpan * 0.44, seamY);
                ctx.quadraticCurveTo(mx, seamY + 1.0, mx + mouthSpan * 0.44, seamY);
                ctx.stroke();
                ctx.restore();
            } else if (stg === 'greeting' || st === 'LISTENING' || st === 'COMPLETED') {
                ctx.save();
                ctx.strokeStyle = 'rgba(128, 70, 68, 0.22)';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(mx - mouthSpan * 0.47, seamY - 1.2);
                ctx.quadraticCurveTo(mx, seamY + 2.6, mx + mouthSpan * 0.47, seamY - 1.2);
                ctx.stroke();
                ctx.restore();
            }

            // 2. Natural eyelid blinking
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

    if (imageFailed) {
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
