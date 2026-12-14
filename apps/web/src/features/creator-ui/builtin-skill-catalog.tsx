'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Clapperboard, FileImage, Film, Globe, Sparkles, UserSquare2, Wand2, type LucideIcon } from 'lucide-react';
import {
  builtinSkillReleases,
  creationPresets,
  imageCreationPresetIds,
  skillRepository,
  type BuiltinSkillId,
} from '@maxsocial/shared';
import { useEffect, useState } from 'react';
import { apiRequest, getProductionSkill, type ProductionSkillState } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Drawer } from '../../ui/primitives';
import { NarrationLibrary } from './narration-library';
import { SkillPackageLibrary } from './skill-package-library';

type BuiltinSkill = {
  id: BuiltinSkillId;
  name: string;
  nameZh: string;
  tags: string[];
  revision: string;
  commit: string;
  license?: string;
  sourceUrl?: string;
  modes: { id: string; url: string }[];
  content?: string;
};

type SkillCardCopy = {
  icon: LucideIcon;
  zh: string;
  en: string;
  whenZh: string;
  whenEn: string;
  knowledgeHintZh?: string;
  knowledgeHintEn?: string;
};

const cards: Record<BuiltinSkillId, SkillCardCopy> = {
  'website-research': {
    icon: Globe,
    zh: '读取官网，浏览真实界面，整理有来源的功能资料、截图和操作录屏，并列出取材缺口。',
    en: 'Read official websites, inspect the real interface, and collect sourced facts, screenshots and interaction recordings.',
    whenZh: '新建作品时提供官网或产品链接会自动运行，也可在作品对话中随时调用。',
    whenEn: 'Runs automatically when a website or product URL is provided, or on demand inside a project.',
  },
  'video-direction': {
    icon: Clapperboard,
    zh: '写视频脚本时自动使用：先定体裁和卖点，按时长写口播，每句配一个镜头，未核实内容只进审核备注。',
    en: 'Used when writing video scripts: genre and one promise, narration fitted to the duration, one shot per line, unverified items in reviewer notes.',
    whenZh: '视频项目生成或修订脚本时自动运行，并结合内置口播结构组织开场、展开与收尾。',
    whenEn: 'Runs automatically when drafting or revising video scripts, drawing on built-in narration structures.',
    knowledgeHintZh: '含开场 / 展开 / 收尾口播结构参考',
    knowledgeHintEn: 'Includes hooks, body & ending narration structures',
  },
  'image-post': {
    icon: FileImage,
    zh: '单图配文和 4–6 页轮播图文的脚本、配图规划与独立配文制作。',
    en: 'Script, slide layout planning and separate post copy for single-image posts and 4–6 slide carousels.',
    whenZh: '选择「单图配文」或「多页轮播」图文模板时自动运行。',
    whenEn: 'Runs automatically when creating with the Single Image or Carousel image template.',
  },
  'character-sheet': {
    icon: UserSquare2,
    zh: '基于单张清晰人像与可选风格/服饰参考图，自动生成正面 + 侧面 + 背面 + 高清面部特写的人物三视图设定图。',
    en: 'Generate consistent front, side, back and close-up character sheets from a portrait and optional style/outfit reference.',
    whenZh: '在工具库「生成人物三视图」或从平台收藏点击「参考风格生三视图」时使用。',
    whenEn: 'Used in Tool Library → 3-View Sheet or via "3-view from style" on any collected video.',
  },
  'motion-replicate': {
    icon: Film,
    zh: '基于 MiniMax H3 + TARA v1.0 管线，将参考短视频的动作与镜头节奏稳定复刻到固定角色与场景中。',
    en: 'Transfer motion and camera rhythm from a reference clip onto a fixed character identity using MiniMax H3 + TARA v1.0.',
    whenZh: '在工具库「动作复刻」或从平台收藏点击「动作复刻」时自动调用。',
    whenEn: 'Used in Tool Library → Motion Transfer or via "Motion transfer" on any collected video.',
  },
  'video-upscale': {
    icon: Wand2,
    zh: '对生成视频进行 2K 高清超分、细节锐化与原生 24fps 交付封装，输出可直接发布的成片。',
    en: 'Upscale generated clips to crisp 2K with detail enhancement and native 24fps delivery encoding.',
    whenZh: '在工具库「2K 超分」或角色替换/动作复刻勾选 2K 超分时自动执行。',
    whenEn: 'Used in Tool Library → 2K Upscale or when 2K upscale is enabled on swap/motion jobs.',
  },
  'portrait-cover-design': {
    icon: Sparkles,
    zh: '覆盖 4 大视觉流派 × 16 套高定杂志与潮流 Zine 人物封面配方（极简光学、高定刊头、视觉切片、潮流拼贴），采用「无字 AI 摄影底图 + 零乱码代码矢量排版」双段合成。',
    en: '4 visual genres × 16 editorial & trendy Zine portrait cover recipes combining clean text-free AI photography with zero-garble programmatic vector typography.',
    whenZh: '在任意作品的「AI 生成封面」工作台选择 4 大流派与 16 套配方时自动调用，支持实时改字 0 成本重排版。',
    whenEn: 'Used in any work’s AI Cover Studio with 4 genres, 16 recipes, and instant zero-cost typography recompositing.',
  },
};

