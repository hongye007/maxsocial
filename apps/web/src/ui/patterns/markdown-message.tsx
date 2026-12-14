'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ComponentProps, ReactNode } from 'react';

type MarkdownMessageProps = {
  children: string;
  compact?: boolean;
};

const safeUrlPattern = /^(https?:|mailto:|tel:)/i;

export function MarkdownMessage({ children, compact = false }: MarkdownMessageProps) {
  const content = normalizeMarkdownForChat(children);

  if (!content) {
    return null;
  }

  return (
    <div className={compact ? 'ms-markdown-message ms-markdown-message--compact' : 'ms-markdown-message'}>
      <ReactMarkdown
        components={{
          a: MarkdownLink,
          code: MarkdownCode,
          pre: MarkdownPre
        }}
        remarkPlugins={[remarkGfm]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function normalizeMarkdownForChat(input: string) {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/```text[ \t]*([\s\S]*?)[ \t]*```/gi, (_match, content: string) => `\n\n${content.trim()}\n\n`)
    .replace(/(^|[\n。！？!?）)]|(?<!\d)\.)(\*\*[^*\n]{1,40}\*\*)/g, '$1\n\n$2\n\n')
    .replace(/([：:])\s*>\s*(?=\S)/g, '$1\n\n> ')
    .replace(/(\d{1,2})\.(?=\d+\s*[-–—]\s*\d+\s*秒)/g, (marker, _number: string, offset: number, source: string) =>
      offset === 0 || source[offset - 1] === '\n' ? `${marker} ` : `\n${marker} `
    )
    .replace(/-(?=`)/g, (marker, offset: number, source: string) =>
      offset === 0 || source[offset - 1] === '\n' ? `${marker} ` : `\n${marker} `
    )
    .replace(/([。！？.!?）)])(\d{1,2}\.\s*\*\*)/g, '$1\n\n$2')
    .replace(/(^|\n)(\s*\d{1,2}\.)(?=\S)/g, '$1$2 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type MarkdownAnchorProps = ComponentProps<'a'> & {
  node?: unknown;
};

type MarkdownCodeProps = ComponentProps<'code'> & {
  node?: unknown;
};

function MarkdownLink({ href, children, node, ...props }: MarkdownAnchorProps) {
  void node;

  if (!href || !safeUrlPattern.test(href)) {
    return <span>{children}</span>;
  }

  return (
    <a {...props} href={href} rel="noreferrer noopener" target="_blank">
      {children}
    </a>
  );
}

function MarkdownCode({ children, className, node, ...props }: MarkdownCodeProps) {
  void node;

  return (
    <code {...props} className={className}>
      {children}
    </code>
  );
}

function MarkdownPre({ children }: { children?: ReactNode }) {
  return <pre>{children}</pre>;
}
