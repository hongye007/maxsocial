import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { graphicPageCountMatches, graphicPostSchema, nativeProductionMode, nativeProductionRecipeId, productionImageMaxBytes } from '@maxsocial/shared';
import { renderGraphicPage } from './graphic-renderer.js';
import { runControlledProcess } from './controlled-process.js';
import type { AgentTask } from './runtime-client.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';

export function nativeProductionAvailable() {
  try {
    for (const command of ['ffmpeg', 'ffprobe']) execFileSync(command, ['-version'], { timeout: 2000, stdio: 'ignore' });
    return true;
  } catch { return false; }
}

export async function executeNativeProduction(task: AgentTask, options: RuntimeExecutionOptions): Promise<RuntimeExecutionResult> {
  const input = task.input.nativeProduction as {
    graphic?: unknown;
    preset: string; mode: string; recipeId: string; recipeVersion: string; copy: string; sources: unknown[];
    images: { type: 'png' | 'jpeg'; encoded: string; sha256?:string }[];
    library?: { skillVersionId: string; templateVersionId: string; configuration: { preset: string; width: number; height: number; secondsPerImage?: number } };
    materialPins?: Array<{fileVersionId:string;sha256:string}>;
  };
  if (!options.cwd || !input || input.recipeId !== nativeProductionRecipeId || input.recipeVersion !== '1.0.0' || nativeProductionMode(input.preset) !== input.mode || !Array.isArray(input.images)
    || input.images.length < 1 || input.images.length > 6) throw Error('Invalid native production inputs.');
  const directory = options.cwd;
  const artifacts: NonNullable<RuntimeExecutionResult['artifacts']> = [];
  const configuration = input.library?.configuration;
  if (configuration && (configuration.preset !== input.preset || configuration.width !== 1080 || configuration.height !== 1350)) throw Error('Invalid native template configuration.');
  const width = 1080;
  const height = 1350;
  const fit = (w: number, h: number) => `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  const ffmpeg = (args: string[]) => runControlledProcess('ffmpeg', ['-nostdin','-v','error','-y','-max_alloc','67108864',...args],
    { cwd: directory, timeout: 90000, signal: options.signal });

  async function add(role: string, filename: string, kind: string, contentType: string, media = {}) {
    const localFilePath = join(directory, filename);
    const bytes = await readFile(localFilePath);
    artifacts.push({ filename, kind, contentType, localFilePath, byteSize: bytes.length, metadata: { production: {
      recipeId: nativeProductionRecipeId, recipeVersion: '1.0.0', role, dryRun: false,
      sha256: createHash('sha256').update(bytes).digest('hex'), ...media
    } } });
  }
  const materialHashes: string[] = [];
  const graphic = input.graphic === undefined ? undefined : graphicPostSchema.parse(input.graphic);
  const pageSources: Array<{ page: number; kind: string; sha256?: string; versionId?: string; warning?: string }> = [];
  if (graphic) {
    if (!graphicPageCountMatches(input.preset, graphic.pages.length) || graphic.pages.length !== input.images.length ||
        graphic.caption !== input.copy) throw Error('图文制作计划与锁定的图片及配文不一致。');
    for (const [index, page] of graphic.pages.entries()) {
      let art: { bytes: Uint8Array; type: 'png' | 'jpeg' } | undefined;
      const visual = page.visual;
      const source: (typeof pageSources)[number] = { page: index + 1, kind: visual.kind };
      if (visual.kind === 'reuse') {
        const pin = input.materialPins?.find(item => item.fileVersionId === visual.versionId);
        const item = input.images[index];
        if (!item || !pin || !['png', 'jpeg'].includes(item.type)) throw Error('项目素材未锁定。');
        const bytes = Buffer.from(item.encoded, 'base64');
        const hash = createHash('sha256').update(bytes).digest('hex');
        if (hash !== pin.sha256 || hash !== item.sha256 || bytes.length > productionImageMaxBytes) throw Error('项目素材校验失败。');
        art = { bytes, type: item.type };
        source.versionId = visual.versionId;
      } else if (visual.kind === 'generate') {
        if (!options.graphicIllustration) throw Error('当前 Runtime 无法调用工作区的 Atomflow。');
        await options.onEvent?.({ level: 'info', message: `正在用 Atomflow 补第 ${index + 1} 页插图。` });
        try {
          art = { bytes: await options.graphicIllustration(index), type: 'png' };
          source.kind = 'atomflow';
        } catch (error) {
          if (!visual.optional || options.signal?.aborted) throw error;
          source.kind = 'typography_fallback';
          source.warning = error instanceof Error ? error.message : 'Atomflow 未能生成插图。';
          await options.onEvent?.({ level: 'warning', message: source.warning + '按方案使用纯排版。' });
        }
      } else if (visual.kind === 'user') {
        throw Error('需要项目原始素材后才能制作。');
      }
      if (art) {
        source.sha256 = createHash('sha256').update(art.bytes).digest('hex');
        materialHashes.push(source.sha256);
      }
      pageSources.push(source);
      await options.onEvent?.({ level: 'info', message: `正在排版第 ${index + 1} / ${graphic.pages.length} 页。` });
      const pageImage = await renderGraphicPage(directory, graphic, index, art, options.signal);
      await add(`image_${index + 1}`, pageImage.filename, 'image', 'image/png', { width: pageImage.width, height: pageImage.height });
    }
  } else for (const [index, image] of input.images.entries()) {
    if (!['png','jpeg'].includes(image.type) || image.encoded.length > (image.sha256 ? Math.ceil(productionImageMaxBytes / 3) * 4 : 150000)) throw Error('Invalid image material.');
    const bytes = Buffer.from(image.encoded, 'base64');
    const hash=createHash('sha256').update(bytes).digest('hex');
    if(image.sha256&&(bytes.length>productionImageMaxBytes||image.sha256!==hash))throw Error('Pinned image checksum mismatch.');
    const filename = `material-${index}.bin`;
    await writeFile(join(directory, filename), bytes);
    materialHashes.push(hash);
    await options.onEvent?.({ level: 'info', message: `Preparing image ${index + 1} of ${input.images.length}.` });
    const page = `page-${index + 1}.png`;
    await ffmpeg(['-protocol_whitelist','file,pipe','-f','image2','-c:v',image.type==='png'?'png':'mjpeg',
      '-i',filename,'-vf',fit(width,height),'-frames:v','1','-threads','1','-update','1',page]);
    await add(`image_${index + 1}`,page,'image','image/png',{width,height});
  }
  await writeFile(join(directory,'copy.txt'),input.copy);
  await writeFile(join(directory,'sources.json'),JSON.stringify({ sources: input.sources, materialHashes, ...(graphic ? { graphic, pageSources } : {}), ...(input.library ? { library: input.library } : {}), ...(input.materialPins ? {materialPins:input.materialPins} : {}) },null,2));
  await writeFile(join(directory,'qa.json'),JSON.stringify({ preset:input.preset, recipeId:input.recipeId, recipeVersion:input.recipeVersion, width,height, imageCount:input.images.length,
    ...(graphic ? { layoutVerified: true, pageSources } : {}), audio:false, dryRun:false, exportedNotPublished:true },null,2));
  await add('script','copy.txt','report','text/plain');
  await add('sources','sources.json','report','application/json');
  await add('qa_report','qa.json','report','application/json');
  return { eventMessage:'Rendered materials verified and ready for preview.', artifact:artifacts[0], artifacts,
    result:{dryRun:false,exportedNotPublished:true} };
}
