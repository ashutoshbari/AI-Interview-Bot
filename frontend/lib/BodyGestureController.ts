import * as THREE from 'three';
import type { AvatarGestureState, HumanoidRigBones } from './AvatarAnimationController';

interface BoneRestData {
    bone: THREE.Object3D;
    restQuat: THREE.Quaternion;
    charToParent: THREE.Quaternion;
}

type ClipChannel =
    | 'spine'
    | 'chest'
    | 'leftShoulder'
    | 'rightShoulder'
    | 'neck'
    | 'head'
    | 'leftUpperArm'
    | 'rightUpperArm'
    | 'leftForearm'
    | 'rightForearm'
    | 'leftHand'
    | 'rightHand';

interface KeyframePose {
    time: number;
    offsets: Partial<Record<ClipChannel, [number, number, number]>>; // [pitchX, yawY, rollZ]
}

function makeCharDeltaQuat(
    binding: BoneRestData,
    pitchX: number,
    yawY: number,
    rollZ: number
): THREE.Quaternion {
    const euler = new THREE.Euler(pitchX, yawY, rollZ, 'YXZ');
    const delta = new THREE.Quaternion().setFromEuler(euler);
    const inv = binding.charToParent.clone().invert();
    return binding.charToParent
        .clone()
        .multiply(delta)
        .multiply(inv)
        .multiply(binding.restQuat);
}

function buildClipFromPoses(
    name: string,
    poses: KeyframePose[],
    bindings: Partial<Record<ClipChannel, BoneRestData>>
): THREE.AnimationClip {
    const channels = new Set<ClipChannel>();
    for (const p of poses) {
        for (const k of Object.keys(p.offsets) as ClipChannel[]) {
            channels.add(k);
        }
    }

    const tracks: THREE.KeyframeTrack[] = [];
    for (const ch of Array.from(channels)) {
        const b = bindings[ch];
        if (!b || !b.bone.name) continue;
        const times: number[] = [];
        const values: number[] = [];
        for (const p of poses) {
            const rot = p.offsets[ch] || [0, 0, 0];
            const q = makeCharDeltaQuat(b, rot[0], rot[1], rot[2]);
            times.push(p.time);
            values.push(q.x, q.y, q.z, q.w);
        }
        tracks.push(new THREE.QuaternionKeyframeTrack(`${b.bone.name}.quaternion`, times, values));
    }

    const duration = poses[poses.length - 1]?.time || 4;
    return new THREE.AnimationClip(name, duration, tracks);
}

function damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

/**
 * Generates and blends THREE.AnimationClip upper-body, shoulder, breathing, head,
 * and conversational hand-gesture clips via THREE.AnimationMixer, layered with
 * audio-responsive micro-emphasis during speech and attentive listening nods.
 */
export class BodyGestureController {
    private mixer: THREE.AnimationMixer | null = null;
    private actions: Partial<Record<AvatarGestureState, THREE.AnimationAction>> = {};
    private activeAction: THREE.AnimationAction | null = null;
    private activeState: AvatarGestureState | null = null;
    private bindings: Partial<Record<ClipChannel, BoneRestData>> = {};

    private speechNodSmooth = 0;
    private speechHeadTurnSmooth = 0;
    private speechShoulderLiftSmooth = 0;
    private listenNodSmooth = 0;

