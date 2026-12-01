#!/usr/bin/env node
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {analyzeRepository} from '../lib/repository.mjs';
import {generateReadme,README_START,README_END,writeReadme} from '../lib/readme.mjs';
import {enhanceText} from '../lib/llm.mjs';

const root=process.env.GITHUB_WORKSPACE||process.cwd();
const output=process.env.GITHUB_OUTPUT;
const analysis=analyzeRepository(root),preview=generateReadme(root,{analysis});
let generatedContent=null;
if(process.env.WHACK_USE_LLM==='true'){
  const baseline=preview.content.slice(preview.content.indexOf(README_START),preview.content.indexOf(README_END)+README_END.length);
  const summary={name:analysis.name,projectType:analysis.projectType,description:analysis.description,languages:analysis.languages,frameworks:analysis.frameworks,manifests:analysis.manifests,entryPoints:analysis.entryPoints,topLevelDirectories:analysis.topLevelDirectories,scripts:analysis.scripts,environmentVariables:analysis.environmentVariables,problemStatement:analysis.problemStatement};
  const enhanced=await enhanceText({kind:'readme',summary,deterministic:baseline});generatedContent=enhanced.text;if(!enhanced.used)console.warn(`Optional LLM enhancement skipped (${enhanced.reason}); deterministic generation remains active.`);
}
const result=writeReadme(root,{analysis,generatedContent});
if(output)fs.appendFileSync(output,`changed=${result.changed}\n`);
console.log(result.changed?'README managed section updated.':'README is already current.');
if(result.changed&&(process.env.WHACK_COMMIT_README||'true')==='true'){
  execFileSync('git',['config','user.name',process.env.WHACK_GIT_USER_NAME||'github-actions[bot]'],{cwd:root});
  execFileSync('git',['config','user.email',process.env.WHACK_GIT_USER_EMAIL||'41898282+github-actions[bot]@users.noreply.github.com'],{cwd:root});
  execFileSync('git',['commit','--only','-m','scribble: update project documentation','--','README.md'],{cwd:root,stdio:'inherit'});
  if((process.env.WHACK_PUSH_README||'true')==='true'){
    const branch=process.env.GITHUB_REF_NAME||execFileSync('git',['branch','--show-current'],{cwd:root,encoding:'utf8'}).trim();
    if(!branch)throw new Error('Cannot determine the branch to push the generated README to.');
    execFileSync('git',['push','origin',`HEAD:${branch}`],{cwd:root,stdio:'inherit'});
  }
}
