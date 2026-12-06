'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { LipSyncEngine } from '@/lib/LipSyncEngine';
import {
    AvatarAnimationController,
    type AvatarGestureState,
    type HumanoidRigBones,
} from '@/lib/AvatarAnimationController';
import { createAnanyaPrototypeRig, createStudioEnvironment } from '@/lib/ThreeAvatarBuilder';
import type { AvatarAIState } from './FemaleInterviewerAvatar';

export interface ThreeAvatarTelemetry {
    activeViseme: string;
    activeWord: string;
    syncDriftMs: number;
    assetMode: 'vrm' | 'glb' | 'prototype';
    boneCount: number;
    morphTargetCount: number;
}

export interface ThreeAvatarInterviewerProps {
    aiState: AvatarAIState;
    stage?: string;
    interviewerName?: string;
    userAudioLevel?: number;
    isUserSpeaking?: boolean;
    statusDetail?: string;
    lipSyncEngine?: LipSyncEngine | null;
    animationController?: AvatarAnimationController | null;
    onTelemetry?: (telemetry: ThreeAvatarTelemetry) => void;
}

const STATE_BADGE: Record<AvatarAIState, { label: string; dot: string; statusText: string }> = {
    preparing: {
        label: 'Preparing',
        dot: 'bg-cyan-400 animate-pulse',
        statusText: 'Ananya is preparing the next question...',
    },
    speaking: {
        label: 'Speaking',
        dot: 'bg-purple-400 animate-pulse',
        statusText: 'Ananya is speaking...',
    },
    listening: {
        label: 'Listening',
        dot: 'bg-cyan-400 animate-ping',
        statusText: 'Listening to your response...',
    },
    transcribing: {
        label: 'Capturing',
        dot: 'bg-sky-400 animate-pulse',
        statusText: 'Capturing your answer...',
    },
    evaluating: {
        label: 'Thinking',
        dot: 'bg-indigo-400 animate-pulse',
        statusText: 'Reviewing your response...',
    },
    thinking: {
        label: 'Thinking',
        dot: 'bg-indigo-400 animate-pulse',
        statusText: 'Formulating next follow-up...',
    },
    recovering: {
        label: 'Reconnecting',
        dot: 'bg-amber-400 animate-pulse',
        statusText: 'Reconnecting audio session...',
    },
    completed: {
        label: 'Completed',
        dot: 'bg-emerald-400',
        statusText: 'Thank you for completing the interview.',
    },
    error: {
        label: 'Notice',
        dot: 'bg-rose-400',
        statusText: 'Please check microphone or audio settings.',
    },
    idle: {
        label: 'Ready',
        dot: 'bg-emerald-400',
        statusText: 'Ananya Sharma is ready.',
    },
};

function mapAIStateToGesture(aiState: AvatarAIState, stage?: string): AvatarGestureState {
    switch (aiState) {
        case 'speaking':
            if (stage === 'introduction') return 'GREETING';
            if (stage === 'closing') return 'CLOSING';
            return 'SPEAKING';
        case 'listening':
        case 'transcribing':
            return 'LISTENING';
        case 'preparing':
        case 'evaluating':
        case 'thinking':
            return 'THINKING';
        case 'completed':
            return 'CLOSING';
        case 'idle':
        case 'recovering':
        case 'error':
        default:
            return 'IDLE';
    }
}

