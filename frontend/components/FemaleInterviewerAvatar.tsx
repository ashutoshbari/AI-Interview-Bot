'use client';

import { lazy, Suspense } from 'react';
import type { AvatarVisemeFrame } from '@/lib/api';
import type { LipSyncEngine } from '@/lib/LipSyncEngine';
import type { AvatarAnimationController } from '@/lib/AvatarAnimationController';
import type { ThreeAvatarTelemetry } from './ThreeAvatarInterviewer';

export type AvatarAIState =
  | 'idle'
  | 'preparing'
  | 'speaking'
  | 'listening'
  | 'transcribing'
  | 'evaluating'
  | 'thinking'
  | 'recovering'
  | 'completed'
  | 'error';

export interface FemaleInterviewerAvatarProps {
  aiState: AvatarAIState;
  visemeFrame?: AvatarVisemeFrame | null;
  stage?: string;
  interviewerName?: string;
  userAudioLevel?: number;
  isUserSpeaking?: boolean;
  statusDetail?: string;
  lipSyncEngine?: LipSyncEngine | null;
  animationController?: AvatarAnimationController | null;
  onTelemetry?: (telemetry: ThreeAvatarTelemetry) => void;
}

const ThreeAvatarInterviewer = lazy(() => import('./ThreeAvatarInterviewer'));

function AvatarLoadingPlaceholder() {
  return (
    <div className="relative rounded-3xl overflow-hidden border border-[var(--border)] bg-slate-950/90 aspect-[16/10] sm:aspect-[16/9] min-h-[240px] max-h-[430px] flex flex-col items-center justify-center gap-3">
      <div className="w-10 h-10 rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin" />
      <p className="text-xs font-medium text-slate-300">Initializing 3D Interviewer Studio...</p>
    </div>
  );
}

/**
 * ASHVANCE TECH 3D Digital Human Interviewer Host Component.
 * Wraps ThreeAvatarInterviewer (client-only WebGL + Three.js + GLTF/VRM + LipSyncEngine).
 */
export default function FemaleInterviewerAvatar({
  aiState,
  stage,
  interviewerName = 'Ananya Sharma',
  userAudioLevel = 0,
  isUserSpeaking = false,
  statusDetail,
  lipSyncEngine,
  animationController,
  onTelemetry,
}: FemaleInterviewerAvatarProps) {
  return (
    <Suspense fallback={<AvatarLoadingPlaceholder />}>
      <ThreeAvatarInterviewer
        aiState={aiState}
        stage={stage}
        interviewerName={interviewerName}
        userAudioLevel={userAudioLevel}
        isUserSpeaking={isUserSpeaking}
        statusDetail={statusDetail}
        lipSyncEngine={lipSyncEngine}
        animationController={animationController}
        onTelemetry={onTelemetry}
      />
    </Suspense>
  );
}
