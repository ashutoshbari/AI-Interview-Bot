import type * as THREE from 'three';
import type { AvatarGestureState } from './AvatarAnimationController';

export interface FaceExpressionOutput {
    smile: number;
    browRaise: number;
    squint: number;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

/**
 * Drives expressive facial muscles (brows, cheeks, smile, dimples) per conversational state,
 * keeping resting eyelid squint gentle so eyes remain clear and alert.
 */
export class FaceExpressionController {
    private smile = 0.22;
    private browRaise = 0.08;
    private browFurrow = 0;
    private squint = 0.04;

    public update(
        dt: number,
        elapsedSec: number,
        state: AvatarGestureState,
        speechAmplitude: number,
        isUserSpeaking: boolean,
        morphMeshes: Array<THREE.Mesh>,
        vrm?: { expressionManager?: { setValue: (name: string, val: number) => void } } | null
    ): FaceExpressionOutput {
        let targetSmile = 0.24;
        let targetBrowRaise = 0.08 + Math.sin(elapsedSec * 0.9) * 0.04;
        let targetBrowFurrow = 0;
        let targetSquint = 0.03;

        switch (state) {
            case 'GREETING':
            case 'CLOSING':
                targetSmile = 0.52;
                targetBrowRaise = 0.28;
                targetSquint = 0.1;
                break;
            case 'ACKNOWLEDGING':
            case 'NODDING':
                targetSmile = 0.44;
                targetBrowRaise = 0.22;
                targetSquint = 0.08;
                break;
            case 'CLARIFYING':
                targetSmile = 0.3;
                targetBrowRaise = 0.36;
                targetSquint = 0.06;
                break;
            case 'SPEAKING':
            case 'EXPLAINING':
                targetSmile = 0.18 + speechAmplitude * 0.14;
                targetBrowRaise = 0.12 + speechAmplitude * 0.34 + Math.sin(elapsedSec * 2.4) * 0.08;
                targetSquint = 0.05;
                break;
            case 'LISTENING':
                targetSmile = isUserSpeaking ? 0.36 : 0.26;
                targetBrowRaise = isUserSpeaking ? 0.2 : 0.1;
                targetSquint = 0.05;
                break;
            case 'THINKING':
                targetSmile = 0.08;
                targetBrowRaise = 0.14;
                targetBrowFurrow = 0.16;
                targetSquint = 0.04;
                break;
            case 'IDLE':
            default:
                targetSmile = 0.24 + Math.sin(elapsedSec * 0.45) * 0.05;
                targetBrowRaise = 0.09 + Math.sin(elapsedSec * 0.7) * 0.05;
                targetSquint = 0.03;
                break;
        }

        this.smile = damp(this.smile, targetSmile, 5.5, dt);
        this.browRaise = damp(this.browRaise, Math.max(0, targetBrowRaise), 7.5, dt);
        this.browFurrow = damp(this.browFurrow, targetBrowFurrow, 5.0, dt);
        this.squint = damp(this.squint, targetSquint, 6.0, dt);

        for (const mesh of morphMeshes) {
            const dict = mesh.morphTargetDictionary;
            const infl = mesh.morphTargetInfluences;
            if (!dict || !infl) continue;

            const setMorph = (names: string[], val: number) => {
                for (const name of names) {
                    const idx = dict[name];
                    if (idx !== undefined && idx < infl.length) {
                        infl[idx] = val;
                    }
                }
            };

            setMorph(['eyeSquintLeft', 'AK_19_EyeSquintLeft'], this.squint);
            setMorph(['eyeSquintRight', 'AK_20_EyeSquintRight'], this.squint);
            setMorph(['browInnerUp', 'AK_03_BrowInnerUp'], this.browRaise);
            setMorph(['browOuterUpLeft', 'AK_04_BrowOuterUpLeft'], this.browRaise * 0.78);
            setMorph(['browOuterUpRight', 'AK_05_BrowOuterUpRight'], this.browRaise * 0.78);
            setMorph(['browDownLeft', 'AK_01_BrowDownLeft'], this.browFurrow);
            setMorph(['browDownRight', 'AK_02_BrowDownRight'], this.browFurrow);
            setMorph(['cheekSquintLeft', 'AK_07_CheekSquintLeft'], this.smile * 0.35);
            setMorph(['cheekSquintRight', 'AK_08_CheekSquintRight'], this.smile * 0.35);
            setMorph(['mouthDimpleLeft', 'AK_28_MouthDimpleLeft'], this.smile * 0.25);
            setMorph(['mouthDimpleRight', 'AK_29_MouthDimpleRight'], this.smile * 0.25);

            const curLeftIdx = dict['mouthSmileLeft'] ?? dict['AK_44_MouthSmileLeft'] ?? -1;
            const curRightIdx = dict['mouthSmileRight'] ?? dict['AK_45_MouthSmileRight'] ?? -1;
            const curLeft = curLeftIdx >= 0 ? infl[curLeftIdx] ?? 0 : 0;
            const curRight = curRightIdx >= 0 ? infl[curRightIdx] ?? 0 : 0;

            setMorph(['mouthSmileLeft', 'AK_44_MouthSmileLeft'], Math.max(curLeft, this.smile));
            setMorph(['mouthSmileRight', 'AK_45_MouthSmileRight'], Math.max(curRight, this.smile));
        }

        if (vrm?.expressionManager) {
            try {
                vrm.expressionManager.setValue('happy', this.smile * 0.65);
            } catch {
                // ignore
            }
        }

        return {
            smile: this.smile,
            browRaise: this.browRaise,
            squint: this.squint,
        };
    }
}
