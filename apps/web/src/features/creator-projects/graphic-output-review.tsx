'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Copy, Download } from 'lucide-react';
import { Button } from '../../ui/primitives';
import { fetchProjectFile } from './creator-api';
import { useCreatorCopy } from './creator-copy';
import type { CreatorFile } from './creator-files-panel';

function fileLocator(file: CreatorFile) {
  return { fileId: file.fileId, versionId: file.version.id, referenceId: file.referenceId };
}

export function GraphicOutputReview({ workspaceId, pages, caption }: {
  workspaceId: string;
  pages: CreatorFile[];
  caption?: CreatorFile;
}) {
  const ui = useCreatorCopy();
  const [index, setIndex] = useState(0);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [copy, setCopy] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const loaded: string[] = [];
    for (const file of pages) {
      void fetchProjectFile(workspaceId, fileLocator(file), controller.signal).then(blob => {
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        loaded.push(url);
        setUrls(current => ({ ...current, [file.version.id]: url }));
        setErrors(current => ({ ...current, [file.version.id]: false }));
      }).catch(() => {
        if (!controller.signal.aborted) setErrors(current => ({ ...current, [file.version.id]: true }));
      });
    }
    if (caption) {
      void fetchProjectFile(workspaceId, fileLocator(caption), controller.signal).then(blob => blob.text()).then(value => {
        if (!controller.signal.aborted) {
          setCopy(value);
          setErrors(current => ({ ...current, [caption.version.id]: false }));
        }
      }).catch(() => {
        if (!controller.signal.aborted) setErrors(current => ({ ...current, [caption.version.id]: true }));
      });
    }
    return () => {
      controller.abort();
      loaded.forEach(url => URL.revokeObjectURL(url));
    };
  }, [workspaceId, pages, caption, retry]);

  const file = pages[index]!;
  const url = urls[file.version.id];
  const { width = 1080, height = 1350 } = file.version.media;
  const pageLabel = (i: number) => ui('第 {page} 页').replace('{page}', String(i + 1));
  function navigate(next: number) { setIndex(next); }

  return <div className="cw-graphic-review">
    <section className="cw-graphic-review-gallery" aria-label={ui('成品图片')}>
      <div className="cw-graphic-review-transport">
        {pages.length > 1 ? <div role="group" aria-label={ui('轮播翻页')}>
          <Button size="sm" variant="ghost" aria-label={ui('上一页')} disabled={index === 0} onClick={() => navigate(index - 1)}><ChevronLeft aria-hidden="true" size={16}/></Button>
          <span aria-live="polite">{index + 1} / {pages.length}</span>
          <Button size="sm" variant="ghost" aria-label={ui('下一页')} disabled={index === pages.length - 1} onClick={() => navigate(index + 1)}><ChevronRight aria-hidden="true" size={16}/></Button>
        </div> : <span>{width} × {height}</span>}
        {url && <a href={url} download={file.version.filename}><Download aria-hidden="true" size={15}/>{ui('下载本页')}</a>}
      </div>
      <div className="cw-graphic-review-canvas">
        {url ? <Image priority unoptimized src={url} width={width} height={height} alt={pageLabel(index)} /> :
          errors[file.version.id] ? <div role="alert"><p>{ui('图片读取失败')}</p><Button size="sm" onClick={() => setRetry(n => n + 1)}>{ui('重试')}</Button></div> :
            <span role="status">{ui('正在加载图片…')}</span>}
      </div>
      {pages.length > 1 && <div className="cw-graphic-review-thumbs" role="group" aria-label={ui('轮播页面')}>
        {pages.map((item, i) => <button key={item.version.id} type="button"
          aria-label={pageLabel(i)} aria-current={i === index ? 'page' : undefined}
          onClick={() => navigate(i)}>
          {urls[item.version.id] && <Image unoptimized src={urls[item.version.id]!} width={56} height={70} alt="" />}
          <span>{i + 1}</span>
        </button>)}
      </div>}
    </section>
    <section className="cw-graphic-review-caption" aria-label={ui('配文')}>
      <header><h3>{ui('配文')}</h3>{copy && <Button size="sm" variant="ghost" onClick={() => {
        void navigator.clipboard.writeText(copy).then(() => setNotice(ui('已复制')), () => setNotice(ui('复制失败，可选中文本复制。')));
      }}><Copy aria-hidden="true" size={15}/>{ui('复制')}</Button>}</header>
      {notice && <span className="cw-graphic-review-notice" role="status">{notice}</span>}
      {copy ? <p className="cw-review-caption-text">{copy}</p> :
        caption && errors[caption.version.id] ? <div role="alert"><p>{ui('配文读取失败')}</p><Button size="sm" onClick={() => setRetry(n => n + 1)}>{ui('重试')}</Button></div> :
          <p className="cw-graphic-review-notice">{caption ? ui('正在加载配文…') : ui('此版本没有配文。')}</p>}
    </section>
  </div>;
}
