import { z } from 'zod';

export const graphicPostCapability = 'graphic_post_v1';
export const graphicPostSchema = z.object({
  style: z.enum(['warm-editorial', 'indigo-editorial', 'clean-editorial']),
  caption: z.string().trim().min(1).max(4000),
  pages: z.array(z.object({
    layout: z.enum(['cover', 'checklist', 'detail']),
    title: z.string().trim().min(1).max(52),
    eyebrow: z.string().trim().max(24).optional(),
    body: z.string().trim().min(1).max(160),
    rows: z.array(z.object({ label: z.string().trim().min(1).max(18), text: z.string().trim().min(1).max(64) }).strict()).max(4).default([]),
    visual: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('reuse'), versionId: z.string().min(1).max(128) }).strict(),
      z.object({ kind: z.literal('generate'), prompt: z.string().trim().min(20).max(720), optional: z.boolean().optional() }).strict(),
      z.object({ kind: z.literal('user'), description: z.string().trim().min(1).max(160) }).strict(),
      z.object({ kind: z.literal('none') }).strict()
    ])
  }).strict()).min(1).max(6)
}).strict();
export type GraphicPost = z.infer<typeof graphicPostSchema>;
export type GraphicPage = GraphicPost['pages'][number];

export function graphicPageCountMatches(preset: string | undefined, count: number) {
  return preset === 'single-image-v1' ? count === 1 : preset === 'carousel-v1' && count >= 4 && count <= 6;
}
