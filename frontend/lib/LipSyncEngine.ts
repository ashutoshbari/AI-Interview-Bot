import type * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { TTSVisemePayload, VisemeEvent } from '@/lib/api';

export type VisemeCode =
  | 'sil'
  | 'PP'
  | 'FF'
  | 'TH'
  | 'DD'
  | 'kk'
  | 'CH'
  | 'SS'
  | 'nn'
  | 'RR'
  | 'aa'
  | 'E'
  | 'ih'
  | 'oh'
  | 'ou';

export interface VisemeBlendWeights {
  jawOpen: number;
  mouthClose: number;
  mouthFunnel: number;
  mouthPucker: number;
  mouthSmile: number;
  mouthPress: number;
  mouthStretch: number;
  tongueOut: number;
  oculusViseme: VisemeCode;
  vrmVowel: 'aa' | 'ih' | 'ou' | 'ee' | 'oh' | null;
}

export interface LipSyncTargetBindings {
  morphMeshes: Array<THREE.Mesh>;
  jawBone?: THREE.Object3D | null;
  vrm?: VRM | null;
  jawRestRotX?: number;
}

export interface LipSyncTelemetry {
  activeViseme: VisemeCode;
  activeWord: string;
  currentTimeMs: number;
  audioAmplitude: number;
  syncDriftMs: number;
}

const VISEME_TO_BLENDS: Record<VisemeCode, VisemeBlendWeights> = {
  sil: { jawOpen: 0.0, mouthClose: 0.0, mouthFunnel: 0.0, mouthPucker: 0.0, mouthSmile: 0.14, mouthPress: 0.0, mouthStretch: 0.0, tongueOut: 0.0, oculusViseme: 'sil', vrmVowel: null },
  PP:  { jawOpen: 0.02, mouthClose: 0.85, mouthFunnel: 0.0, mouthPucker: 0.05, mouthSmile: 0.0, mouthPress: 0.92, mouthStretch: 0.0, tongueOut: 0.0, oculusViseme: 'PP', vrmVowel: null },
  FF:  { jawOpen: 0.14, mouthClose: 0.15, mouthFunnel: 0.05, mouthPucker: 0.0, mouthSmile: 0.05, mouthPress: 0.45, mouthStretch: 0.25, tongueOut: 0.0, oculusViseme: 'FF', vrmVowel: null },
  TH:  { jawOpen: 0.24, mouthClose: 0.0, mouthFunnel: 0.0, mouthPucker: 0.0, mouthSmile: 0.12, mouthPress: 0.0, mouthStretch: 0.22, tongueOut: 0.65, oculusViseme: 'TH', vrmVowel: null },
  DD:  { jawOpen: 0.3, mouthClose: 0.0, mouthFunnel: 0.0, mouthPucker: 0.0, mouthSmile: 0.15, mouthPress: 0.0, mouthStretch: 0.25, tongueOut: 0.15, oculusViseme: 'DD', vrmVowel: null },
  kk:  { jawOpen: 0.36, mouthClose: 0.0, mouthFunnel: 0.1, mouthPucker: 0.0, mouthSmile: 0.08, mouthPress: 0.0, mouthStretch: 0.12, tongueOut: 0.0, oculusViseme: 'kk', vrmVowel: null },
  CH:  { jawOpen: 0.32, mouthClose: 0.0, mouthFunnel: 0.62, mouthPucker: 0.25, mouthSmile: 0.0, mouthPress: 0.0, mouthStretch: 0.0, tongueOut: 0.0, oculusViseme: 'CH', vrmVowel: null },
  SS:  { jawOpen: 0.18, mouthClose: 0.0, mouthFunnel: 0.05, mouthPucker: 0.0, mouthSmile: 0.36, mouthPress: 0.0, mouthStretch: 0.55, tongueOut: 0.0, oculusViseme: 'SS', vrmVowel: 'ih' },
  nn:  { jawOpen: 0.2, mouthClose: 0.05, mouthFunnel: 0.0, mouthPucker: 0.0, mouthSmile: 0.12, mouthPress: 0.15, mouthStretch: 0.15, tongueOut: 0.0, oculusViseme: 'nn', vrmVowel: null },
  RR:  { jawOpen: 0.3, mouthClose: 0.0, mouthFunnel: 0.48, mouthPucker: 0.38, mouthSmile: 0.0, mouthPress: 0.0, mouthStretch: 0.0, tongueOut: 0.0, oculusViseme: 'RR', vrmVowel: 'ou' },
  aa:  { jawOpen: 0.84, mouthClose: 0.0, mouthFunnel: 0.12, mouthPucker: 0.0, mouthSmile: 0.18, mouthPress: 0.0, mouthStretch: 0.22, tongueOut: 0.0, oculusViseme: 'aa', vrmVowel: 'aa' },
  E:   { jawOpen: 0.52, mouthClose: 0.0, mouthFunnel: 0.0, mouthPucker: 0.0, mouthSmile: 0.45, mouthPress: 0.0, mouthStretch: 0.68, tongueOut: 0.0, oculusViseme: 'E', vrmVowel: 'ee' },
  ih:  { jawOpen: 0.34, mouthClose: 0.0, mouthFunnel: 0.0, mouthPucker: 0.0, mouthSmile: 0.4, mouthPress: 0.0, mouthStretch: 0.62, tongueOut: 0.0, oculusViseme: 'ih', vrmVowel: 'ih' },
  oh:  { jawOpen: 0.6, mouthClose: 0.0, mouthFunnel: 0.72, mouthPucker: 0.58, mouthSmile: 0.0, mouthPress: 0.0, mouthStretch: 0.0, tongueOut: 0.0, oculusViseme: 'oh', vrmVowel: 'oh' },
  ou:  { jawOpen: 0.38, mouthClose: 0.0, mouthFunnel: 0.55, mouthPucker: 0.9, mouthSmile: 0.0, mouthPress: 0.0, mouthStretch: 0.0, tongueOut: 0.0, oculusViseme: 'ou', vrmVowel: 'ou' },
};

