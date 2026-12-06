import * as THREE from 'three';
import type { AvatarGestureState, HumanoidRigBones } from './AvatarAnimationController';

export interface EyeStateOutput {
    blink: number;
    gazeX: number;
    gazeY: number;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

/**
 * Controls continuous natural blinking (with occasional double-blinks),
 * attentive camera eye contact, and natural eye tracking saccades across
 * both ARKit eye morph targets and ocular skeleton bones.
 */
export class EyeMovementController {
    private nextBlinkAtSec = 1.4;
    private blinkProgress = -1;
    private doubleBlinkQueued = false;

    private nextGazeShiftAtSec = 0.9;
    private targetGazeX = 0;
    private targetGazeY = 0;

    private blink = 0;
    private gazeX = 0;
    private gazeY = 0;

    public update(
        dt: number,
        elapsedSec: number,
        state: AvatarGestureState,
        motionScale: number,
        morphMeshes: Array<THREE.Mesh>,
        bones: HumanoidRigBones,
        applyCharRot: (bone: THREE.Object3D | null | undefined, p: number, y: number, r: number) => void,
        vrm?: { expressionManager?: { setValue: (name: string, val: number) => void } } | null
    ): EyeStateOutput {
        // 1. Continuous varied natural blinking (never frozen open or half-closed)
        if (elapsedSec >= this.nextBlinkAtSec && this.blinkProgress < 0) {
            this.blinkProgress = 0;
            this.doubleBlinkQueued = !this.doubleBlinkQueued && Math.random() < 0.24;
        }

        let blinkTarget = 0;
        if (this.blinkProgress >= 0) {
            const blinkDuration = 0.165;
            this.blinkProgress += dt / blinkDuration;
            if (this.blinkProgress >= 1) {
                this.blinkProgress = -1;
                if (this.doubleBlinkQueued) {
                    this.nextBlinkAtSec = elapsedSec + 0.12;
                } else {
                    const baseInterval = state === 'LISTENING' ? 2.8 : 2.2;
                    this.nextBlinkAtSec = elapsedSec + baseInterval + Math.random() * 2.4;
                }
            } else {
                // Fast close, slightly softer open
                blinkTarget = Math.sin(this.blinkProgress * Math.PI);
            }
        }
        this.blink = damp(this.blink, blinkTarget, 32, dt);

        // 2. Natural eye contact & conversational micro-saccades
        if (elapsedSec >= this.nextGazeShiftAtSec) {
            if (state === 'THINKING') {
                // Reflective glance slightly up & off-center while formulating thoughts
                this.targetGazeX = (Math.random() > 0.35 ? 1 : -1) * (0.24 + Math.random() * 0.16);
                this.targetGazeY = 0.16 + Math.random() * 0.1;
                this.nextGazeShiftAtSec = elapsedSec + 1.1 + Math.random() * 1.1;
            } else if (state === 'LISTENING') {
                // Warm camera eye contact with subtle natural pupil drift
                this.targetGazeX = (Math.random() - 0.5) * 0.08;
                this.targetGazeY = (Math.random() - 0.5) * 0.05;
                this.nextGazeShiftAtSec = elapsedSec + 1.4 + Math.random() * 1.6;
            } else if (state === 'SPEAKING' || state === 'EXPLAINING') {
                // Engaging glance toward camera with natural expressive shifts
                this.targetGazeX = (Math.random() - 0.5) * 0.18;
                this.targetGazeY = (Math.random() - 0.5) * 0.1;
                this.nextGazeShiftAtSec = elapsedSec + 1.2 + Math.random() * 1.4;
            } else {
                // IDLE / GREETING / CLOSING: alert, natural eye movement
                this.targetGazeX = (Math.random() - 0.5) * 0.22;
                this.targetGazeY = (Math.random() - 0.5) * 0.11;
                this.nextGazeShiftAtSec = elapsedSec + 1.5 + Math.random() * 1.8;
            }
        }

        this.gazeX = damp(this.gazeX, this.targetGazeX * motionScale, 8, dt);
        this.gazeY = damp(this.gazeY, this.targetGazeY * motionScale, 8, dt);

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

            setMorph(['eyeBlinkLeft', 'AK_09_EyeBlinkLeft'], this.blink);
            setMorph(['eyeBlinkRight', 'AK_10_EyeBlinkRight'], this.blink);

            // Subtle natural eye wide on greeting/emphasis keeps eyes bright & open
            const widen = state === 'GREETING' ? 0.12 : state === 'SPEAKING' ? 0.06 : 0;
            setMorph(['eyeWideLeft', 'AK_21_EyeWideLeft'], widen);
            setMorph(['eyeWideRight', 'AK_22_EyeWideRight'], widen);

            setMorph(['eyeLookInLeft', 'AK_13_EyeLookInLeft'], Math.max(0, -this.gazeX));
            setMorph(['eyeLookOutLeft', 'AK_15_EyeLookOutLeft'], Math.max(0, this.gazeX));
            setMorph(['eyeLookOutRight', 'AK_16_EyeLookOutRight'], Math.max(0, -this.gazeX));
            setMorph(['eyeLookInRight', 'AK_14_EyeLookInRight'], Math.max(0, this.gazeX));
            setMorph(['eyeLookUpLeft', 'AK_17_EyeLookUpLeft'], Math.max(0, this.gazeY));
            setMorph(['eyeLookUpRight', 'AK_18_EyeLookUpRight'], Math.max(0, this.gazeY));
            setMorph(['eyeLookDownLeft', 'AK_11_EyeLookDownLeft'], Math.max(0, -this.gazeY));
            setMorph(['eyeLookDownRight', 'AK_12_EyeLookDownRight'], Math.max(0, -this.gazeY));
        }

        // Subtle ocular bone follow (amplifies realism alongside blendshapes)
        applyCharRot(bones.leftEye, -this.gazeY * 0.12, this.gazeX * 0.15, 0);
        applyCharRot(bones.rightEye, -this.gazeY * 0.12, this.gazeX * 0.15, 0);

        if (!hasMorphBlink) {
            if (bones.leftEyelid) bones.leftEyelid.scale.y = Math.max(0.06, this.blink * 1.15);
            if (bones.rightEyelid) bones.rightEyelid.scale.y = Math.max(0.06, this.blink * 1.15);
        }

        if (vrm?.expressionManager) {
            try {
                vrm.expressionManager.setValue('blink', this.blink);
            } catch {
                // ignore
            }
        }

        return { blink: this.blink, gazeX: this.gazeX, gazeY: this.gazeY };
    }
}
