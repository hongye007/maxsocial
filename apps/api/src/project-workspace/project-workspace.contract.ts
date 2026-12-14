import { projectWorkspaceV1Schema, type ProjectWorkspaceV1 } from '@maxsocial/shared';

export function parseProjectWorkspaceV1(value: unknown): ProjectWorkspaceV1 {
  return projectWorkspaceV1Schema.parse(value);
}

export type { ProjectWorkspaceV1 };
