/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Playback bar of the assembly animation (fork feature), bottom-centre of the
 * viewport while the Assembly panel is open: begin, step back, play/pause,
 * step, end, a timeline, the speed, camera follow, and video recording.
 *
 * Always mounted (from `ViewportOverlays`); renders nothing while the panel
 * is closed.
 */

import { useCallback, type ReactNode } from 'react';
import { Camera, Clapperboard, Pause, Play, SkipBack, SkipForward, Square, StepBack, StepForward, Video, X } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { useTranslation, type TranslationKey } from '@/i18n';
import { useViewerStore } from '@/store';
import { HudDivider, HudItem, HudSegmented, HudToggle, HudToolbar, type HudSegmentedOption } from '../../viewport-ui/hud';
import { SPEEDS, useMontageStore } from '@/lib/montage/montage-store';
import { stepSummary } from '@/lib/montage/frame';
import type { MontagePlan } from '@/lib/montage/sequence';
import { useMontagePlan, useMontagePlayback } from './useMontage';
import { useMontageRecorder } from './useMontageRecorder';

export function MontageToolbar() {
  const active = useMontageStore((s) => s.active);
  if (!active) return null;
  return <MontageToolbarBody />;
}

const SPEED_OPTIONS: HudSegmentedOption<string>[] = SPEEDS.map((s) => ({ value: String(s), label: `${String(s).replace('.', ',')}×` }));

/** "MV 15 · 00E15" for the current step, or the start label. */
export function useStepLabel(plan: MontagePlan): () => string {
  const { t } = useTranslation();
  return useCallback(() => {
    const step = useMontageStore.getState().step;
    const summary = stepSummary(plan, step);
    if (!summary) return t('montage.stepStart');
    return t('montage.stepLabel', { mv: summary.mv, elements: summary.names.join(', ') });
  }, [plan, t]);
}

function MontageToolbarBody() {
  const { t } = useTranslation();
  const plan = useMontagePlan();
  useMontagePlayback(plan);
  const { step, stepCount, playing, speed, followCamera, recording, goTo, setPlaying, patch } = useMontageStore();
  const label = useStepLabel(plan);
  const fileName = useCallback(() => `${t('montage.videoFileName')}.webm`, [t]);
  const recorder = useMontageRecorder(label, fileName);

  const close = () => useViewerStore.getState().toggleWorkspacePanel('montage');
  const icon = 'h-3.5 w-3.5';
  const button = (key: TranslationKey, onClick: () => void, child: ReactNode, disabled = false) => (
    <IconButton size="icon-sm" className="h-6 w-6" onClick={onClick} disabled={disabled} label={t(key)} tooltipSide="top">
      {child}
    </IconButton>
  );

  if (stepCount === 0) {
    return (
      <HudItem region="bottom-center" order={1}>
        <HudToolbar data-testid="montage-toolbar">
          <span className="px-1 text-muted-foreground">{t('montage.noSteps')}</span>
          {button('montage.close', close, <X className={icon} />)}
        </HudToolbar>
      </HudItem>
    );
  }

  return (
    <HudItem region="bottom-center" order={1}>
      <HudToolbar data-testid="montage-toolbar" className="max-w-[calc(100vw-2rem)]">
        <span className="flex items-center gap-1 px-1 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
          <Clapperboard aria-hidden className="h-3.5 w-3.5 text-overlay-accent" />
          <span className="hidden xl:inline">{t('montage.title')}</span>
        </span>
        <HudDivider />
        {button('montage.begin', () => { setPlaying(false); goTo(0); }, <SkipBack className={icon} />)}
        {button('montage.stepBack', () => { setPlaying(false); goTo(step - 1); }, <StepBack className={icon} />, step === 0)}
        {button(playing ? 'montage.pause' : 'montage.play', () => setPlaying(!playing), playing ? <Pause className={icon} /> : <Play className={icon} />)}
        {button('montage.step', () => { setPlaying(false); goTo(step + 1); }, <StepForward className={icon} />, step >= stepCount)}
        {button('montage.end', () => { setPlaying(false); goTo(stepCount); }, <SkipForward className={icon} />)}
        <HudDivider />
        <input
          type="range"
          min={0}
          max={stepCount}
          step={1}
          value={step}
          onChange={(e) => { setPlaying(false); goTo(Number(e.target.value)); }}
          className="h-1 w-28 cursor-pointer accent-amber-500 lg:w-40"
          aria-label={t('montage.timeline')}
          title={t('montage.timeline')}
        />
        <span className="min-w-[9rem] max-w-[14rem] truncate px-1 tabular-nums" data-testid="montage-step-label">
          <span className="text-muted-foreground">{t('montage.stepCounter', { step, total: stepCount })}</span>{' '}
          <span className="font-medium">{label()}</span>
        </span>
        <HudDivider />
        <HudSegmented options={SPEED_OPTIONS} value={String(speed)} onChange={(v) => patch({ speed: Number(v) })} aria-label={t('montage.speed')} />
        <HudDivider />
        <HudToggle pressed={followCamera} onPressedChange={() => patch({ followCamera: !followCamera })} title={t('montage.followCameraTitle')} icon={<Camera aria-hidden className={icon} />}>
          {t('montage.followCamera')}
        </HudToggle>
        <HudToggle
          pressed={recording}
          disabled={!recorder.supported}
          onPressedChange={() => (recording ? recorder.stop() : recorder.start())}
          title={recorder.supported ? t(recording ? 'montage.recordStop' : 'montage.recordTitle') : t('montage.recordUnsupported')}
          icon={recording ? <Square aria-hidden className={`${icon} text-red-500`} /> : <Video aria-hidden className={icon} />}
        >
          {t(recording ? 'montage.recording' : 'montage.record')}
        </HudToggle>
        {button('montage.close', close, <X className={icon} />)}
      </HudToolbar>
    </HudItem>
  );
}