function mapExternalSceneBones(root: THREE.Object3D, vrm?: VRM | null): {
    bones: HumanoidRigBones;
    jawBone: THREE.Object3D | null;
    morphMeshes: THREE.Mesh[];
    boneCount: number;
    morphTargetCount: number;
} {
    const morphMeshes: THREE.Mesh[] = [];
    const namedBones = new Map<string, THREE.Object3D>();
    let boneCount = 0;
    let morphTargetCount = 0;

    root.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) {
            boneCount++;
        }
        namedBones.set(obj.name.toLowerCase().replace(/[^a-z0-9]/g, ''), obj);

        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.morphTargetDictionary && Object.keys(mesh.morphTargetDictionary).length > 0) {
            morphMeshes.push(mesh);
            morphTargetCount += Object.keys(mesh.morphTargetDictionary).length;
        }
    });

    if (vrm?.humanoid) {
        const getVrmBone = (name: string) => {
            try {
                return (vrm.humanoid as any).getNormalizedBoneNode?.(name) ||
                    (vrm.humanoid as any).getRawBoneNode?.(name) ||
                    null;
            } catch {
                return null;
            }
        };
        return {
            bones: {
                spine: getVrmBone('spine'),
                chest: getVrmBone('upperChest') || getVrmBone('chest'),
                neck: getVrmBone('neck'),
                head: getVrmBone('head'),
                leftShoulder: getVrmBone('leftShoulder'),
                rightShoulder: getVrmBone('rightShoulder'),
                leftUpperArm: getVrmBone('leftUpperArm'),
                rightUpperArm: getVrmBone('rightUpperArm'),
                leftForearm: getVrmBone('leftLowerArm'),
                rightForearm: getVrmBone('rightLowerArm'),
                leftHand: getVrmBone('leftHand'),
                rightHand: getVrmBone('rightHand'),
                leftEye: getVrmBone('leftEye'),
                rightEye: getVrmBone('rightEye'),
            },
            jawBone: getVrmBone('jaw'),
            morphMeshes,
            boneCount,
            morphTargetCount,
        };
    }

    const findBone = (...candidates: string[]): THREE.Object3D | null => {
        for (const c of candidates) {
            const key = c.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (namedBones.has(key)) return namedBones.get(key)!;
            for (const [bKey, node] of Array.from(namedBones.entries())) {
                if (bKey.endsWith(key)) return node;
            }
        }
        return null;
    };

    return {
        bones: {
            spine: findBone('Spine', 'mixamorigSpine'),
            chest: findBone('Chest', 'Spine2', 'UpperChest', 'mixamorigSpine2'),
            neck: findBone('Neck', 'mixamorigNeck'),
            head: findBone('Head', 'mixamorigHead'),
            leftShoulder: findBone('LeftShoulder', 'mixamorigLeftShoulder'),
            rightShoulder: findBone('RightShoulder', 'mixamorigRightShoulder'),
            leftUpperArm: findBone('LeftUpperArm', 'LeftArm', 'mixamorigLeftArm'),
            rightUpperArm: findBone('RightUpperArm', 'RightArm', 'mixamorigRightArm'),
            leftForearm: findBone('LeftForeArm', 'LeftLowerArm', 'mixamorigLeftForeArm'),
            rightForearm: findBone('RightForeArm', 'RightLowerArm', 'mixamorigRightForeArm'),
            leftHand: findBone('LeftHand', 'mixamorigLeftHand'),
            rightHand: findBone('RightHand', 'mixamorigRightHand'),
            leftEye: findBone('LeftEye'),
            rightEye: findBone('RightEye'),
        },
        jawBone: findBone('Jaw', 'CC_Base_JawRoot'),
        morphMeshes,
        boneCount,
        morphTargetCount,
    };
}

function isDarkDocumentTheme(): boolean {
    if (typeof document === 'undefined') return true;
    const html = document.documentElement;
    if (html.classList.contains('dark')) return true;
    if (html.getAttribute('data-theme') === 'light') return false;
    return !html.classList.contains('light');
}

