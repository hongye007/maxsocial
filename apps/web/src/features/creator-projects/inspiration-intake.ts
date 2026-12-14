import type { InspirationItemRecord } from '../../lib/api/client';
import type { Brief } from './creator-api';

type IntakeSource = Pick<InspirationItemRecord, 'title' | 'content' | 'tags' | 'platform'>;

const chineseTerms: Record<string, string> = {
  ai: 'AI', agent: '智能体', content: '内容', creator: '创作', design: '设计', image: '图像',
  marketing: '营销', model: '模型', product: '产品', publishing: '发布', social: '社媒',
  tech: '科技', video: '视频', workflow: '工作流'
};

function compact(value: string, maxLength: number) {
  return value.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function words(value: string) {
  return value.replace(/^[^\p{L}\p{N}]+/u, '').match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) ?? [];
}

export function buildInspirationProjectName(sources: IntakeSource[], locale: string) {
  const first = sources[0];
  if (locale === 'zh-CN') {
    const chineseTitle = (first?.title.match(/[\u3400-\u9fff]+/g) ?? []).join('');
    if (chineseTitle) return Array.from(chineseTitle).slice(0, 8).join('');
    const candidates = [...sources.flatMap(source => source.tags), ...words(first?.title ?? '').map(word => word.toLowerCase())];
    const translated = [...new Set(candidates.map(term => chineseTerms[term.toLowerCase()]).filter(Boolean))];
    const name = translated.reduce((result, term) => Array.from(result + term).length <= 8 ? result + term : result, '');
    return name || '灵感创作';
  }
  const titleWords = words(first?.title ?? '');
  const latinTags = sources.flatMap(source => source.tags).filter(tag => /^[a-z0-9-]+$/i.test(tag));
  const selected = titleWords.some(word => /[a-z]/i.test(word)) ? titleWords : latinTags;
  return (selected.length ? selected.slice(0, 8).join(' ') : 'Inspiration Project');
}

export function buildInspirationBrief(sources: IntakeSource[], locale: string): Brief {
  const zh = locale === 'zh-CN';
  const first = sources[0];
  const topic = sources.length === 1
    ? first?.title.trim() || (zh ? '未命名灵感项目' : 'Untitled inspiration project')
    : zh
      ? `${first?.title.trim() || '组合灵感'}等 ${sources.length} 条素材`
      : `${first?.title.trim() || 'Combined inspiration'} and ${sources.length - 1} more sources`;
  const excerpt = sources.map(source => compact(source.content, 280)).find(Boolean) ?? '';
  const tags = [...new Set(sources.flatMap(source => source.tags).filter(tag => !tag.startsWith('research:')))].slice(0, 5);
  const platforms = [...new Set(sources.map(source => source.platform).filter(Boolean))];

  return {
    successSignal: zh
      ? '形成一版观点清晰、来源可追溯，并可继续适配目标平台的内容方案。'
      : 'Produce a clear, source-traceable concept that can be adapted for the target platforms.',
    resourceNeeds: zh ? ['核对来源中的事实、引用和可用素材'] : ['Verify facts, quotes, and reusable media from every source'],
    topic,
    objective: zh ? '把所选灵感整理成一件可制作、可审阅的内容作品。' : 'Turn the selected inspiration into a producible, reviewable content project.',
    audience: '',
    coreArgument: excerpt,
    angle: tags.length
      ? (zh ? `从 ${tags.join('、')} 的关联切入。` : `Connect the material through ${tags.join(', ')}.`)
      : '',
    outline: zh
      ? ['素材中的核心现象或问题', '可验证的信息与案例', '核心判断', '给受众的结论或行动建议']
      : ['Core observation or problem', 'Verifiable evidence and examples', 'Main argument', 'Takeaway or next action'],
    platforms: ['youtube', 'tiktok'],
    format: 'video',
    language: zh ? 'zh-CN' : 'en-US',
    constraints: zh
      ? ['保留来源链接与事实边界', '无法从素材确认的信息必须标记为待核实']
      : ['Preserve source links and factual boundaries', 'Mark unsupported claims for verification'],
    openQuestions: [
      zh ? '这次内容最希望影响哪一类受众？' : 'Who should this content influence most?',
      zh ? '最重要的发布目标是什么？' : 'What is the primary publishing objective?',
      platforms.length
        ? (zh ? `是否优先适配素材来源平台（${platforms.join('、')}）？` : `Should the source platforms (${platforms.join(', ')}) be prioritized?`)
        : (zh ? '优先发布到哪些平台？' : 'Which platforms should be prioritized?')
    ]
  };
}