    public initialize(root: THREE.Object3D, bones: HumanoidRigBones): THREE.AnimationClip[] {
        this.dispose();
        root.updateWorldMatrix(true, true);

        const studioWorldQ = new THREE.Quaternion(); // identity: +Y up, +Z camera forward, +X left
        const mapChannel = (ch: ClipChannel, bone: THREE.Object3D | null | undefined) => {
            if (!bone) return;
            const parentQ = new THREE.Quaternion();
            if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
            const charToParent = parentQ.clone().invert().multiply(studioWorldQ);
            this.bindings[ch] = {
                bone,
                restQuat: bone.quaternion.clone(),
                charToParent,
            };
        };

        mapChannel('spine', bones.spine);
        mapChannel('chest', bones.chest);
        mapChannel('leftShoulder', bones.leftShoulder);
        mapChannel('rightShoulder', bones.rightShoulder);
        mapChannel('neck', bones.neck);
        mapChannel('head', bones.head);
        mapChannel('leftUpperArm', bones.leftUpperArm);
        mapChannel('rightUpperArm', bones.rightUpperArm);
        mapChannel('leftForearm', bones.leftForearm);
        mapChannel('rightForearm', bones.rightForearm);
        mapChannel('leftHand', bones.leftHand);
        mapChannel('rightHand', bones.rightHand);

        const mixer = new THREE.AnimationMixer(root);
        this.mixer = mixer;

        // 1. IDLE (10s organic multi-beat breathing + subtle posture & head life)
        const idleClip = buildClipFromPoses(
            'Ananya_Idle',
            [
                {
                    time: 0,
                    offsets: {
                        spine: [0.0, 0.0, 0.0],
                        chest: [0.0, 0.0, 0.0],
                        leftShoulder: [0.0, 0.0, 0.0],
                        rightShoulder: [0.0, 0.0, 0.0],
                        head: [0.0, 0.02, 0.015],
                        leftUpperArm: [0.0, 0.0, 0.0],
                        rightUpperArm: [0.0, 0.0, 0.0],
                        leftForearm: [0.0, 0.0, 0.0],
                        rightForearm: [0.0, 0.0, 0.0],
                    },
                },
                {
                    time: 2.6,
                    offsets: {
                        spine: [-0.022, 0.018, 0.0],
                        chest: [-0.024, 0.0, 0.0],
                        leftShoulder: [-0.03, 0.0, -0.02],
                        rightShoulder: [-0.03, 0.0, 0.02],
                        head: [0.03, -0.045, -0.03],
                        rightForearm: [-0.04, 0.03, 0.0],
                    },
                },
                {
                    time: 5.4,
                    offsets: {
                        spine: [0.016, -0.015, 0.0],
                        chest: [0.018, 0.0, 0.0],
                        leftShoulder: [0.015, 0.0, 0.01],
                        rightShoulder: [0.015, 0.0, -0.01],
                        head: [-0.025, 0.05, 0.035],
                        leftForearm: [-0.035, -0.02, 0.0],
                    },
                },
                {
                    time: 7.9,
                    offsets: {
                        spine: [-0.018, 0.01, 0.0],
                        chest: [-0.02, 0.0, 0.0],
                        leftShoulder: [-0.025, 0.0, -0.015],
                        rightShoulder: [-0.025, 0.0, 0.015],
                        head: [0.02, -0.02, 0.02],
                    },
                },
                {
                    time: 10.0,
                    offsets: {
                        spine: [0.0, 0.0, 0.0],
                        chest: [0.0, 0.0, 0.0],
                        leftShoulder: [0.0, 0.0, 0.0],
                        rightShoulder: [0.0, 0.0, 0.0],
                        head: [0.0, 0.02, 0.015],
                        leftUpperArm: [0.0, 0.0, 0.0],
                        rightUpperArm: [0.0, 0.0, 0.0],
                        leftForearm: [0.0, 0.0, 0.0],
                        rightForearm: [0.0, 0.0, 0.0],
                    },
                },
            ],
            this.bindings
        );

        // 2. SPEAKING & EXPLAINING (conversational upper-body & visible explaining hand gestures)
        const speakingClip = buildClipFromPoses(
            'Ananya_Speaking',
            [
                {
                    time: 0,
                    offsets: {
                        spine: [0.02, 0.0, 0.0],
                        chest: [0.02, 0.015, 0.0],
                        rightShoulder: [-0.04, 0.02, 0.02],
                        rightUpperArm: [-0.14, 0.06, -0.08],
                        rightForearm: [-0.28, 0.16, 0.0],
                        rightHand: [0.06, 0.14, 0.12],
                        leftUpperArm: [-0.06, -0.04, 0.04],
                        leftForearm: [-0.14, -0.1, 0.0],
                        head: [-0.02, 0.04, 0.03],
                    },
                },
                {
                    time: 1.8,
                    offsets: {
                        spine: [0.035, -0.02, 0.0],
                        chest: [0.03, -0.02, 0.0],
                        rightShoulder: [-0.06, 0.03, 0.03],
                        rightUpperArm: [-0.22, 0.1, -0.1],
                        rightForearm: [-0.4, 0.24, 0.04],
                        rightHand: [0.1, 0.22, 0.18],
                        leftUpperArm: [-0.12, -0.08, 0.07],
                        leftForearm: [-0.26, -0.18, 0.0],
                        leftHand: [0.05, -0.16, -0.1],
                        head: [0.04, -0.06, -0.04],
                    },
                },
                {
                    time: 3.7,
                    offsets: {
                        spine: [0.01, 0.025, 0.0],
                        chest: [0.015, 0.025, 0.0],
                        leftShoulder: [-0.05, -0.02, -0.02],
                        rightUpperArm: [-0.1, 0.04, -0.04],
                        rightForearm: [-0.2, 0.1, 0.0],
                        rightHand: [0.04, 0.08, 0.05],
                        leftUpperArm: [-0.18, -0.1, 0.1],
                        leftForearm: [-0.36, -0.22, 0.0],
                        leftHand: [0.08, -0.2, -0.14],
                        head: [-0.03, 0.06, 0.045],
                    },
                },
                {
                    time: 5.5,
                    offsets: {
                        spine: [0.02, 0.0, 0.0],
                        chest: [0.02, 0.015, 0.0],
                        rightShoulder: [-0.04, 0.02, 0.02],
                        rightUpperArm: [-0.14, 0.06, -0.08],
                        rightForearm: [-0.28, 0.16, 0.0],
                        rightHand: [0.06, 0.14, 0.12],
                        leftUpperArm: [-0.06, -0.04, 0.04],
                        leftForearm: [-0.14, -0.1, 0.0],
                        head: [-0.02, 0.04, 0.03],
                    },
                },
            ],
            this.bindings
        );

        // 3. LISTENING (attentive slight forward lean + gentle listening nods)
        const listeningClip = buildClipFromPoses(
            'Ananya_Listening',
            [
                {
                    time: 0,
                    offsets: {
                        spine: [0.045, 0.0, 0.0],
                        chest: [0.035, 0.0, 0.0],
                        head: [0.02, -0.025, 0.05],
                        rightUpperArm: [-0.04, 0.0, 0.0],
                        leftUpperArm: [-0.04, 0.0, 0.0],
                    },
                },
                {
                    time: 1.6,
                    offsets: {
                        spine: [0.055, 0.01, 0.0],
                        chest: [0.045, 0.0, 0.0],
                        head: [0.095, -0.015, 0.045],
                        rightShoulder: [-0.02, 0.0, 0.0],
                        leftShoulder: [-0.02, 0.0, 0.0],
                    },
                },
                {
                    time: 3.1,
                    offsets: {
                        spine: [0.04, -0.01, 0.0],
                        chest: [0.03, 0.0, 0.0],
                        head: [0.015, 0.02, -0.035],
                    },
                },
                {
                    time: 4.8,
                    offsets: {
                        spine: [0.045, 0.0, 0.0],
                        chest: [0.035, 0.0, 0.0],
                        head: [0.02, -0.025, 0.05],
                        rightUpperArm: [-0.04, 0.0, 0.0],
                        leftUpperArm: [-0.04, 0.0, 0.0],
                    },
                },
            ],
            this.bindings
        );

        // 4. THINKING (calm reflective posture + tilted gaze & thoughtful hand poise)
        const thinkingClip = buildClipFromPoses(
            'Ananya_Thinking',
            [
                {
                    time: 0,
                    offsets: {
                        spine: [-0.015, 0.02, 0.0],
                        head: [-0.055, -0.07, -0.065],
                        rightUpperArm: [-0.14, 0.06, -0.04],
                        rightForearm: [-0.32, 0.22, 0.0],
                    },
                },
                {
                    time: 2.2,
                    offsets: {
                        spine: [-0.022, 0.035, 0.0],
                        head: [-0.07, -0.09, -0.08],
                        rightUpperArm: [-0.16, 0.08, -0.05],
                        rightForearm: [-0.36, 0.25, 0.0],
                    },
                },
                {
                    time: 4.4,
                    offsets: {
                        spine: [-0.015, 0.02, 0.0],
                        head: [-0.055, -0.07, -0.065],
                        rightUpperArm: [-0.14, 0.06, -0.04],
                        rightForearm: [-0.32, 0.22, 0.0],
                    },
                },
            ],
            this.bindings
        );

        // 5. GREETING / ACKNOWLEDGING / CLOSING (warm welcoming incline + open hand gesture)
        const greetingClip = buildClipFromPoses(
            'Ananya_Greeting',
            [
                {
                    time: 0,
                    offsets: {
                        spine: [0.04, 0.0, 0.0],
                        head: [0.065, 0.02, 0.035],
                        rightShoulder: [-0.05, 0.02, 0.03],
                        rightUpperArm: [-0.22, 0.12, -0.1],
                        rightForearm: [-0.42, 0.24, 0.05],
                        rightHand: [0.08, 0.2, 0.15],
                    },
                },
                {
                    time: 1.5,
                    offsets: {
                        spine: [0.025, 0.0, 0.0],
                        head: [0.01, -0.02, -0.02],
                        rightUpperArm: [-0.16, 0.08, -0.06],
                        rightForearm: [-0.32, 0.18, 0.0],
                        rightHand: [0.05, 0.12, 0.08],
                    },
                },
                {
                    time: 3.0,
                    offsets: {
                        spine: [0.04, 0.0, 0.0],
                        head: [0.065, 0.02, 0.035],
                        rightShoulder: [-0.05, 0.02, 0.03],
                        rightUpperArm: [-0.22, 0.12, -0.1],
                        rightForearm: [-0.42, 0.24, 0.05],
                        rightHand: [0.08, 0.2, 0.15],
                    },
                },
            ],
            this.bindings
        );

        const idleAction = mixer.clipAction(idleClip);
        const speakAction = mixer.clipAction(speakingClip);
        const listenAction = mixer.clipAction(listeningClip);
        const thinkAction = mixer.clipAction(thinkingClip);
        const greetAction = mixer.clipAction(greetingClip);

        this.actions = {
            IDLE: idleAction,
            SPEAKING: speakAction,
            EXPLAINING: speakAction,
            LISTENING: listenAction,
            THINKING: thinkAction,
            GREETING: greetAction,
            CLARIFYING: speakAction,
            ACKNOWLEDGING: listenAction,
            NODDING: listenAction,
            CLOSING: greetAction,
        };

        idleAction.play();
        this.activeAction = idleAction;
        this.activeState = 'IDLE';

        return [idleClip, speakingClip, listeningClip, thinkingClip, greetingClip];
    }

