// Deterministic repository analyzer used by the README generator.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SKIP = new Set(['.git','node_modules','.pnpm-store','dist','build','target','coverage','.next','.turbo','.vite','vendor','.venv','venv']);
const SOURCE = new Set(['.ts','.tsx','.js','.jsx','.mjs','.cjs','.py','.go','.rs','.java','.kt','.cs','.php','.rb','.swift','.vue','.svelte','.html','.css','.scss','.sql','.sh']);
const MANIFESTS = ['package.json','pnpm-workspace.yaml','pyproject.toml','requirements.txt','Cargo.toml','go.mod','pom.xml','build.gradle','build.gradle.kts','Gemfile','composer.json'];
const text = (p) => { try { return fs.readFileSync(p,'utf8'); } catch { return ''; } };
const norm = (p) => p.split(path.sep).join('/');

function walk(root, dir='', out=[]) {
  if (out.length >= 8000 || dir.split(path.sep).length > 6) return out;
  let entries; try { entries=fs.readdirSync(path.join(root,dir),{withFileTypes:true}); } catch { return out; }
  for (const e of entries) {
    if (SKIP.has(e.name) || e.name==='.env' || e.name.startsWith('.') && e.name!=='.env.example') continue;
    const rel=path.join(dir,e.name);
    if(e.isDirectory()) walk(root,rel,out);
    else if(SOURCE.has(path.extname(e.name).toLowerCase()) || /^(README|PROBLEM|CHALLENGE|HACKATHON|CONTRIBUTING|CHANGELOG)([._-].*)?\.(md|txt)$/i.test(e.name) || MANIFESTS.includes(e.name) || e.name==='.env.example') out.push(rel);
    if(out.length>=8000) break;
  }
  return out;
}