/**
 * Audio-driven 3D LipSyncEngine supporting ARKit blendshapes, Oculus visemes,
 * VRM 1.0/0.x expressions, and jaw skeletal rotation with co-articulation smoothing.
 */
export class LipSyncEngine {
  private visemes: VisemeEvent[] = [];
  private rawDurationMs = 1000;
  private audioEl: HTMLAudioElement | null = null;
  private envelope: Float32Array | null = null;
  private active = false;
  private fallbackStartMs = 0;

  // Smoothed current weights for co-articulation
  private cur = {
    jawOpen: 0,
    mouthClose: 0,
    mouthFunnel: 0,
    mouthPucker: 0,
    mouthSmile: 0.14,
    mouthPress: 0,
    mouthStretch: 0,
    tongueOut: 0,
    aa: 0,
    ih: 0,
    ou: 0,
    ee: 0,
    oh: 0,
  };

  private telemetry: LipSyncTelemetry = {
    activeViseme: 'sil',
    activeWord: '',
    currentTimeMs: 0,
    audioAmplitude: 0,
    syncDriftMs: 0,
  };

  public loadSpeech(payload: TTSVisemePayload | null): void {
    this.stopLipSync();
    if (!payload) return;
    this.processVisemes(payload.visemes || [], payload.duration_ms || 1000);
  }

  public processVisemes(visemes: VisemeEvent[], durationMs: number): void {
    this.visemes = Array.isArray(visemes) ? visemes : [];
    this.rawDurationMs = Math.max(1, durationMs || 1000);
  }

  public synchronizeAudio(
    audioElement: HTMLAudioElement | null,
    envelope: Float32Array | null = null
  ): void {
    this.audioEl = audioElement;
    this.envelope = envelope;
    this.active = true;
    this.fallbackStartMs = performance.now();
  }

  public stopLipSync(): void {
    this.active = false;
    this.audioEl = null;
    this.envelope = null;
    this.visemes = [];
    this.telemetry = {
      activeViseme: 'sil',
      activeWord: '',
      currentTimeMs: 0,
      audioAmplitude: 0,
      syncDriftMs: 0,
    };
  }

  public resetFace(targets?: LipSyncTargetBindings): void {
    this.stopLipSync();
    this.cur = {
      jawOpen: 0,
      mouthClose: 0,
      mouthFunnel: 0,
      mouthPucker: 0,
      mouthSmile: 0.14,
      mouthPress: 0,
      mouthStretch: 0,
      tongueOut: 0,
      aa: 0,
      ih: 0,
      ou: 0,
      ee: 0,
      oh: 0,
    };
    if (targets) {
      this.applyWeights(targets, 1.0);
    }
  }

  public getTelemetry(): LipSyncTelemetry {
    return this.telemetry;
  }

