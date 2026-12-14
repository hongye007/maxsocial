export const showcaseStyle = `
@font-face{font-family:Caption;src:url(caption.ttf)}
*{box-sizing:border-box}body{margin:0;font-family:Caption,sans-serif}
#root{width:720px;height:1280px;position:relative;overflow:hidden;background:#101b22;color:#f5fbf5}
.masthead{position:absolute;top:92px;left:46px;right:46px;color:#8ce8b9;font-size:24px;letter-spacing:3px;border-bottom:1px solid #3e5954;padding-bottom:22px}
.title{position:absolute;left:46px;right:46px;top:175px;margin:0;font-size:62px;line-height:1.12}
.deck{position:absolute;left:48px;right:48px;top:276px;color:#abc2bb;font-size:26px}
.viewport{position:absolute;left:44px;top:341px;width:632px;height:525px;overflow:hidden;background:#233636;border:1px solid #426258;border-radius:24px}
.viewport img,.viewport video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.source{position:absolute;top:886px;left:47px;right:47px;color:#b4c9c1;font-size:23px}
#target{position:absolute;border:4px solid #77ffc0;box-shadow:0 0 0 4px #172e25;opacity:0;border-radius:8px}
.caption{position:absolute;left:47px;top:987px;width:626px;min-height:66px;display:flex;align-items:center;gap:13px;padding:8px 15px;background:#20312f;border:1px solid #426258;border-radius:17px;color:#f5fbf5;z-index:4}
.speaker{flex:0 0 30px;width:30px;color:#a0eac3}
.caption-text{font-size:30px;line-height:1.26;max-width:550px;overflow-wrap:anywhere}
.caption-text span.read{color:#92f9bb}
.progress{position:absolute;left:47px;right:47px;top:1135px;display:grid;grid-template-columns:repeat(5,1fr);gap:9px}
.progress i{height:4px;background:#3b554f;border-radius:4px}.progress i.current{background:#92f9bb}
#closing{position:absolute;top:432px;left:48px;right:48px;font-size:57px;line-height:1.7}
`;
export const speakerIcon = '<svg class="speaker" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-4v14l-5-4H3zM15 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/></svg>';

export const briefingStyle = `
#root{background-color:#dceff6;color:#142b3a;
background-image:linear-gradient(#507c8c20 1px,transparent 1px),linear-gradient(90deg,#507c8c20 1px,transparent 1px);
background-size:48px 48px}
.masthead{color:#145655;border-color:#709ba4}
.deck,.source{color:#315967}
.viewport{background:#172b34;border-color:#547580;border-radius:12px}
#target{border-color:#cffa62;box-shadow:0 0 0 2px #1b3540}
.caption{background:#edf9fc;border-color:#709ba4;color:#152d38}
.speaker{color:#17645a}
.progress i{background:#92b9c3}.progress i.current{background:#17645a}
.chapter-rule{position:absolute;left:48px;top:319px;width:120px;height:3px;background:#17645a;transform-origin:left}
`;

export const engineeringGridStyle = `
html,body{width:720px;height:1280px}
#root{background:var(--bg);color:var(--white)}
#root>.dot-grid{z-index:-1}
#root>.frame-border{inset:8px;z-index:8}
.clip{inset:auto}
[id^="heading-"]{inset:0}
.masthead{color:var(--cyan);border-color:var(--cyan-line)}
.deck,.source{color:var(--copy)}
.viewport.detail-stage{margin:0;background:#0b151e;box-shadow:none}
.viewport.detail-stage::after{content:none}
.viewport .stage-chrome{height:30px}
.viewport .chrome-title{font-family:Caption,sans-serif;font-size:13px}
.grid-title-mark.detail-title-mark{left:48px;right:auto;top:250px;bottom:auto;width:116px}
.caption{background:var(--panel);color:var(--white);border-color:var(--cyan-line)}
.speaker{color:var(--cyan)}
.progress i{background:var(--cyan-soft)}.progress i.current{background:var(--cyan)}
#target{border-color:#7ee819}
`;

export const engineeringGridChrome = '<div class="stage-chrome" aria-hidden="true"><i class="chrome-dot red"></i><i class="chrome-dot yellow"></i><i class="chrome-dot green"></i><span class="chrome-title">官方素材</span></div>';
