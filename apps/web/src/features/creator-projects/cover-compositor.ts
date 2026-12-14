'use client';

import {
  COVER_RATIOS,
  getPresetConfig,
  type CoverAspectRatio,
  type CoverPromptPresetId
} from './cover-designer';

export type CoverCompositeOptions = {
  preset: CoverPromptPresetId;
  ratio: CoverAspectRatio;
  masthead?: string;
  headline?: string;
  subline?: string;
  issueTag?: string;
};

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法加载生成的底图进行排版合成。'));
    };
    img.src = url;
  });
}

function drawCoverFit(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  alignX = 0.5,
  alignY = 0.2
) {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (!sw || !sh) return;
  const scale = Math.max(dw / sw, dh / sh);
  const cropW = dw / scale;
  const cropH = dh / scale;
  const sx = Math.max(0, (sw - cropW) * alignX);
  const sy = Math.max(0, (sh - cropH) * alignY);
  ctx.drawImage(img, sx, sy, cropW, cropH, dx, dy, dw, dh);
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  letterSpacing: number,
  strokeOnly = false
) {
  const chars = Array.from(text);
  if (!chars.length) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth = widths.reduce((a, b) => a + b, 0) + letterSpacing * Math.max(0, chars.length - 1);
  let cursor = centerX - totalWidth / 2;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]!;
    if (strokeOnly) ctx.strokeText(ch, cursor, y);
    else ctx.fillText(ch, cursor, y);
    cursor += widths[i]! + letterSpacing;
  }
}

function drawBarcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color = '#ffffff') {
  const bars = [3, 1.5, 4, 2, 1.5, 5, 2, 3.5, 1.5, 3, 4.5, 2, 1.5, 4, 2, 3, 1.5, 4, 3];
  const total = bars.reduce((a, b) => a + b + 1.8, 0);
  const scale = w / total;
  ctx.save();
  ctx.fillStyle = color;
  let cx = x;
  for (const bw of bars) {
    ctx.fillRect(cx, y, bw * scale, h * 0.78);
    cx += (bw + 1.8) * scale;
  }
  ctx.font = `600 ${Math.round(h * 0.2)}px Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('990123456789', x + w / 2, y + h);
  ctx.restore();
}

function drawHalftonePattern(ctx: CanvasRenderingContext2D, w: number, h: number, step: number, radius: number, color: string) {
  ctx.save();
  ctx.fillStyle = color;
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawTornEdgePolygon(
  ctx: CanvasRenderingContext2D,
  w: number,
  edgeY: number,
  isTop: boolean,
  canvasH: number,
  amp: number,
  fill: string,
  shadow = false
) {
  const steps = 16;
  ctx.save();
  if (shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = isTop ? 8 : -8;
  }
  ctx.beginPath();
  if (isTop) {
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, edgeY);
    for (let i = steps - 1; i >= 0; i -= 1) {
      const px = (w / steps) * i;
      const py = edgeY + (i % 2 === 0 ? amp : -amp * 0.85);
      ctx.lineTo(px, py);
    }
  } else {
    ctx.moveTo(0, canvasH);
    ctx.lineTo(w, canvasH);
    ctx.lineTo(w, edgeY);
    for (let i = steps - 1; i >= 0; i -= 1) {
      const px = (w / steps) * i;
      const py = edgeY + (i % 2 === 0 ? -amp : amp * 0.85);
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

export async function compositePortraitCover(
  baseBlob: Blob,
  options: CoverCompositeOptions
): Promise<Blob> {
  const ratioSpec = COVER_RATIOS.find((item) => item.ratio === options.ratio) ?? COVER_RATIOS[0]!;
  const W = ratioSpec.width;
  const H = ratioSpec.height;
  const unit = Math.min(W, H) / 1080;

  const cfg = getPresetConfig(options.preset);
  const masthead = (options.masthead ?? '').trim() || cfg.defaultMasthead;
  const headline = (options.headline ?? '').trim() || cfg.defaultHeadline;
  const subline = (options.subline ?? '').trim() || cfg.defaultSubline;
  const issueTag = (options.issueTag ?? '').trim() || cfg.defaultIssue;

  const img = await loadImageFromBlob(baseBlob);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return baseBlob;

  ctx.textBaseline = 'alphabetic';

  switch (options.preset) {
    // ==================== GENRE A ====================
    case 'A1_wind_blown_minimal': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.15);
      ctx.save();
      ctx.fillStyle = '#161515';
      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(13 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.globalAlpha = 0.65;
      ctx.fillText(issueTag.toUpperCase(), W - 44 * unit, H - 144 * unit);
      ctx.globalAlpha = 1;
      ctx.font = `400 ${Math.round(62 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      ctx.fillText(masthead, W - 44 * unit, H - 86 * unit);
      ctx.font = `600 ${Math.round(40 * unit)}px "Songti SC", "STSong", serif`;
      ctx.fillText(headline, W - 44 * unit, H - 38 * unit);
      ctx.restore();
      break;
    }

    case 'A2_snoot_spotlight': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      const grad = ctx.createLinearGradient(0, H * 0.72, 0, H);
      grad.addColorStop(0, 'rgba(8,7,6,0)');
      grad.addColorStop(1, 'rgba(8,7,6,0.78)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, H * 0.72, W, H * 0.28);
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 20 * unit;
      ctx.font = `800 ${Math.round(64 * unit)}px "Avenir Next Condensed", Impact, "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, headline.toUpperCase(), W / 2, H - 64 * unit, 8 * unit);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.font = `500 ${Math.round(14 * unit)}px "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, `${subline} · ${issueTag}`.toUpperCase(), W / 2, H - 30 * unit, 4 * unit);
      ctx.restore();
      break;
    }

    case 'A3_crowd_motion_blur': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      const grad = ctx.createLinearGradient(0, H * 0.76, 0, H);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.6)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, H * 0.76, W, H * 0.24);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.textAlign = 'left';
      ctx.font = `500 ${Math.round(24 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(headline.toUpperCase(), 48 * unit, H - 62 * unit);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = `400 ${Math.round(13 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(subline.toUpperCase(), 48 * unit, H - 36 * unit);
      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(14 * unit)}px Menlo, monospace`;
      ctx.fillText(issueTag, W - 48 * unit, H - 42 * unit);
      ctx.restore();
      break;
    }

    case 'A4_afterglow_light_trails': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      const grad = ctx.createLinearGradient(0, H * 0.62, 0, H);
      grad.addColorStop(0, 'rgba(22,26,32,0)');
      grad.addColorStop(1, 'rgba(22,26,32,0.78)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, H * 0.62, W, H * 0.38);
      ctx.save();
      ctx.fillStyle = '#f6f8fb';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 22 * unit;
      ctx.font = `400 ${Math.round(80 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, headline.toUpperCase(), W / 2, H - 96 * unit, 18 * unit);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(246,248,251,0.85)';
      ctx.font = `400 ${Math.round(13 * unit)}px "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, subline.toUpperCase(), W / 2, H - 46 * unit, 5 * unit);
      ctx.textAlign = 'left';
      ctx.fillText('VOL. 01', 56 * unit, H - 46 * unit);
      ctx.textAlign = 'right';
      ctx.fillText(issueTag.toUpperCase(), W - 56 * unit, H - 46 * unit);
      ctx.restore();
      break;
    }

    // ==================== GENRE B ====================
    case 'B1_vogue_duo_contrast': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      const grad = ctx.createLinearGradient(0, H * 0.65, 0, H);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.52)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, H * 0.65, W, H * 0.35);
      ctx.save();
      ctx.fillStyle = '#ece538';
      ctx.shadowColor = 'rgba(0,0,0,0.18)';
      ctx.shadowBlur = 16 * unit;
      ctx.font = `400 ${Math.round(215 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 195 * unit, 6 * unit);
      ctx.shadowBlur = 0;
      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(16 * unit)}px Didot, serif`;
      ctx.fillText(issueTag.toUpperCase(), W - 44 * unit, 232 * unit);
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 16 * unit;
      ctx.font = `700 ${Math.round(82 * unit)}px "Avenir Next Condensed", "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, headline.toUpperCase(), W / 2, H - 220 * unit, 3 * unit);
      ctx.fillStyle = '#ffffff';
      ctx.font = `500 ${Math.round(24 * unit)}px "PingFang SC", "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, subline, W / 2, H - 178 * unit, 3 * unit);
      ctx.restore();
      break;
    }

    case 'B2_bw_neon_editorial': {
      ctx.save();
      ctx.filter = 'grayscale(100%) contrast(1.14)';
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.25);
      ctx.restore();
      ctx.save();
      ctx.fillStyle = '#e2e812';
      ctx.font = `400 ${Math.round(210 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 196 * unit, 8 * unit);
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 18 * unit;
      ctx.font = `700 ${Math.round(62 * unit)}px "Avenir Next Condensed", Impact, sans-serif`;
      drawTrackedText(ctx, headline.toUpperCase(), W / 2, H * 0.56, 22 * unit);
      ctx.fillStyle = '#ffffff';
      ctx.font = `500 ${Math.round(20 * unit)}px "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, subline.toUpperCase(), W / 2, H * 0.56 + 44 * unit, 10 * unit);
      ctx.textAlign = 'left';
      ctx.font = `500 ${Math.round(20 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText('EDITION', 38 * unit, H - 32 * unit);
      ctx.textAlign = 'right';
      ctx.fillText(issueTag.toUpperCase(), W - 38 * unit, H - 32 * unit);
      ctx.restore();
      break;
    }

    case 'B3_frame_in_frame_paper': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 14 * unit;
      ctx.font = `400 ${Math.round(215 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 196 * unit, 6 * unit);
      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(18 * unit)}px Didot, serif`;
      ctx.fillText(issueTag.toUpperCase(), W - 44 * unit, 232 * unit);
      ctx.shadowColor = 'rgba(0,0,0,0.4)';
      ctx.font = `italic 400 ${Math.round(30 * unit)}px Georgia, serif`;
      ctx.fillText(subline, W - 44 * unit, H - 170 * unit);
      ctx.font = `700 ${Math.round(92 * unit)}px Didot, "Bodoni 72", serif`;
      ctx.fillText(headline.toUpperCase(), W - 44 * unit, H - 64 * unit);
      ctx.restore();
      break;
    }

    case 'B4_crimson_studio_glam': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      ctx.save();
      ctx.fillStyle = '#f6b9cc';
      ctx.shadowColor = 'rgba(80,0,15,0.4)';
      ctx.shadowBlur = 20 * unit;
      ctx.font = `400 ${Math.round(198 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 188 * unit, 12 * unit);
      ctx.textAlign = 'left';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.font = `800 ${Math.round(108 * unit)}px "Avenir Next Condensed", Impact, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(headline.toUpperCase(), 44 * unit, H - 165 * unit);
      ctx.fillStyle = '#f6b9cc';
      ctx.font = `700 ${Math.round(20 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(subline.toUpperCase(), 44 * unit, H - 120 * unit);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(12,12,12,0.88)';
      ctx.fillRect(0, H - 52 * unit, W, 52 * unit);
      ctx.fillStyle = '#ffffff';
      ctx.font = `500 ${Math.round(16 * unit)}px "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, `${issueTag} · WINTER COUTURE · MONOCHROME GLAM`.toUpperCase(), W / 2, H - 20 * unit, 4 * unit);
      ctx.restore();
      break;
    }

    case 'B5_sunlit_sculpture': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      ctx.save();
      ctx.fillStyle = '#0c3b66';
      ctx.font = `400 ${Math.round(215 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 196 * unit, 8 * unit);
      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(16 * unit)}px Didot, serif`;
      ctx.fillText(issueTag.toUpperCase(), W - 44 * unit, 232 * unit);
      ctx.shadowColor = 'rgba(255,255,255,0.7)';
      ctx.shadowBlur = 14 * unit;
      ctx.font = `700 ${Math.round(70 * unit)}px "Avenir Next Condensed", Impact, sans-serif`;
      drawTrackedText(ctx, headline.toUpperCase(), W / 2, H - 128 * unit, 4 * unit);
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.fillStyle = '#ffffff';
      ctx.font = `500 ${Math.round(22 * unit)}px "Helvetica Neue", sans-serif`;
      drawTrackedText(ctx, subline, W / 2, H - 72 * unit, 2 * unit);
      ctx.restore();
      break;
    }

    // ==================== GENRE C ====================
    case 'C1_focus_eye_strip': {
      // B&W full base
      ctx.save();
      ctx.filter = 'grayscale(100%) contrast(1.18) brightness(0.92)';
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      ctx.restore();
      // Full-color eye window
      const wx = W * 0.1;
      const wy = H * 0.3;
      const ww = W * 0.8;
      const wh = H * 0.22;
      ctx.save();
      ctx.beginPath();
      ctx.rect(wx, wy, ww, wh);
      ctx.clip();
      ctx.filter = 'saturate(1.2) contrast(1.06)';
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.94)';
      ctx.lineWidth = 3 * unit;
      ctx.strokeRect(wx, wy, ww, wh);
      // Outlined FOCUS header
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2.8 * unit;
      ctx.font = `800 ${Math.round(145 * unit)}px "Helvetica Neue", Arial, sans-serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 165 * unit, 14 * unit, true);
      // Footer & barcode
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.textAlign = 'left';
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 10 * unit;
      ctx.font = `400 ${Math.round(26 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(subline, 42 * unit, H - 44 * unit);
      ctx.shadowBlur = 0;
      drawBarcode(ctx, W - 140 * unit, H - 78 * unit, 96 * unit, 44 * unit, '#ffffff');
      ctx.restore();
      break;
    }

    case 'C2_sharp_slice_blur': {
      ctx.save();
      ctx.filter = 'grayscale(100%) blur(11px) brightness(0.68) contrast(1.1)';
      drawCoverFit(ctx, img, -W * 0.03, -H * 0.03, W * 1.06, H * 1.06, 0.5, 0.2);
      ctx.restore();
      const sx = W * 0.45;
      const sy = H * 0.08;
      const sw = W * 0.35;
      const sh = H * 0.82;
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, sw, sh);
      ctx.clip();
      ctx.filter = 'saturate(1.18) contrast(1.08)';
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.2);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 2.5 * unit;
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.font = `800 ${Math.round(52 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(headline.toUpperCase(), sx - 36 * unit, H * 0.42);
      ctx.fillStyle = 'rgba(255,255,255,0.84)';
      ctx.font = `400 ${Math.round(20 * unit)}px "PingFang SC", "Helvetica Neue", sans-serif`;
      ctx.fillText(subline.slice(0, 26), sx - 36 * unit, H * 0.42 + 42 * unit);
      ctx.font = `600 ${Math.round(16 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(masthead.toUpperCase(), W - 42 * unit, 54 * unit);
      ctx.restore();
      break;
    }

    case 'C3_torn_paper_eye_reveal': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.45);
      const topY = H * 0.25;
      const botY = H * 0.6;
      // Top white torn rim + dark matte layer
      drawTornEdgePolygon(ctx, W, topY + 22 * unit, true, H, 14 * unit, '#f2f2f2', true);
      drawTornEdgePolygon(ctx, W, topY, true, H, 13 * unit, '#525558', false);
      // Bottom white torn rim + dark matte layer
      drawTornEdgePolygon(ctx, W, botY - 22 * unit, false, H, 14 * unit, '#f2f2f2', true);
      drawTornEdgePolygon(ctx, W, botY, false, H, 13 * unit, '#56595d', false);
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.font = `400 ${Math.round(168 * unit)}px Didot, "Bodoni 72", Georgia, serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, topY - 46 * unit, 6 * unit);
      ctx.font = `italic 400 ${Math.round(24 * unit)}px Georgia, serif`;
      drawTrackedText(ctx, subline, W / 2, topY - 12 * unit, 1 * unit);
      ctx.textAlign = 'left';
      ctx.font = `italic 400 ${Math.round(38 * unit)}px Georgia, serif`;
      ctx.fillText(headline, 58 * unit, H - 220 * unit);
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.font = `400 ${Math.round(18 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(issueTag, 58 * unit, H - 170 * unit);
      drawBarcode(ctx, W - 160 * unit, H - 180 * unit, 100 * unit, 46 * unit, '#ffffff');
      ctx.restore();
      break;
    }

    case 'C4_split_outline_type': {
      drawCoverFit(ctx, img, 0, 0, W, H, 0.62, 0.15);
      const splitX = W * 0.47;
      ctx.save();
      const pGrad = ctx.createLinearGradient(0, 0, splitX, H);
      pGrad.addColorStop(0, '#f1e6da');
      pGrad.addColorStop(1, '#d9c5b2');
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 30 * unit;
      ctx.fillStyle = pGrad;
      ctx.fillRect(0, 0, splitX, H);
      ctx.restore();

      // Header on paper
      ctx.save();
      ctx.fillStyle = '#1a1715';
      ctx.textAlign = 'left';
      ctx.font = `italic 400 ${Math.round(62 * unit)}px Georgia, "Snell Roundhand", serif`;
      ctx.fillText(headline, 40 * unit, 168 * unit);
      ctx.font = `400 ${Math.round(21 * unit)}px Georgia, "PingFang SC", serif`;
      ctx.fillStyle = '#2a2420';
      ctx.fillText(subline.slice(0, 28), 42 * unit, 260 * unit);
      ctx.restore();

      // 3 tilted polaroid insets at lower-left
      const polaroids = [
        { x: splitX * 0.44, y: H - 420 * unit, size: 195 * unit, rot: 0.32 },
        { x: 26 * unit, y: H - 300 * unit, size: 155 * unit, rot: -0.22 },
        { x: splitX * 0.48, y: H - 200 * unit, size: 165 * unit, rot: -0.3 }
      ];
      for (const pol of polaroids) {
        ctx.save();
        ctx.translate(pol.x + pol.size / 2, pol.y + pol.size / 2);
        ctx.rotate(pol.rot);
        ctx.shadowColor = 'rgba(0,0,0,0.24)';
        ctx.shadowBlur = 20 * unit;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-pol.size / 2, -pol.size / 2, pol.size, pol.size + 18 * unit);
        ctx.shadowBlur = 0;
        const pad = 9 * unit;
        drawCoverFit(ctx, img, -pol.size / 2 + pad, -pol.size / 2 + pad, pol.size - pad * 2, pol.size - pad * 2, 0.5, 0.2);
        ctx.restore();
      }

      // Giant hollow white-outlined vertical letters along the seam
      const letters = Array.from(masthead.toUpperCase()).slice(0, 4);
      const stepY = (H - 80 * unit) / Math.max(1, letters.length);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(Math.min(300 * unit, stepY * 0.92))}px "Helvetica Neue", Arial, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4 * unit;
      letters.forEach((ch, idx) => {
        const cy = 40 * unit + stepY * (idx + 0.5);
        ctx.fillText(ch, splitX, cy);
        ctx.strokeText(ch, splitX, cy);
      });
      ctx.restore();
      break;
    }

    // ==================== GENRE D ====================
    case 'D1_pop_halftone': {
      ctx.fillStyle = '#ece8e0';
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.fillStyle = '#df8207';
      ctx.font = `900 ${Math.round(190 * unit)}px Impact, "Avenir Next Condensed", sans-serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, 185 * unit, 6 * unit);
      ctx.beginPath();
      ctx.roundRect(68 * unit, 240 * unit, W - 136 * unit, 380 * unit, 60 * unit);
      ctx.fill();
      ctx.restore();

      // Framed main portrait
      const mx = 46 * unit;
      const my = 56 * unit;
      const mw = W - 92 * unit;
      const mh = H - 102 * unit;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(mx, my, mw, mh, 34 * unit);
      ctx.clip();
      drawCoverFit(ctx, img, mx, my, mw, mh, 0.5, 0.15);
      ctx.restore();
      drawHalftonePattern(ctx, W, H, 10 * unit, 1.5 * unit, 'rgba(20,16,12,0.14)');

      // Mini burst inset
      ctx.save();
      ctx.translate(180 * unit, H - 360 * unit);
      ctx.rotate(-0.1);
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 24 * unit;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-130 * unit, -130 * unit, 260 * unit, 260 * unit);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#1f1b16';
      ctx.lineWidth = 3 * unit;
      ctx.setLineDash([7 * unit, 5 * unit]);
      ctx.strokeRect(-130 * unit, -130 * unit, 260 * unit, 260 * unit);
      drawCoverFit(ctx, img, -118 * unit, -118 * unit, 236 * unit, 236 * unit, 0.5, 0.18);
      ctx.restore();

      // Frosted bottom pill
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 2 * unit;
      ctx.beginPath();
      ctx.roundRect(84 * unit, H - 186 * unit, W - 168 * unit, 92 * unit, 46 * unit);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 12 * unit;
      ctx.font = `900 ${Math.round(34 * unit)}px "Helvetica Neue", "PingFang SC", sans-serif`;
      drawTrackedText(ctx, headline.toUpperCase(), W / 2, H - 130 * unit, 2 * unit);
      ctx.restore();
      break;
    }

    case 'D2_grunge_torn_red': {
      ctx.fillStyle = '#141414';
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.filter = 'grayscale(100%) contrast(1.26) brightness(0.84)';
      drawCoverFit(ctx, img, 0, 0, W, H, 0.5, 0.15);
      ctx.restore();

      // Giant crimson condensed text across mid-body (below face!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighten';
      ctx.fillStyle = 'rgba(235, 28, 36, 0.9)';
      ctx.font = `900 ${Math.round(310 * unit)}px Impact, "Avenir Next Condensed", sans-serif`;
      drawTrackedText(ctx, masthead.toUpperCase(), W / 2, H * 0.58, -6 * unit);
      ctx.restore();

      // Rotated masking tape badge top-left
      ctx.save();
      ctx.translate(195 * unit, 118 * unit);
      ctx.rotate(-0.06);
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 18 * unit;
      ctx.fillStyle = 'rgba(225,222,214,0.9)';
      ctx.fillRect(-145 * unit, -40 * unit, 290 * unit, 76 * unit);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(44 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(headline.toUpperCase(), 0, 14 * unit);
      ctx.restore();

      // Inset B&W card lower-left
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 32 * unit;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 3 * unit;
      ctx.filter = 'grayscale(100%) contrast(1.32)';
      drawCoverFit(ctx, img, 34 * unit, H - 460 * unit, 290 * unit, 370 * unit, 0.5, 0.15);
      ctx.filter = 'none';
      ctx.strokeRect(34 * unit, H - 460 * unit, 290 * unit, 370 * unit);
      ctx.restore();

      // Subtitle
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.shadowColor = '#000000';
      ctx.shadowBlur = 10 * unit;
      ctx.font = `700 ${Math.round(19 * unit)}px "Helvetica Neue", sans-serif`;
      ctx.fillText(subline.slice(0, 38), W - 44 * unit, H * 0.65);
      ctx.restore();
      break;
    }

    case 'D3_y2k_silver_zine': {
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#d7dee5');
      bg.addColorStop(1, '#c1ccd7');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      drawHalftonePattern(ctx, W, H, 9 * unit, 1.3 * unit, 'rgba(15,23,42,0.12)');

      // Left vertical black bar
      ctx.fillStyle = '#111317';
      ctx.fillRect(0, 0, 118 * unit, H * 0.38);
      ctx.save();
      ctx.translate(64 * unit, H * 0.19);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(58 * unit)}px Impact, "Avenir Next Condensed", sans-serif`;
      ctx.fillText(`(${issueTag})`, 0, 18 * unit);
      ctx.restore();

      // Main hero photo
      const hx = 68 * unit;
      const hy = 72 * unit;
      const hw = W * 0.64;
      const hh = H - 144 * unit;
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,0.28)';
      ctx.shadowBlur = 40 * unit;
      drawCoverFit(ctx, img, hx, hy, hw, hh, 0.5, 0.12);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#111317';
      ctx.lineWidth = 3 * unit;
      ctx.strokeRect(hx, hy, hw, hh);
      ctx.restore();

      // Top-right script + condensed display
      ctx.save();
      ctx.fillStyle = '#111317';
      ctx.textAlign = 'right';
      ctx.font = `italic 400 ${Math.round(78 * unit)}px "Snell Roundhand", Georgia, serif`;
      ctx.fillText(masthead, W - 34 * unit, 175 * unit);
      ctx.font = `900 ${Math.round(38 * unit)}px Impact, "Avenir Next Condensed", sans-serif`;
      ctx.fillText(headline.toUpperCase(), W - 34 * unit, 226 * unit);
      ctx.restore();

      // Right B&W inset card 1
      const c1x = W - 336 * unit;
      const c1y = H * 0.27;
      const c1w = 300 * unit;
      const c1h = 310 * unit;
      ctx.save();
      ctx.fillStyle = '#111317';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 28 * unit;
      ctx.fillRect(c1x, c1y, c1w, c1h);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(32 * unit)}px Menlo, monospace`;
      ctx.fillText(masthead.toUpperCase().slice(0, 8), c1x + c1w / 2, c1y + 42 * unit);
      ctx.filter = 'grayscale(100%) contrast(1.25)';
      drawCoverFit(ctx, img, c1x + 12 * unit, c1y + 56 * unit, c1w - 24 * unit, c1h - 68 * unit, 0.5, 0.15);
      ctx.restore();

      // Ice-blue sticker tag
      ctx.save();
      ctx.fillStyle = '#111317';
      ctx.fillRect(W - 306 * unit, H * 0.53 + 6 * unit, 260 * unit, 68 * unit);
      ctx.fillStyle = '#bfe3f7';
      ctx.strokeStyle = '#111317';
      ctx.lineWidth = 2.5 * unit;
      ctx.fillRect(W - 312 * unit, H * 0.53, 260 * unit, 68 * unit);
      ctx.strokeRect(W - 312 * unit, H * 0.53, 260 * unit, 68 * unit);
      ctx.fillStyle = '#111317';
      ctx.textAlign = 'center';
      ctx.font = `700 ${Math.round(34 * unit)}px Georgia, "PingFang SC", serif`;
      ctx.fillText(subline, W - 182 * unit, H * 0.53 + 46 * unit);
      ctx.restore();

      // Tilted B&W inset card 2
      ctx.save();
      ctx.translate(W - 190 * unit, H - 250 * unit);
      ctx.rotate(-0.07);
      ctx.fillStyle = '#111317';
      ctx.fillRect(-140 * unit, -155 * unit, 280 * unit, 310 * unit);
      ctx.filter = 'grayscale(100%) contrast(1.3)';
      drawCoverFit(ctx, img, -128 * unit, -143 * unit, 256 * unit, 286 * unit, 0.5, 0.2);
      ctx.restore();

      // Footer
      ctx.save();
      ctx.fillStyle = '#111317';
      ctx.font = `700 ${Math.round(16 * unit)}px Menlo, monospace`;
      ctx.textAlign = 'left';
      ctx.fillText(`EDITION ${issueTag}`, 32 * unit, H - 24 * unit);
      ctx.textAlign = 'right';
      ctx.fillText('MAXSOCIAL ZINE ARCHIVE', W - 32 * unit, H - 24 * unit);
      ctx.restore();
      break;
    }
  }

  return new Promise<Blob>((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? baseBlob), 'image/png', 0.96);
  });
}