  public updateMorphTargets(deltaSec: number, targets: LipSyncTargetBindings): LipSyncTelemetry {
    const smooth = Math.min(1, Math.max(0.18, deltaSec * 22));
    let targetCode: VisemeCode = 'sil';
    let targetWord = '';
    let currentMs = 0;
    let amplitude = 0;

    if (this.active) {
      if (this.audioEl && !this.audioEl.paused && !this.audioEl.ended) {
        currentMs = this.audioEl.currentTime * 1000;
        const actualDurMs =
          this.audioEl.duration && isFinite(this.audioEl.duration)
            ? this.audioEl.duration * 1000
            : this.rawDurationMs;
        const scale = actualDurMs / this.rawDurationMs;

        if (this.envelope && this.envelope.length > 0) {
          const bin = Math.min(this.envelope.length - 1, Math.max(0, Math.floor(currentMs / 10)));
          amplitude = this.envelope[bin];
        } else {
          amplitude = 0.55;
        }

        for (let i = 0; i < this.visemes.length; i++) {
          const start = this.visemes[i].time_ms * scale;
          const end = start + this.visemes[i].duration_ms * scale;
          if (currentMs >= start && currentMs <= end) {
            targetCode = (this.visemes[i].viseme as VisemeCode) || 'sil';
            targetWord = this.visemes[i].word || '';
            break;
          }
        }
      } else if (!this.audioEl) {
        currentMs = performance.now() - this.fallbackStartMs;
        const cycle: VisemeCode[] = ['aa', 'DD', 'E', 'PP', 'oh', 'SS', 'ih', 'nn'];
        targetCode = cycle[Math.floor(currentMs / 115) % cycle.length];
        amplitude = 0.55;
      }
    }

    const tgt = VISEME_TO_BLENDS[targetCode] || VISEME_TO_BLENDS.sil;
    const ampBoost = targetCode === 'sil' ? 0 : this.envelope ? Math.min(1.18, Math.max(0.28, amplitude * 1.4)) : 0.85;

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    this.cur.jawOpen = lerp(this.cur.jawOpen, Math.min(1, tgt.jawOpen * ampBoost), smooth);
    this.cur.mouthClose = lerp(this.cur.mouthClose, tgt.mouthClose, smooth);
    this.cur.mouthFunnel = lerp(this.cur.mouthFunnel, tgt.mouthFunnel * Math.max(0.4, ampBoost), smooth);
    this.cur.mouthPucker = lerp(this.cur.mouthPucker, tgt.mouthPucker * Math.max(0.4, ampBoost), smooth);
    this.cur.mouthSmile = lerp(this.cur.mouthSmile, this.active ? tgt.mouthSmile : 0.16, smooth * 0.7);
    this.cur.mouthPress = lerp(this.cur.mouthPress, tgt.mouthPress, smooth);
    this.cur.mouthStretch = lerp(this.cur.mouthStretch, tgt.mouthStretch * Math.max(0.4, ampBoost), smooth);
    this.cur.tongueOut = lerp(this.cur.tongueOut, tgt.tongueOut, smooth);

    // VRM vowel weights
    this.cur.aa = lerp(this.cur.aa, tgt.vrmVowel === 'aa' ? Math.min(1, ampBoost) : 0, smooth);
    this.cur.ih = lerp(this.cur.ih, tgt.vrmVowel === 'ih' ? Math.min(1, ampBoost) : 0, smooth);
    this.cur.ou = lerp(this.cur.ou, tgt.vrmVowel === 'ou' ? Math.min(1, ampBoost) : 0, smooth);
    this.cur.ee = lerp(this.cur.ee, tgt.vrmVowel === 'ee' ? Math.min(1, ampBoost) : 0, smooth);
    this.cur.oh = lerp(this.cur.oh, tgt.vrmVowel === 'oh' ? Math.min(1, ampBoost) : 0, smooth);

    this.applyWeights(targets, targetCode);

    this.telemetry = {
      activeViseme: targetCode,
      activeWord: targetWord,
      currentTimeMs: Math.round(currentMs),
      audioAmplitude: amplitude,
      syncDriftMs: 0,
    };
    return this.telemetry;
  }