function title(s='') { return s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[-_.]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase()); }
function packageInfo(root, files) {
  const packages=[];
  for(const f of files.filter(x=>path.basename(x)==='package.json').slice(0,80)) {
    try { const p=JSON.parse(text(path.join(root,f))); if(p.name||p.description||p.scripts) packages.push({path:norm(f),name:p.name||null,description:p.description||null,scripts:p.scripts||{},workspaces:Boolean(p.workspaces),dependencies:{...(p.dependencies||{}),...(p.devDependencies||{})}}); } catch { /* malformed manifest is reported by absence */ }
  }
  return packages;
}
function problemStatement(root, files) {
  const candidates=files.filter(f=>/^(PROBLEM|CHALLENGE|HACKATHON|.*problem.*|.*challenge.*|.*brief.*|.*statement.*)\.(md|txt)$/i.test(path.basename(f)));
  const p=candidates[0]; if(!p)return null;
  const content=text(path.join(root,p)).replace(/^```[\s\S]*?```/gm,'').trim();
  const summary=content.split(/\r?\n/).map(x=>x.replace(/^#+\s*/,'').trim()).find(x=>x.length>30);
  return {path:norm(p),summary:summary?.slice(0,500)||null};
}
function readmeSummary(root,files){const f=files.find(x=>x==='README.md'||x==='readme.md');if(!f)return null;const raw=text(path.join(root,f)).replace(/^<!--[^]*?-->/gm,'').replace(/^\s*#+.*$/gm,'').replace(/!\[[^\]]*\]\([^)]*\)/g,'').trim();const paragraph=raw.split(/\r?\n\s*\r?\n/).map(x=>x.replace(/\r?\n/g,' ').trim()).find(x=>x.length>40&&!/^https?:/.test(x));return paragraph?.slice(0,600)||null;}

export function analyzeRepository(root=process.cwd()) {
  root=fs.realpathSync(root);
  const files=walk(root).map(norm);
  const thisTool=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),toolRelative=path.relative(root,thisTool).split(path.sep).join('/');
  const identityFiles=files.filter(f=>toolRelative==='.'||toolRelative.startsWith('../')||f!==toolRelative&&!f.startsWith(`${toolRelative}/`));
  const packages=packageInfo(root,identityFiles);
  const manifests=MANIFESTS.filter(m=>identityFiles.some(f=>path.basename(f)===m));
  const extCount=new Map(); for(const f of identityFiles){const ext=path.extname(f).toLowerCase();if(SOURCE.has(ext))extCount.set(ext,(extCount.get(ext)||0)+1);}
  const languages=[...extCount.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([extension,count])=>({name:({'.ts':'TypeScript','.tsx':'TypeScript/React','.js':'JavaScript','.jsx':'JavaScript/React','.mjs':'JavaScript','.py':'Python','.go':'Go','.rs':'Rust','.java':'Java','.kt':'Kotlin','.cs':'C#','.php':'PHP','.rb':'Ruby','.swift':'Swift','.vue':'Vue','.svelte':'Svelte','.html':'HTML','.css':'CSS','.scss':'SCSS','.sql':'SQL','.sh':'Shell'})[extension]||extension,files:count}));
  const deps=new Set(packages.flatMap(p=>Object.keys(p.dependencies)));
  const projectFiles=identityFiles.filter(f=>!/(^|\/)(test|tests|__tests__|fixtures?|__mocks__)\//i.test(f)&&!/(\.|_)(test|spec)\.[^.]+$/i.test(f));
  const all=projectFiles.filter(f=>SOURCE.has(path.extname(f).toLowerCase())).slice(0,160).map(f=>text(path.join(root,f)).slice(0,10000)).join('\n');
  const statement=problemStatement(root,files),readmeFacts=readmeSummary(root,files);
  const manifestText=files.filter(f=>MANIFESTS.includes(path.basename(f))).slice(0,100).map(f=>text(path.join(root,f)).slice(0,15000)).join('\n');
  const names=projectFiles.join('\n').toLowerCase(), projectText=(packages.map(p=>p.description||'').join('\n')+'\n'+(statement?.summary||'')+'\n'+(readmeFacts||'')).toLowerCase(), manifestScan=manifestText.toLowerCase();
  const mlImport=/\b(?:import\s+(?:torch|tensorflow|sklearn|transformers)|from\s+(?:torch|tensorflow|sklearn|transformers)\s+import)\b/i.test(all);
  const mlSignal=/(^|\/)(ml|ai|models?|datasets?|training|inference)\//i.test(names)||/\.ipynb\b/i.test(names)||/\b(machine learning|artificial intelligence|model training|\bai\/ml\b)\b/i.test(projectText)||mlImport||[...deps].some(d=>/^(torch|tensorflow|scikit-learn|transformers|xgboost|lightgbm|onnxruntime)$/.test(d))||/\b(torch|tensorflow|scikit-learn|transformers)\b/i.test(manifestScan);
  const frameworks=[];
  const add=(condition,name)=>{if(condition&&!frameworks.includes(name))frameworks.push(name);};
  add(packages.length>0,'Node.js'); add(deps.has('react'),'React'); add(deps.has('@tauri-apps/api')||/tauri\.conf\.json/.test(names),'Tauri'); add(deps.has('vite'),'Vite'); add(deps.has('next'),'Next.js'); add(deps.has('express'),'Express'); add(deps.has('fastify'),'Fastify'); add(deps.has('@modelcontextprotocol/sdk'),'Model Context Protocol');
  add(/\b(django|fastapi|flask)\b/.test(manifestScan),'Python web framework');
  add(mlImport||[...deps].some(d=>/^(torch|tensorflow|scikit-learn|transformers|xgboost|lightgbm|onnxruntime)$/.test(d))||/\b(torch|tensorflow|scikit-learn|transformers)\b/.test(manifestScan),'ML framework');
  const projectType=mlSignal?'ai_ml':deps.has('@tauri-apps/api')||/src-tauri\//.test(names)||/\btauri\b/.test(manifestScan)?'desktop':/\b(transaction|fintech|payment|banking)\b/i.test(projectText)||/(^|\/)(payments?|transactions?|banking|fintech)\//i.test(names)?'fintech':deps.has('react')||deps.has('next')||deps.has('vue')||deps.has('svelte')||/\.(html|tsx|jsx)$/.test(names)?'web_application':manifests.includes('Cargo.toml')&&files.some(f=>/src\/lib\.rs$/.test(f))?'library':'developer_tool';
  const scripts=packages.flatMap(p=>Object.entries(p.scripts).map(([name,command])=>({package:p.path,packageName:p.name,name,command}))).slice(0,60);
  const entryPoints=identityFiles.filter(f=>/(^|\/)(main|index|server|app|cli)\.(ts|tsx|js|mjs|py|go|rs)$/i.test(f)||/(^|\/)src-tauri\/src\/main\.rs$/i.test(f)).slice(0,40);
  const envNames=new Set();
  for(const f of identityFiles.filter(x=>path.basename(x)==='.env.example')) for(const m of text(path.join(root,f)).matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=/gm))envNames.add(m[1]);
  for(const m of all.matchAll(/(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]+)|(?:getenv|env)\(\s*["']([A-Z][A-Z0-9_]+)["']\s*\)/g))envNames.add(m[1]||m[2]);
  const rootDirs=fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&!SKIP.has(e.name)&&!e.name.startsWith('.')).map(e=>e.name).slice(0,25);
  const projectName=packages.find(p=>p.path==='package.json')?.name||path.basename(root);
  const description=packages.find(p=>p.path==='package.json')?.description||statement?.summary||readmeFacts||null;
  return {root,name:title(projectName),description,projectType,monorepo:manifests.includes('pnpm-workspace.yaml')||packages.length>1||packages.some(p=>p.workspaces),languages,frameworks,manifests,entryPoints,topLevelDirectories:rootDirs,scripts,environmentVariables:[...envNames].sort(),problemStatement:statement,packageCount:packages.length,sourceFileCount:identityFiles.filter(f=>SOURCE.has(path.extname(f).toLowerCase())).length};
}