    public update(
        dt: number,
        elapsedSec: number,
        state: AvatarGestureState,
        speechAmplitude: number,
        isUserSpeaking: boolean,
        userAudioLevel: number,
        motionScale: number
    ): void {
        if (!this.mixer) return;

        const targetAction = this.actions[state] || this.actions.IDLE;
        if (targetAction && targetAction !== this.activeAction) {
            targetAction.reset();
            targetAction.setEffectiveTimeScale(state === 'EXPLAINING' ? 1.15 : 1.0);
            targetAction.setEffectiveWeight(1.0);
            targetAction.play();
            if (this.activeAction) {
                this.activeAction.crossFadeTo(targetAction, 0.45, true);
            }
            this.activeAction = targetAction;
            this.activeState = state;
        } else if (this.activeAction) {
            this.activeAction.setEffectiveTimeScale(motionScale < 0.5 ? 0.25 : 1.0);
        }

        this.mixer.update(dt);

        // Layer live conversational accent on top of blended AnimationMixer pose
        const isSpeakingNow = state === 'SPEAKING' || state === 'EXPLAINING' || state === 'GREETING' || state === 'CLARIFYING';
        const targetSpeechNod = isSpeakingNow ? Math.sin(elapsedSec * 5.2) * speechAmplitude * 0.065 * motionScale : 0;
        const targetHeadTurn = isSpeakingNow ? Math.sin(elapsedSec * 1.45) * (0.04 + speechAmplitude * 0.05) * motionScale : 0;
        const targetShoulder = isSpeakingNow ? speechAmplitude * 0.035 * motionScale : 0;
        const targetListenNod =
            state === 'LISTENING' && isUserSpeaking
                ? Math.sin(elapsedSec * 4.2) * (0.045 + userAudioLevel * 0.04) * motionScale
                : state === 'ACKNOWLEDGING' || state === 'NODDING'
                    ? Math.sin(elapsedSec * 6.5) * 0.08 * motionScale
                    : 0;

        this.speechNodSmooth = damp(this.speechNodSmooth, targetSpeechNod, 10, dt);
        this.speechHeadTurnSmooth = damp(this.speechHeadTurnSmooth, targetHeadTurn, 6, dt);
        this.speechShoulderLiftSmooth = damp(this.speechShoulderLiftSmooth, targetShoulder, 8, dt);
        this.listenNodSmooth = damp(this.listenNodSmooth, targetListenNod, 9, dt);

        const applyOverlay = (ch: ClipChannel, pitchX: number, yawY: number, rollZ: number) => {
            const b = this.bindings[ch];
            if (!b) return;
            const d = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitchX, yawY, rollZ, 'YXZ'));
            const inv = b.charToParent.clone().invert();
            const overlay = b.charToParent.clone().multiply(d).multiply(inv);
            b.bone.quaternion.premultiply(overlay);
        };

        if (Math.abs(this.speechNodSmooth) + Math.abs(this.speechHeadTurnSmooth) + Math.abs(this.listenNodSmooth) > 0.0005) {
            applyOverlay('head', this.speechNodSmooth + this.listenNodSmooth, this.speechHeadTurnSmooth, 0);
        }
        if (Math.abs(this.speechShoulderLiftSmooth) > 0.0005) {
            applyOverlay('rightShoulder', -this.speechShoulderLiftSmooth, 0, 0);
            applyOverlay('leftShoulder', -this.speechShoulderLiftSmooth * 0.7, 0, 0);
        }
    }

    public dispose(): void {
        if (this.mixer) {
            this.mixer.stopAllAction();
            this.mixer = null;
        }
        this.actions = {};
        this.activeAction = null;
        this.activeState = null;
        this.bindings = {};
    }
}
