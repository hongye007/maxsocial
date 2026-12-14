import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GraphicPost } from '@maxsocial/shared';
import { runControlledProcess } from './controlled-process.js';

const width = 1080;
const height = 1350;
const palettes = {
  'warm-editorial': ['#f9eedf', '#26201c', '#963e29', '#d6b8a3', '#f3e0ce'],
  'indigo-editorial': ['#eeeffa', '#242344', '#483894', '#bfb9db', '#e1dff4'],
  'clean-editorial': ['#f1f5ee', '#1c2823', '#285b47', '#b4c9b9', '#e3ebe1']
};

function chromiumPath() {
  return [process.env.MAXSOCIAL_CHROMIUM_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium', '/usr/bin/google-chrome'].find(path => path && existsSync(path));
}
export function graphicRendererAvailable() { return Boolean(chromiumPath()); }

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, char => entities[char]!);

export async function renderGraphicPage(directory: string, post: GraphicPost, index: number,
  image: { bytes: Uint8Array; type: 'png' | 'jpeg' } | undefined, signal?: AbortSignal) {
  const chrome = chromiumPath();
  if (!chrome) throw Error('此 Runtime 未找到 Chromium 图文排版器。');
  const page = post.pages[index]!;
  const [paper, ink, accent, line, soft] = palettes[post.style];
  const number = (value: number) => String(value).padStart(2, '0');
  const eyebrow = page.eyebrow?.replace(/\s*[·｜|]?\s*\b\d+\s*\/\s*\d+\s*$/, '').trim();
  const art = image ? `<figure><img src="data:image/${image.type};base64,${Buffer.from(image.bytes).toString('base64')}" alt=""></figure>` : '';
  const rows = page.rows.length ? `<dl>${page.rows.map(row => `<div><dt>${escape(row.label)}</dt><dd>${escape(row.text)}</dd></div>`).join('')}</dl>` : '';
  const titleSize = page.title.length > 25 ? 60 : page.title.length > 16 ? 70 : 86;
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-layout'">
  <style>
    *{box-sizing:border-box}html,body{margin:0;background:${paper};color:${ink};font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif}
    main{width:${width}px;height:${height}px;padding:68px 76px 62px;display:flex;flex-direction:column;gap:24px}
    header{min-height:42px;color:${accent};font-size:25px;font-weight:700;padding-bottom:16px;border-bottom:2px solid ${line}}
    h1{margin:0;font-size:${titleSize}px;line-height:1.3;letter-spacing:-.035em;font-weight:800;text-wrap:balance;overflow-wrap:anywhere}
    p{margin:0;font-size:35px;line-height:1.45;white-space:pre-line;overflow-wrap:anywhere}
    figure{position:relative;flex:1 1 340px;min-height:220px;margin:0;background:${soft};overflow:hidden;border-radius:18px}
    img{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover;object-position:center}
    dl{margin:0;border-top:2px solid ${line}}
    dl>div{display:grid;grid-template-columns:minmax(130px,22%) 1fr;gap:20px;padding:21px 0;border-bottom:2px solid ${line}}
    dt{font-size:29px;font-weight:700;color:${accent};overflow-wrap:anywhere}
    dd{margin:0;font-size:32px;line-height:1.35;overflow-wrap:anywhere}
    .checklist figure{flex-basis:240px;min-height:170px}.checklist dl{flex-shrink:0}
    .text-only{gap:38px}.text-only h1{margin-top:55px}.text-only dl>div{padding:32px 0}
    footer{margin-top:auto;padding-top:15px;border-top:2px solid ${line};color:${accent};text-align:right;font:700 23px ui-monospace,monospace}
  </style></head><body><main class="${page.layout}${image ? '' : ' text-only'}">
    <header>${eyebrow ? escape(eyebrow) : ''}</header>
    <h1>${escape(page.title)}</h1>
    ${page.layout === 'cover' ? art : ''}
    <p>${escape(page.body)}</p>${rows}
    ${page.layout !== 'cover' ? art : ''}
    <footer>${post.pages.length > 1 ? number(index + 1) + ' / ' + number(post.pages.length) : ''}</footer>
  </main><script nonce="layout">window.addEventListener('load',()=>{const page=document.querySelector('main');const boxes=[...page.querySelectorAll('header,h1,p,dl,figure,footer')];const overflow=boxes.find((e,i)=>{const bounds=e.getBoundingClientRect();const nextTop=boxes[i+1]?.getBoundingClientRect().top??1289;return bounds.bottom>1289||(e.tagName!=='FIGURE'&&(e.scrollWidth>e.clientWidth+1||bounds.top+e.scrollHeight>nextTop+1));});document.documentElement.dataset.qa=overflow?'overflow-'+overflow.tagName:[...document.images].every(e=>e.complete&&e.naturalWidth>0)?'ok':'image';});</script></body></html>`;
  const source = join(directory, `layout-${index + 1}.html`);
  const filename = `page-${index + 1}.png`;
  const target = join(directory, filename);
  await writeFile(source, html);
  const { stdout } = await runControlledProcess(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars',
    '--disable-background-networking', '--no-first-run', '--force-device-scale-factor=1',
    `--user-data-dir=${join(directory, 'layout-chromium')}`, `--window-size=${width},${height}`, '--dump-dom',
    `--screenshot=${target}`, pathToFileURL(source).href], { signal, timeout: 45000, maxBuffer: 40 * 1024 * 1024 });
  const layoutCheck = /data-qa="(ok|overflow-[A-Z0-9]+|image)"/.exec(stdout)?.[1];
  if (layoutCheck !== 'ok') throw Error(layoutCheck === 'image' ? `第 ${index + 1} 页插图无法读取。` :
    `第 ${index + 1} 页排版校验失败${layoutCheck?.startsWith('overflow-') ? '（文字或版面溢出）' : ''}。`);
  const png = await readFile(target);
  if (png.length < 24 || !png.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
      png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) {
    throw Error(`第 ${index + 1} 页尺寸校验失败。`);
  }
  return { filename, width, height };
}
