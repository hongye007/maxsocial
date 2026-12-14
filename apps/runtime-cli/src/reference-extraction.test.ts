import assert from 'node:assert/strict';
import ts from 'typescript';
import { referenceCompositionRoot } from './reference-extraction.js';
import { reusableVisualPinsSchema } from '@maxsocial/shared';

const root=referenceCompositionRoot([{id:'style-grid',sampleSeconds:3},{id:'object-relay',sampleSeconds:2.4}],720,960);
const result=ts.transpileModule(root,{fileName:'index.tsx',compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
assert.equal(result.diagnostics?.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,'Multiple selected assets must form valid JSX compositions.');
assert.match(root,/id="style-grid"/);assert.match(root,/id="object-relay"/);assert.match(root,/durationInFrames=\{72\}/);
assert.equal(reusableVisualPinsSchema.safeParse([{versionId:'../escape'}]).success,false,'Unscoped or traversing bundle identities cannot be materialized.');
console.log('PASS reference sample composition registration, timing and reusable-bundle identity validation.');
