import assert from 'node:assert/strict';
import React from 'react';
// The standalone tsx runner uses classic JSX for existing frontend primitives.
Object.assign(globalThis,{React});
import {renderToString} from 'react-dom/server';
import {resolveEnvironment,canPreview,getStatus} from './environment-model';
import {SaveIndicator,TaskStatus} from './environment-copy';
import {EnvironmentProvider,DeveloperOnly,EnvironmentSwitcher} from './environment-provider';
assert.equal(resolveEnvironment(undefined,'production'),'production');
assert.equal(resolveEnvironment(undefined,'development'),'development');
assert.throws(()=>resolveEnvironment('invalid','production'));
for(const actual of ['development','prototype','staging','production'] as const){
 const html=renderToString(<EnvironmentProvider environment={actual}><DeveloperOnly><button>重置演示</button></DeveloperOnly><EnvironmentSwitcher/><p>业务内容：DEMO 是用户产品名</p></EnvironmentProvider>);
 assert.equal(html.includes('环境预览模式'),canPreview(actual));
 assert.equal(html.includes('重置演示'),canPreview(actual));
 assert.ok(html.includes('DEMO 是用户产品名'));
 if(actual==='production')assert.ok(!html.includes('ms-environment-toolbar'));
}
const draft=renderToString(<EnvironmentProvider environment="production"><SaveIndicator state="saved" scope="memory"/><TaskStatus state="cancel_requested" provenance="demo"/></EnvironmentProvider>);
assert.ok(draft.replace(/<!--.*?-->/g,'').includes('已保存（草稿）'));assert.ok(draft.includes('取消中'));assert.ok(draft.includes('data-status-source="demo"'));assert.ok(!draft.includes(' · Demo'));
assert.notEqual(getStatus('publish','ready')[0],getStatus('publish','published')[0]);
assert.notEqual(getStatus('task','completed')[0],getStatus('publish','published')[0]);
assert.equal(getStatus('task','cancel_requested')[0],'取消中');
assert.equal(getStatus('save','failed')[0],'保存失败');
console.log('PASS environment configuration, production lock, user-content preservation and domain status semantics');
