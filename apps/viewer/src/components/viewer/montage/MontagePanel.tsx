/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Assembly panel (fork feature): the assembly order read from the element
 * numbers, what to show, and the list of steps (click to jump). While this
 * panel is open, the playback bar shows in the viewport and drives the 3D
 * view; closing it restores the model.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, Clapperboard, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { useMontageStore } from '@/lib/montage/montage-store';
import { MONTAGE_KINDS, type MontageKind } from '@/lib/montage/sequence';
import { useMontagePlan } from './useMontage';
import { removeMontageFromGantt, showMontageInGantt, type ShowInGanttResult } from './montageGantt';

export function MontagePanel({ onClose }: { onClose?: () => void }) {
  const { t } = useTranslation();
  const plan = useMontagePlan();
  const { step, kinds, showUnnumbered, previous, goTo, toggleKind, setPlaying, patch, setActive } = useMontageStore();

  // Keep the current step in view while playing.
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
  }, [step]);

  useEffect(() => {
    setActive(true);
    return () => { setActive(false); removeMontageFromGantt(); };
  }, [setActive]);

  const [ganttResult, setGanttResult] = useState<ShowInGanttResult | null>(null);

  const counts = useMemo(() => {
    const out = new Map<MontageKind, number>();
    for (const s of plan.steps) for (const e of s.elements) out.set(e.kind, (out.get(e.kind) ?? 0) + 1);
    return out;
  }, [plan]);
  const fromInformation = plan.steps.some((s) => s.elements.some((e) => e.mvSource !== 'code'));
  const chip = (on: boolean) =>
    `rounded-full border px-2 py-0.5 text-xs ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'}`;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b p-3">
        <Clapperboard className="h-4 w-4 text-amber-600" />
        <span className="flex-1 text-sm font-medium">{t('montage.title')}</span>
        {onClose && (
          <IconButton className="h-6 w-6" onClick={onClose} label={t('montage.close')}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        )}
      </div>
      <div className="space-y-2 border-b p-3 text-xs">
        <p className="text-muted-foreground">{t('montage.intro')}</p>
        <p>
          {t('montage.summary', { count: plan.steps.length })}
          {' '}
          <span className="text-muted-foreground">{fromInformation ? t('montage.sourceInformation') : t('montage.sourceCode')}</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {MONTAGE_KINDS.filter((k) => counts.has(k)).map((k) => (
            <button key={k} type="button" className={chip(kinds.has(k))} aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
              {t(`montage.kind.${k}`)} ({counts.get(k)})
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showUnnumbered} onChange={(e) => patch({ showUnnumbered: e.target.checked })} />
          {t('montage.showUnnumbered', { count: plan.unnumbered.length })}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={previous === 'grey'} onChange={(e) => patch({ previous: e.target.checked ? 'grey' : 'material' })} />
          {t('montage.previousGrey')}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={plan.steps.length === 0} title={t('montage.showInGanttTitle')}
            onClick={() => setGanttResult(showMontageInGantt(t('montage.ganttScheduleName')))}>
            <CalendarRange className="mr-1 h-3.5 w-3.5" />
            {t('montage.showInGantt')}
          </Button>
          {ganttResult === 'hasSchedule' && <span className="text-muted-foreground">{t('montage.ganttHasSchedule')}</span>}
          {ganttResult === 'noModel' && <span className="text-muted-foreground">{t('montage.ganttNoModel')}</span>}
        </div>
        {plan.excluded.length > 0 && (
          <p className="text-muted-foreground">{t('montage.excluded', { names: plan.excluded.map((e) => e.name).join(', ') })}</p>
        )}
      </div>
      <ol ref={listRef} className="flex-1 overflow-auto p-1 text-xs" aria-label={t('montage.stepList')}>
        <li>
          <button type="button" onClick={() => { setPlaying(false); goTo(0); }} aria-current={step === 0 ? 'step' : undefined}
            className={cn('w-full rounded px-2 py-1 text-left hover:bg-accent', step === 0 && 'bg-accent font-medium')}>
            {t('montage.stepStart')}
          </button>
        </li>
        {plan.steps.map((s, i) => (
          <li key={s.mv}>
            <button type="button" onClick={() => { setPlaying(false); goTo(i + 1); }} aria-current={step === i + 1 ? 'step' : undefined}
              className={cn('flex w-full gap-2 rounded px-2 py-1 text-left hover:bg-accent', step === i + 1 && 'bg-accent font-medium', i + 1 > step && 'text-muted-foreground')}>
              <span className="w-10 shrink-0 tabular-nums">{t('montage.mv', { mv: s.mv })}</span>
              <span className="flex-1 truncate">{s.elements.map((e) => e.name).join(', ')}</span>
              <span className="shrink-0">{[...new Set(s.elements.map((e) => t(`montage.kind.${e.kind}`)))].join(', ')}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
