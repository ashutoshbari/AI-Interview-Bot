import type * as THREE from 'three';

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

function damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

/**
 * Manages coordinated skeletal posture, upper-body gestures, head micro-movements,
 * eye gaze, natural blinking, and facial expression weights for Ananya Sharma.
 */
export class AvatarAnimationController {
    private currentState: AvatarGestureState = 'IDLE';
    private transientState: AvatarGestureState | null = null;
    private transientUntilMs = 0;

    // Smoothed Euler rotations / offsets stored independently of rest pose
    private restRotations = new WeakMap<THREE.Object3D, { x: number; y: number; z: number }>();
    private restPositions = new WeakMap<THREE.Object3D, { x: number; y: number; z: number }>();

    private spineRotX = 0;
    private spineRotY = 0;
    private chestRotX = 0;
    private neckRotX = 0;
    private neckRotY = 0;
    private headRotX = 0;
    private headRotY = 0;
    private headRotZ = 0;

    private rUpperArmX = 0;
    private rUpperArmZ = 0;
    private rForearmX = 0;
    private rForearmY = 0;
    private rHandZ = 0;

    private lUpperArmX = 0;
    private lUpperArmZ = 0;
    private lForearmX = 0;
    private lForearmY = 0;

    // Blink & gaze state
    private nextBlinkAtSec = 2.2;
    private blinkProgress = -1; // -1 = not blinking, 0..1 = phase
    private doubleBlinkQueued = false;
    private nextGazeShiftAtSec = 1.8;
    private targetGazeX = 0;
    private targetGazeY = 0;

