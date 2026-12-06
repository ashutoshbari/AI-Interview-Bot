'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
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
            if (stage === 'greeting' || stage === 'introduction') return 'GREETING';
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
            morphTargetCount = Math.max(morphTargetCount, Object.keys(mesh.morphTargetDictionary).length);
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
                root,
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
            root,
            spine: findBone('Bip01 Spine', 'Spine', 'mixamorigSpine'),
            chest: findBone('Bip01 Spine2', 'Bip01 Spine1', 'Chest', 'Spine2', 'UpperChest', 'mixamorigSpine2'),
            neck: findBone('Bip01 Neck', 'Neck', 'mixamorigNeck'),
            head: findBone('Bip01 Head', 'Head', 'mixamorigHead'),
            leftShoulder: findBone('Bip01 L Clavicle', 'LeftShoulder', 'mixamorigLeftShoulder'),
            rightShoulder: findBone('Bip01 R Clavicle', 'RightShoulder', 'mixamorigRightShoulder'),
            leftUpperArm: findBone('Bip01 L UpperArm', 'LeftUpperArm', 'LeftArm', 'mixamorigLeftArm'),
            rightUpperArm: findBone('Bip01 R UpperArm', 'RightUpperArm', 'RightArm', 'mixamorigRightArm'),
            leftForearm: findBone('Bip01 L Forearm', 'LeftForeArm', 'LeftLowerArm', 'mixamorigLeftForeArm'),
            rightForearm: findBone('Bip01 R Forearm', 'RightForeArm', 'RightLowerArm', 'mixamorigRightForeArm'),
            leftHand: findBone('Bip01 L Hand', 'LeftHand', 'mixamorigLeftHand'),
            rightHand: findBone('Bip01 R Hand', 'RightHand', 'mixamorigRightHand'),
            leftEye: findBone('Bip01 LEye', 'LeftEye'),
            rightEye: findBone('Bip01 REye', 'RightEye'),
        },
        jawBone: findBone('Bip01 MJaw', 'Jaw', 'CC_Base_JawRoot'),
        morphMeshes,
        boneCount,
        morphTargetCount,
    };
}

/**
 * Enhances PBR materials on loaded humanoid GLB/VRM meshes:
 * - Balances skin/hair vs cloth roughness and environment reflections
 * - Shifts neutral dark suit blazer regions subtly to corporate navy-blue while leaving white shirt & skin untouched
 */
