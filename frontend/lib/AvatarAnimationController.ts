import * as THREE from 'three';
import { EyeMovementController, type EyeStateOutput } from './EyeMovementController';
import { FaceExpressionController, type FaceExpressionOutput } from './FaceExpressionController';
import { BodyGestureController } from './BodyGestureController';

export type AvatarGestureState =
    | 'IDLE'
    | 'GREETING'
    | 'SPEAKING'
    | 'LISTENING'
    | 'THINKING'
    | 'CLARIFYING'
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

export interface ExpressionWeights extends EyeStateOutput, FaceExpressionOutput {}

export interface AnimationFrameInput {
    deltaSec: number;
    elapsedSec: number;
    state: AvatarGestureState;
    speechAmplitude: number;
    userAudioLevel: number;
    isUserSpeaking: boolean;
    reducedMotion: boolean;
}

/**
 * Coordinates EyeMovementController, FaceExpressionController, and BodyGestureController
 * (THREE.AnimationMixer clips + seated resting posture + live conversational gestures).
 */
export class AvatarAnimationController {
    private eyeController = new EyeMovementController();
    private faceController = new FaceExpressionController();
    private bodyController = new BodyGestureController();

    private transientState: AvatarGestureState | null = null;
    private transientUntilMs = 0;

    private eyeRestMap = new WeakMap<THREE.Object3D, { restQ: THREE.Quaternion; charToParent: THREE.Quaternion }>();
    private generatedClips: THREE.AnimationClip[] = [];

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

    public getAnimationClips(): THREE.AnimationClip[] {
        return this.generatedClips;
    }

    /**
     * Converts an A-pose or T-pose external humanoid GLB skeleton into a natural
     * seated corporate posture with relaxed hands and initializes THREE.AnimationMixer clips.
     */
    public applySeatedCorporatePose(root: THREE.Object3D, bones: HumanoidRigBones): void {
        root.updateWorldMatrix(true, true);

        const studioWorldQ = new THREE.Quaternion();
        const rotateCharBone = (bone: THREE.Object3D | null | undefined, pitchX: number, yawY: number, rollZ: number) => {
            if (!bone) return;
            const parentQ = new THREE.Quaternion();
            if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
            const charToParent = parentQ.clone().invert().multiply(studioWorldQ);
            const deltaQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitchX, yawY, rollZ, 'YXZ'));
            const inv = charToParent.clone().invert();
            bone.quaternion.copy(charToParent.multiply(deltaQ).multiply(inv).multiply(bone.quaternion));
            root.updateWorldMatrix(true, true);
        };

        // Relax A-pose shoulders & upper arms down naturally and fold forearms toward desk
        rotateCharBone(bones.leftUpperArm, -0.15, -0.14, -0.62);
        rotateCharBone(bones.rightUpperArm, -0.15, 0.14, 0.62);
        rotateCharBone(bones.leftForearm, -0.78, -0.34, 0.05);
        rotateCharBone(bones.rightForearm, -0.78, 0.34, -0.05);
        rotateCharBone(bones.leftHand, 0.05, 0.12, -0.16);
        rotateCharBone(bones.rightHand, 0.05, -0.12, 0.16);

        // Relaxed natural finger curl so palms don't stay rigid flat paddles
        root.traverse((obj) => {
            if ((obj as THREE.Bone).isBone && /Finger[1-4]/i.test(obj.name)) {
                rotateCharBone(obj, 0.22, 0, 0);
            }
        });

        this.eyeRestMap = new WeakMap();
        this.generatedClips = this.bodyController.initialize(root, bones);
    }

    /**
     * Initializes AnimationMixer directly on an already-seated rig (such as prototype fallback).
     */
    public initializeRigClips(root: THREE.Object3D, bones: HumanoidRigBones): void {
        this.eyeRestMap = new WeakMap();
        this.generatedClips = this.bodyController.initialize(root, bones);
    }

    private applyEyeCharRot = (bone: THREE.Object3D | null | undefined, p: number, y: number, r: number): void => {
        if (!bone) return;
        let rec = this.eyeRestMap.get(bone);
        if (!rec) {
            const parentQ = new THREE.Quaternion();
            if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
            rec = {
                restQ: bone.quaternion.clone(),
                charToParent: parentQ.clone().invert(),
            };
            this.eyeRestMap.set(bone, rec);
        }
        const deltaQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(p, y, r, 'YXZ'));
        const inv = rec.charToParent.clone().invert();
        bone.quaternion
            .copy(rec.charToParent)
            .multiply(deltaQ)
            .multiply(inv)
            .multiply(rec.restQ);
    };

    public update(
        input: AnimationFrameInput,
        bones: HumanoidRigBones,
        morphMeshes: Array<THREE.Mesh>,
        vrm?: { expressionManager?: { setValue: (name: string, val: number) => void } } | null
    ): { activeGesture: AvatarGestureState; expressions: ExpressionWeights } {
        const dt = Math.min(Math.max(input.deltaSec, 0.001), 0.1);
        const t = input.elapsedSec;
        const motionScale = input.reducedMotion ? 0.25 : 1.0;

        const state = this.getEffectiveState(input.state);

        // Ensure AnimationMixer initializes even if called directly without applySeatedCorporatePose
        if (this.generatedClips.length === 0 && bones.root) {
            this.initializeRigClips(bones.root, bones);
        }

        // 1. Blended THREE.AnimationMixer skeletal upper-body/shoulder/hand/head gestures
        this.bodyController.update(
            dt,
            t,
            state,
            input.speechAmplitude,
            input.isUserSpeaking,
            input.userAudioLevel,
            motionScale
        );

        // 2. Continuous natural blinking & eye tracking
        const eyeOut = this.eyeController.update(
            dt,
            t,
            state,
            motionScale,
            morphMeshes,
            bones,
            this.applyEyeCharRot,
            vrm
        );

        // 3. Conversational facial expressions (brows, cheeks, smile)
        const faceOut = this.faceController.update(
            dt,
            t,
            state,
            input.speechAmplitude,
            input.isUserSpeaking,
            morphMeshes,
            vrm
        );

        return {
            activeGesture: state,
            expressions: {
                ...eyeOut,
                ...faceOut,
            },
        };
    }

    public dispose(): void {
        this.bodyController.dispose();
        this.generatedClips = [];
    }
}
