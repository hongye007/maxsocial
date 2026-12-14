import type { Media } from './asset-preview';

export const MEDIA_CATEGORIES = [
  ['all', '全部素材', 'All'],
  ['character', '人物资产', 'Characters'],
  ['footage', '视频素材', 'Videos'],
  ['brand_media', '产品与场景', 'Products & Scenes'],
  ['audio', '音频 / BGM', 'Audio / BGM'],
] as const;

export type MediaCategoryFilter = (typeof MEDIA_CATEGORIES)[number][0];
export type ConcreteMediaCategory = Exclude<MediaCategoryFilter, 'all'>;

export type MediaSubTag =
  // character
  | 'portrait'
  | 'makeup_ref'
  | 'pose_template'
  | 'three_view'
  | 'lookbook_ref'
  | 'outfit_item'
  // footage
  | 'ref_video'
  | 'live_clip'
  | 'ai_output'
  | 'upscaled_delivery'
  // brand_media
  | 'product'
  | 'scene_bg'
  | 'brand_overlay'
  // audio
  | 'voice_sample'
  | 'voiceover'
  | 'bgm_sfx';

export interface SubTagDef {
  id: MediaSubTag;
  category: ConcreteMediaCategory;
  cn: string;
  en: string;
}

export const MEDIA_SUB_TAGS: Record<ConcreteMediaCategory, readonly SubTagDef[]> = {
  character: [
    { id: 'portrait', category: 'character', cn: '人像', en: 'Portrait' },
    { id: 'makeup_ref', category: 'character', cn: '定妆照', en: 'Styling Ref' },
    { id: 'pose_template', category: 'character', cn: '构图母版', en: 'Pose Template' },
    { id: 'three_view', category: 'character', cn: '三视图', en: '3-View Sheet' },
    { id: 'lookbook_ref', category: 'character', cn: '穿搭 / 参考图', en: 'Lookbook Ref' },
    { id: 'outfit_item', category: 'character', cn: '服装单品', en: 'Outfit Item' },
  ],
  footage: [
    { id: 'ref_video', category: 'footage', cn: '参考视频', en: 'Ref Video' },
    { id: 'live_clip', category: 'footage', cn: '实拍原片', en: 'Live Clip' },
    { id: 'ai_output', category: 'footage', cn: 'AI 成片', en: 'AI Output' },
    { id: 'upscaled_delivery', category: 'footage', cn: '超分 / 交付片', en: 'Upscaled / Delivery' },
  ],
  brand_media: [
    { id: 'product', category: 'brand_media', cn: '产品图', en: 'Product' },
    { id: 'scene_bg', category: 'brand_media', cn: '场景 / 背景', en: 'Scene / BG' },
    { id: 'brand_overlay', category: 'brand_media', cn: '品牌 / 贴片', en: 'Brand / Overlay' },
  ],
  audio: [
    { id: 'voice_sample', category: 'audio', cn: '音色样本', en: 'Voice Sample' },
    { id: 'voiceover', category: 'audio', cn: '配音 / 口播', en: 'Voiceover' },
    { id: 'bgm_sfx', category: 'audio', cn: 'BGM / 音效', en: 'BGM / SFX' },
  ],
};

export const ALL_SUB_TAG_MAP: Record<MediaSubTag, SubTagDef> = Object.values(MEDIA_SUB_TAGS)
  .flat()
  .reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<MediaSubTag, SubTagDef>);

export interface AssetTaxonomyOverride {
  subTag?: MediaSubTag;
  characterGroup?: string;
}

export type AssetTaxonomyOverrideMap = Record<string, AssetTaxonomyOverride>;

const STORAGE_PREFIX = 'maxsocial:asset-taxonomy:v1:';

export function loadTaxonomyOverrides(workspaceId: string): AssetTaxonomyOverrideMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as AssetTaxonomyOverrideMap) : {};
  } catch {
    return {};
  }
}

