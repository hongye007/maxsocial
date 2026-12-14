// Ultra-lightweight GIF preview encoder powered by `gifenc` + ffmpeg RGBA pipe.
// Usage: node scripts/render-gif-preview.mjs <input.mp4> [output.gif] [--fps 10] [--width 360] [--max-colors 128]
import { spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import gifenc from 'gifenc';

const { GIFEncoder, quantize, applyPalette } = gifenc;

const args = process.argv.slice(2);
const positional = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const flag = (name, fallback) => {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? Number(args[idx + 1]) : fallback;
};

const input = positional[0];
if (!input) {
  console.error('Usage: node scripts/render-gif-preview.mjs <input.mp4> [output.gif] [--fps 10] [--width 360] [--max-colors 128]');
  process.exit(1);
}

const inputPath = resolve(input);
const outputPath = resolve(positional[1] ?? inputPath.replace(/\.mp4$/iu, '.gif'));
const fps = flag('fps', 10);
const width = flag('width', 360);
const maxColors = flag('max-colors', 128);

// Probe aspect ratio via ffprobe so output height is exact & even.
async function probeDimensions(file) {
  return new Promise((res, rej) => {
    const p = spawn('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-of', 'csv=s=x:p=0',
      file
    ]);
    let out = '';
    p.stdout.on('data', d => { out += d.toString(); });
    p.on('close', code => {
      if (code !== 0) return rej(new Error(`ffprobe exited with ${code}`));
      const [w, h] = out.trim().split('x').map(Number);
      res({ w, h });
    });
  });
}

const { w: srcW, h: srcH } = await probeDimensions(inputPath);
const height = Math.max(2, Math.round((width * srcH) / srcW / 2) * 2);
const frameBytes = width * height * 4;
const delayMs = Math.round(1000 / fps);

const gif = GIFEncoder();
let frameCount = 0;

const ff = spawn('ffmpeg', [
  '-v', 'error',
  '-i', inputPath,
  '-vf', `fps=${fps},scale=${width}:${height}:flags=lanczos`,
  '-f', 'rawvideo',
  '-pix_fmt', 'rgba',
  '-'
]);

let carry = Buffer.alloc(0);
ff.stdout.on('data', chunk => {
  carry = Buffer.concat([carry, chunk]);
  while (carry.length >= frameBytes) {
    const frame = carry.subarray(0, frameBytes);
    carry = carry.subarray(frameBytes);
    const palette = quantize(frame, maxColors);
    const index = applyPalette(frame, palette);
    gif.writeFrame(index, width, height, { palette, delay: delayMs });
    frameCount++;
  }
});

let stderr = '';
ff.stderr.on('data', d => { stderr += d.toString(); });

await new Promise((res, rej) => {
  ff.on('close', code => {
    if (code !== 0) return rej(new Error(`ffmpeg exited ${code}: ${stderr}`));
    res();
  });
});

gif.finish();
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, Buffer.from(gif.bytes()));

const inMB = (statSync(inputPath).size / (1024 * 1024)).toFixed(2);
const outKB = (statSync(outputPath).size / 1024).toFixed(1);
console.log(`Encoded ${frameCount} frames (${width}x${height} @ ${fps}fps) -> ${outputPath}`);
console.log(`Size: ${inMB} MB MP4 -> ${outKB} KB GIF (gifenc, ${maxColors} colors)`);
