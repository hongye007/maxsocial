'use client';

import { MarkdownMessage } from './markdown-message';

type ReplySection = { label: string; content: string };

// Keep rich content intact: tables, lists, links and code are already meaningful
// summaries. Only shorten long prose at complete sentence/paragraph boundaries.
export function replyExcerpt(content: string) {
  const text = content.trim();
  if (text.length <= 320 || /```|~~~|[|[\]<>]|^(?:\s*[-*+>] |\s*\d+[.)] |#{1,6} )/m.test(text)) return text;
  return text.split(/\n\s*\n/).map(paragraph => {
    if (paragraph.length <= 180 || paragraph.includes('`')) return paragraph;
    const sentences = paragraph.match(/[^。！？!?]+[。！？!?]+|[^。！？!?]+$/g) ?? [paragraph];
    return sentences.slice(0, 2).join('').trim();
  }).join('\n\n');
}

export function replySections(content: string): ReplySection[] {
  const text = content.trim();
  if (/^(?: {0,3})(?:```|~~~)/m.test(text)) return [{ label: '', content: text }];
  const headings = [...text.matchAll(/^#{1,6}[ \t]+([^\n]+)[ \t]*$/gm)];
  const allowed = /^(结论|摘要|当前情况|建议|下一步|Conclusion|Summary|Current state|Recommendation|Next steps?)[：:]?$/i;
  if (!headings.length || text.slice(0, headings[0].index).trim() || headings.some(item => !allowed.test(item[1].trim()))) {
    return [{ label: '', content: text }];
  }
  return headings.map((item, index) => ({
    label: item[1].trim().replace(/[：:]$/, ''),
    content: text.slice(item.index! + item[0].length, headings[index + 1]?.index).trim()
  })).filter(item => item.content);
}

/** A visible answer first; only the supporting original may be disclosed. */
export function AssistantReply({ content, summary, fullTextLabel }: { content: string; summary?: string; fullTextLabel: string }) {
  const sections = replySections(summary || content);
  const excerpts = sections.map(section => ({ ...section, excerpt: replyExcerpt(section.content) }));
  const shortened = Boolean(summary && summary !== content) || excerpts.some(section => section.excerpt !== section.content);
  return <div className="ms-assistant-reply">
    {excerpts.map((section, index) => <section className="ms-assistant-reply__section" key={index}>
      {section.label && <h3>{section.label}</h3>}
      <MarkdownMessage compact>{section.excerpt}</MarkdownMessage>
    </section>)}
    {shortened && <details className="ms-assistant-reply__original">
      <summary>{fullTextLabel}</summary>
      <MarkdownMessage compact>{content}</MarkdownMessage>
    </details>}
  </div>;
}
