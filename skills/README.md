# Built-in Skills

Vendored from [hongye007/maxsocial-skills](https://github.com/hongye007/maxsocial-skills) at the commit pinned in
`packages/shared/src/skill-releases.ts`. Edit Skills in that repository, tag a release, copy the directories here and
update the pinned commit and `SKILL.md` SHA-256 values. The API and Runtime refuse to load a Skill whose hash differs.

| Skill | Role |
| --- | --- |
| `website-research` | Read public websites; collect sourced facts, screenshots and interaction recordings |
| `video-direction` | Genre, promise, timed narration paired with shots; reviewer notes; fallback production route |
| `image-post` | Single image posts and 4–6 slide carousels |
| `maxsocial-motion` | Production Skill: themed Remotion component library the production Agent composes from (see below) |
| `character-sheet` | Visual Production Skill: single portrait → 3-view character sheet (`Qwen-Image 2.1 Turbo`) |
| `character-swap` | Visual Production Skill: scene-preserving video character swap (`Qwen 2.1` anchor + `MiniMax H3 Relay V3` + `HyperSwap`) |
| `motion-replicate` | Visual Production Skill: decoupled-scene motion transfer (`TARA v1.0` + cool-ivory ref gen + native 24fps 1080p delivery) |
| `video-upscale` | Visual Production Skill: `RelayVSR 2x` GPU upscale & zero-GPU native-24fps 1080p delivery packaging |

`maxsocial-motion` is pinned differently: a digest over every file in the folder plus the `SKILL.md` hash, in
`packages/shared/src/motion-skill.ts`. After editing anything under `skills/maxsocial-motion/`, run
`node scripts/pin-maxsocial-motion-skill.mjs` (CI-style check: `--check`). It is not yet published to
`maxsocial-skills`; upstream it together with the next release.