function enhanceCorporateAvatarMaterials(
    root: THREE.Object3D,
    maxAniso: number,
    enableShadows: boolean
): THREE.Texture[] {
    const createdTextures: THREE.Texture[] = [];

    root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;

        mesh.frustumCulled = false;
        if (enableShadows) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
        }

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
            if (!mat || !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
            const stdMat = mat as THREE.MeshStandardMaterial;
            const nameLower = (stdMat.name || '').toLowerCase();

            for (const tex of [stdMat.map, stdMat.normalMap, stdMat.roughnessMap]) {
                if (tex) {
                    tex.anisotropy = Math.min(4, maxAniso);
                }
            }

            if (nameLower.includes('head') || nameLower.includes('skin') || nameLower.includes('face')) {
                stdMat.roughness = 0.58;
                stdMat.metalness = 0.02;
                stdMat.envMapIntensity = 0.32;
            } else if (nameLower.includes('opacity') || nameLower.includes('hair')) {
                stdMat.roughness = 0.62;
                stdMat.metalness = 0.05;
                stdMat.alphaTest = 0.4;
                stdMat.envMapIntensity = 0.28;
            } else if (nameLower.includes('body') || nameLower.includes('suit')) {
                stdMat.roughness = 0.8;
                stdMat.metalness = 0.04;
                stdMat.envMapIntensity = 0.25;

                // Subtle corporate navy-blue blazer tint on dark cloth pixels without modifying shirt or hands
                const srcMap = stdMat.map;
                const img = srcMap?.image as (HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined);
                if (img && 'width' in img && img.width > 0 && img.height > 0) {
                    try {
                        const c = document.createElement('canvas');
                        c.width = img.width;
                        c.height = img.height;
                        const ctx = c.getContext('2d');
                        if (ctx) {
                            ctx.drawImage(img as CanvasImageSource, 0, 0);
                            const imgData = ctx.getImageData(0, 0, c.width, c.height);
                            const d = imgData.data;
                            for (let p = 0; p < d.length; p += 4) {
                                const r = d[p];
                                const g = d[p + 1];
                                const b = d[p + 2];
                                const maxC = Math.max(r, g, b);
                                const chroma = maxC - Math.min(r, g, b);
                                if (maxC < 78 && chroma < 24) {
                                    d[p] = Math.round(r * 0.56);
                                    d[p + 1] = Math.round(g * 0.86);
                                    d[p + 2] = Math.min(255, Math.round(b * 1.85 + 22));
                                }
                            }
                            ctx.putImageData(imgData, 0, 0);
                            const tinted = new THREE.CanvasTexture(c);
                            tinted.colorSpace = THREE.SRGBColorSpace;
                            tinted.flipY = srcMap?.flipY ?? false;
                            tinted.anisotropy = Math.min(4, maxAniso);
                            tinted.needsUpdate = true;
                            stdMat.map = tinted;
                            createdTextures.push(tinted);
                        }
                    } catch {
                        // Keep original suit texture if pixel manipulation fails
                    }
                }
            }
            stdMat.needsUpdate = true;
        }
    });

    return createdTextures;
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
    const [assetLoading, setAssetLoading] = useState(true);
    const [assetMode, setAssetMode] = useState<'vrm' | 'glb' | 'prototype'>('glb');
    const [activeViseme, setActiveViseme] = useState('sil');
    const [speechAmp, setSpeechAmp] = useState(0);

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
        renderer.toneMappingExposure = 1.05;
        if (!isMobile) {
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        }

        const scene = new THREE.Scene();
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        (scene as any).environmentIntensity = isDarkDocumentTheme() ? 0.34 : 0.44;
        roomEnv.dispose();
        pmrem.dispose();

        // Natural corporate video-call portrait framing (chest/blazer lapels up + headroom)
        const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 20);
        camera.position.set(0, 0.06, 1.04);
        camera.lookAt(0, 0.025, 0);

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

        const studioEnv = createStudioEnvironment(scene, isDarkDocumentTheme());
        const themeObserver =
            typeof MutationObserver !== 'undefined'
                ? new MutationObserver(() => {
                      const dark = isDarkDocumentTheme();
                      studioEnv.updateTheme(dark);
                      (scene as any).environmentIntensity = dark ? 0.34 : 0.44;
                  })
                : null;
        themeObserver?.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'data-theme'],
        });

        let reducedMotion =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        const motionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
        const onMotionChange = (e: MediaQueryListEvent) => {
            reducedMotion = e.matches;
        };
        motionQuery?.addEventListener?.('change', onMotionChange);

        let prototypeRig: ReturnType<typeof createAnanyaPrototypeRig> | null = null;
        let activeVrm: VRM | null = null;
        let activeExternalRoot: THREE.Object3D | null = null;
        let rigBones: HumanoidRigBones = {};
        let jawBone: THREE.Object3D | null = null;
        let morphMeshes: THREE.Mesh[] = [];
        let currentAssetMode: 'vrm' | 'glb' | 'prototype' = 'glb';
        let boneCount = 0;
        let morphTargetCount = 0;
        let extraDisposables: THREE.Texture[] = [];

        const mountFallbackPrototype = () => {
            if (disposed) return;
            prototypeRig = createAnanyaPrototypeRig();
            scene.add(prototypeRig.root);
            rigBones = { ...prototypeRig.bones, root: prototypeRig.root };
            jawBone = prototypeRig.jawBone;
            morphMeshes = prototypeRig.morphMeshes;
            currentAssetMode = 'prototype';
            boneCount = 19;
            morphTargetCount = prototypeRig.morphMeshes[0]
                ? Object.keys(prototypeRig.morphMeshes[0].morphTargetDictionary || {}).length
                : 0;
            setAssetMode('prototype');
            setAssetLoading(false);
        };

        const loadExternalAvatar = async () => {
            const candidateUrls = [
                process.env.NEXT_PUBLIC_AVATAR_MODEL_URL || '',
                '/models/ananya_sharma.glb',
                '/models/ananya_sharma.vrm',
            ].filter(Boolean);

            for (const url of candidateUrls) {
                if (disposed) return;
                try {
                    const headResp = await fetch(url, { method: 'HEAD' });
                    const contentType = headResp.headers.get('content-type') || '';
                    if (!headResp.ok || contentType.includes('text/html')) continue;

                    const loader = new GLTFLoader();
                    loader.setMeshoptDecoder(MeshoptDecoder);
                    loader.register((parser) => new VRMLoaderPlugin(parser));

                    const gltf = await loader.loadAsync(url);
                    if (disposed) return;

                    const vrm: VRM | undefined = (gltf.userData as any)?.vrm;
                    const loadedRoot = vrm ? vrm.scene : gltf.scene;

                    if (vrm) {
                        loadedRoot.rotation.y = (vrm as any).meta?.metaVersion === '0' ? Math.PI : 0;
                    }

                    scene.add(loadedRoot);
                    loadedRoot.updateMatrixWorld(true);

                    const mapped = mapExternalSceneBones(loadedRoot, vrm);

                    // Align camera height accurately via facial eye/head bone coordinates
                    // (immune to KHR_mesh_quantization AABB offsets)
                    const anchorBone = mapped.bones.leftEye || mapped.bones.head;
                    if (anchorBone) {
                        const eyePos = new THREE.Vector3();
                        anchorBone.getWorldPosition(eyePos);
                        const headPos = new THREE.Vector3();
                        (mapped.bones.head || anchorBone).getWorldPosition(headPos);
                        const targetEyeY = mapped.bones.leftEye ? 0.088 : 0.015;
                        loadedRoot.position.x -= headPos.x;
                        loadedRoot.position.y += targetEyeY - eyePos.y;
                        loadedRoot.position.z += 0.02 - headPos.z;
                    }

                    // Convert A-pose/T-pose arms to relaxed seated corporate posture before animation baseline
                    animCtrlRef.current.applySeatedCorporatePose(loadedRoot, mapped.bones);

                    // Enhance PBR material finish & navy-blue blazer color harmony
                    extraDisposables = enhanceCorporateAvatarMaterials(
                        loadedRoot,
                        renderer.capabilities.getMaxAnisotropy(),
                        !isMobile
                    );

                    activeVrm = vrm || null;
                    activeExternalRoot = loadedRoot;
                    rigBones = mapped.bones;
                    jawBone = mapped.jawBone;
                    morphMeshes = mapped.morphMeshes;
                    currentAssetMode = vrm ? 'vrm' : 'glb';
                    boneCount = mapped.boneCount;
                    morphTargetCount = mapped.morphTargetCount;
                    setAssetMode(currentAssetMode);
                    setAssetLoading(false);
                    return;
                } catch (err) {
                    console.warn(`[3DAvatar] Failed to load ${url}, checking next source:`, err);
                }
            }

            mountFallbackPrototype();
        };

        void loadExternalAvatar();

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

            const lipTelemetry = lipSyncRef.current.updateMorphTargets(deltaSec, {
                morphMeshes,
                jawBone,
                vrm: activeVrm,
            });

            if (activeExternalRoot || prototypeRig) {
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
            }

            if (activeVrm && typeof activeVrm.update === 'function') {
                activeVrm.update(deltaSec);
            }

            renderer.render(scene, camera);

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
            for (const tex of extraDisposables) tex.dispose();
            envRT.dispose();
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
            <div ref={containerRef} className="relative w-full aspect-[16/10] sm:aspect-[16/9] min-h-[240px] max-h-[430px]">
                <canvas
                    ref={canvasRef}
                    className="w-full h-full block"
                    aria-label={`${interviewerName} 3D AI Interviewer`}
                />

                {assetLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 backdrop-blur-sm gap-2.5 pointer-events-none">
                        <div className="w-9 h-9 rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin" />
                        <span className="text-xs font-medium text-slate-200">Loading 3D Digital Human...</span>
                    </div>
                )}

                <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-none">
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-white text-[11px] font-semibold shadow-sm">
                        <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                        <span>{badge.label}</span>
                    </div>
                </div>

                <div className="absolute top-3 right-3 pointer-events-none">
                    <span
                        title={
                            assetMode === 'prototype'
                                ? 'Interactive Three.js rigged 3D prototype fallback'
                                : `Loaded 3D ${assetMode.toUpperCase()} rigged corporate human model`
                        }
                        className="px-2.5 py-1 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/15 text-[10px] font-mono text-cyan-300"
                    >
                        {assetMode === 'prototype'
                            ? '3D Rigged Prototype'
                            : `3D Rigged ${assetMode.toUpperCase()}`}
                    </span>
                </div>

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
