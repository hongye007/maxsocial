import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { websiteResearchEvidenceSchema, type WebsiteResearchEvidence } from '@maxsocial/shared';
import type { AgentTask } from './runtime-client.js';
import type { OfficialImage } from './video-materials.js';

/** Stable stringify with sorted keys, sorted asset lists and normalized numbers, for values read back from jsonb. */
export function canonicalJson(value: unknown): string {
  // Numbers are normalized to 12 significant digits: long fractions (normalized click coordinates) lose their last
  // digits in the jsonb round-trip. File integrity is still enforced by the per-asset SHA-256 check.
  const sort = (input: unknown): unknown => typeof input === 'number'
    ? (Number.isFinite(input) ? Number(input.toPrecision(12)) : input)
    : Array.isArray(input)
    ? input.map(sort)
    : input && typeof input === 'object'
      ? Object.fromEntries(Object.entries(input as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, sort(item)]))
      : input;
  const normalized = value && typeof value === 'object' && 'assets' in value && Array.isArray((value as { assets: unknown[] }).assets)
    ? { ...(value as Record<string, unknown>), assets: [...(value as { assets: Array<{ path?: string }> }).assets].sort((a, b) => String(a.path).localeCompare(String(b.path))) }
    : value;
  return JSON.stringify(sort(normalized));
}

export async function stageWebsiteEvidence(task: AgentTask, workdir: string, destination: string): Promise<{ evidence: WebsiteResearchEvidence; images: OfficialImage[]; recordings: OfficialImage[] } | null> {
  if (!task.input.websiteEvidence) return null;
  const evidence = websiteResearchEvidenceSchema.parse(task.input.websiteEvidence);
  if (evidence.workspaceId !== task.workspaceId || evidence.taskId !== task.input.websiteResearchTaskId || !/^[a-z\d_-]{1,100}$/iu.test(evidence.taskId)) throw Error('Website evidence does not belong to this task workspace.');
  const original = join(workdir, '..', '..', evidence.taskId, 'workdir');
  const report = JSON.parse(await readFile(join(original, 'research/research.json'), 'utf8'));
  const manifest = { ...report }; delete manifest.observations; delete manifest.actions;
  const saved = websiteResearchEvidenceSchema.parse(manifest);
  // Strip the report's auxiliary fields before validating the immutable public manifest.
  // Compare canonically: Postgres jsonb does not preserve key order, so the approved evidence read back from the
  // database can carry the same values in a different order.
  if (canonicalJson(saved) !== canonicalJson(evidence)) throw Error('Archived website research does not match the approved manifest.');
  const images: OfficialImage[] = [];
  const recordings: OfficialImage[] = [];
  for (const asset of evidence.assets) {
    const bytes = await readFile(join(original, asset.path));
    if (createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Website evidence image hash mismatch.');
    const name = 'web-' + asset.path.split('/').at(-1)!;
    await writeFile(join(destination, name), bytes);
    if (asset.method === 'browser_recording') recordings.push({ ...asset, path: 'assets/' + name, media: 'video' });
    else images.push({ ...asset, path: 'assets/' + name });
  }
  await writeFile(join(workdir, '网站调研.json'), JSON.stringify(report, null, 2));
  return { evidence, images, recordings };
}
