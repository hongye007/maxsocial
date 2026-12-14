import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

const { API_URL: api, WEB_URL: web, VS02_FIXTURE_DIR: fixture, VS02_EVIDENCE_DIR: evidence } = process.env;
assert.ok(api && web && fixture && evidence);
for (const url of [api, web]) assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
const session = JSON.parse(await readFile(join(fixture,'stage2-session.json'),'utf8'));
const runtime = JSON.parse(await readFile(join(fixture,'stage3-runtime.json'),'utf8'));
const production = JSON.parse(await readFile(join(evidence,'result.json'),'utf8'));
const projectPath = '/workspaces/'+session.workspaceId+'/content-projects/'+production.projectId;
const headers = {authorization:'Bearer '+session.token,'Content-Type':'application/json'};
const call = async (path:string,body?:unknown,expected=body?201:200) => {
 const response=await fetch(api+projectPath+path,{method:body?'POST':'GET',
  headers:{...headers,'Idempotency-Key':randomUUID()},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));return data;
};
const initial=await call('/context');
const p=initial.project;
assert.equal(initial.githubRevisionReview.impact,null);
const final=initial.files.find(f=>f.version.id===production.finalVersionId);
assert.ok(final);
const approval=await call('/review-decisions',{
 subject:'file_version',id:final.version.id,action:'approve',contentDigest:final.version.sha256,
 dependencyDigest:final.version.dependencyDigest,expectedContextDigest:initial.viewDigest,
 expectedGeneration:p.generation,reason:'Internal test of historical approval retention'
});
const approved=await call('/context');
const brief={...p.headRevision.brief,topic:p.headRevision.brief.topic+' · 修订'};
const revision=await call('/revisions',{expectedGeneration:approved.project.generation,baseRevisionId:p.headRevisionId,
 brief,sourceIds:p.headRevision.sourceIds,reason:'Verify production impact of revised subject'});
const draft=await call('/context');
assert.deepEqual(draft.githubRevisionReview.impact.changedFields,['topic']);
assert.deepEqual(draft.githubRevisionReview.impact.changes,[{field:'topic',before:p.headRevision.brief.topic,after:brief.topic}]);
assert.equal(draft.githubRevisionReview.impact.previousRevisionId,p.headRevisionId);
assert.equal(draft.githubRevisionReview.impact.currentRevisionId,revision.revisionId);
assert.equal(draft.githubRevisionReview.impact.reviewNarration,true);
assert.equal(draft.githubRevisionReview.impact.reviewMaterials,true);
assert.equal(draft.githubRevisionReview.draft.entries.length,5);
assert.ok(draft.githubRevisionReview.draft.entries.every(entry=>!Object.hasOwn(entry,'encoded')));
await call('/revisions/'+revision.revisionId+'/confirm',{expectedGeneration:draft.project.generation,
 expectedDigest:draft.project.headRevision.contentDigest,reason:'Confirm new internal test revision'});
const current=await call('/context');
const pin=current.project.headRevision.skillSelection;
const rejected=await call('/execution-plans',{confirmedRevisionId:revision.revisionId,skillVersionId:pin.skillVersionId,
 templateVersionId:pin.templateVersionId,runtimeId:runtime.config.runtimeId,preparedProjectHandle:production.preparationId},409);
assert.match(rejected.message,/older Brief/);
const historical=current.files.find(f=>f.version.id===production.finalVersionId);
assert.equal(historical.version.sha256,final.version.sha256);
assert.ok(historical.version.decisions.some(decision=>decision.id===approval.decisionId));
assert.equal(current.tasks[0].id,production.taskId);
assert.equal(current.phase,'planning');
assert.ok(!current.preparations.some(preparation=>preparation.id===production.preparationId));
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.addInitScript(s=>{localStorage.setItem('maxsocial.authToken',s.token);localStorage.setItem('maxsocial.workspaceId',s.workspaceId);document.cookie='maxsocial-locale=zh-CN; path=/';},session);
 await page.goto(web+'/projects?projectId='+production.projectId);
 await page.getByRole('button',{name:'展开操作面板',exact:true}).click();
 const impact=page.getByRole('region',{name:'Brief 变更影响'});
 await expect(impact).toContainText('已修改：主题');
 await impact.getByText('查看修改前后',{exact:true}).click();
 await expect(impact.getByText('新值：'+brief.topic,{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'检查生产计划',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'复用上次材料为草稿',exact:true}).click();
 await expect(page.getByLabel('开场口播',{exact:true})).toHaveValue(draft.githubRevisionReview.draft.intro);
 await expect(page.getByRole('button',{name:'确认素材并准备工程',exact:true})).toBeEnabled();
 await impact.scrollIntoViewIfNeeded();
 await page.screenshot({path:join(evidence,'github-v2-brief-impact.png')});
}finally{await browser.close();}
await writeFile(join(evidence,'brief-impact-result.json'),JSON.stringify({
 projectId:production.projectId,previousRevisionId:p.headRevisionId,currentRevisionId:revision.revisionId,
 retainedFileVersionId:production.finalVersionId,retainedApprovalId:approval.decisionId,rejectedStalePreparation:true,externalPublishing:false
},null,2));
console.log('PASS Brief impact, stale preparation rejection, draft reuse and historical approval retention');
