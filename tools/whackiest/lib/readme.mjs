import fs from 'node:fs';
import path from 'node:path';
import { analyzeRepository } from './repository.mjs';

export const README_START='<!-- whackiest:begin -->';
export const README_END='<!-- whackiest:end -->';
const typeLabels={ai_ml:'AI/ML',fintech:'fintech',web_application:'web application',desktop:'desktop application',library:'software library',developer_tool:'developer tool'};
const bullet=(items)=>items.length?items.map(x=>`- ${x}`).join('\n'):'';
const code=(s)=>'`'+String(s).replaceAll('`','')+'`';
const pkgManager=(root)=>fs.existsSync(path.join(root,'pnpm-lock.yaml'))?'pnpm':fs.existsSync(path.join(root,'yarn.lock'))?'yarn':fs.existsSync(path.join(root,'bun.lock'))||fs.existsSync(path.join(root,'bun.lockb'))?'bun':'npm';
function contentFor(info){
  const type=typeLabels[info.projectType]||'software';
  const overview=info.description||`${info.name} is a ${type} project.`;
  const sections=[`## Project overview\n\n${overview}`];
  if(info.languages.length)sections.push(`### Languages and frameworks\n\n${[...info.languages.map(x=>x.name),...info.frameworks].filter((x,i,a)=>a.indexOf(x)===i).join(', ')}`);
  if(info.problemStatement)sections.push(`### Problem statement\n\nSource: ${code(info.problemStatement.path)}\n\n${info.problemStatement.summary||''}`.trim());
  if(info.projectType==='ai_ml'){
    const model=info.topLevelDirectories.some(x=>/model|weights|checkpoint/i.test(x))||info.frameworks.some(x=>/ML framework/.test(x));
    const datasets=info.topLevelDirectories.some(x=>/data|dataset/i.test(x));
    const evaluation=info.scripts.some(x=>/eval|metric|benchmark/i.test(x.name))||info.entryPoints.some(x=>/eval|metric|benchmark/i.test(x));
    const parts=[]; if(model)parts.push('Model code, checkpoints, or ML framework references were detected in the repository. Document model version and inference/training details here.');if(datasets)parts.push(`Data-related repository folders: ${info.topLevelDirectories.filter(x=>/data|dataset/i.test(x)).map(code).join(', ')}.`);if(evaluation)parts.push('Evaluation or benchmark entry points were detected; document datasets, metrics, and evaluation commands alongside those scripts.');if(parts.length)sections.push(`### Models, datasets and evaluation\n\n${parts.join('\n\n')}`);
  } else if(info.projectType==='fintech') {
    const flow=/payment|transaction|bank|invoice|ledger/i.test(`${info.description||''} ${info.problemStatement?.summary||''} ${info.topLevelDirectories.join(' ')}`);
    const security=info.topLevelDirectories.some(x=>/auth|security|crypto|identity/i.test(x))||info.environmentVariables.some(x=>/KEY|SECRET|TOKEN|AUTH/i.test(x));
    if(flow)sections.push(`### Financial workflow\n\nThe repository references a financial workflow. Document transaction states, validation, failure handling, and reconciliation using the implementation details in the relevant source files.`);
    if(security)sections.push(`### Security considerations\n\nAuthentication or secret configuration is present. Explain access controls, sensitive data handling, and audit behavior without publishing secret values.`);
  } else if(info.projectType==='web_application'||info.projectType==='desktop') {
    const parts=[]; if(info.entryPoints.length)parts.push(`Entry points: ${info.entryPoints.map(code).join(', ')}.`);if(info.topLevelDirectories.length)parts.push(`Main repository areas: ${info.topLevelDirectories.map(code).join(', ')}.`);if(parts.length)sections.push(`### Features and architecture\n\n${parts.join(' ')}`);
  } else if(info.projectType==='developer_tool'||info.projectType==='library') {
    const integrations=info.frameworks.filter(x=>/Model Context Protocol|Express|Tauri|Next.js/.test(x));
    if(integrations.length)sections.push(`### Integrations\n\nDetected integrations: ${integrations.join(', ')}.`);
    if(info.projectType==='library'&&info.entryPoints.length)sections.push(`### Public entry points\n\n${bullet(info.entryPoints.map(code))}`);
  }
  const manager=pkgManager(info.root), install=manager==='npm'?'npm install':manager==='yarn'?'yarn install':manager==='bun'?'bun install':'pnpm install';
  if(info.manifests.length)sections.push(`### Installation\n\n\`\`\`sh\n${install}\n\`\`\``);
  const scriptCommand=s=>{if(s.package==='package.json')return `${manager==='npm'?'npm run':manager==='bun'?'bun run':manager} ${s.name}`;const folder=path.posix.dirname(s.package);if(manager==='pnpm')return s.packageName?`pnpm --filter ${s.packageName} run ${s.name}`:`pnpm --dir ${folder} run ${s.name}`;if(manager==='yarn')return s.packageName?`yarn workspace ${s.packageName} run ${s.name}`:`yarn --cwd ${folder} run ${s.name}`;if(manager==='bun')return s.packageName?`bun --filter ${s.packageName} run ${s.name}`:`bun --cwd ${folder} run ${s.name}`;return s.packageName?`npm run ${s.name} --workspace=${s.packageName}`:`npm --prefix ${folder} run ${s.name}`;};
  if(info.scripts.length)sections.push(`### Commands\n\n${bullet(info.scripts.slice(0,16).map(s=>`${code(scriptCommand(s))} — ${code(s.command)}`))}`);
  if(info.environmentVariables.length)sections.push(`### Configuration\n\nEnvironment variable names found in source/config examples (values are never copied): ${info.environmentVariables.map(code).join(', ')}.`);
  if(info.topLevelDirectories.length)sections.push(`### Repository layout\n\n${bullet(info.topLevelDirectories.map(code))}`);
  return `${README_START}\n${sections.join('\n\n')}\n${README_END}`;
}

export function generateReadme(root=process.cwd(),{analysis=analyzeRepository(root),generatedContent=null}={}){
  const file=path.join(root,'README.md');let prior='';try{prior=fs.readFileSync(file,'utf8')}catch{}
  const generated=generatedContent||contentFor(analysis);if(!generated.includes(README_START)||!generated.includes(README_END))throw new Error('Generated README section is missing its managed markers.');const a=prior.indexOf(README_START),b=prior.indexOf(README_END);
  if(a>=0&&b>a)return {file,content:prior.slice(0,a)+generated+prior.slice(b+README_END.length),changed:prior.slice(0,a)+generated+prior.slice(b+README_END.length)!==prior,analysis};
  const content=prior.trim()?`${prior.trim()}\n\n${generated}\n`:`# ${analysis.name}\n\n${generated}\n`;
  return {file,content,changed:content!==prior,analysis};
}

export function writeReadme(root=process.cwd(),options={}){const result=generateReadme(root,options);if(!options.check&&result.changed)fs.writeFileSync(result.file,result.content);return result;}
