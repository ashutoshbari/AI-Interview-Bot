import * as THREE from 'three';

export type AvatarGestureState =
    | 'IDLE'
    | 'GREETING'
    | 'SPEAKING'
    | 'LISTENING'
    | 'THINKING'
    | 'NODDING'
    | 'EXPLAINING'
    | 'ACKNOWLEDGING'
    | 'CLOSING';

export interface HumanoidRigBones {
    root?: THREE.Object3D | null;
    spine?: THREE.Object3D | null;
    chest?: THREE.Object3D | null;
    neck?: THREE.Object3D | null;
    head?: THREE.Object3D | null;
    leftShoulder?: THREE.Object3D | null;
    rightShoulder?: THREE.Object3D | null;
    leftUpperArm?: THREE.Object3D | null;
    rightUpperArm?: THREE.Object3D | null;
    leftForearm?: THREE.Object3D | null;
    rightForearm?: THREE.Object3D | null;
    leftHand?: THREE.Object3D | null;
    rightHand?: THREE.Object3D | null;
    leftEye?: THREE.Object3D | null;
    rightEye?: THREE.Object3D | null;
    leftEyelid?: THREE.Object3D | null;
    rightEyelid?: THREE.Object3D | null;
    leftBrow?: THREE.Object3D | null;
    rightBrow?: THREE.Object3D | null;
}

export interface ExpressionWeights {
    blink: number;         // 0..1
    smile: number;         // 0..1
    browRaise: number;     // -0.4..1
    squint: number;        // 0..1
    gazeX: number;         // -1..1
    gazeY: number;         // -1..1
}

export interface AnimationFrameInput {
    deltaSec: number;
    elapsedSec: number;
    state: AvatarGestureState;
    speechAmplitude: number; // 0..1
    userAudioLevel: number;  // 0..1
    isUserSpeaking: boolean;
    reducedMotion: boolean;
}

interface BoneRestBinding {
    restQuat: THREE.Quaternion;
    restPos: THREE.Vector3;
    charToParent: THREE.Quaternion;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

/**
 * Manages coordinated character-space skeletal posture, seated corporate upper-body poses,
 * head micro-movements, eye gaze, natural blinking, and facial expression weights for Ananya Sharma.
 */
export class AvatarAnimationController {
    private transientState: AvatarGestureState | null = null;
    private transientUntilMs = 0;

    private boneRest = new WeakMap<THREE.Object3D, BoneRestBinding>();
    private scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    private scratchDeltaQ = new THREE.Quaternion();
    private scratchConjugate = new THREE.Quaternion();
    private scratchRootWorldQ = new THREE.Quaternion();
    private scratchParentWorldQ = new THREE.Quaternion();

    private spineRotX = 0;
    private spineRotY = 0;
    private chestRotX = 0;
    private neckRotX = 0;
    private neckRotY = 0;
    private headRotX = 0;
    private headRotY = 0;
    private headRotZ = 0;

    private rUpperArmX = 0;
    private rUpperArmY = 0;
    private rUpperArmZ = 0;
    private rForearmX = 0;
    private rForearmY = 0;
    private rHandZ = 0;

    private lUpperArmX = 0;
    private lUpperArmY = 0;
    private lUpperArmZ = 0;
    private lForearmX = 0;
    private lForearmY = 0;

    // Blink & gaze state
    private nextBlinkAtSec = 2.0;
    private blinkProgress = -1;
    private doubleBlinkQueued = false;
    private nextGazeShiftAtSec = 1.6;
    private targetGazeX = 0;
    private targetGazeY = 0;

    private expressions: ExpressionWeights = {
        blink: 0,
        smile: 0.2,
        browRaise: 0.05,
        squint: 0.12,
        gazeX: 0,
        gazeY: 0,
    };

    public triggerTransient(state: AvatarGestureState, durationMs = 2400): void {
        this.transientState = state;
        this.transientUntilMs = performance.now() + durationMs;
    }

    public getEffectiveState(baseState: AvatarGestureState): AvatarGestureState {
        if (this.transientState && performance.now() < this.transientUntilMs) {
            if (baseState === 'SPEAKING' && this.transientState === 'GREETING') {
                return 'GREETING';
            }
            if (baseState !== 'SPEAKING') {
                return this.transientState;
            }
        } else {
            this.transientState = null;
        }
        return baseState;
    }