export function saveTaxonomyOverrides(workspaceId: string, map: AssetTaxonomyOverrideMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${workspaceId}`, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

type AssetProvenance = {
  mediaCategory?: string;
  mediaSubTag?: string;
  characterGroup?: string;
  sourceKind?: string;
  tool?: string;
};

function readProvenance(file: Media): AssetProvenance {
  return ((file.version as { provenance?: AssetProvenance | null }).provenance ?? {}) as AssetProvenance;
}

export function inferMediaCategory(file: Media, overrides?: AssetTaxonomyOverrideMap): ConcreteMediaCategory {
  const ov = overrides?.[file.versionId];
  if (ov?.subTag && ALL_SUB_TAG_MAP[ov.subTag]) {
    return ALL_SUB_TAG_MAP[ov.subTag].category;
  }
  const prov = readProvenance(file);
  if (prov.mediaSubTag && prov.mediaSubTag in ALL_SUB_TAG_MAP) {
    return ALL_SUB_TAG_MAP[prov.mediaSubTag as MediaSubTag].category;
  }
  const raw = prov.mediaCategory;
  if (raw === 'character' || raw === 'footage' || raw === 'brand_media' || raw === 'audio') return raw;
  if (file.version.contentType.startsWith('audio/')) return 'audio';
  if (file.version.contentType.startsWith('video/')) return 'footage';
  return 'brand_media';
}

export function inferMediaSubTag(file: Media, overrides?: AssetTaxonomyOverrideMap): MediaSubTag {
  const ov = overrides?.[file.versionId];
  if (ov?.subTag && ALL_SUB_TAG_MAP[ov.subTag]) return ov.subTag;

  const prov = readProvenance(file);
  if (prov.mediaSubTag && prov.mediaSubTag in ALL_SUB_TAG_MAP) {
    return prov.mediaSubTag as MediaSubTag;
  }

  const cat = inferMediaCategory(file, overrides);
  const name = file.version.filename.toLowerCase();

  if (cat === 'character') {
    if (
      name.includes('pose-template') ||
      name.includes('pose_template') ||
      name.includes('母版') ||
      name.includes('构图模板')
    ) {
      return 'pose_template';
    }
    if (
      name.includes('motion-ref-') ||
      name.includes('motion_ref') ||
      name.includes('定妆') ||
      name.includes('makeup')
    ) {
      return 'makeup_ref';
    }
    if (
      name.includes('character_sheet') ||
      name.includes('sheet') ||
      name.includes('_sht_') ||
      name.includes('sht_') ||
      name.includes('三视图') ||
      /[-_](黑毛衣|米色|黑短|白裙|穿搭|造型|三视)/u.test(file.version.filename)
    ) {
      return 'three_view';
    }
    if (name.includes('_ref') || name.includes('lookbook') || name.includes('参考图')) {
      return 'lookbook_ref';
    }
    if (name.includes('outfit') || name.includes('服装') || name.includes('单品')) {
      return 'outfit_item';
    }
    return 'portrait';
  }

  if (cat === 'footage') {
    if (name.includes('upscale') || name.includes('2k') || name.includes('1080p') || name.includes('delivery') || name.includes('超分')) {
      return 'upscaled_delivery';
    }
    if (
      name.includes('character_swap') ||
      name.includes('csw_') ||
      name.includes('motion_transfer') ||
      name.includes('motion_replicate') ||
      name.includes('tara') ||
      name.includes('_out.')
    ) {
      return 'ai_output';
    }
    if (name.includes('实拍') || name.includes('口播') || name.includes('live')) {
      return 'live_clip';
    }
    return 'ref_video';
  }

  if (cat === 'brand_media') {
    if (name.includes('scene') || name.includes('bg') || name.includes('背景') || name.includes('场景')) {
      return 'scene_bg';
    }
    if (name.includes('logo') || name.includes('brand') || name.includes('贴片') || name.includes('封面')) {
      return 'brand_overlay';
    }
    return 'product';
  }

  // audio
  if (name.includes('clone') || name.includes('sample') || name.includes('音色')) {
    return 'voice_sample';
  }
  if (name.includes('tts') || name.includes('voiceover') || name.includes('口播') || name.includes('配音')) {
    return 'voiceover';
  }
  return 'bgm_sfx';
}

export function subTagLabel(subTag: MediaSubTag, text: (cn: string, en: string) => string): string {
  const def = ALL_SUB_TAG_MAP[subTag];
  return def ? text(def.cn, def.en) : subTag;
}

export function inferCharacterGroupName(file: Media, overrides?: AssetTaxonomyOverrideMap): string {
  const ov = overrides?.[file.versionId]?.characterGroup?.trim();
  if (ov) return ov;

  const prov = readProvenance(file);
  if (prov.characterGroup?.trim()) return prov.characterGroup.trim();

  const stem = file.version.filename.replace(/\.[^.]+$/u, '').trim();
  if (/^character_sheet[-_]/iu.test(stem)) {
    return stem;
  }

  // Normalize common suffixes like "苏瑶原版", "苏瑶-黑毛衣", "苏瑶_三视图" -> "苏瑶"
  const beforeDash = stem.split(/[-_·\s]+/u)[0]?.trim() || stem;
  const cleaned = beforeDash.replace(/(原版|原图|正脸|正面|特写|人像|三视图|参考图|定妆)$/u, '').trim();
  return cleaned || stem;
}

export interface CharacterGroup {
  name: string;
  primary: Media;
  portraits: Media[];
  sheets: Media[];
  others: Media[];
  all: Media[];
  latestCreatedAt: string;
}

export function groupCharacterAssets(
  files: Media[],
  overrides?: AssetTaxonomyOverrideMap
): CharacterGroup[] {
  const buckets = new Map<string, Media[]>();
  for (const file of files) {
    const groupName = inferCharacterGroupName(file, overrides);
    const list = buckets.get(groupName);
    if (list) list.push(file);
    else buckets.set(groupName, [file]);
  }

  const groups: CharacterGroup[] = [];
  for (const [name, list] of buckets.entries()) {
    const sorted = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const portraits: Media[] = [];
    const sheets: Media[] = [];
    const others: Media[] = [];
    for (const f of sorted) {
      const tag = inferMediaSubTag(f, overrides);
      if (tag === 'portrait') portraits.push(f);
      else if (tag === 'three_view') sheets.push(f);
      else others.push(f);
    }
    const primary = portraits[0] ?? sheets[0] ?? sorted[0];
    groups.push({
      name,
      primary,
      portraits,
      sheets,
      others,
      all: sorted,
      latestCreatedAt: sorted[0].createdAt,
    });
  }

  return groups.sort((a, b) => b.latestCreatedAt.localeCompare(a.latestCreatedAt));
}
