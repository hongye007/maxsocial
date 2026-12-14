import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Locates a vendored built-in Skill file. Source checkouts read <repo>/skills; the packaged desktop
 * Runtime ships the same directory next to its bundled entry (resources/runtime/skills).
 */
export function bundledSkillPath(id: string, file = 'SKILL.md') {
  const candidates = [new URL(`./skills/${id}/${file}`, import.meta.url), new URL(`../../../skills/${id}/${file}`, import.meta.url)];
  const found = candidates.find(candidate => existsSync(fileURLToPath(candidate)));
  if (!found) throw Error(`Built-in Skill ${id} is not bundled with this Runtime.`);
  return found;
}