    /**
     * Converts an A-pose or T-pose external humanoid GLB skeleton into a natural
     * seated corporate upper-body resting pose, then snapshots the rest bindings.
     */
    public applySeatedCorporatePose(root: THREE.Object3D, bones: HumanoidRigBones): void {
        this.boneRest = new WeakMap<THREE.Object3D, BoneRestBinding>();
        root.updateWorldMatrix(true, true);

        const applyCharStatic = (bone: THREE.Object3D | null | undefined, pitchX: number, yawY: number, rollZ: number) => {
            if (!bone) return;
            const binding = this.ensureRestBinding(bone, root);
            if (!binding) return;
            this.applyCharDeltaWithBinding(bone, binding, pitchX, yawY, rollZ);
            root.updateWorldMatrix(true, true);
        };

        // Relax A-pose arms comfortably inward toward desk and bend forearms forward
        applyCharStatic(bones.leftUpperArm, -0.14, -0.12, -0.62);
        applyCharStatic(bones.rightUpperArm, -0.14, 0.12, 0.62);
        applyCharStatic(bones.leftForearm, -0.78, -0.34, 0.06);
        applyCharStatic(bones.rightForearm, -0.78, 0.34, -0.06);
        applyCharStatic(bones.leftHand, 0.04, 0.12, -0.18);
        applyCharStatic(bones.rightHand, 0.04, -0.12, 0.18);

        // Snapshot final seated pose as clean rest baseline
        this.boneRest = new WeakMap<THREE.Object3D, BoneRestBinding>();
        root.updateWorldMatrix(true, true);
        const list = [
            bones.spine,
            bones.chest,
            bones.neck,
            bones.head,
            bones.leftUpperArm,
            bones.rightUpperArm,
            bones.leftForearm,
            bones.rightForearm,
            bones.leftHand,
            bones.rightHand,
            bones.leftEye,
            bones.rightEye,
            bones.leftEyelid,
            bones.rightEyelid,
            bones.leftBrow,
            bones.rightBrow,
        ];
        for (const b of list) {
            if (b) this.ensureRestBinding(b, root);
        }
    }

    private ensureRestBinding(obj: THREE.Object3D | null | undefined, root?: THREE.Object3D | null): BoneRestBinding | null {
        if (!obj) return null;
        let binding = this.boneRest.get(obj);
        if (!binding) {
            // Character faces +Z in studio space (+Y up, +X character left), independent of internal root transforms
            this.scratchRootWorldQ.identity();
            if (obj.parent) {
                obj.parent.getWorldQuaternion(this.scratchParentWorldQ);
            } else {
                this.scratchParentWorldQ.identity();
            }
            const charToParent = this.scratchParentWorldQ.clone().invert().multiply(this.scratchRootWorldQ);
            binding = {
                restQuat: obj.quaternion.clone(),
                restPos: obj.position.clone(),
                charToParent,
            };
            this.boneRest.set(obj, binding);
        }
        return binding;
    }

    private applyCharDeltaWithBinding(
        obj: THREE.Object3D,
        binding: BoneRestBinding,
        pitchX: number,
        yawY: number,
        rollZ: number
    ): void {
        this.scratchEuler.set(pitchX, yawY, rollZ, 'YXZ');
        this.scratchDeltaQ.setFromEuler(this.scratchEuler);
        this.scratchConjugate.copy(binding.charToParent).invert();

        obj.quaternion
            .copy(binding.charToParent)
            .multiply(this.scratchDeltaQ)
            .multiply(this.scratchConjugate)
            .multiply(binding.restQuat);
    }

    private applyCharacterRot(
        obj: THREE.Object3D | null | undefined,
        root: THREE.Object3D | null | undefined,
        pitchX: number,
        yawY: number,
        rollZ: number
    ): void {
        if (!obj) return;
        const binding = this.ensureRestBinding(obj, root);
        if (!binding) return;
        this.applyCharDeltaWithBinding(obj, binding, pitchX, yawY, rollZ);
    }

