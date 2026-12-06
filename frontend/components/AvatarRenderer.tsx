'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { LipSyncEngine } from '@/lib/LipSyncEngine';
import {
    AvatarAnimationController,
    type AvatarGestureState,
    type HumanoidRigBones,
} from '@/lib/AvatarAnimationController';
import { createAnanyaPrototypeRig, createStudioEnvironment } from '@/lib/ThreeAvatarBuilder';

export interface AvatarRendererTelemetry {
    activeViseme: string;
    activeWord: string;
    audioAmplitude: number;
    syncDriftMs: number;
    assetMode: 'vrm' | 'glb' | 'prototype';
    boneCount: number;
    morphTargetCount: number;
    clipCount: number;
    fps: number;
}

export interface AvatarRendererProps {
    gestureState: AvatarGestureState;
    userAudioLevel?: number;
    isUserSpeaking?: boolean;
    lipSyncEngine: LipSyncEngine;
    animationController: AvatarAnimationController;
    onAssetStateChange?: (state: {
        loading: boolean;
        webglSupported: boolean;
        assetMode: 'vrm' | 'glb' | 'prototype';
    }) => void;
    onTelemetry?: (telemetry: AvatarRendererTelemetry) => void;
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
                return (
                    (vrm.humanoid as any).getNormalizedBoneNode?.(name) ||
                    (vrm.humanoid as any).getRawBoneNode?.(name) ||
                    null
                );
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
                stdMat.roughness = 0.56;
                stdMat.metalness = 0.02;
                stdMat.envMapIntensity = 0.36;
            } else if (nameLower.includes('opacity') || nameLower.includes('hair')) {
                stdMat.roughness = 0.6;
                stdMat.metalness = 0.05;
                stdMat.alphaTest = 0.4;
                stdMat.envMapIntensity = 0.28;
            } else if (nameLower.includes('body') || nameLower.includes('suit')) {
                stdMat.roughness = 0.8;
                stdMat.metalness = 0.04;
                stdMat.envMapIntensity = 0.24;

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
                        // Keep original suit texture if canvas tainting occurs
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

/**
 * Pure Three.js WebGL renderer component: manages camera framing, corporate 3D office scene,
 * GLB/VRM loading with MeshoptDecoder, adaptive mobile DPR/shadows, and 60fps animation loop.
 */
export default function AvatarRenderer({
    gestureState,
    userAudioLevel = 0,
    isUserSpeaking = false,
    lipSyncEngine,
    animationController,
    onAssetStateChange,
    onTelemetry,
}: AvatarRendererProps) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const stateRef = useRef({
        gestureState,
        userAudioLevel,
        isUserSpeaking,
    });
    stateRef.current = { gestureState, userAudioLevel, isUserSpeaking };

    const lipSyncRef = useRef(lipSyncEngine);
    lipSyncRef.current = lipSyncEngine;

    const animCtrlRef = useRef(animationController);
    animCtrlRef.current = animationController;

    const callbacksRef = useRef({ onAssetStateChange, onTelemetry });
    callbacksRef.current = { onAssetStateChange, onTelemetry };

    useEffect(() => {
        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return;

        const probeCtx = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (!probeCtx) {
            callbacksRef.current.onAssetStateChange?.({
                loading: false,
                webglSupported: false,
                assetMode: 'glb',
            });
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
            callbacksRef.current.onAssetStateChange?.({
                loading: false,
                webglSupported: false,
                assetMode: 'glb',
            });
            return;
        }

        const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        // Avoid double vertex-skinning + 175-morph depth shadow pass every frame for smooth 60fps on mobile/laptop GPUs
        renderer.shadowMap.enabled = false;

        const scene = new THREE.Scene();

        // Video-interview perspective framing: head, neck, shoulders, chest, and visible gesture space above desk
        const camera = new THREE.PerspectiveCamera(31, 16 / 9, 0.05, 20);
        camera.position.set(0, -0.01, 1.26);
        camera.lookAt(0, -0.085, 0);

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
                      studioEnv.updateTheme(isDarkDocumentTheme());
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
            animCtrlRef.current.initializeRigClips(prototypeRig.root, rigBones);
            currentAssetMode = 'prototype';
            boneCount = 19;
            morphTargetCount = prototypeRig.morphMeshes[0]
                ? Object.keys(prototypeRig.morphMeshes[0].morphTargetDictionary || {}).length
                : 0;
            callbacksRef.current.onAssetStateChange?.({
                loading: false,
                webglSupported: true,
                assetMode: 'prototype',
            });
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

                    const anchorBone = mapped.bones.leftEye || mapped.bones.head;
                    if (anchorBone) {
                        const eyePos = new THREE.Vector3();
                        anchorBone.getWorldPosition(eyePos);
                        const headPos = new THREE.Vector3();
                        (mapped.bones.head || anchorBone).getWorldPosition(headPos);
                        const targetEyeY = mapped.bones.leftEye ? 0.115 : 0.04;
                        loadedRoot.position.x -= headPos.x;
                        loadedRoot.position.y += targetEyeY - eyePos.y;
                        loadedRoot.position.z += 0.02 - headPos.z;
                    }

                    animCtrlRef.current.applySeatedCorporatePose(loadedRoot, mapped.bones);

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
                    callbacksRef.current.onAssetStateChange?.({
                        loading: false,
                        webglSupported: true,
                        assetMode: currentAssetMode,
                    });
                    return;
                } catch (err) {
                    console.warn(`[AvatarRenderer] Failed to load ${url}:`, err);
                }
            }

            mountFallbackPrototype();
        };

        void loadExternalAvatar();

        let rafId = 0;
        let lastTs = performance.now();
        let hudThrottleTs = 0;
        let frameCount = 0;
        let fpsLastTs = lastTs;
        let measuredFps = 60;
        const startTs = lastTs;

        const animate = (now: number) => {
            if (disposed) return;
            const deltaSec = Math.min((now - lastTs) / 1000, 0.1);
            const elapsedSec = (now - startTs) / 1000;
            lastTs = now;

            frameCount++;
            if (now - fpsLastTs >= 1000) {
                measuredFps = Math.round((frameCount * 1000) / (now - fpsLastTs));
                frameCount = 0;
                fpsLastTs = now;
            }

            const current = stateRef.current;

            const lipTelemetry = lipSyncRef.current.updateMorphTargets(deltaSec, {
                morphMeshes,
                jawBone,
                vrm: activeVrm,
            });

            if (activeExternalRoot || prototypeRig) {
                animCtrlRef.current.update(
                    {
                        deltaSec,
                        elapsedSec,
                        state: current.gestureState,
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

            if (now - hudThrottleTs > 75) {
                hudThrottleTs = now;
                callbacksRef.current.onTelemetry?.({
                    activeViseme: lipTelemetry.activeViseme,
                    activeWord: lipTelemetry.activeWord,
                    audioAmplitude: lipTelemetry.audioAmplitude,
                    syncDriftMs: lipTelemetry.syncDriftMs,
                    assetMode: currentAssetMode,
                    boneCount,
                    morphTargetCount,
                    clipCount: animCtrlRef.current.getAnimationClips().length,
                    fps: measuredFps,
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
            animCtrlRef.current.dispose();
            studioEnv.dispose();
            prototypeRig?.dispose();
            for (const tex of extraDisposables) tex.dispose();
            if (activeExternalRoot) {
                scene.remove(activeExternalRoot);
            }
            renderer.dispose();
        };
    }, []);

    return (
        <div ref={containerRef} className="w-full h-full">
            <canvas
                ref={canvasRef}
                className="w-full h-full block"
                aria-label="Ananya Sharma 3D AI Interviewer"
            />
        </div>
    );
}
