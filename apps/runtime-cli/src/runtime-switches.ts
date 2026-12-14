import type { MotionSkillMode } from '@maxsocial/shared';

export type BuiltinSkillRenderEngine = 'maxsocial-html';
export type GenericRenderEngine = 'html-player' | 'hyperframes';

export interface RuntimeSwitchesSnapshot {
  skillEngine: BuiltinSkillRenderEngine;
  defaultMotionMode: MotionSkillMode;
  skillMaxRounds: number;
  autoBrollEnabled: boolean;
  defaultGenericRenderEngine: GenericRenderEngine;
}

function readBooleanEnv(
  env: NodeJS.ProcessEnv,
  key: string,
  defaultValue: boolean
): boolean {
  const raw = env[key]?.trim().toLowerCase();
  if (!raw) return defaultValue;
  if (raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on') return true;
  if (raw === '0' || raw === 'false' || raw === 'no' || raw === 'off') return false;
  return defaultValue;
}

/**
 * Resolves the built-in maxsocial-motion render engine (pure-MIT `maxsocial-html`).
 */
export function resolveSkillRenderEngine(
  _input: Record<string, unknown> = {},
  _env: NodeJS.ProcessEnv = process.env
): BuiltinSkillRenderEngine {
  return 'maxsocial-html';
}

/**
 * Resolves authoring freedom for built-in maxsocial-motion.
 * Defaults to `open` so the agent can author bespoke scenes and high-fidelity UI simulations;
 * `constrained` is only used when explicitly requested by the task choice or `MAXSOCIAL_MOTION_MODE=constrained`.
 */
export function resolveMotionSkillMode(
  choice: { mode?: unknown } | undefined,
  env: NodeJS.ProcessEnv = process.env
): MotionSkillMode {
  if (choice?.mode === 'constrained' || choice?.mode === 'open') {
    return choice.mode;
  }
  const envMode = env.MAXSOCIAL_MOTION_MODE?.trim().toLowerCase();
  if (envMode === 'constrained') return 'constrained';
  return 'open';
}

/**
 * Maximum editorial repair rounds for creative skill production (clamped 1..4, default 2 so
 * visual editorial review findings actually feed back into a real repair pass).
 */
export function resolveSkillMaxRounds(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.MAXSOCIAL_SKILL_MAX_ROUNDS);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 4 ? parsed : 2;
}

/**
 * Whether automatic commercial-safe B-roll search runs for source-free spoken videos.
 */
export function resolveAutoBrollEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readBooleanEnv(env, 'MAXSOCIAL_AUTO_BROLL_ENABLED', true);
}

/**
 * Resolves the render engine for generic `task.kind === 'render'` tasks (outside creative skill / opinion flows).
 */
export function resolveGenericRenderEngine(
  input: Record<string, unknown> = {},
  env: NodeJS.ProcessEnv = process.env
): GenericRenderEngine {
  if (input.htmlPlayerProduction || input.renderEngine === 'html-player') {
    return 'html-player';
  }
  if (input.renderEngine === 'hyperframes' || input.providerId === 'hyperframes') {
    return 'hyperframes';
  }
  const envDefault = env.MAXSOCIAL_DEFAULT_RENDER_ENGINE?.trim().toLowerCase();
  if (envDefault === 'html-player') {
    return 'html-player';
  }
  return 'hyperframes';
}

export function getRuntimeSwitchesSnapshot(env: NodeJS.ProcessEnv = process.env): RuntimeSwitchesSnapshot {
  return {
    skillEngine: resolveSkillRenderEngine({}, env),
    defaultMotionMode: resolveMotionSkillMode(undefined, env),
    skillMaxRounds: resolveSkillMaxRounds(env),
    autoBrollEnabled: resolveAutoBrollEnabled(env),
    defaultGenericRenderEngine: resolveGenericRenderEngine({}, env)
  };
}