    public update(
        input: AnimationFrameInput,
        bones: HumanoidRigBones,
        morphMeshes: Array<THREE.Mesh>,
        vrm?: { expressionManager?: { setValue: (name: string, val: number) => void } } | null
    ): { activeGesture: AvatarGestureState; expressions: ExpressionWeights } {
        const dt = Math.min(Math.max(input.deltaSec, 0.001), 0.1);
        const t = input.elapsedSec;
        const motionScale = input.reducedMotion ? 0.18 : 1.0;

        const state = this.getEffectiveState(input.state);

        // ── 1. Natural spontaneous blinking ───────────────────────────────
        if (t >= this.nextBlinkAtSec && this.blinkProgress < 0) {
            this.blinkProgress = 0;
            this.doubleBlinkQueued = !this.doubleBlinkQueued && Math.random() < 0.22;
        }

        let blinkVal = 0;
        if (this.blinkProgress >= 0) {
            const blinkDuration = 0.16;
            this.blinkProgress += dt / blinkDuration;
            if (this.blinkProgress >= 1) {
                this.blinkProgress = -1;
                if (this.doubleBlinkQueued) {
                    this.nextBlinkAtSec = t + 0.14;
                } else {
                    this.nextBlinkAtSec = t + (state === 'LISTENING' ? 3.2 : 2.5) + Math.random() * 2.8;
                }
            } else {
                blinkVal = Math.sin(this.blinkProgress * Math.PI);
            }
        }
        this.expressions.blink = damp(this.expressions.blink, blinkVal, 28, dt);

        // ── 2. Subtle eye gaze shifts & camera eye contact ────────────────
        if (t >= this.nextGazeShiftAtSec) {
            if (state === 'THINKING') {
                this.targetGazeX = 0.22 + Math.random() * 0.14;
                this.targetGazeY = 0.15 + Math.random() * 0.08;
                this.nextGazeShiftAtSec = t + 1.3 + Math.random() * 1.1;
            } else if (state === 'LISTENING') {
                this.targetGazeX = (Math.random() - 0.5) * 0.05;
                this.targetGazeY = (Math.random() - 0.5) * 0.04;
                this.nextGazeShiftAtSec = t + 2.3 + Math.random() * 1.8;
            } else {
                this.targetGazeX = (Math.random() - 0.5) * 0.1;
                this.targetGazeY = (Math.random() - 0.5) * 0.06;
                this.nextGazeShiftAtSec = t + 1.7 + Math.random() * 1.8;
            }
        }
        this.expressions.gazeX = damp(this.expressions.gazeX, this.targetGazeX * motionScale, 6, dt);
        this.expressions.gazeY = damp(this.expressions.gazeY, this.targetGazeY * motionScale, 6, dt);

        // ── 3. Facial expression targets per state ──────────────────────────
        let targetSmile = 0.22;
        let targetBrow = 0.05;
        let targetSquint = 0.12;

        switch (state) {
            case 'GREETING':
            case 'CLOSING':
                targetSmile = 0.46;
                targetBrow = 0.18;
                targetSquint = 0.24;
                break;
            case 'ACKNOWLEDGING':
            case 'NODDING':
                targetSmile = 0.38;
                targetBrow = 0.14;
                targetSquint = 0.2;
                break;
            case 'SPEAKING':
            case 'EXPLAINING':
                targetSmile = 0.18 + input.speechAmplitude * 0.12;
                targetBrow = 0.1 + input.speechAmplitude * 0.22;
                targetSquint = 0.14;
                break;
            case 'LISTENING':
                targetSmile = input.isUserSpeaking ? 0.3 : 0.22;
                targetBrow = input.isUserSpeaking ? 0.14 : 0.06;
                targetSquint = 0.15;
                break;
            case 'THINKING':
                targetSmile = 0.06;
                targetBrow = 0.12;
                targetSquint = 0.06;
                break;
            default:
                targetSmile = 0.2;
                targetBrow = 0.04;
                targetSquint = 0.1;
                break;
        }

        this.expressions.smile = damp(this.expressions.smile, targetSmile, 5.5, dt);
        this.expressions.browRaise = damp(this.expressions.browRaise, targetBrow, 7, dt);
        this.expressions.squint = damp(this.expressions.squint, targetSquint, 6, dt);

        // ── 4. Breathing & upper-body skeletal posture (character space) ───
        const breath = Math.sin(t * 1.35) * 0.014 * motionScale;
        const gentleSway = Math.sin(t * 0.62) * 0.018 * motionScale;

        let targetSpineX = breath;
        let targetSpineY = gentleSway;
        let targetChestX = breath * 0.75;
        let targetNeckX = -breath * 0.35;
        let targetNeckY = 0;
        let targetHeadX = 0;
        let targetHeadY = 0;
        let targetHeadZ = 0;

        let targetRUpperX = 0;
        let targetRUpperY = 0;
        let targetRUpperZ = 0;
        let targetRForeX = 0;
        let targetRForeY = 0;
        let targetRHandZ = 0;

        let targetLUpperX = 0;
        let targetLUpperY = 0;
        let targetLUpperZ = 0;
        let targetLForeX = 0;
        let targetLForeY = 0;

        const amp = input.speechAmplitude;

        switch (state) {
            case 'GREETING': {
                targetSpineX += 0.03 * motionScale;
                targetHeadX = (Math.sin(t * 4.2) * 0.045 + 0.03) * motionScale;
                targetHeadZ = 0.025 * motionScale;
                targetRUpperX = -0.14 * motionScale;
                targetRForeX = -0.2 * motionScale;
                targetRForeY = 0.12 * motionScale;
                targetRHandZ = 0.1 * motionScale;
                break;
            }
            case 'SPEAKING':
            case 'EXPLAINING': {
                const cadence = Math.sin(t * 2.9) * (0.022 + amp * 0.055) * motionScale;
                const emphasisNod = (amp > 0.25 ? Math.sin(t * 5.0) * 0.04 * amp : 0) * motionScale;
                targetSpineX += 0.02 * motionScale;
                targetNeckY = Math.sin(t * 0.85) * 0.035 * motionScale;
                targetHeadX = emphasisNod - 0.015 * amp * motionScale;
                targetHeadY = Math.sin(t * 1.3) * 0.05 * motionScale;
                targetHeadZ = cadence * 0.7;

                const gestureLift = (state === 'EXPLAINING' ? 1.15 : 0.85) * (0.08 + amp * 0.16) * motionScale;
                targetRUpperX = -gestureLift;
                targetRUpperZ = 0.04 * motionScale;
                targetRForeX = -gestureLift * 0.9 - Math.sin(t * 2.3) * 0.05 * amp * motionScale;
                targetRForeY = -0.12 * motionScale;
                targetRHandZ = 0.07 * Math.sin(t * 2.7) * motionScale;

                targetLUpperX = -gestureLift * 0.55;
                targetLForeX = -gestureLift * 0.55;
                break;
            }
            case 'LISTENING': {
                targetSpineX += 0.038 * motionScale;
                const listenNod = input.isUserSpeaking
                    ? Math.sin(t * 3.4) * (0.045 + input.userAudioLevel * 0.035) * motionScale
                    : Math.sin(t * 1.05) * 0.014 * motionScale;
                targetHeadX = 0.025 * motionScale + listenNod;
                targetHeadZ = 0.04 * motionScale;
                targetHeadY = -0.02 * motionScale;
                break;
            }
            case 'NODDING':
            case 'ACKNOWLEDGING': {
                targetSpineX += 0.025 * motionScale;
                targetHeadX = (0.06 + Math.sin(t * 6.0) * 0.07) * motionScale;
                targetHeadZ = 0.02 * motionScale;
                break;
            }
            case 'THINKING': {
                targetSpineX -= 0.012 * motionScale;
                targetHeadX = -0.05 * motionScale;
                targetHeadY = -0.075 * motionScale;
                targetHeadZ = -0.07 * motionScale;
                targetRUpperX = -0.1 * motionScale;
                targetRForeX = -0.16 * motionScale;
                targetRForeY = 0.1 * motionScale;
                break;
            }
            case 'CLOSING': {
                targetSpineX += 0.035 * motionScale;
                targetHeadX = (0.045 + Math.sin(t * 2.8) * 0.028) * motionScale;
                targetRUpperX = -0.1 * motionScale;
                targetRForeX = -0.15 * motionScale;
                break;
            }
            case 'IDLE':
            default: {
                targetHeadY = Math.sin(t * 0.52) * 0.032 * motionScale;
                targetHeadZ = Math.cos(t * 0.4) * 0.022 * motionScale;
                targetHeadX = Math.sin(t * 0.68) * 0.016 * motionScale;
                break;
            }
        }

        // Smooth damping
        this.spineRotX = damp(this.spineRotX, targetSpineX, 4.5, dt);
        this.spineRotY = damp(this.spineRotY, targetSpineY, 3.5, dt);
        this.chestRotX = damp(this.chestRotX, targetChestX, 4.5, dt);
        this.neckRotX = damp(this.neckRotX, targetNeckX, 5.5, dt);
        this.neckRotY = damp(this.neckRotY, targetNeckY, 5.5, dt);
        this.headRotX = damp(this.headRotX, targetHeadX, 7.5, dt);
        this.headRotY = damp(this.headRotY, targetHeadY, 6.5, dt);
        this.headRotZ = damp(this.headRotZ, targetHeadZ, 6.5, dt);

        this.rUpperArmX = damp(this.rUpperArmX, targetRUpperX, 5.0, dt);
        this.rUpperArmY = damp(this.rUpperArmY, targetRUpperY, 5.0, dt);
        this.rUpperArmZ = damp(this.rUpperArmZ, targetRUpperZ, 5.0, dt);
        this.rForearmX = damp(this.rForearmX, targetRForeX, 6.0, dt);
        this.rForearmY = damp(this.rForearmY, targetRForeY, 6.0, dt);
        this.rHandZ = damp(this.rHandZ, targetRHandZ, 7.0, dt);

        this.lUpperArmX = damp(this.lUpperArmX, targetLUpperX, 5.0, dt);
        this.lUpperArmY = damp(this.lUpperArmY, targetLUpperY, 5.0, dt);
        this.lUpperArmZ = damp(this.lUpperArmZ, targetLUpperZ, 5.0, dt);
        this.lForearmX = damp(this.lForearmX, targetLForeX, 6.0, dt);
        this.lForearmY = damp(this.lForearmY, targetLForeY, 6.0, dt);

        const root = bones.root || null;
        this.applyCharacterRot(bones.spine, root, this.spineRotX, this.spineRotY, 0);
        this.applyCharacterRot(bones.chest, root, this.chestRotX, 0, 0);
        this.applyCharacterRot(bones.neck, root, this.neckRotX, this.neckRotY, 0);
        this.applyCharacterRot(bones.head, root, this.headRotX, this.headRotY, this.headRotZ);

        this.applyCharacterRot(bones.rightUpperArm, root, this.rUpperArmX, this.rUpperArmY, this.rUpperArmZ);
        this.applyCharacterRot(bones.rightForearm, root, this.rForearmX, this.rForearmY, 0);
        this.applyCharacterRot(bones.rightHand, root, 0, 0, this.rHandZ);

        this.applyCharacterRot(bones.leftUpperArm, root, this.lUpperArmX, this.lUpperArmY, this.lUpperArmZ);
        this.applyCharacterRot(bones.leftForearm, root, this.lForearmX, this.lForearmY, 0);

        // Eyes / Eyelids / Brows
        let hasMorphBlink = false;
        for (const mesh of morphMeshes) {
            const dict = mesh.morphTargetDictionary;
            const infl = mesh.morphTargetInfluences;
            if (!dict || !infl) continue;

            if (dict['eyeBlinkLeft'] !== undefined || dict['AK_09_EyeBlinkLeft'] !== undefined) {
                hasMorphBlink = true;
            }

            const setMorph = (names: string[], val: number) => {
                for (const name of names) {
                    const idx = dict[name];
                    if (idx !== undefined && idx < infl.length) {
                        infl[idx] = val;
                    }
                }
            };

            setMorph(['eyeBlinkLeft', 'AK_09_EyeBlinkLeft'], this.expressions.blink);
            setMorph(['eyeBlinkRight', 'AK_10_EyeBlinkRight'], this.expressions.blink);
            setMorph(['eyeSquintLeft', 'AK_19_EyeSquintLeft'], this.expressions.squint);
            setMorph(['eyeSquintRight', 'AK_20_EyeSquintRight'], this.expressions.squint);
            setMorph(['browInnerUp', 'AK_03_BrowInnerUp'], Math.max(0, this.expressions.browRaise));
            setMorph(['browOuterUpLeft', 'AK_04_BrowOuterUpLeft'], Math.max(0, this.expressions.browRaise * 0.6));
            setMorph(['browOuterUpRight', 'AK_05_BrowOuterUpRight'], Math.max(0, this.expressions.browRaise * 0.6));
            setMorph(['cheekSquintLeft', 'AK_07_CheekSquintLeft'], this.expressions.smile * 0.45);
            setMorph(['cheekSquintRight', 'AK_08_CheekSquintRight'], this.expressions.smile * 0.45);

            // Eye look blendshapes (Rocketbox & ARKit)
            const gx = this.expressions.gazeX;
            const gy = this.expressions.gazeY;
            setMorph(['eyeLookInLeft', 'AK_13_EyeLookInLeft'], Math.max(0, -gx * 1.2));
            setMorph(['eyeLookOutLeft', 'AK_15_EyeLookOutLeft'], Math.max(0, gx * 1.2));
            setMorph(['eyeLookOutRight', 'AK_16_EyeLookOutRight'], Math.max(0, -gx * 1.2));
            setMorph(['eyeLookInRight', 'AK_14_EyeLookInRight'], Math.max(0, gx * 1.2));
            setMorph(['eyeLookUpLeft', 'AK_17_EyeLookUpLeft'], Math.max(0, gy * 1.2));
            setMorph(['eyeLookUpRight', 'AK_18_EyeLookUpRight'], Math.max(0, gy * 1.2));
            setMorph(['eyeLookDownLeft', 'AK_11_EyeLookDownLeft'], Math.max(0, -gy * 1.2));
            setMorph(['eyeLookDownRight', 'AK_12_EyeLookDownRight'], Math.max(0, -gy * 1.2));

            const curLeftSmileIdx = dict['mouthSmileLeft'] ?? dict['AK_44_MouthSmileLeft'] ?? -1;
            const curRightSmileIdx = dict['mouthSmileRight'] ?? dict['AK_45_MouthSmileRight'] ?? -1;
            const curLeftSmile = curLeftSmileIdx >= 0 ? infl[curLeftSmileIdx] ?? 0 : 0;
            const curRightSmile = curRightSmileIdx >= 0 ? infl[curRightSmileIdx] ?? 0 : 0;

            setMorph(['mouthSmileLeft', 'AK_44_MouthSmileLeft'], Math.max(curLeftSmile, this.expressions.smile));
            setMorph(['mouthSmileRight', 'AK_45_MouthSmileRight'], Math.max(curRightSmile, this.expressions.smile));
        }

        // Skeletal eye rotation & fallback eyelids for non-morph eye rigs
        this.applyCharacterRot(bones.leftEye, root, -this.expressions.gazeY * 0.18, this.expressions.gazeX * 0.2, 0);
        this.applyCharacterRot(bones.rightEye, root, -this.expressions.gazeY * 0.18, this.expressions.gazeX * 0.2, 0);

        if (!hasMorphBlink) {
            if (bones.leftEyelid) {
                this.ensureRestBinding(bones.leftEyelid, root);
                bones.leftEyelid.scale.y = Math.max(0.06, this.expressions.blink * 1.15);
            }
            if (bones.rightEyelid) {
                this.ensureRestBinding(bones.rightEyelid, root);
                bones.rightEyelid.scale.y = Math.max(0.06, this.expressions.blink * 1.15);
            }
            if (bones.leftBrow) {
                const binding = this.ensureRestBinding(bones.leftBrow, root);
                if (binding) {
                    bones.leftBrow.position.y = binding.restPos.y + this.expressions.browRaise * 0.012;
                }
            }
            if (bones.rightBrow) {
                const binding = this.ensureRestBinding(bones.rightBrow, root);
                if (binding) {
                    bones.rightBrow.position.y = binding.restPos.y + this.expressions.browRaise * 0.012;
                }
            }
        }

        if (vrm?.expressionManager) {
            try {
                vrm.expressionManager.setValue('blink', this.expressions.blink);
                vrm.expressionManager.setValue('happy', this.expressions.smile * 0.65);
            } catch {
                // ignore missing slots
            }
        }

        return {
            activeGesture: state,
            expressions: { ...this.expressions },
        };
    }
}