  private applyWeights(targets: LipSyncTargetBindings, activeCode: VisemeCode | number): void {
    const codeStr = typeof activeCode === 'string' ? activeCode : 'sil';
    const setMorph = (dict: Record<string, number>, inf: number[], names: string[], val: number) => {
      for (const n of names) {
        if (dict[n] !== undefined) {
          inf[dict[n]] = val;
        }
      }
    };

    let hasFaceMorphRig = false;
    const visemeToRocketbox: Record<VisemeCode, string> = {
      sil: 'AA_VI_00_Sil',
      PP: 'AA_VI_01_PP',
      FF: 'AA_VI_02_FF',
      TH: 'AA_VI_03_TH',
      DD: 'AA_VI_04_DD',
      kk: 'AA_VI_05_KK',
      CH: 'AA_VI_06_CH',
      SS: 'AA_VI_07_SS',
      nn: 'AA_VI_08_nn',
      RR: 'AA_VI_09_RR',
      aa: 'AA_VI_10_aa',
      E: 'AA_VI_11_E',
      ih: 'AA_VI_12_I',
      oh: 'AA_VI_13_O',
      ou: 'AA_VI_14_U',
    };

    for (const mesh of targets.morphMeshes) {
      const dict = mesh.morphTargetDictionary;
      const inf = mesh.morphTargetInfluences;
      if (!dict || !inf) continue;

      if (dict['AA_VI_10_aa'] !== undefined || dict['AK_25_JawOpen'] !== undefined || dict['jawOpen'] !== undefined) {
        hasFaceMorphRig = true;
      }

      const hasDedicatedVisemes = dict['AA_VI_10_aa'] !== undefined;

      // ARKit & Rocketbox AK_* compatible morph targets
      // When AA_VI_* visemes drive primary mouth shape, keep AK_25_JawOpen gentle so jaw does not over-open
      const jawWeight = hasDedicatedVisemes ? this.cur.jawOpen * 0.22 : this.cur.jawOpen;
      setMorph(dict, inf, ['jawOpen', 'JawOpen', 'AK_25_JawOpen'], jawWeight);
      setMorph(dict, inf, ['mouthClose', 'MouthClose', 'AK_27_MouthClose'], this.cur.mouthClose);
      setMorph(dict, inf, ['mouthFunnel', 'MouthFunnel', 'AK_32_MouthFunnel'], hasDedicatedVisemes ? this.cur.mouthFunnel * 0.35 : this.cur.mouthFunnel);
      setMorph(dict, inf, ['mouthPucker', 'MouthPucker', 'AK_38_MouthPucker'], hasDedicatedVisemes ? this.cur.mouthPucker * 0.35 : this.cur.mouthPucker);
      setMorph(dict, inf, ['mouthSmileLeft', 'MouthSmileLeft', 'mouthSmile', 'MouthSmile', 'AK_44_MouthSmileLeft'], this.cur.mouthSmile);
      setMorph(dict, inf, ['mouthSmileRight', 'MouthSmileRight', 'AK_45_MouthSmileRight'], this.cur.mouthSmile);
      setMorph(dict, inf, ['mouthPressLeft', 'MouthPressLeft', 'mouthPress', 'MouthPress', 'AK_36_MouthPressLeft'], this.cur.mouthPress);
      setMorph(dict, inf, ['mouthPressRight', 'MouthPressRight', 'AK_37_MouthPressRight'], this.cur.mouthPress);
      setMorph(dict, inf, ['mouthStretchLeft', 'MouthStretchLeft', 'mouthStretch', 'MouthStretch', 'AK_46_MouthStretchLeft'], this.cur.mouthStretch);
      setMorph(dict, inf, ['mouthStretchRight', 'MouthStretchRight', 'AK_47_MouthStretchRight'], this.cur.mouthStretch);
      setMorph(dict, inf, ['tongueOut', 'TongueOut', 'AK_52_TongueOut'], this.cur.tongueOut);

      // Oculus & Rocketbox AA_VI_* viseme morph targets
      const oculusKeys: VisemeCode[] = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'ih', 'oh', 'ou'];
      for (const k of oculusKeys) {
        const oculusKey = k === 'ih' ? 'viseme_I' : k === 'oh' ? 'viseme_O' : k === 'ou' ? 'viseme_U' : `viseme_${k}`;
        const rbKey = visemeToRocketbox[k];
        const ampScale = this.active
          ? k === 'sil'
            ? 0.2
            : Math.min(0.92, Math.max(0.42, 0.38 + this.cur.jawOpen * 0.68))
          : 0;

        for (const key of [oculusKey, rbKey]) {
          if (dict[key] !== undefined) {
            const targetVal = codeStr === k ? ampScale : 0;
            inf[dict[key]] += (targetVal - inf[dict[key]]) * 0.42;
          }
        }
      }
    }

    // Jaw bone rotation only when mesh lacks built-in jaw/viseme morph targets
    if (targets.jawBone && !hasFaceMorphRig) {
      const restX = targets.jawRestRotX ?? 0;
      targets.jawBone.rotation.x = restX + this.cur.jawOpen * 0.24;
    }

    // VRM ExpressionManager support
    if (targets.vrm?.expressionManager) {
      const em = targets.vrm.expressionManager;
      em.setValue('aa', this.cur.aa);
      em.setValue('ih', this.cur.ih);
      em.setValue('ou', this.cur.ou);
      em.setValue('ee', this.cur.ee);
      em.setValue('oh', this.cur.oh);
    }
  }
}
