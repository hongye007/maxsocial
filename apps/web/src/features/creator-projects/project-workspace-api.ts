import { projectWorkspaceV1Schema, type ProjectWorkspaceV1 } from '@maxsocial/shared';

import { apiRequest } from '../../lib/api/client';

export function decodeProjectWorkspaceV1(value: unknown): ProjectWorkspaceV1 {
  return projectWorkspaceV1Schema.parse(value);
}

export async function getProjectWorkspaceV1(workspaceId: string, projectId: string): Promise<ProjectWorkspaceV1> {
  const value = await apiRequest<unknown>(`/workspaces/${workspaceId}/projects/${projectId}/workspace`);
  return decodeProjectWorkspaceV1(value);
}
