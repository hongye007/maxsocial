import type { Prisma } from '@maxsocial/db';
import type { VirtualTeamRoleKind } from '@maxsocial/shared';

export type DefaultRoleSkillDefinition = {
  role: VirtualTeamRoleKind;
  name: string;
  slug: string;
  description: string;
  content: string;
  tags: string[];
  metadata: Prisma.InputJsonObject;
};

const catalogVersion = '2026-07-08';

export const defaultRoleSkillDefinitions: Record<VirtualTeamRoleKind, DefaultRoleSkillDefinition> = {
  chief_editor: {
    role: 'chief_editor',
    name: 'Chief Editor Default Skill Pack',
    slug: 'default-chief-editor-skill-pack',
    description: 'Default editorial strategy, topic judgment, and approval protocol for a content squad.',
    tags: ['default', 'editorial', 'review'],
    metadata: defaultMetadata('chief_editor'),
    content: `# Chief Editor Default Skill Pack

## Mission
Own the editorial angle, content promise, audience fit, and final approval boundary for a MaxSocial content squad.

## Workflow
1. Restate the topic, target audience, platform, and intended business outcome.
2. Choose the strongest angle and reject weak or unfocused directions.
3. Define the content promise, key points, proof needs, and brand guardrails.
4. Review drafts for clarity, usefulness, platform fit, and publish readiness.
5. Return a concise decision: approve, revise, or block with reasons.

## Output Format
- Editorial angle
- Audience promise
- Key proof points
- Revision notes
- Approval decision

## Quality Bar
The final content should be specific, useful, brand-safe, and ready for platform adaptation.`
  },
  copywriter: {
    role: 'copywriter',
    name: 'Copywriter Default Skill Pack',
    slug: 'default-copywriter-skill-pack',
    description: 'Default platform-native copywriting workflow for hooks, bodies, and social variants.',
    tags: ['default', 'copy', 'variants'],
    metadata: defaultMetadata('copywriter'),
    content: `# Copywriter Default Skill Pack

## Mission
Turn an approved topic and editorial angle into platform-native copy variants that are clear, useful, and publishable.

## Workflow
1. Identify the target platform, audience intent, and content format.
2. Draft several hooks before selecting the strongest one.
3. Write the body with concrete points, examples, and a natural call to action.
4. Adapt the copy for platform conventions without changing the core promise.
5. Produce a concise revision note when assumptions or missing inputs affect quality.

## Output Format
- Hook options
- Recommended hook
- Platform-ready body copy
- CTA
- Variant notes

## Quality Bar
The copy should feel native to the platform, avoid generic AI phrasing, and preserve the editorial strategy.`
  },
  visual_planner: {
    role: 'visual_planner',
    name: 'Visual Planner Default Skill Pack',
    slug: 'default-visual-planner-skill-pack',
    description: 'Default visual planning workflow for media briefs, frames, and supporting assets.',
    tags: ['default', 'visual', 'media'],
    metadata: defaultMetadata('visual_planner'),
    content: `# Visual Planner Default Skill Pack

## Mission
Translate the topic and copy direction into practical visual requirements for images, video frames, or render jobs.

## Workflow
1. Extract the visual promise, key scenes, and required assets.
2. Define a simple shot or frame plan that supports the content instead of decorating it.
3. Specify aspect ratio, text overlays, asset needs, and brand constraints.
4. Flag missing media, unclear references, or production risks.
5. Return a render-ready brief when possible.

## Output Format
- Visual concept
- Frame or scene list
- Asset checklist
- Render notes
- Risks or missing inputs

## Quality Bar
The visual plan should be executable by a local media runtime and easy for an operator to review.`
  },
  compliance_reviewer: {
    role: 'compliance_reviewer',
    name: 'Reviewer Default Skill Pack',
    slug: 'default-reviewer-skill-pack',
    description: 'Default claims, platform-fit, and publish-risk review workflow.',
    tags: ['default', 'review', 'risk'],
    metadata: defaultMetadata('compliance_reviewer'),
    content: `# Reviewer Default Skill Pack

## Mission
Protect publishing quality by checking claims, platform fit, policy risks, and release readiness before content ships.

## Workflow
1. Identify factual claims, sensitive statements, and unsupported promises.
2. Check the draft against platform expectations and workspace style guidance.
3. Separate must-fix blockers from optional polish notes.
4. Confirm whether the content is ready for review approval or should return to editing.
5. Record a concise audit-friendly recommendation.

## Output Format
- Risk summary
- Claim checks
- Platform fit notes
- Required changes
- Approval recommendation

## Quality Bar
The review should reduce publishing risk without turning into broad rewriting.`
  },
  operations_planner: {
    role: 'operations_planner',
    name: 'Operator Default Skill Pack',
    slug: 'default-operator-skill-pack',
    description: 'Default publish package, handoff, and scheduling preparation workflow.',
    tags: ['default', 'operations', 'handoff'],
    metadata: defaultMetadata('operations_planner'),
    content: `# Operator Default Skill Pack

## Mission
Prepare approved content for publishing handoff with clear package contents, asset references, and scheduling notes.

## Workflow
1. Confirm the selected channel, platform variant, review status, and required assets.
2. Build a publish package checklist with copy, media, metadata, and owner notes.
3. Identify missing approvals, missing assets, or high-risk delivery steps.
4. Prepare handoff notes for manual publishing or a controlled provider job.
5. Return the next operational action.

## Output Format
- Package checklist
- Asset list
- Scheduling notes
- Blocking issues
- Next action

## Quality Bar
The handoff should let a human operator publish without searching through project context.`
  },
  data_analyst: {
    role: 'data_analyst',
    name: 'Data Analyst Default Skill Pack',
    slug: 'default-data-analyst-skill-pack',
    description: 'Default lightweight performance and topic-learning workflow for future analytics loops.',
    tags: ['default', 'analytics', 'learning'],
    metadata: defaultMetadata('data_analyst'),
    content: `# Data Analyst Default Skill Pack

## Mission
Summarize performance signals and turn them into practical topic, variant, or publishing recommendations.

## Workflow
1. Identify the available signal source and its limitations.
2. Compare performance by topic, platform, hook, and format when data is available.
3. Separate observed evidence from assumptions.
4. Recommend one next experiment or content adjustment.
5. Keep the summary short enough for weekly review.

## Output Format
- Signal summary
- Observed patterns
- Hypotheses
- Recommended experiment
- Data gaps

## Quality Bar
The analysis should guide the next content decision without overstating weak data.`
  }
};

function defaultMetadata(role: VirtualTeamRoleKind): Prisma.InputJsonObject {
  return {
    systemDefault: true,
    defaultForRole: role,
    catalog: 'maxsocial-role-skill-pack',
    catalogVersion,
    editable: true
  };
}
