# Virtual Team Skills Design

## Goal

Turn the Multica-style Agent/Squad/Skill model into MaxSocial-native virtual employees, virtual teams, and workspace skills without making local runtime a requirement for the MVP path.

## Product Mapping

- MaxSocial `VirtualTeam` is the virtual squad attached to a channel today and later reusable by content projects.
- MaxSocial `VirtualTeamRole` is the virtual employee. The first implementation keeps this existing table instead of creating a duplicate `VirtualEmployee` table.
- MaxSocial `Skill` is a workspace-owned capability pack or playbook, backed by `SKILL.md` content and non-secret metadata.
- `VirtualTeamRoleSkill` binds skills to virtual employees.
- `AgentTask` can later carry role and skill bundle context when a local runtime claims work.

## First Slice

The first implementation slice is backend-only and API-testable:

1. Add workspace skill registry records.
2. Add many-to-many bindings between `VirtualTeamRole` and `Skill`.
3. Expose APIs to create/list skills and set role skill bindings.
4. Return bound skills in channel virtual team responses.
5. Cover the flow in smoke: create channel, create virtual team, create skill, bind skill to a role, read channel, verify the bound skill is visible.

## Data Model

```text
Skill
  id
  workspaceId
  name
  slug
  description
  content
  source
  tags
  metadata
  createdAt
  updatedAt

VirtualTeamRoleSkill
  id
  virtualTeamRoleId
  skillId
  createdAt
```

`Skill.content` stores the workspace skill body, normally `SKILL.md`. It must not store provider secrets. Local runtime credentials stay in local provider config or future encrypted local secret storage.

## API

```text
POST /skills
GET /workspaces/:workspaceId/skills
POST /workspaces/:workspaceId/virtual-team-roles/:roleId/skills
```

Permissions:

- Members can list skills and see skill bindings.
- Owner/admin/operator can create skills.
- Owner/admin/operator can bind skills to virtual team roles.
- All operations enforce workspace ownership.

## Runtime Direction

This slice does not inject skills into local runtime tasks yet. A later slice will add role and skill bundle references to `AgentTask`, and the runtime will materialize the selected skills into a task workspace before launching provider CLIs.

## Non-Goals

- No skill marketplace.
- No UI page yet.
- No skill version history yet.
- No local daemon skill injection yet.
- No real Doubao, HyperFrames, or OpenMontage execution.
