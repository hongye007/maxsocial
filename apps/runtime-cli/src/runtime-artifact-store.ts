import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { resolveArtifactDir } from './config.js';
import type { AgentArtifactInput, AgentTask } from './runtime-client.js';

export interface RuntimeTaskWorkspace {
  workspaceDir: string;
  inputDir: string;
  workdir: string;
  outputDir: string;
  inputFiles: string[];
  skillCount: number;
  attachments: RuntimeTaskAttachment[];
}

export interface RuntimeTaskAttachment {
  id: string;
  filename: string;
  contentType: string;
  byteSize: number;
  relativePath: string;
  absolutePath: string;
}

export interface RuntimeTaskWorkspaceOptions {
  downloadAttachment?: (attachmentId: string) => Promise<Uint8Array>;
}

export async function materializeRuntimeTaskWorkspace(
  task: AgentTask,
  options: RuntimeTaskWorkspaceOptions = {}
): Promise<RuntimeTaskWorkspace> {
  const workspaceDir = join(resolveArtifactDir(), task.id);
  const inputDir = join(workspaceDir, 'input');
  const workdir = join(workspaceDir, 'workdir');
  const outputDir = join(workspaceDir, 'output');
  const skillDir = join(inputDir, 'skills');
  const attachmentDir = join(workdir, 'attachments');
  const inputFiles: string[] = [];
  const attachments: RuntimeTaskAttachment[] = [];

  await mkdir(inputDir, { recursive: true, mode: 0o700 });
  await mkdir(workdir, { recursive: true, mode: 0o700 });
  await mkdir(outputDir, { recursive: true, mode: 0o700 });

  await writeJsonFile(join(inputDir, 'task.json'), task);
  inputFiles.push('task.json');

  const virtualEmployee = readObject(task.input.virtualEmployee);
  if (virtualEmployee) {
    await writeJsonFile(join(inputDir, 'virtual-employee.json'), virtualEmployee);
    inputFiles.push('virtual-employee.json');
  }

  const skillBundle = readObject(task.input.skillBundle);
  const skills = Array.isArray(skillBundle?.skills)
    ? skillBundle.skills.filter((skill): skill is Record<string, unknown> => Boolean(skill) && typeof skill === 'object')
    : [];

  if (skillBundle) {
    await writeJsonFile(join(inputDir, 'skill-bundle.json'), skillBundle);
    inputFiles.push('skill-bundle.json');
  }

  if (skills.length > 0) {
    await mkdir(skillDir, { recursive: true, mode: 0o700 });
    for (const [index, skill] of skills.entries()) {
      const filename = `${sanitizeFilename(readString(skill.slug) ?? readString(skill.name) ?? readString(skill.id) ?? `skill-${index + 1}`)}.md`;
      const content = readString(skill.content) ?? '';
      await writeFile(join(skillDir, filename), content, { mode: 0o600 });
      inputFiles.push(`skills/${filename}`);
    }
  }

  const attachmentDescriptors = readAttachmentDescriptors(task.input.attachments);
  if (attachmentDescriptors.length > 0) {
    if (!options.downloadAttachment) {
      throw new Error('Runtime task attachments require an authenticated attachment downloader.');
    }

    await mkdir(attachmentDir, { recursive: true, mode: 0o700 });
    for (const [index, attachment] of attachmentDescriptors.entries()) {
      const localFilename = `${String(index + 1).padStart(2, '0')}-${sanitizeFilename(attachment.filename)}`;
      const relativePath = `attachments/${localFilename}`;
      const absolutePath = join(attachmentDir, localFilename);
      const content = await options.downloadAttachment(attachment.id);
      if (content.byteLength !== attachment.byteSize) {
        throw new Error(`Attachment ${attachment.filename} size mismatch after download.`);
      }
      await writeFile(absolutePath, content, { mode: 0o600 });
      attachments.push({
        ...attachment,
        relativePath,
        absolutePath
      });
      inputFiles.push(relativePath);
    }
  }

  return {
    workspaceDir,
    inputDir,
    workdir,
    outputDir,
    inputFiles,
    skillCount: skills.length,
    attachments
  };
}

export async function materializeRuntimeArtifact(
  task: AgentTask,
  artifact: Omit<AgentArtifactInput, 'runId'> & {
    contentBase64?: string;
    localFilePath?: string;
  },
  result: Record<string, unknown>
): Promise<Omit<AgentArtifactInput, 'runId'>> {
  if (artifact.storageUrl) {
    return stripArtifactTransportFields(artifact);
  }

  const artifactDir = join(resolveArtifactDir(), task.id);
  await mkdir(artifactDir, { recursive: true, mode: 0o700 });
  const filePath = join(artifactDir, sanitizeFilename(artifact.filename));
  let byteSize = artifact.byteSize;

  if (artifact.localFilePath) {
    await copyFile(artifact.localFilePath, filePath);
    byteSize = (await stat(filePath)).size;
  } else {
    const content = createArtifactContent(task, artifact, result);
    await writeFile(filePath, content, { mode: 0o600 });
    byteSize = content.byteLength;
  }

  return {
    ...stripArtifactTransportFields(artifact),
    byteSize,
    storageUrl: `file://${filePath}`,
    metadata: {
      ...(artifact.metadata ?? {}),
      localPath: filePath
    }
  };
}

function createArtifactContent(
  task: AgentTask,
  artifact: Omit<AgentArtifactInput, 'runId'> & {
    contentBase64?: string;
  },
  result: Record<string, unknown>
): Buffer {
  if (artifact.contentBase64) {
    return Buffer.from(artifact.contentBase64, 'base64');
  }

  if (artifact.contentType === 'application/json' || artifact.kind === 'mock' || artifact.kind === 'report') {
    return Buffer.from(JSON.stringify({ taskId: task.id, artifact, result }, null, 2));
  }

  if (artifact.kind === 'audio') {
    return Buffer.from(`MaxSocial dry-run audio artifact\nTask: ${task.id}\nFile: ${artifact.filename}\n`);
  }

  if (artifact.kind === 'video') {
    return Buffer.from(`MaxSocial dry-run video artifact\nTask: ${task.id}\nFile: ${artifact.filename}\n`);
  }

  return Buffer.from(`MaxSocial runtime artifact\nTask: ${task.id}\nFile: ${artifact.filename}\n`);
}

function stripArtifactTransportFields(
  artifact: Omit<AgentArtifactInput, 'runId'> & {
    contentBase64?: string;
    localFilePath?: string;
  }
): Omit<AgentArtifactInput, 'runId'> {
  const safeArtifact = { ...artifact };
  delete safeArtifact.contentBase64;
  delete safeArtifact.localFilePath;
  return safeArtifact;
}

function sanitizeFilename(filename: string): string {
  const cleaned = filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 160);
  return cleaned || 'artifact.bin';
}

async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function readAttachmentDescriptors(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const descriptor = readObject(item);
    const id = readString(descriptor?.id);
    const filename = readString(descriptor?.filename);
    const contentType = readString(descriptor?.contentType);
    const byteSize = descriptor?.byteSize;
    if (!id || !filename || !contentType || typeof byteSize !== 'number' || byteSize < 0) {
      return [];
    }

    return [{ id, filename, contentType, byteSize }];
  });
}
