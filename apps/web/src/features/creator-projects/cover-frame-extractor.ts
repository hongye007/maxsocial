'use client';

import { carouselSampleTimes, coverSampleTimes } from './release-kit-model';

export type ExtractedCoverFrame = {
  timeSeconds: number;
  dataUrl: string;
};

async function extractFramesWithSelector(
  blob: Blob,
  selectTimes: (durationSeconds: number) => number[]
): Promise<ExtractedCoverFrame[]> {
  const objectUrl = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not load video metadata for frame extraction.'));
    });

    const times = selectTimes(video.duration);
    const width = Math.max(1, video.videoWidth || 720);
    const height = Math.max(1, video.videoHeight || 1280);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context is unavailable.');

    const frames: ExtractedCoverFrame[] = [];
    for (const timeSeconds of times) {
      await new Promise<void>((resolve, reject) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          reject(new Error('Could not seek video frame.'));
        };
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('error', onError);
        video.currentTime = timeSeconds;
      });
      context.drawImage(video, 0, 0, width, height);
      frames.push({ timeSeconds, dataUrl: canvas.toDataURL('image/png') });
    }
    return frames;
  } finally {
    video.src = '';
    URL.revokeObjectURL(objectUrl);
  }
}

export function extractCoverFramesFromBlob(blob: Blob): Promise<ExtractedCoverFrame[]> {
  return extractFramesWithSelector(blob, coverSampleTimes);
}

export function extractCarouselFramesFromBlob(blob: Blob, slideCount: number): Promise<ExtractedCoverFrame[]> {
  return extractFramesWithSelector(blob, (duration) => carouselSampleTimes(duration, slideCount));
}