export default function ThreeAvatarInterviewer({
    aiState,
    stage,
    interviewerName = 'Ananya Sharma',
    userAudioLevel = 0,
    isUserSpeaking = false,
    statusDetail,
    lipSyncEngine,
    animationController,
    onTelemetry,
}: ThreeAvatarInterviewerProps) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const [webglSupported, setWebglSupported] = useState(true);
    const [assetMode, setAssetMode] = useState<'vrm' | 'glb' | 'prototype'>('prototype');
    const [activeViseme, setActiveViseme] = useState('sil');
    const [speechAmp, setSpeechAmp] = useState(0);

    // Live reactive props kept in refs so the single 60fps RAF loop reads latest without rebuilding Three.js
    const stateRef = useRef({
        aiState,
        stage,
        userAudioLevel,
        isUserSpeaking,
    });
    stateRef.current = { aiState, stage, userAudioLevel, isUserSpeaking };

    const lipSyncRef = useRef<LipSyncEngine>(lipSyncEngine ?? new LipSyncEngine());
    if (lipSyncEngine) lipSyncRef.current = lipSyncEngine;

    const animCtrlRef = useRef<AvatarAnimationController>(animationController ?? new AvatarAnimationController());
    if (animationController) animCtrlRef.current = animationController;

    const telemetryCbRef = useRef(onTelemetry);
    telemetryCbRef.current = onTelemetry;

    // Trigger natural gesture transitions cleanly on AI state transitions
    const prevAiStateRef = useRef<AvatarAIState>(aiState);
    useEffect(() => {
        const prev = prevAiStateRef.current;
        prevAiStateRef.current = aiState;
        if (prev !== aiState) {
            if (aiState === 'evaluating' || (prev === 'listening' && aiState === 'preparing')) {
                animCtrlRef.current.triggerTransient('ACKNOWLEDGING', 1400);
            } else if (aiState === 'completed') {
                animCtrlRef.current.triggerTransient('CLOSING', 3500);
            }
        }
    }, [aiState]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return;

        // 1. Check WebGL capability safely before instantiating Three.js
        const probeCtx = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (!probeCtx) {
            setWebglSupported(false);
            return;
        }

        let disposed = false;
        let renderer: THREE.WebGLRenderer;
        try {
            renderer = new THREE.WebGLRenderer({
                canvas,
                antialias: true,
                alpha: false,
                powerPreference: 'high-performance',
            });
        } catch {
            setWebglSupported(false);
            return;
        }

        const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 20);
        camera.position.set(0, 0.09, 0.88);
        camera.lookAt(0, 0.03, 0);

        const updateSize = () => {
            if (disposed || !container) return;
            const w = Math.max(280, container.clientWidth);
            const h = Math.max(210, container.clientHeight);
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
        };
        updateSize();

        const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
        resizeObserver?.observe(container);

        // 2. Studio backdrop & 3-point theme-aware lighting
        const studioEnv = createStudioEnvironment(scene, isDarkDocumentTheme());

        const themeObserver =
            typeof MutationObserver !== 'undefined'
                ? new MutationObserver(() => {
                      studioEnv.updateTheme(isDarkDocumentTheme());
                  })
                : null;
        themeObserver?.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'data-theme'],
        });

        // Reduced motion listener
        let reducedMotion =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        const motionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
        const onMotionChange = (e: MediaQueryListEvent) => {
            reducedMotion = e.matches;
        };
        motionQuery?.addEventListener?.('change', onMotionChange);

        // 3. Mount fallback 3D prototype rig immediately so frame 1 is interactive & zero-delay,
        //    and asynchronously check/upgrade if a custom external .vrm/.glb model is mounted.
        let prototypeRig: ReturnType<typeof createAnanyaPrototypeRig> | null = createAnanyaPrototypeRig();
        scene.add(prototypeRig.root);

        let activeVrm: VRM | null = null;
        let activeExternalRoot: THREE.Object3D | null = null;
        let rigBones: HumanoidRigBones = prototypeRig.bones;
        let jawBone: THREE.Object3D | null = prototypeRig.jawBone;
        let morphMeshes: THREE.Mesh[] = prototypeRig.morphMeshes;
        let currentAssetMode: 'vrm' | 'glb' | 'prototype' = 'prototype';
        let boneCount = 19;
        let morphTargetCount = prototypeRig.morphMeshes[0]
            ? Object.keys(prototypeRig.morphMeshes[0].morphTargetDictionary || {}).length
            : 0;

        const tryLoadExternalAvatar = async () => {
            const candidateUrls = [
                process.env.NEXT_PUBLIC_AVATAR_MODEL_URL || '',
                '/models/ananya_sharma.vrm',
                '/models/ananya_sharma.glb',
            ].filter(Boolean);

            for (const url of candidateUrls) {
                if (disposed) return;
                try {
                    const headResp = await fetch(url, { method: 'HEAD' });
                    const contentType = headResp.headers.get('content-type') || '';
                    if (!headResp.ok || contentType.includes('text/html')) continue;

                    const loader = new GLTFLoader();
                    loader.register((parser) => new VRMLoaderPlugin(parser));
                    const gltf = await loader.loadAsync(url);
                    if (disposed) return;

                    const vrm: VRM | undefined = (gltf.userData as any)?.vrm;
                    const loadedRoot = vrm ? vrm.scene : gltf.scene;

                    // Compute bounds & frame chest-up corporate interview pose
                    const box = new THREE.Box3().setFromObject(loadedRoot);
                    const size = new THREE.Vector3();
                    box.getSize(size);
                    const targetHeight = 1.65;
                    const scale = size.y > 0.1 ? targetHeight / size.y : 1;
                    loadedRoot.scale.setScalar(scale);

                    const scaledBox = new THREE.Box3().setFromObject(loadedRoot);
                    loadedRoot.position.set(0, -scaledBox.max.y + 0.24, 0.02);
                    if (vrm) {
                        // VRM 0.x faces -Z by default; VRM 1.0 faces +Z
                        loadedRoot.rotation.y = (vrm as any).meta?.metaVersion === '0' ? Math.PI : 0;
                    }

                    const mapped = mapExternalSceneBones(loadedRoot, vrm);

                    // Swap prototype rig cleanly once external 3D rig is parsed
                    if (prototypeRig) {
                        scene.remove(prototypeRig.root);
                        prototypeRig.dispose();
                        prototypeRig = null;
                    }

                    scene.add(loadedRoot);
                    activeVrm = vrm || null;
                    activeExternalRoot = loadedRoot;
                    rigBones = mapped.bones;
                    jawBone = mapped.jawBone;
                    morphMeshes = mapped.morphMeshes;
                    currentAssetMode = vrm ? 'vrm' : 'glb';
                    boneCount = mapped.boneCount;
                    morphTargetCount = mapped.morphTargetCount;
                    setAssetMode(currentAssetMode);
                    return;
                } catch {
                    // Continue to next candidate or keep prototype rig
                }
            }
        };

        void tryLoadExternalAvatar();

        // 4. Unified 60fps render, LipSyncEngine & AnimationController loop
        let rafId = 0;
        let lastTs = performance.now();
        let hudThrottleTs = 0;
        const startTs = lastTs;

        const animate = (now: number) => {
            if (disposed) return;
            const deltaSec = Math.min((now - lastTs) / 1000, 0.1);
            const elapsedSec = (now - startTs) / 1000;
            lastTs = now;

            const current = stateRef.current;

            // Update lip-sync morph targets + jaw bone locked to HTMLAudioElement.currentTime
            const lipTelemetry = lipSyncRef.current.updateMorphTargets(deltaSec, {
                morphMeshes,
                jawBone,
                vrm: activeVrm,
            });

            // Update skeleton gestures, blinking, gaze & breathing
            const targetGesture = mapAIStateToGesture(current.aiState, current.stage);
            animCtrlRef.current.update(
                {
                    deltaSec,
                    elapsedSec,
                    state: targetGesture,
                    speechAmplitude: lipTelemetry.audioAmplitude,
                    userAudioLevel: current.userAudioLevel,
                    isUserSpeaking: current.isUserSpeaking,
                    reducedMotion: Boolean(reducedMotion),
                },
                rigBones,
                morphMeshes,
                activeVrm
            );

            if (activeVrm && typeof activeVrm.update === 'function') {
                activeVrm.update(deltaSec);
            }

            renderer.render(scene, camera);

            // Throttle React HUD state updates to ~15Hz so WebGL stays 60fps smooth
            if (now - hudThrottleTs > 65) {
                hudThrottleTs = now;
                setActiveViseme(lipTelemetry.activeViseme);
                setSpeechAmp(lipTelemetry.audioAmplitude);
                telemetryCbRef.current?.({
                    activeViseme: lipTelemetry.activeViseme,
                    activeWord: lipTelemetry.activeWord,
                    syncDriftMs: lipTelemetry.syncDriftMs,
                    assetMode: currentAssetMode,
                    boneCount,
                    morphTargetCount,
                });
            }

            rafId = requestAnimationFrame(animate);
        };

        rafId = requestAnimationFrame(animate);

        return () => {
            disposed = true;
            cancelAnimationFrame(rafId);
            resizeObserver?.disconnect();
            themeObserver?.disconnect();
            motionQuery?.removeEventListener?.('change', onMotionChange);
            studioEnv.dispose();
            prototypeRig?.dispose();
            if (activeExternalRoot) {
                scene.remove(activeExternalRoot);
            }
            renderer.dispose();
        };
    }, []);

    const badge = STATE_BADGE[aiState] || STATE_BADGE.idle;
    const isSpeaking = aiState === 'speaking';
    const isListening = aiState === 'listening' || aiState === 'transcribing';
    const isPreparing = aiState === 'preparing';

    if (!webglSupported) {
        return (
            <div className="glass-card rounded-3xl p-6 border border-[var(--border)] bg-[var(--surface)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${badge.dot}`} />
                        <span className="text-sm font-bold text-[var(--text-primary)]">{interviewerName}</span>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-500/15 text-[var(--text-secondary)]">
                        Voice Mode (WebGL Unavailable)
                    </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                    3D WebGL acceleration is disabled on this device. Continuing with full AI voice and live transcript.
                </p>
                <p className="text-xs font-medium text-[var(--primary)]">{statusDetail || badge.statusText}</p>
            </div>
        );
    }

    return (
        <div className="relative rounded-3xl overflow-hidden border border-[var(--border)] shadow-xl bg-slate-950/95">
            {/* WebGL 3D Viewport */}
            <div ref={containerRef} className="relative w-full aspect-[16/10] sm:aspect-[16/9] min-h-[240px] max-h-[430px]">
                <canvas
                    ref={canvasRef}
                    className="w-full h-full block"
                    aria-label={`${interviewerName} 3D AI Interviewer`}
                />

                {/* Top-Left: Live Session & Interviewer State Pill */}
                <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-none">
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-white text-[11px] font-semibold shadow-sm">
                        <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                        <span>{badge.label}</span>
                    </div>
                </div>

                {/* Top-Right: Honest 3D Rig / Model Mode Badge */}
                <div className="absolute top-3 right-3 pointer-events-none">
                    <span
                        title={
                            assetMode === 'prototype'
                                ? 'Interactive Three.js rigged 3D prototype with synchronized ARKit lip morph targets'
                                : `Loaded 3D ${assetMode.toUpperCase()} digital human rig`
                        }
                        className="px-2.5 py-1 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/15 text-[10px] font-mono text-cyan-300"
                    >
                        {assetMode === 'prototype' ? '3D Rigged Prototype' : `3D ${assetMode.toUpperCase()} Digital Human`}
                    </span>
                </div>

                {/* Center-Bottom: Subtle Status & Lip-Synced Audio Indicator */}
                <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent flex flex-wrap items-end justify-between gap-3 pointer-events-none">
                    <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                            <span className="text-sm sm:text-base font-bold text-white tracking-tight">
                                {interviewerName}
                            </span>
                            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/30 border border-indigo-400/30 text-indigo-200">
                                AI Technical Interviewer
                            </span>
                        </div>
                        <p className="text-xs text-slate-200/90 font-medium">
                            {statusDetail || badge.statusText}
                        </p>
                    </div>

                    {/* Subtle synchronized voice / mic meter */}
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15">
                        <div className="flex items-center gap-0.5 h-4">
                            {[0.55, 0.9, 1.0, 0.75, 0.5].map((weight, i) => {
                                const level = isSpeaking
                                    ? speechAmp
                                    : isListening
                                        ? Math.min(1, userAudioLevel * 1.4)
                                        : isPreparing
                                            ? 0.25
                                            : 0.08;
                                const hPx = Math.max(3, Math.round(level * weight * 15));
                                return (
                                    <span
                                        key={i}
                                        className={`w-1 rounded-full transition-all duration-75 ${
                                            isSpeaking
                                                ? 'bg-purple-400'
                                                : isListening
                                                    ? 'bg-cyan-400'
                                                    : 'bg-slate-400/70'
                                        }`}
                                        style={{ height: `${hPx}px` }}
                                    />
                                );
                            })}
                        </div>
                        <span className="text-[10px] font-mono text-slate-300">
                            {isSpeaking
                                ? `vis:${activeViseme}`
                                : isListening
                                    ? isUserSpeaking
                                        ? 'mic active'
                                        : 'awaiting voice'
                                    : isPreparing
                                        ? 'synthesizing'
                                        : 'standby'}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