export function BuiltinSkillCatalog({ workspaceId }: { workspaceId: string }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [result, setResult] = useState<{ skills: BuiltinSkill[]; error?: string } | null>(null);
  const [activeSkillId, setActiveSkillId] = useState<BuiltinSkillId | 'maxsocial-motion' | null>(null);
  const [productionSkill, setProductionSkill] = useState<ProductionSkillState | null>(null);
  const [showRawSource, setShowRawSource] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<BuiltinSkill[]>(`/workspaces/${workspaceId}/builtin-skills`).then(
      (skills) => {
        if (active) setResult({ skills });
      },
      (error: Error) => {
        if (active) setResult({ skills: [], error: error.message });
      }
    );
    void getProductionSkill(workspaceId).then(state => { if (active) setProductionSkill(state); }, () => undefined);
    return () => {
      active = false;
    };
  }, [workspaceId]);

  function openSkillDrawer(id: BuiltinSkillId) {
    setActiveSkillId(id);
    setShowRawSource(false);
  }

  if (!result) return <p role="status">{zh ? '正在加载内置 Skill…' : 'Loading built-in skills…'}</p>;
  if (result.error) return <p role="alert">{zh ? '无法加载内置 Skill：' : 'Could not load built-in skills: '}{result.error}</p>;
  if (!result.skills.length) return <p className="cw-empty">{zh ? '暂无内置 Skill。' : 'No built-in skills yet.'}</p>;

  const actions = (id: BuiltinSkillId): ReactNode =>
    id === 'image-post' ? (
      imageCreationPresetIds.map((preset) => (
        <Link className="cw-asset-control" key={preset} href={'/projects?new=1&preset=' + preset}>
          {zh ? creationPresets[preset].nameZh : creationPresets[preset].nameEn}
        </Link>
      ))
    ) : id === 'character-sheet' ? (
      <Link className="cw-asset-control" href="/character-swap?tool=sheet">
        {zh ? '打开三视图工具' : 'Open 3-View Tool'}
      </Link>
    ) : id === 'motion-replicate' ? (
      <Link className="cw-asset-control" href="/character-swap?tool=motion">
        {zh ? '打开动作复刻' : 'Open Motion Transfer'}
      </Link>
    ) : id === 'video-upscale' ? (
      <Link className="cw-asset-control" href="/character-swap?tool=upscale">
        {zh ? '打开 2K 超分' : 'Open 2K Upscale'}
      </Link>
    ) : (
      <Link className="cw-asset-control" href="/projects?new=1">
        {zh ? '在作品中使用' : 'Use in a work'}
      </Link>
    );

  const visibleSkills = result.skills.filter((skill) => skill.id in cards);
  const isMotionDrawer = activeSkillId === 'maxsocial-motion';
  const activeSkill = activeSkillId && !isMotionDrawer ? visibleSkills.find((skill) => skill.id === activeSkillId) ?? null : null;
  const activeRelease = activeSkill ? builtinSkillReleases[activeSkill.id] : null;
  const activeCard = activeSkill ? cards[activeSkill.id] : null;

  return (
    <>
      <div className="cw-skill-grid">
        {productionSkill && (
          <article className="cw-skill-card" aria-labelledby="asset-motion-skill-title">
            <header>
              <span className="cw-skill-icon">
                <Sparkles size={20} aria-hidden="true" />
              </span>
              <div>
                <h2 id="asset-motion-skill-title">{zh ? '视频创作' : 'Video Production'}</h2>
                <code>
                  {productionSkill.skill.id} · v{productionSkill.skill.version}
                </code>
              </div>
            </header>
            <p>
              {zh
                ? '制作阶段按已确认脚本自动编排镜头：结合 8 套视频样式、41 种动效与配音混音，支持横竖屏自适应出片。'
                : 'Composes shots from the approved script using 8 video styles, 41 motions, sound design, and responsive aspect ratios.'}
            </p>
            <p className="cw-skill-card__hint">
              {zh
                ? `含 ${productionSkill.themes.length} 套样式 · 41 种语义动效 · 独立质检`
                : `Includes ${productionSkill.themes.length} styles · 41 motions · independent QA`}
            </p>
            <div className="cw-skill-card__footer">
              <div className="cw-asset-tags">
                <Link className="cw-asset-control" href="/projects?new=1">
                  {zh ? '在作品中使用' : 'Use in a work'}
                </Link>
              </div>
              <button
                type="button"
                className="cw-asset-control"
                onClick={() => {
                  setActiveSkillId('maxsocial-motion');
                  setShowRawSource(false);
                }}
              >
                {zh ? '查看详情' : 'Details'}
              </button>
            </div>
          </article>
        )}
        {visibleSkills.map((skill) => {
          const card = cards[skill.id];
          const Icon = card.icon;
          const release = builtinSkillReleases[skill.id];
          return (
            <article className="cw-skill-card" key={skill.id}>
              <header>
                <span className="cw-skill-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div>
                  <h2>{zh ? release.nameZh : release.nameEn}</h2>
                  <code>
                    {skill.id} · v{release.version}
                  </code>
                </div>
              </header>
              <p>{zh ? card.zh : card.en}</p>
              {card.knowledgeHintZh && (
                <p className="cw-skill-card__hint">{zh ? card.knowledgeHintZh : card.knowledgeHintEn}</p>
              )}
              <div className="cw-skill-card__footer">
                <div className="cw-asset-tags">{actions(skill.id)}</div>
                <button type="button" className="cw-asset-control" onClick={() => openSkillDrawer(skill.id)}>
                  {zh ? '查看详情' : 'Details'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <SkillPackageLibrary workspaceId={workspaceId} zh={zh} />

      <Drawer
        isOpen={Boolean((isMotionDrawer && productionSkill) || (activeSkill && activeRelease && activeCard))}
        onClose={() => setActiveSkillId(null)}
        title={isMotionDrawer ? (zh ? '视频创作' : 'Video Production') : activeRelease ? (zh ? activeRelease.nameZh : activeRelease.nameEn) : ''}
        description={
          isMotionDrawer && productionSkill
            ? `${productionSkill.skill.id} · v${productionSkill.skill.version}`
            : activeSkill && activeRelease
              ? `${activeSkill.id} · v${activeRelease.version}`
              : undefined
        }
        className="cw-skill-drawer"
      >
        {isMotionDrawer && productionSkill && (
          <div className="cw-skill-drawer__content">
            <section className="cw-skill-drawer__section">
              <h3>{zh ? '说明' : 'Overview'}</h3>
              <p>
                {zh
                  ? '制作阶段按已确认的脚本自动编排镜头：结合真实素材、主题样式、语义动效与配音混音渲染成片。受限模式组合标准组件库（更稳）；开放模式允许为单支片临时原创设计镜头组件（更自由）。成片前都经过独立验收。'
                  : 'Composes shots from the approved script at production time using real captures, film themes, semantic motions and sound design. Constrained mode composes standard components; open mode allows bespoke scene components. Every film is independently reviewed.'}
              </p>
              <dl className="cw-skill-drawer__meta">
                <div>
                  <dt>{zh ? '何时运行' : 'When it runs'}</dt>
                  <dd>{zh ? '默认开启。确认视频脚本与样式后自动用于成片制作。' : 'Enabled by default. Runs automatically once the video script and style are approved.'}</dd>
                </div>
                <div>
                  <dt>{zh ? '内置样式' : 'Built-in styles'}</dt>
                  <dd>{productionSkill.themes.map((theme) => theme.name).join(' · ')}</dd>
                </div>
              </dl>
              <div className="cw-skill-drawer__actions">
                <Link className="cw-asset-control" href="/projects?new=1">
                  {zh ? '在作品中使用' : 'Use in a work'}
                </Link>
                <Link className="cw-asset-control" href="/assets?kind=style">
                  {zh ? '查看全部样式' : 'Browse styles'}
                </Link>
                <Link className="cw-asset-control" href="/assets?kind=motion">
                  {zh ? '查看全部动效' : 'Browse motions'}
                </Link>
              </div>
            </section>
          </div>
        )}
        {activeSkill && activeRelease && activeCard && (
          <div className="cw-skill-drawer__content">
            <section className="cw-skill-drawer__section">
              <h3>{zh ? '说明' : 'Overview'}</h3>
              <p>{zh ? activeCard.zh : activeCard.en}</p>
              <dl className="cw-skill-drawer__meta">
                <div>
                  <dt>{zh ? '何时运行' : 'When it runs'}</dt>
                  <dd>{zh ? activeCard.whenZh : activeCard.whenEn}</dd>
                </div>
                <div>
                  <dt>{zh ? '锁定版本' : 'Pinned version'}</dt>
                  <dd>
                    <code>
                      v{activeRelease.version}
                      {activeSkill.commit ? ` · ${activeSkill.commit.slice(0, 8)}` : ''}
                      {activeSkill.license ? ` · ${activeSkill.license}` : ''}
                    </code>
                  </dd>
                </div>
              </dl>

              <div className="cw-skill-drawer__actions">{actions(activeSkill.id)}</div>

              <div className="cw-skill-drawer__links">
                <a
                  href={`https://github.com/${skillRepository.repository}/releases/tag/${activeSkill.id}/v${activeRelease.version}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {zh ? '查看 Skill 发布版本' : 'View Skill release'}
                </a>
                {activeSkill.sourceUrl && (
                  <a href={activeSkill.sourceUrl} target="_blank" rel="noreferrer">
                    {zh ? '查看 GitHub 源码' : 'View GitHub source'}
                  </a>
                )}
                {activeSkill.modes.map((mode) => (
                  <a key={mode.id} href={mode.url} target="_blank" rel="noreferrer">
                    {mode.id}
                  </a>
                ))}
                {activeSkill.content && (
                  <button
                    type="button"
                    className="cw-skill-drawer__source-toggle"
                    aria-expanded={showRawSource}
                    onClick={() => setShowRawSource((current) => !current)}
                  >
                    {showRawSource ? (zh ? '收起 SKILL.md 原文' : 'Hide SKILL.md source') : zh ? '查看 SKILL.md 原文' : 'View SKILL.md source'}
                  </button>
                )}
              </div>

              {showRawSource && activeSkill.content && (
                <div className="cw-skill-source" lang="zh-CN">
                  {activeSkill.content}
                </div>
              )}
            </section>

            {activeSkill.id === 'video-direction' && (
              <section className="cw-skill-drawer__section">
                <h3>{zh ? '内置知识 · 口播结构参考' : 'Built-in knowledge · Narration structures'}</h3>
                <p className="cw-skill-drawer__lead">
                  {zh
                    ? '视频编导写脚本时默认参考的开场、展开、收尾和组合方式，也可点击复制直接套用。'
                    : 'Opening, body, ending and combination patterns referenced by Video Direction when scripting.'}
                </p>
                <NarrationLibrary zh={zh} compact />
              </section>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
}
