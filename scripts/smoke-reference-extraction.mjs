import { spawnSync } from 'node:child_process';
for(const [pkg,file]of [['@maxsocial/api','src/creator-projects/workspace-assistant.test.ts'],['@maxsocial/api','src/creator-projects/reference-extraction.test.ts'],['@maxsocial/runtime-cli','src/reference-extraction.test.ts']]){
  const result=spawnSync('pnpm',['--filter',pkg,'exec','tsx',file],{stdio:'inherit',env:process.env});
  if(result.status!==0){process.exitCode=result.status??1;break;}
}