    private expressions: ExpressionWeights = {
        blink: 0,
        smile: 0.22,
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
            // Do not override active speaking except for EXPLAINING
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

    private ensureRestPose(obj: THREE.Object3D | null | undefined): { x: number; y: number; z: number } | null {
        if (!obj) return null;
        let rot = this.restRotations.get(obj);
        if (!rot) {
            rot = { x: obj.rotation.x, y: obj.rotation.y, z: obj.rotation.z };
            this.restRotations.set(obj, rot);
        }
        if (!this.restPositions.has(obj)) {
            this.restPositions.set(obj, { x: obj.position.x, y: obj.position.y, z: obj.position.z });
        }
        return rot;
    }

    private applyAdditiveRot(obj: THREE.Object3D | null | undefined, dx: number, dy: number, dz: number): void {
        if (!obj) return;
        const rest = this.ensureRestPose(obj);
        if (!rest) return;
        obj.rotation.set(rest.x + dx, rest.y + dy, rest.z + dz);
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
        this.currentState = state;

        // ── 1. Natural spontaneous blinking ───────────────────────────────
        if (t >= this.nextBlinkAtSec && this.blinkProgress < 0) {
            this.blinkProgress = 0;
            this.doubleBlinkQueued = !this.doubleBlinkQueued && Math.random() < 0.22;
        }

        let blinkVal = 0;
        if (this.blinkProgress >= 0) {
            const blinkDuration = 0.16; // 160ms realistic blink
            this.blinkProgress += dt / blinkDuration;
            if (this.blinkProgress >= 1) {
                this.blinkProgress = -1;
                if (this.doubleBlinkQueued) {
                    this.nextBlinkAtSec = t + 0.14;
                } else {
                    this.nextBlinkAtSec = t + (state === 'LISTENING' ? 3.4 : 2.6) + Math.random() * 2.8;
                }
            } else {
                blinkVal = Math.sin(this.blinkProgress * Math.PI);
            }
        }
        this.expressions.blink = damp(this.expressions.blink, blinkVal, 26, dt);

        // ── 2. Subtle eye gaze shifts & state-aware eye contact ─────────────
        if (t >= this.nextGazeShiftAtSec) {
            if (state === 'THINKING') {
                this.targetGazeX = 0.22 + Math.random() * 0.12;
                this.targetGazeY = 0.14 + Math.random() * 0.08;
                this.nextGazeShiftAtSec = t + 1.4 + Math.random() * 1.2;
            } else if (state === 'LISTENING') {
                // Direct warm eye contact with slight micro-saccade
                this.targetGazeX = (Math.random() - 0.5) * 0.05;
                this.targetGazeY = (Math.random() - 0.5) * 0.04;
                this.nextGazeShiftAtSec = t + 2.4 + Math.random() * 2.0;
            } else {
                this.targetGazeX = (Math.random() - 0.5) * 0.09;
                this.targetGazeY = (Math.random() - 0.5) * 0.06;
                this.nextGazeShiftAtSec = t + 1.8 + Math.random() * 1.9;
            }
        }
        this.expressions.gazeX = damp(this.expressions.gazeX, this.targetGazeX * motionScale, 6, dt);
        this.expressions.gazeY = damp(this.expressions.gazeY, this.targetGazeY * motionScale, 6, dt);

        // ── 3. Facial expression targets per state ──────────────────────────
        let targetSmile = 0.24;
        let targetBrow = 0.06;
        let targetSquint = 0.12;

        switch (state) {
            case 'GREETING':
            case 'CLOSING':
                targetSmile = 0.52;
                targetBrow = 0.22;
                targetSquint = 0.28;
                break;
            case 'ACKNOWLEDGING':
            case 'NODDING':
                targetSmile = 0.42;
                targetBrow = 0.18;
                targetSquint = 0.22;
                break;
            case 'SPEAKING':
            case 'EXPLAINING':
                targetSmile = 0.22 + input.speechAmplitude * 0.12;
                targetBrow = 0.12 + input.speechAmplitude * 0.26;
                targetSquint = 0.14;
                break;
            case 'LISTENING':
                targetSmile = input.isUserSpeaking ? 0.34 : 0.26;
                targetBrow = input.isUserSpeaking ? 0.16 : 0.08;
                targetSquint = 0.16;
                break;
            case 'THINKING':
                targetSmile = 0.08;
                targetBrow = 0.15;
                targetSquint = 0.06;
                break;
            default:
                targetSmile = 0.24;
                targetBrow = 0.05;
                targetSquint = 0.1;
                break;
        }

        this.expressions.smile = damp(this.expressions.smile, targetSmile, 5.5, dt);
        this.expressions.browRaise = damp(this.expressions.browRaise, targetBrow, 7, dt);
        this.expressions.squint = damp(this.expressions.squint, targetSquint, 6, dt);

        // ── 4. Breathing & upper-body skeletal posture ──────────────────────
        const breath = Math.sin(t * 1.35) * 0.012 * motionScale;
        const gentleSway = Math.sin(t * 0.65) * 0.015 * motionScale;

        let targetSpineX = breath;
        let targetSpineY = gentleSway;
        let targetChestX = breath * 0.8;
        let targetNeckX = -breath * 0.4;
        let targetNeckY = 0;
        let targetHeadX = 0;
        let targetHeadY = 0;
        let targetHeadZ = 0;

        // Seated conversational arm poses (additive relative to desk resting rig pose)
        let targetRUpperX = 0.0;
        let targetRUpperZ = 0.0;
        let targetRForeX = 0.0;
        let targetRForeY = 0.0;
        let targetRHandZ = 0.0;

        let targetLUpperX = 0.0;
        let targetLUpperZ = 0.0;
        let targetLForeX = 0.0;
        let targetLForeY = 0.0;

        const amp = input.speechAmplitude;

        switch (state) {
            case 'GREETING': {
                targetSpineX += 0.035;
                targetHeadX = (Math.sin(t * 4.5) * 0.055 + 0.03) * motionScale;
                targetHeadZ = 0.03 * motionScale;
                targetRUpperX = -0.22 * motionScale;
                targetRUpperZ = -0.08 * motionScale;
                targetRForeX = -0.32 * motionScale;
                targetRHandZ = 0.12 * motionScale;
                break;
            }
            case 'SPEAKING':
            case 'EXPLAINING': {
                const cadence = Math.sin(t * 3.1) * (0.025 + amp * 0.065) * motionScale;
                const emphasisNod = (amp > 0.25 ? Math.sin(t * 5.2) * 0.045 * amp : 0) * motionScale;
                targetSpineX += 0.025 * motionScale;
                targetNeckY = Math.sin(t * 0.9) * 0.04 * motionScale;
                targetHeadX = emphasisNod - 0.02 * amp * motionScale;
                targetHeadY = Math.sin(t * 1.4) * 0.055 * motionScale;
                targetHeadZ = cadence * 0.75;

                // Subtle open-palm gesture while explaining
                const gestureLift = (state === 'EXPLAINING' ? 1.25 : 0.9) * (0.14 + amp * 0.22) * motionScale;
                targetRUpperX = -gestureLift;
                targetRUpperZ = -0.07 * motionScale;
                targetRForeX = -gestureLift * 1.15 - Math.sin(t * 2.4) * 0.06 * amp * motionScale;
                targetRForeY = 0.14 * motionScale;
                targetRHandZ = 0.08 * Math.sin(t * 2.8) * motionScale;

                targetLUpperX = -gestureLift * 0.45;
                targetLForeX = -gestureLift * 0.5;
                break;
            }
            case 'LISTENING': {
                // Attentive slight forward lean + responsive nod when user talks
                targetSpineX += 0.045 * motionScale;
                const listenNod = input.isUserSpeaking
                    ? Math.sin(t * 3.6) * (0.045 + input.userAudioLevel * 0.04) * motionScale
                    : Math.sin(t * 1.1) * 0.015 * motionScale;
                targetHeadX = 0.03 * motionScale + listenNod;
                targetHeadZ = 0.045 * motionScale;
                targetHeadY = -0.025 * motionScale;
                break;
            }
            case 'NODDING':
            case 'ACKNOWLEDGING': {
                targetSpineX += 0.03 * motionScale;
                targetHeadX = (0.07 + Math.sin(t * 6.2) * 0.075) * motionScale;
                targetHeadZ = 0.025 * motionScale;
                break;
            }
            case 'THINKING': {
                targetSpineX -= 0.015 * motionScale;
                targetHeadX = -0.055 * motionScale;
                targetHeadY = -0.08 * motionScale;
                targetHeadZ = -0.075 * motionScale;
                targetRUpperX = -0.18 * motionScale;
                targetRForeX = -0.28 * motionScale;
                targetRForeY = -0.16 * motionScale;
                break;
            }
            case 'CLOSING': {
                targetSpineX += 0.04 * motionScale;
                targetHeadX = (0.05 + Math.sin(t * 3.0) * 0.03) * motionScale;
                targetRUpperX = -0.15 * motionScale;
                targetRForeX = -0.22 * motionScale;
                break;
            }
            case 'IDLE':
            default: {
                targetHeadY = Math.sin(t * 0.55) * 0.035 * motionScale;
                targetHeadZ = Math.cos(t * 0.42) * 0.025 * motionScale;
                targetHeadX = Math.sin(t * 0.7) * 0.018 * motionScale;
                break;
            }
        }

        // Smoothly damp all skeletal targets
        this.spineRotX = damp(this.spineRotX, targetSpineX, 4.5, dt);
        this.spineRotY = damp(this.spineRotY, targetSpineY, 3.5, dt);
        this.chestRotX = damp(this.chestRotX, targetChestX, 4.5, dt);
        this.neckRotX = damp(this.neckRotX, targetNeckX, 5.5, dt);
        this.neckRotY = damp(this.neckRotY, targetNeckY, 5.5, dt);
        this.headRotX = damp(this.headRotX, targetHeadX, 7.5, dt);
        this.headRotY = damp(this.headRotY, targetHeadY, 6.5, dt);
        this.headRotZ = damp(this.headRotZ, targetHeadZ, 6.5, dt);

        this.rUpperArmX = damp(this.rUpperArmX, targetRUpperX, 5.0, dt);
        this.rUpperArmZ = damp(this.rUpperArmZ, targetRUpperZ, 5.0, dt);
        this.rForearmX = damp(this.rForearmX, targetRForeX, 6.0, dt);
        this.rForearmY = damp(this.rForearmY, targetRForeY, 6.0, dt);
        this.rHandZ = damp(this.rHandZ, targetRHandZ, 7.0, dt);

        this.lUpperArmX = damp(this.lUpperArmX, targetLUpperX, 5.0, dt);
        this.lUpperArmZ = damp(this.lUpperArmZ, targetLUpperZ, 5.0, dt);
        this.lForearmX = damp(this.lForearmX, targetLForeX, 6.0, dt);
        this.lForearmY = damp(this.lForearmY, targetLForeY, 6.0, dt);

        // Apply skeletal rotations
        this.applyAdditiveRot(bones.spine, this.spineRotX, this.spineRotY, 0);
        this.applyAdditiveRot(bones.chest, this.chestRotX, 0, 0);
        this.applyAdditiveRot(bones.neck, this.neckRotX, this.neckRotY, 0);
        this.applyAdditiveRot(bones.head, this.headRotX, this.headRotY, this.headRotZ);

        this.applyAdditiveRot(bones.rightUpperArm, this.rUpperArmX, 0, this.rUpperArmZ);
        this.applyAdditiveRot(bones.rightForearm, this.rForearmX, this.rForearmY, 0);
        this.applyAdditiveRot(bones.rightHand, 0, 0, this.rHandZ);

        this.applyAdditiveRot(bones.leftUpperArm, this.lUpperArmX, 0, this.lUpperArmZ);
        this.applyAdditiveRot(bones.leftForearm, this.lForearmX, this.lForearmY, 0);

        // Eyes / eyelids / brows skeletal controls (when rigged with discrete eye/lid bones)
        this.applyAdditiveRot(bones.leftEye, -this.expressions.gazeY * 0.22, this.expressions.gazeX * 0.26, 0);
        this.applyAdditiveRot(bones.rightEye, -this.expressions.gazeY * 0.22, this.expressions.gazeX * 0.26, 0);

        if (bones.leftEyelid) {
            const rest = this.ensureRestPose(bones.leftEyelid);
            if (rest) {
                bones.leftEyelid.scale.y = Math.max(0.06, this.expressions.blink * 1.15);
            }
        }
        if (bones.rightEyelid) {
            const rest = this.ensureRestPose(bones.rightEyelid);
            if (rest) {
                bones.rightEyelid.scale.y = Math.max(0.06, this.expressions.blink * 1.15);
            }
        }

        if (bones.leftBrow) {
            this.ensureRestPose(bones.leftBrow);
            const basePos = this.restPositions.get(bones.leftBrow);
            if (basePos) {
                bones.leftBrow.position.y = basePos.y + this.expressions.browRaise * 0.012;
                bones.leftBrow.rotation.z = this.expressions.browRaise * 0.08;
            }
        }
        if (bones.rightBrow) {
            this.ensureRestPose(bones.rightBrow);
            const basePos = this.restPositions.get(bones.rightBrow);
            if (basePos) {
                bones.rightBrow.position.y = basePos.y + this.expressions.browRaise * 0.012;
                bones.rightBrow.rotation.z = -this.expressions.browRaise * 0.08;
            }
        }

        // Apply facial morph targets on GLB / rig meshes
        for (const mesh of morphMeshes) {
            const dict = mesh.morphTargetDictionary;
            const infl = mesh.morphTargetInfluences;
            if (!dict || !infl) continue;

            const setMorph = (name: string, val: number) => {
                const idx = dict[name];
                if (idx !== undefined && idx < infl.length) {
                    infl[idx] = val;
                }
            };
            setMorph('eyeBlinkLeft', this.expressions.blink);
            setMorph('eyeBlinkRight', this.expressions.blink);
            setMorph('eyeSquintLeft', this.expressions.squint);
            setMorph('eyeSquintRight', this.expressions.squint);
            setMorph('browInnerUp', Math.max(0, this.expressions.browRaise));
            setMorph('browOuterUpLeft', Math.max(0, this.expressions.browRaise * 0.6));
            setMorph('browOuterUpRight', Math.max(0, this.expressions.browRaise * 0.6));
            setMorph('mouthSmileLeft', Math.max(infl[dict['mouthSmileLeft'] ?? -1] ?? 0, this.expressions.smile));
            setMorph('mouthSmileRight', Math.max(infl[dict['mouthSmileRight'] ?? -1] ?? 0, this.expressions.smile));
        }

        // Apply VRM expressions if loaded
        if (vrm?.expressionManager) {
            try {
                vrm.expressionManager.setValue('blink', this.expressions.blink);
                vrm.expressionManager.setValue('happy', this.expressions.smile * 0.65);
            } catch {
                // ignore missing expression slots
            }
        }

        return {
            activeGesture: state,
            expressions: { ...this.expressions },
        };
    }
}
