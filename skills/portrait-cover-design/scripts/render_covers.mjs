#!/usr/bin/env node
/**
 * Editorial Portrait Cover Compositor (4 Genres x 16 Recipes)
 * Renders 1080x1440 (3:4) magazine & zine covers using headless Google Chrome (zero npm deps).
 *
 * Usage:
 *   node render_covers.mjs <baseDir> <outDir> [refImagePath]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CHROME_BIN =
  process.env.CHROME_BIN ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const baseDir = resolve(process.argv[2] || './base');
const outDir = resolve(process.argv[3] || './final');
const refPath = process.argv[4] ? resolve(process.argv[4]) : null;

mkdirSync(outDir, { recursive: true });
const htmlDir = join(outDir, '_html');
mkdirSync(htmlDir, { recursive: true });

function toDataUri(filePath) {
  const buf = readFileSync(filePath);
  const ext = filePath.toLowerCase().endsWith('.jpg') || filePath.toLowerCase().endsWith('.jpeg') ? 'jpeg' : 'png';
  return `data:image/${ext};base64,${buf.toString('base64')}`;
}

const barcodeSvg = (color = '#ffffff') => `
<svg width="96" height="44" viewBox="0 0 96 44" xmlns="http://www.w3.org/2000/svg">
  <g fill="${color}">
    <rect x="0" y="0" width="3" height="34"/><rect x="5" y="0" width="1.5" height="34"/>
    <rect x="9" y="0" width="4" height="34"/><rect x="16" y="0" width="2" height="34"/>
    <rect x="20" y="0" width="1.5" height="34"/><rect x="24" y="0" width="5" height="34"/>
    <rect x="31" y="0" width="2" height="34"/><rect x="35" y="0" width="3.5" height="34"/>
    <rect x="41" y="0" width="1.5" height="34"/><rect x="45" y="0" width="3" height="34"/>
    <rect x="50" y="0" width="4.5" height="34"/><rect x="57" y="0" width="2" height="34"/>
    <rect x="62" y="0" width="1.5" height="34"/><rect x="66" y="0" width="4" height="34"/>
    <rect x="73" y="0" width="2" height="34"/><rect x="78" y="0" width="3" height="34"/>
    <rect x="83" y="0" width="1.5" height="34"/><rect x="87" y="0" width="4" height="34"/>
    <rect x="93" y="0" width="3" height="34"/>
  </g>
  <text x="48" y="43" text-anchor="middle" fill="${color}" font-family="Menlo, monospace" font-size="8.5" letter-spacing="2">990123456789</text>
</svg>`;

const baseCss = `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1080px; height: 1440px; overflow: hidden; background: #111; }
.canvas { position: relative; width: 1080px; height: 1440px; overflow: hidden; }
.bg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center top; }
`;

function wrapHtml(styles, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}\n${styles}</style></head><body><div class="canvas">${body}</div></body></html>`;
}

export const RECIPES = [
  // ==================== GENRE A: Pure Photography & Optical Hooks ====================
  {
    id: 'A1_wind_blown_minimal',
    genre: 'A · 极简纯摄影',
    title: 'A1 鼓风机飞发极简',
    render: (img) => wrapHtml(`
      .sig { position: absolute; right: 44px; bottom: 38px; text-align: right; color: #161515; }
      .sig-en { font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 62px; font-weight: 400; letter-spacing: -1px; line-height: 0.92; }
      .sig-cn { font-family: "Songti SC", "STSong", serif; font-size: 40px; font-weight: 600; letter-spacing: 6px; margin-top: 2px; }
      .sig-sub { font-family: "Helvetica Neue", sans-serif; font-size: 11px; letter-spacing: 3px; opacity: 0.6; margin-bottom: 4px; text-transform: uppercase; }
    `, `
      <img class="bg-img" src="${img}" style="object-position: center 15%;" />
      <div class="sig">
        <div class="sig-sub">NO.99 SPECIAL</div>
        <div class="sig-en">ATELIER</div>
        <div class="sig-cn">时尚画报</div>
      </div>
    `)
  },
  {
    id: 'A2_snoot_spotlight',
    genre: 'A · 极简纯摄影',
    title: 'A2 聚光灯半脸暗调',
    render: (img) => wrapHtml(`
      .vignette { position: absolute; inset: 0; background: linear-gradient(to top, rgba(8,7,6,0.72) 0%, transparent 26%); }
      .wordmark { position: absolute; left: 0; right: 0; bottom: 48px; text-align: center; color: #fff; font-family: "Avenir Next Condensed", Impact, "Helvetica Neue", sans-serif; font-size: 64px; font-weight: 800; letter-spacing: 8px; text-shadow: 0 4px 24px rgba(0,0,0,0.45); }
      .sub { position: absolute; left: 0; right: 0; bottom: 26px; text-align: center; color: rgba(255,255,255,0.68); font-family: "Helvetica Neue", sans-serif; font-size: 13px; letter-spacing: 5px; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="vignette"></div>
      <div class="wordmark">NOCTURNE</div>
      <div class="sub">JIUJIU · EDITION 99</div>
    `)
  },
  {
    id: 'A3_crowd_motion_blur',
    genre: 'A · 极简纯摄影',
    title: 'A3 慢门人群静止主角',
    render: (img) => wrapHtml(`
      .grad { position: absolute; inset: 0; background: linear-gradient(to top, rgba(0,0,0,0.55) 0%, transparent 22%); }
      .meta { position: absolute; left: 48px; bottom: 42px; color: rgba(255,255,255,0.92); font-family: "Helvetica Neue", sans-serif; }
      .meta-title { font-size: 22px; font-weight: 500; letter-spacing: 8px; }
      .meta-sub { font-size: 12px; letter-spacing: 4px; opacity: 0.72; margin-top: 8px; }
      .issue { position: absolute; right: 48px; bottom: 42px; color: rgba(255,255,255,0.75); font-family: Menlo, monospace; font-size: 13px; letter-spacing: 3px; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="grad"></div>
      <div class="meta">
        <div class="meta-title">STILL POINT</div>
        <div class="meta-sub">IN THE RUSH OF THE CITY</div>
      </div>
      <div class="issue">2026 / 99</div>
    `)
  },
  {
    id: 'A4_afterglow_light_trails',
    genre: 'A · 极简纯摄影',
    title: 'A4 横向光丝残影流光',
    render: (img) => wrapHtml(`
      .grad { position: absolute; inset: 0; background: linear-gradient(to top, rgba(22,26,32,0.75) 0%, rgba(22,26,32,0.12) 28%, transparent 45%); }
      .footer { position: absolute; left: 56px; right: 56px; bottom: 54px; text-align: center; color: #f6f8fb; }
      .headline { font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 86px; font-weight: 400; letter-spacing: 22px; padding-left: 22px; text-shadow: 0 2px 24px rgba(0,0,0,0.35); }
      .row { display: flex; align-items: center; justify-content: space-between; margin-top: 18px; font-family: "Helvetica Neue", sans-serif; font-size: 13px; letter-spacing: 5px; opacity: 0.85; }
      .line { flex: 1; height: 1px; background: rgba(255,255,255,0.35); margin: 0 24px; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="grad"></div>
      <div class="footer">
        <div class="headline">AFTERGLOW</div>
        <div class="row">
          <span>VOL. 01</span>
          <span class="line"></span>
          <span>LIGHT &amp; SHADOW NARRATION</span>
          <span class="line"></span>
          <span>ISSUE 99</span>
        </div>
      </div>
    `)
  },

  // ==================== GENRE B: High-Fashion Magazine Masthead ====================
  {
    id: 'B1_vogue_duo_contrast',
    genre: 'B · 高定杂志刊头',
    title: 'B1 暖灰撞柠檬黄刊头',
    render: (img) => wrapHtml(`
      .masthead { position: absolute; top: 8px; left: 0; right: 0; text-align: center; font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 235px; font-weight: 400; color: #ece538; letter-spacing: 6px; line-height: 0.92; text-shadow: 0 2px 18px rgba(0,0,0,0.14); }
      .edition { position: absolute; top: 208px; right: 42px; font-family: Didot, serif; font-size: 16px; letter-spacing: 5px; color: #ece538; }
      .date { position: absolute; top: 206px; left: 38px; font-family: "Helvetica Neue", sans-serif; font-size: 13px; color: #ece538; line-height: 1.4; letter-spacing: 1px; }
      .bottom-grad { position: absolute; inset: 0; background: linear-gradient(to top, rgba(0,0,0,0.45) 0%, transparent 32%); }
      .cover-line { position: absolute; left: 0; right: 0; bottom: 260px; text-align: center; }
      .cover-main { font-family: "Avenir Next Condensed", "Helvetica Neue", sans-serif; font-size: 86px; font-weight: 700; color: #ece538; letter-spacing: 2px; text-shadow: 0 3px 16px rgba(0,0,0,0.45); }
      .cover-sub { font-family: "PingFang SC", "Helvetica Neue", sans-serif; font-size: 24px; color: #ffffff; letter-spacing: 4px; margin-top: 4px; text-shadow: 0 2px 10px rgba(0,0,0,0.65); }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="bottom-grad"></div>
      <div class="masthead">AURA</div>
      <div class="edition">SHANGHAI</div>
      <div class="date">DEC<br/>2026<br/>NO.99</div>
      <div class="cover-line">
        <div class="cover-main">ART AND STYLE</div>
        <div class="cover-sub">九九 · 重新定义极简摩登美学</div>
      </div>
    `)
  },
  {
    id: 'B2_bw_neon_editorial',
    genre: 'B · 高定杂志刊头',
    title: 'B2 黑白街拍撞荧光黄',
    render: (img) => wrapHtml(`
      .bg-img { filter: grayscale(100%) contrast(1.12); }
      .masthead { position: absolute; top: 14px; left: 0; right: 0; text-align: center; font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 230px; color: #e2e812; letter-spacing: 8px; line-height: 0.9; opacity: 0.94; }
      .mid { position: absolute; left: 48px; right: 48px; top: 53%; text-align: center; }
      .mid-main { font-family: "Avenir Next Condensed", Impact, sans-serif; font-size: 62px; font-weight: 700; color: #e2e812; letter-spacing: 28px; padding-left: 28px; text-shadow: 0 3px 18px rgba(0,0,0,0.65); }
      .mid-sub { font-family: "Helvetica Neue", sans-serif; font-size: 22px; color: #ffffff; letter-spacing: 12px; padding-left: 12px; margin-top: 12px; text-shadow: 0 2px 12px rgba(0,0,0,0.8); }
      .foot-l { position: absolute; left: 38px; bottom: 28px; font-family: "Helvetica Neue", sans-serif; font-size: 22px; letter-spacing: 10px; color: #fff; }
      .foot-r { position: absolute; right: 38px; bottom: 28px; font-family: "Helvetica Neue", sans-serif; font-size: 22px; letter-spacing: 10px; color: #fff; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="masthead">PULSE</div>
      <div class="mid">
        <div class="mid-main">LET'S WORK</div>
        <div class="mid-sub">THE COMING BACK ISSUE</div>
      </div>
      <div class="foot-l">JIUJIU</div>
      <div class="foot-r">NO.99</div>
    `)
  },
  {
    id: 'B3_frame_in_frame_paper',
    genre: 'B · 高定杂志刊头',
    title: 'B3 曲面灰纸画中画',
    render: (img) => wrapHtml(`
      .masthead { position: absolute; top: 10px; left: 0; right: 0; text-align: center; font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 230px; color: #ffffff; letter-spacing: 6px; line-height: 0.9; text-shadow: 0 2px 14px rgba(0,0,0,0.18); }
      .sub-ed { position: absolute; top: 210px; right: 44px; font-family: Didot, serif; font-size: 18px; color: #fff; letter-spacing: 5px; opacity: 0.9; }
      .corner { position: absolute; right: 44px; bottom: 48px; text-align: right; color: #ffffff; text-shadow: 0 2px 16px rgba(0,0,0,0.35); }
      .c-sm { font-family: Georgia, serif; font-style: italic; font-size: 32px; line-height: 1.15; }
      .c-mid { font-family: Didot, serif; font-size: 40px; letter-spacing: 2px; line-height: 1.05; }
      .c-big { font-family: Didot, "Bodoni 72", serif; font-size: 112px; font-weight: 700; line-height: 0.88; letter-spacing: -2px; margin-top: 8px; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="masthead">MUSE</div>
      <div class="sub-ed">KOREA</div>
      <div class="corner">
        <div class="c-sm">The NEW</div>
        <div class="c-mid">HEADLINERS</div>
        <div class="c-sm">starring</div>
        <div class="c-big">JIU<br/>JIU</div>
      </div>
    `)
  },
  {
    id: 'B4_crimson_studio_glam',
    genre: 'B · 高定杂志刊头',
    title: 'B4 高饱和酒红影棚大片',
    render: (img) => wrapHtml(`
      .masthead { position: absolute; top: 14px; left: 0; right: 0; text-align: center; font-family: Didot, "Bodoni 72", serif; font-size: 215px; color: #f6b9cc; letter-spacing: 14px; line-height: 0.9; text-shadow: 0 4px 20px rgba(80,0,15,0.35); }
      .issue-r { position: absolute; top: 32px; right: 32px; text-align: right; color: #ffe4ec; font-family: "Helvetica Neue", sans-serif; font-size: 13px; line-height: 1.45; }
      .trends { position: absolute; left: 44px; bottom: 130px; color: #fff; text-shadow: 0 4px 22px rgba(0,0,0,0.45); }
      .t1 { font-family: "Avenir Next Condensed", sans-serif; font-size: 74px; font-weight: 700; color: #f6b9cc; letter-spacing: 10px; line-height: 0.92; }
      .t2 { font-family: "Avenir Next Condensed", Impact, sans-serif; font-size: 126px; font-weight: 800; color: #fff; letter-spacing: 4px; line-height: 0.88; }
      .t3 { font-family: "Avenir Next Condensed", sans-serif; font-size: 112px; font-weight: 700; color: #f6b9cc; letter-spacing: 18px; line-height: 0.92; }
      .t4 { font-family: "Helvetica Neue", sans-serif; font-size: 18px; font-weight: 700; letter-spacing: 2px; margin-top: 12px; line-height: 1.35; }
      .side-r { position: absolute; right: 44px; bottom: 320px; text-align: right; color: #fff; font-family: "Helvetica Neue", sans-serif; font-size: 20px; font-weight: 600; line-height: 1.35; text-shadow: 0 2px 12px rgba(0,0,0,0.6); }
      .bar { position: absolute; left: 0; right: 0; bottom: 0; background: rgba(12,12,12,0.88); color: #fff; text-align: center; padding: 14px 24px; font-family: "Helvetica Neue", sans-serif; font-size: 16px; letter-spacing: 4px; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="masthead">VELVET</div>
      <div class="issue-r">NO. 99 | DEC 2026<br/>SPECIAL EDITION</div>
      <div class="trends">
        <div class="t1">THE</div>
        <div class="t2">TRENDS</div>
        <div class="t3">2026</div>
        <div class="t4">CRIMSON LEATHER,<br/>SILK &amp; MODERN GLAM</div>
      </div>
      <div class="side-r">JIUJIU<br/><span style="font-weight:400;font-size:15px;">The New Icon of<br/>Winter Editorial</span></div>
      <div class="bar">WINTER COUTURE · BOLD MONOCHROME · EDITION 99</div>
    `)
  },
  {
    id: 'B5_sunlit_sculpture',
    genre: 'B · 高定杂志刊头',
    title: 'B5 自然光折扇建筑光影',
    render: (img) => wrapHtml(`
      .masthead { position: absolute; top: 10px; left: 0; right: 0; text-align: center; font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 235px; color: #0c3b66; letter-spacing: 8px; line-height: 0.9; }
      .ed { position: absolute; top: 214px; right: 44px; font-family: Didot, serif; font-size: 17px; color: #0c3b66; letter-spacing: 5px; }
      .note { position: absolute; top: 375px; left: 48px; width: 200px; text-align: center; font-family: Georgia, serif; font-size: 18px; line-height: 1.4; color: #0c3b66; }
      .title { position: absolute; left: 0; right: 0; bottom: 130px; text-align: center; font-family: "Avenir Next Condensed", Impact, sans-serif; font-size: 74px; font-weight: 700; color: #0c3b66; line-height: 0.94; letter-spacing: 3px; text-shadow: 0 2px 14px rgba(255,255,255,0.65); }
      .brand { position: absolute; right: 44px; bottom: 38px; text-align: right; color: #ffffff; text-shadow: 0 2px 12px rgba(0,0,0,0.5); }
      .brand-sm { font-family: "Helvetica Neue", sans-serif; font-size: 11px; letter-spacing: 4px; }
      .brand-lg { font-family: Futura, "Helvetica Neue", sans-serif; font-size: 46px; font-weight: 500; letter-spacing: 2px; line-height: 1; }
    `, `
      <img class="bg-img" src="${img}" />
      <div class="masthead">SOLAR</div>
      <div class="ed">COAST</div>
      <div class="note">Sculptural light and ocean breeze in golden hour harmony.</div>
      <div class="title">CRISTA<br/>DA ONDA</div>
      <div class="brand"><div class="brand-sm">IN ASSOCIATION WITH</div><div class="brand-lg">ATELIER 99</div></div>
    `)
  },

  // ==================== GENRE C: Visual Slice & 3D Typography ====================
  {
    id: 'C1_focus_eye_strip',
    genre: 'C · 视觉切片与立体字',
    title: 'C1 黑白底 + 眼部全彩框',
    render: (img) => wrapHtml(`
      .bw { filter: grayscale(100%) contrast(1.18) brightness(0.92); }
      .color-window { position: absolute; inset: 0; clip-path: inset(30% 10% 48% 10%); filter: saturate(1.18) contrast(1.06); }
      .window-frame { position: absolute; top: 30%; left: 10%; width: 80%; height: 22%; border: 2.5px solid rgba(255,255,255,0.92); box-shadow: 0 8px 32px rgba(0,0,0,0.35); pointer-events: none; }
      .outline-title { position: absolute; top: 52px; left: 0; right: 0; text-align: center; font-family: "Helvetica Neue", Arial, sans-serif; font-size: 152px; font-weight: 800; letter-spacing: 14px; color: transparent; -webkit-text-stroke: 2.5px rgba(255,255,255,0.82); }
      .vert-copy { position: absolute; left: 42px; top: 31%; writing-mode: vertical-rl; transform: rotate(180deg); font-family: "Helvetica Neue", sans-serif; font-size: 22px; font-weight: 400; color: rgba(255,255,255,0.92); line-height: 1.45; letter-spacing: 2px; text-shadow: 0 2px 10px rgba(0,0,0,0.6); }
      .foot { position: absolute; left: 42px; bottom: 42px; font-family: "Helvetica Neue", sans-serif; font-size: 28px; color: rgba(255,255,255,0.9); letter-spacing: 1px; text-shadow: 0 2px 10px rgba(0,0,0,0.7); }
      .bc { position: absolute; right: 42px; bottom: 32px; }
    `, `
      <img class="bg-img bw" src="${img}" />
      <img class="bg-img color-window" src="${img}" />
      <div class="window-frame"></div>
      <div class="outline-title">FOCUS</div>
      <div class="vert-copy">it's in the eyes.<br/>always in the eyes</div>
      <div class="foot">Pretty eyes. Pretty heart. Pretty soul.</div>
      <div class="bc">${barcodeSvg('#ffffff')}</div>
    `)
  },
  {
    id: 'C2_sharp_slice_blur',
    genre: 'C · 视觉切片与立体字',
    title: 'C2 模糊黑白 + 竖条全彩切',
    render: (img) => wrapHtml(`
      .bg-blur { filter: grayscale(100%) blur(10px) brightness(0.68) contrast(1.1); transform: scale(1.06); }
      .sharp-slice { position: absolute; inset: 0; clip-path: inset(8% 20% 10% 45%); filter: saturate(1.18) contrast(1.08); }
      .slice-border { position: absolute; top: 8%; left: 45%; width: 35%; height: 82%; border: 2px solid rgba(255,255,255,0.9); box-shadow: 0 18px 50px rgba(0,0,0,0.55); }
      .credit { position: absolute; top: 38px; right: 42px; text-align: right; font-family: "Helvetica Neue", sans-serif; color: rgba(255,255,255,0.78); font-size: 13px; letter-spacing: 3px; }
      .bio { position: absolute; left: 48px; top: 36%; width: 390px; color: #fff; text-align: right; }
      .bio-name { font-family: "Helvetica Neue", sans-serif; font-size: 56px; font-weight: 800; letter-spacing: 3px; line-height: 1; }
      .bio-text { font-family: "Helvetica Neue", sans-serif; font-size: 20px; line-height: 1.5; color: rgba(255,255,255,0.85); margin-top: 18px; }
      .hi { color: #f6e05e; font-weight: 600; }
    `, `
      <img class="bg-img bg-blur" src="${img}" />
      <img class="bg-img sharp-slice" src="${img}" />
      <div class="slice-border"></div>
      <div class="credit">CREATED BY<br/><strong style="font-size:18px;color:#fff;">STUDIO 99</strong></div>
      <div class="bio">
        <div class="bio-name">JIUJIU 99</div>
        <div class="bio-text">
          A rising <span class="hi">alt-editorial</span> muse blending moody silhouettes with sharp crimson energy — crafting visuals that feel like a <span class="hi">dream</span> you don't want to wake from.
        </div>
      </div>
    `)
  },
  {
    id: 'C3_torn_paper_eye_reveal',
    genre: 'C · 视觉切片与立体字',
    title: 'C3 磨砂撕纸露眼大片',
    render: (img) => wrapHtml(`
      .bg-img { object-position: center 45%; }
      .torn-svg { position: absolute; inset: 0; width: 1080px; height: 1440px; }
      .top-meta { position: absolute; top: 44px; left: 54px; right: 54px; display: flex; justify-content: space-between; font-family: Georgia, serif; font-size: 18px; color: rgba(255,255,255,0.82); letter-spacing: 2px; }
      .masthead { position: absolute; top: 104px; left: 0; right: 0; text-align: center; font-family: Didot, "Bodoni 72", Georgia, serif; font-size: 185px; color: #ffffff; letter-spacing: 6px; line-height: 0.9; }
      .sub-strip { position: absolute; top: 288px; left: 0; right: 0; text-align: center; font-family: Georgia, serif; font-style: italic; font-size: 28px; color: #ffffff; text-shadow: 0 2px 10px rgba(0,0,0,0.45); }
      .lower-left { position: absolute; left: 58px; bottom: 130px; width: 480px; color: #f4f4f4; }
      .ll-head { font-family: Georgia, serif; font-style: italic; font-size: 40px; line-height: 1.25; }
      .ll-body { font-family: "Helvetica Neue", sans-serif; font-size: 18px; line-height: 1.55; opacity: 0.78; margin-top: 22px; }
      .ll-url { font-family: "Helvetica Neue", sans-serif; font-size: 18px; letter-spacing: 1px; margin-top: 44px; opacity: 0.85; }
      .lower-right { position: absolute; right: 64px; bottom: 140px; text-align: center; color: #fff; }
      .lr-date { font-family: Georgia, serif; font-size: 18px; margin-bottom: 10px; opacity: 0.85; }
    `, `
      <img class="bg-img" src="${img}" />
      <svg class="torn-svg" viewBox="0 0 1080 1440" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <filter id="paperShadow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000" flood-opacity="0.45"/>
          </filter>
          <linearGradient id="matteTop" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#5d6063"/><stop offset="100%" stop-color="#484b4e"/>
          </linearGradient>
          <linearGradient id="matteBot" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#4c4f52"/><stop offset="100%" stop-color="#696d71"/>
          </linearGradient>
        </defs>
        <!-- Top torn paper -->
        <path d="M0,0 L1080,0 L1080,360 L1020,342 L955,368 L890,344 L820,372 L745,350 L680,376 L610,348 L535,366 L465,342 L390,370 L315,346 L245,374 L170,348 L95,372 L35,352 L0,366 Z" fill="#f2f2f2" filter="url(#paperShadow)"/>
        <path d="M0,0 L1080,0 L1080,334 L1025,318 L958,342 L892,320 L822,346 L748,326 L682,350 L612,322 L538,340 L468,318 L392,344 L318,322 L248,348 L172,324 L98,346 L38,328 L0,340 Z" fill="url(#matteTop)"/>
        <!-- Bottom torn paper -->
        <path d="M0,1440 L1080,1440 L1080,865 L1015,842 L945,872 L875,840 L795,866 L720,838 L645,864 L565,834 L490,862 L410,832 L335,860 L255,830 L180,856 L105,828 L40,852 L0,836 Z" fill="#f2f2f2" filter="url(#paperShadow)"/>
        <path d="M0,1440 L1080,1440 L1080,892 L1018,870 L948,898 L878,868 L798,892 L722,866 L648,890 L568,862 L492,888 L412,860 L338,886 L258,858 L182,884 L108,856 L42,878 L0,864 Z" fill="url(#matteBot)"/>
      </svg>
      <div class="top-meta"><span>ATELIER NINETY-NINE</span><span>DEC / 2026</span></div>
      <div class="masthead">BEAUTY</div>
      <div class="sub-strip">Editorial Gaze &amp; Skin Craft · Issue 99</div>
      <div class="lower-left">
        <div class="ll-head">Minimalist Craft That<br/>Defines Modern Beauty</div>
        <div class="ll-body">A curated visual study of light, gaze, and editorial restraint. Clean skin, crisp catchlights, zero excess.</div>
        <div class="ll-url">maxsocial.studio / no.99</div>
      </div>
      <div class="lower-right">
        <div class="lr-date">December 2026</div>
        ${barcodeSvg('#ffffff')}
      </div>
    `)
  },
  {
    id: 'C4_split_outline_type',
    genre: 'C · 视觉切片与立体字',
    title: 'C4 左右分屏 + 中轴描边字',
    render: (img) => wrapHtml(`
      .paper-left { position: absolute; top: 0; left: 0; width: 47%; height: 100%; background: radial-gradient(circle at 20% 20%, #f1e6da 0%, #e4d4c3 55%, #d9c5b2 100%); box-shadow: 12px 0 36px rgba(0,0,0,0.18); }
      .left-head { position: absolute; top: 108px; left: 42px; color: #1a1715; }
      .lh-script { font-family: "Snell Roundhand", "Brush Script MT", cursive; font-size: 86px; line-height: 0.72; }
      .lh-serif { font-family: Didot, "Bodoni 72", serif; font-size: 62px; letter-spacing: 2px; line-height: 0.95; }
      .left-bio { position: absolute; top: 345px; left: 44px; width: 380px; font-family: Georgia, serif; font-size: 21px; line-height: 1.55; color: #2a2420; }
      .pol { position: absolute; background: #fff; padding: 10px 10px 26px 10px; box-shadow: 0 10px 28px rgba(0,0,0,0.22); }
      .pol img { width: 100%; height: 100%; object-fit: cover; object-position: center 20%; display: block; }
      .pol1 { left: 155px; bottom: 265px; width: 220px; height: 220px; transform: rotate(22deg); }
      .pol2 { left: 16px; bottom: 170px; width: 165px; height: 165px; transform: rotate(-14deg); }
      .pol3 { left: 190px; bottom: 56px; width: 175px; height: 175px; transform: rotate(-20deg); }
      .axis-letters { position: absolute; left: 47%; top: 24px; bottom: 24px; transform: translateX(-50%); display: flex; flex-direction: column; justify-content: space-between; align-items: center; pointer-events: none; }
      .axis-letters span { font-family: "Helvetica Neue", Arial, sans-serif; font-size: 325px; font-weight: 900; line-height: 0.84; color: rgba(255,255,255,0.14); -webkit-text-stroke: 4px #ffffff; text-shadow: 0 6px 24px rgba(0,0,0,0.22); }
      .right-tag { position: absolute; top: 54px; right: 32px; writing-mode: vertical-rl; transform: rotate(180deg); font-family: Didot, serif; font-size: 46px; font-weight: 700; color: #161412; letter-spacing: 2px; }
    `, `
      <img class="bg-img" src="${img}" style="object-position: 62% top;" />
      <div class="paper-left"></div>
      <div class="left-head">
        <div class="lh-script">Fashion</div>
        <div class="lh-serif">MODEL</div>
      </div>
      <div class="left-bio">
        <p>Introducing <strong>Jiujiu (99)</strong>, a rising muse in modern visual storytelling, known for her effortless presence both on and off camera.</p>
        <p style="margin-top:20px;">Blending sunlit natural warmth with crisp editorial minimalism, every frame feels quietly timeless.</p>
      </div>
      <div class="pol pol1"><img src="${img}" /></div>
      <div class="pol pol2"><img src="${img}" style="filter: contrast(1.08) sepia(0.12);" /></div>
      <div class="pol pol3"><img src="${img}" style="filter: brightness(0.95);" /></div>
      <div class="axis-letters"><span>M</span><span>U</span><span>S</span><span>E</span></div>
      <div class="right-tag">JIUJIU · 99</div>
    `)
  },

  // ==================== GENRE D: Trendy Zine & Idol Collage ====================
  {
    id: 'D1_pop_halftone',
    genre: 'D · 潮流 Zine 拼贴',
    title: 'D1 橙黄波普网点广角',
    render: (img) => wrapHtml(`
      .canvas { background: #ece8e0; }
      .orange-top { position: absolute; top: 28px; left: 36px; right: 36px; text-align: center; font-family: Impact, "Avenir Next Condensed", sans-serif; font-size: 210px; color: #df8207; letter-spacing: 8px; line-height: 0.88; }
      .orange-pill { position: absolute; top: 255px; left: 68px; right: 68px; height: 420px; border-radius: 68px; background: #df8207; }
      .photo-pop { position: absolute; inset: 48px 36px 0 36px; width: calc(100% - 72px); height: calc(100% - 48px); object-fit: cover; object-position: center top; border-radius: 42px 42px 0 0; mix-blend-mode: multiply; }
      .photo-main { position: absolute; inset: 56px 46px 46px 46px; width: calc(100% - 92px); height: calc(100% - 102px); object-fit: cover; object-position: center 15%; border-radius: 36px; box-shadow: 0 20px 50px rgba(0,0,0,0.22); }
      .halftone { position: absolute; inset: 0; background-image: radial-gradient(rgba(20,16,12,0.16) 1.5px, transparent 1.5px); background-size: 9px 9px; pointer-events: none; }
      .mini-burst { position: absolute; left: 54px; bottom: 255px; width: 285px; height: 285px; background: #fff; padding: 12px; border: 3px dashed #1f1b16; transform: rotate(-6deg); box-shadow: 0 14px 30px rgba(0,0,0,0.28); }
      .mini-burst img { width: 100%; height: 100%; object-fit: cover; object-position: center 18%; }
      .glass-pill { position: absolute; left: 90px; right: 90px; bottom: 118px; padding: 24px 36px; border-radius: 999px; background: rgba(255,255,255,0.28); backdrop-filter: blur(12px); border: 1.5px solid rgba(255,255,255,0.65); display: flex; align-items: center; justify-content: center; gap: 22px; color: #fff; text-shadow: 0 2px 12px rgba(0,0,0,0.45); }
      .gp-big { font-family: "Helvetica Neue", sans-serif; font-size: 52px; font-weight: 900; letter-spacing: -1px; }
      .gp-sm { font-family: "Helvetica Neue", sans-serif; font-size: 20px; font-weight: 700; letter-spacing: 3px; line-height: 1.2; }
      .side-l { position: absolute; left: 16px; top: 180px; writing-mode: vertical-rl; transform: rotate(180deg); font-family: Menlo, monospace; font-size: 16px; font-weight: 700; color: #df8207; letter-spacing: 4px; }
      .side-r { position: absolute; right: 16px; bottom: 180px; writing-mode: vertical-rl; font-family: Menlo, monospace; font-size: 16px; font-weight: 700; color: #df8207; letter-spacing: 4px; }
      .cursor { position: absolute; left: 58%; top: 53%; width: 46px; height: 46px; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.45)); }
    `, `
      <div class="orange-top">JIUJIU</div>
      <div class="orange-pill"></div>
      <img class="photo-main" src="${img}" />
      <div class="halftone"></div>
      <div class="mini-burst"><img src="${img}" /></div>
      <svg class="cursor" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path d="M4 2 L4 26 L11 20 L16 30 L20 28 L15 18 L24 18 Z" fill="#fff" stroke="#111" stroke-width="2.5"/></svg>
      <div class="glass-pill">
        <div class="gp-big">JIUJIU</div>
        <div class="gp-sm">COLOR OUTSIDE THE LINES<br/>N I N E T Y · N I N E</div>
      </div>
      <div class="side-l">JIUJIU 99 ■ FASHION ■ POP</div>
      <div class="side-r">@MAXSOCIAL · STUDIO 99</div>
    `)
  },
  {
    id: 'D2_grunge_torn_red',
    genre: 'D · 潮流 Zine 拼贴',
    title: 'D2 黑白撕纸 + 猩红大字',
    render: (img) => wrapHtml(`
      .canvas { background: #141414; }
      .bg-bw { filter: grayscale(100%) contrast(1.25) brightness(0.85); }
      .red-giant { position: absolute; top: 470px; left: -12px; right: -12px; text-align: center; font-family: Impact, "Avenir Next Condensed", sans-serif; font-size: 360px; font-weight: 900; color: #eb1c24; line-height: 0.85; letter-spacing: -10px; transform: scaleY(1.32); mix-blend-mode: lighten; opacity: 0.88; }
      .tape { position: absolute; top: 82px; left: 48px; padding: 12px 52px; background: rgba(225,222,214,0.88); color: #111; font-family: "Helvetica Neue", sans-serif; font-size: 48px; font-weight: 900; letter-spacing: 6px; transform: rotate(-3deg); box-shadow: 0 8px 22px rgba(0,0,0,0.45); }
      .top-note { position: absolute; top: 42px; left: 54px; font-family: "Helvetica Neue", sans-serif; font-size: 18px; font-weight: 700; color: #fff; letter-spacing: 3px; text-shadow: 0 2px 8px #000; }
      .quote { position: absolute; right: 56px; top: 53%; width: 420px; font-family: "Helvetica Neue", sans-serif; font-size: 20px; font-weight: 700; color: #fff; letter-spacing: 1px; line-height: 1.4; text-shadow: 0 2px 12px #000; }
      .inset { position: absolute; left: 34px; bottom: 86px; width: 320px; height: 420px; border: 3px solid rgba(255,255,255,0.22); overflow: hidden; box-shadow: 0 18px 40px rgba(0,0,0,0.75); }
      .inset img { width: 100%; height: 100%; object-fit: cover; object-position: center 15%; filter: grayscale(100%) contrast(1.35); }
      .tag-box { position: absolute; left: 120px; bottom: 48px; background: #fff; color: #111; padding: 8px 22px; font-family: Menlo, monospace; font-size: 17px; font-weight: 700; letter-spacing: 2px; }
      .flame { position: absolute; right: 24px; bottom: 10px; width: 220px; height: 340px; }
    `, `
      <img class="bg-img bg-bw" src="${img}" />
      <div class="red-giant">MUSE99</div>
      <div class="top-note">EDITED BY MAXSOCIAL.</div>
      <div class="tape">JIUJIU</div>
      <div class="quote">LET'S MEET AGAIN, IN CASE IT WASN'T ENOUGH FOR YOU...</div>
      <div class="inset"><img src="${img}" /></div>
      <div class="tag-box">SHE'D LIKE IT HERE.</div>
      <svg class="flame" viewBox="0 0 180 280" xmlns="http://www.w3.org/2000/svg">
        <path d="M90 270 C30 220 20 150 65 95 C55 135 80 150 95 110 C115 65 110 20 135 5 C145 75 170 115 155 185 C145 235 120 265 90 270 Z" fill="none" stroke="#eb1c24" stroke-width="10" stroke-linejoin="round"/>
      </svg>
    `)
  },
  {
    id: 'D3_y2k_silver_zine',
    genre: 'D · 潮流 Zine 拼贴',
    title: 'D3 银灰冰蓝 Y2K Zine',
    render: (img) => wrapHtml(`
      .canvas { background: linear-gradient(145deg, #d7dee5 0%, #c1ccd7 100%); }
      .dots { position: absolute; inset: 0; background-image: radial-gradient(rgba(15,23,42,0.12) 1.4px, transparent 1.4px); background-size: 8px 8px; }
      .left-strip { position: absolute; top: 0; left: 0; width: 126px; height: 520px; background: #111317; color: #f1f5f9; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; }
      .ls-year { writing-mode: vertical-rl; transform: rotate(180deg); font-family: Impact, "Avenir Next Condensed", sans-serif; font-size: 74px; letter-spacing: 4px; }
      .ls-sub { writing-mode: vertical-rl; transform: rotate(180deg); font-family: "Helvetica Neue", sans-serif; font-size: 16px; letter-spacing: 3px; opacity: 0.85; }
      .main-hero { position: absolute; top: 76px; left: 72px; width: 690px; height: 1280px; object-fit: cover; object-position: center top; border: 3px solid #111317; box-shadow: 0 20px 50px rgba(15,23,42,0.28); }
      .top-bar { position: absolute; top: 22px; left: 160px; right: 36px; display: flex; justify-content: space-between; align-items: center; font-family: Menlo, monospace; font-size: 16px; color: #111317; letter-spacing: 2px; }
      .pill { border: 2px solid #111317; border-radius: 999px; padding: 4px 16px; font-weight: 700; background: #fff; }
      .script-hd { position: absolute; top: 96px; right: 34px; text-align: right; color: #111317; }
      .sh-1 { font-family: "Snell Roundhand", "Brush Script MT", cursive; font-size: 102px; line-height: 0.82; }
      .sh-2 { font-family: Impact, "Avenir Next Condensed", sans-serif; font-size: 46px; letter-spacing: 2px; margin-top: 4px; }
      .right-card-1 { position: absolute; right: 36px; top: 370px; width: 320px; background: #111317; padding: 14px; box-shadow: 0 16px 36px rgba(0,0,0,0.35); }
      .rc-title { font-family: Menlo, monospace; font-size: 46px; font-weight: 900; letter-spacing: 6px; color: #e2e8f0; text-align: center; margin-bottom: 10px; }
      .rc-img { width: 100%; height: 280px; object-fit: cover; object-position: center 15%; filter: grayscale(100%) contrast(1.25); display: block; }
      .ice-tag { position: absolute; right: 44px; top: 750px; background: #bfe3f7; border: 2px solid #111317; padding: 10px 26px; font-family: "Snell Roundhand", cursive; font-size: 54px; color: #111317; line-height: 0.9; box-shadow: 6px 6px 0 #111317; }
      .right-card-2 { position: absolute; right: 42px; bottom: 108px; width: 310px; height: 340px; background: #111317; padding: 12px; transform: rotate(-4deg); box-shadow: 0 18px 40px rgba(0,0,0,0.4); }
      .right-card-2 img { width: 100%; height: 100%; object-fit: cover; object-position: center 20%; filter: grayscale(100%) contrast(1.3); }
      .left-badge { position: absolute; left: 26px; top: 610px; background: #bfe3f7; border: 2px solid #111317; padding: 8px 18px; font-family: Impact, sans-serif; font-size: 32px; letter-spacing: 2px; transform: rotate(-3deg); }
      .star { position: absolute; font-size: 44px; color: #111317; }
      .footer-bar { position: absolute; left: 32px; right: 32px; bottom: 26px; display: flex; justify-content: space-between; font-family: Menlo, monospace; font-size: 16px; font-weight: 700; color: #111317; letter-spacing: 2px; }
    `, `
      <div class="dots"></div>
      <div class="left-strip">
        <div class="ls-year">(2026)</div>
        <div class="ls-sub">MEET IN UNIVERSE</div>
      </div>
      <div class="top-bar">
        <span>MEET IN WOOJOO</span>
        <span>★★★</span>
        <span class="pill">DEC.04</span>
      </div>
      <img class="main-hero" src="${img}" />
      <div class="script-hd">
        <div class="sh-1">Meeting</div>
        <div class="sh-2">IN THE UNIVERSE</div>
      </div>
      <div class="right-card-1">
        <div class="rc-title">JIUJIU</div>
        <img class="rc-img" src="${img}" />
      </div>
      <div class="ice-tag">No. 99 ✨</div>
      <div class="right-card-2"><img src="${img}" /></div>
      <div class="left-badge">99 ★★★</div>
      <div class="star" style="top:190px;left:156px;">✦</div>
      <div class="star" style="bottom:200px;left:168px;color:#bfe3f7;-webkit-text-stroke:2px #111;">★</div>
      <div class="footer-bar">
        <span>99 · EDITION 2026</span>
        <span>MAXSOCIAL ZINE ARCHIVE</span>
      </div>
    `)
  }
];

let rendered = 0;
for (const recipe of RECIPES) {
  const pngSrc = join(baseDir, `${recipe.id}.png`);
  const jpgSrc = join(baseDir, `${recipe.id}.jpg`);
  const srcPath = existsSync(pngSrc) ? pngSrc : existsSync(jpgSrc) ? jpgSrc : null;
  if (!srcPath) {
    console.warn(`[skip] missing base image for ${recipe.id}`);
    continue;
  }
  const dataUri = toDataUri(srcPath);
  const html = recipe.render(dataUri);
  const htmlPath = join(htmlDir, `${recipe.id}.html`);
  const pngPath = join(outDir, `${recipe.id}.png`);
  writeFileSync(htmlPath, html, 'utf8');

  execFileSync(
    CHROME_BIN,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1080,1440',
      `--screenshot=${pngPath}`,
      `file://${htmlPath}`
    ],
    { stdio: 'pipe', timeout: 30000 }
  );
  rendered += 1;
  console.log(`[ok] ${recipe.id} -> ${pngPath}`);
}

console.log(`Done. Rendered ${rendered}/${RECIPES.length} covers into ${outDir}`);
