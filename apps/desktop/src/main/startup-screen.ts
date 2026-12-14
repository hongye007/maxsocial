import { readFileSync } from 'node:fs';
import iconPath from '../../assets/startup-icon.png?asset';

const icon = readFileSync(iconPath).toString('base64');

export function startupScreenUrl(failed: boolean) {
  const title = failed ? '暂时无法打开工作区' : '正在打开工作区';
  const message = failed ? '本机服务尚未就绪，请稍后重试。' : '正在检查本机数据库和工作区服务。';
  const details = failed
    ? `<div class="actions">
        <button type="button" data-startup-action="quit">退出 MaxSocial</button>
        <button type="button" data-startup-action="retry">重新尝试</button>
      </div>`
    : `<div class="progress">
        <div class="track" role="progressbar" aria-label="工作区启动进度"><div></div></div>
        <p>服务就绪后自动进入</p>
      </div>`;

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>MaxSocial</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; grid-template-rows: 53px 1fr; background: #f4f6f5; color: #18231e; font-family: Inter, "PingFang SC", system-ui, sans-serif; }
  header { background: #fff; border-bottom: 1px solid #dfe5e1; -webkit-app-region: drag; }
  main { display: grid; place-items: center; padding: 32px 24px; text-align: center; }
  .content, .brand, .copy, .progress { display: flex; flex-direction: column; align-items: center; }
  .content { width: min(100%, 440px); gap: 20px; }
  .brand { gap: 8px; font-size: 14px; line-height: 20px; font-weight: 600; }
  .brand img { width: 56px; height: 56px; }
  .copy { gap: 8px; }
  h1, p { margin: 0; }
  h1 { font-size: 24px; line-height: 32px; }
  .copy p { color: #506059; font-size: 14px; line-height: 21px; }
  .progress { gap: 10px; color: #63716a; font-size: 12px; line-height: 18px; }
  .track { width: 208px; height: 4px; border-radius: 4px; overflow: hidden; background: #e5efe9; }
  .track div { width: 58px; height: 100%; border-radius: inherit; background: #19734c; animation: sweep 1.4s ease-in-out infinite alternate; }
  @keyframes sweep { from { transform: translateX(0); } to { transform: translateX(150px); } }
  @media (prefers-reduced-motion: reduce) {
    .track div { animation: none; margin-inline: auto; }
  }
  .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  button { min-height: 40px; padding: 9px 16px; border: 1px solid #dfe5e1; border-radius: 6px; background: #fff; color: #506059; font-weight: 600; font-family: inherit; font-size: 13px; line-height: 20px; cursor: pointer; }
  button[data-startup-action="retry"] { color: #fff; background: #19734c; border-color: #19734c; }
  button:focus-visible { outline: 2px solid #19734c; outline-offset: 2px; }
  @media (max-width: 480px) {
    main { padding-inline: 20px; }
    h1 { font-size: 21px; line-height: 28px; }
  }
</style>
</head>
<body>
  <header aria-hidden="true"></header>
  <main>
    <div class="content">
      <div class="brand"><img src="data:image/png;base64,${icon}" alt="">MaxSocial</div>
      <div class="copy" role="${failed ? 'alert' : 'status'}"><h1>${title}</h1><p>${message}</p></div>
      ${details}
    </div>
  </main>
</body>
</html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}
