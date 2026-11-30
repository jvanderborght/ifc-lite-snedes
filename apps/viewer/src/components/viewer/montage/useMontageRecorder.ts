/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Record the assembly animation as a WebM video. The 3D canvas is transparent
 * (its gradient is a CSS background), so every frame is copied onto a 2D
 * canvas with a solid background and the step caption, and that canvas is
 * what MediaRecorder records. Recording starts at step 0 and stops one second
 * after playback reaches the last step (or when the user stops it).
 */

import { useCallback, useEffect, useRef } from 'react';
import { getGlobalCanvas, getGlobalRenderer } from '@/hooks/useBCF';
import { downloadBlob } from '@/lib/export/download';
import { useMontageStore } from '@/lib/montage/montage-store';

const MAX_WIDTH = 1920;
const HOLD_LAST_MS = 1000;

interface Session {
  recorder: MediaRecorder;
  chunks: Blob[];
  frame: number;
}

function pickMimeType(): string {
  for (const type of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

/** Background behind the transparent 3D canvas: the page surface colour. */
function backgroundColor(canvas: HTMLCanvasElement): string {
  for (let el: HTMLElement | null = canvas; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !c.startsWith('rgba(0, 0, 0, 0')) return c;
  }
  return 'white';
}

export interface MontageRecorder {
  supported: boolean;
  start(): boolean;
  stop(): void;
}

/** `caption()` is read every frame: the current step label burnt into the video. */
export function useMontageRecorder(caption: () => string, fileName: () => string): MontageRecorder {
  const session = useRef<Session | null>(null);
  const supported = typeof MediaRecorder !== 'undefined' && pickMimeType() !== '';

  const stop = useCallback(() => {
    const s = session.current;
    if (!s) return;
    cancelAnimationFrame(s.frame);
    if (s.recorder.state !== 'inactive') s.recorder.stop();
    session.current = null;
    useMontageStore.getState().patch({ recording: false });
  }, []);

  const start = useCallback((): boolean => {
    const source = getGlobalCanvas();
    if (!source || !supported || session.current) return false;
    const scale = Math.min(1, MAX_WIDTH / source.width);
    const out = document.createElement('canvas');
    // Even dimensions: VP8/VP9 encoders reject odd sizes on some platforms.
    out.width = Math.floor((source.width * scale) / 2) * 2;
    out.height = Math.floor((source.height * scale) / 2) * 2;
    const ctx = out.getContext('2d');
    if (!ctx) return false;
    const fill = backgroundColor(source);
    const fontPx = Math.max(16, Math.round(out.height / 30));
    // A WebGPU canvas only holds its picture within the frame it was drawn
    // in; read between frames it is empty. So every frame asks the renderer
    // to draw again, and a frame is copied only when the canvas holds a
    // picture (an 8×8 probe with any opaque pixel); otherwise the previous
    // copy stays, and the video holds that frame.
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!probe) return false;
    const hasPicture = (): boolean => {
      probe.clearRect(0, 0, 8, 8);
      probe.drawImage(source, 0, 0, 8, 8);
      const d = probe.getImageData(0, 0, 8, 8).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
      return false;
    };
    const draw = () => {
      if (hasPicture()) {
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(source, 0, 0, out.width, out.height);
        const text = caption();
        if (text) {
          ctx.font = `500 ${fontPx}px sans-serif`;
          const w = ctx.measureText(text).width;
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillRect(fontPx * 0.6, fontPx * 0.6, w + fontPx, fontPx * 1.7);
          ctx.fillStyle = '#1f2328';
          ctx.fillText(text, fontPx * 1.1, fontPx * 1.85);
        }
      }
      getGlobalRenderer()?.requestRender();
      if (session.current) session.current.frame = requestAnimationFrame(draw);
    };
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, out.width, out.height);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(out.captureStream(30), { mimeType: pickMimeType(), videoBitsPerSecond: 8_000_000 });
    const name = fileName();
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => { if (chunks.length) downloadBlob(new Blob(chunks, { type: 'video/webm' }), name); };
    session.current = { recorder, chunks, frame: 0 };
    draw();
    recorder.start(1000);
    const m = useMontageStore.getState();
    m.goTo(0);
    m.patch({ recording: true });
    m.setPlaying(true);
    return true;
  }, [caption, fileName, supported]);

  // Playback finished while recording: hold the last frame, then stop.
  const playing = useMontageStore((s) => s.playing);
  const recording = useMontageStore((s) => s.recording);
  useEffect(() => {
    if (!recording || playing) return;
    const timer = window.setTimeout(stop, HOLD_LAST_MS);
    return () => window.clearTimeout(timer);
  }, [recording, playing, stop]);

  useEffect(() => stop, [stop]);

  return { supported, start, stop };
}
