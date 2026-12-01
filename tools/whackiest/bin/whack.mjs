#!/usr/bin/env node
// wHACKiest standalone CLI. Plain Node ESM; no install/build step.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {classify} from '../lib/classify.mjs';
import {PREFIXES,isGitGenerated,validateMessage} from '../lib/convention.mjs';
import {formatSuggestion} from '../lib/format.mjs';
import {GitError,readStagedChanges} from '../lib/git.mjs';
import {installHooks,runHook,uninstallHooks} from '../lib/hooks.mjs';
import {analyzeRepository} from '../lib/repository.mjs';
import {generateReadme,README_START,README_END,writeReadme} from '../lib/readme.mjs';
import {enhanceText} from '../lib/llm.mjs';

const OK=0,FAIL=1,EMPTY=2;
const HELP=`wHACKiest repository tools

Usage:
  whack suggest [--explain] [--json] [--branch <name>] [--llm]
  whack validate "<message>" | --file <path>
  whack install-hooks [--uninstall]
  whack analyze [--json]
  whack readme [--check] [--llm]
  whack hook <pre-commit|prepare-commit-msg|commit-msg> [hook args...]

Prefixes:
${Object.entries(PREFIXES).map(([name,purpose])=>`  ${name.padEnd(11)} ${purpose}`).join('\n')}
`;
function parse(argv){const flags={explain:false,json:false,check:false,llm:false,uninstall:false,branch:undefined,file:undefined},positional=[];for(let i=0;i<argv.length;i++){const a=argv[i];if(['--explain','--json','--check','--llm','--uninstall'].includes(a)){flags[a.slice(2).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=true;}else if(a==='--branch'||a==='--file'){const v=argv[++i];if(v===undefined)throw new Error(`${a} needs a value.`);flags[a.slice(2)]=v;}else if(a.startsWith('--'))throw new Error(`Unknown option ${a}.`);else positional.push(a);}return {flags,positional};}
async function suggest(flags){const staged=readStagedChanges(),result=classify(staged,{branch:flags.branch??staged.branch});if(flags.llm&&result.message){const summary={status:result.status,candidates:result.candidates.map(c=>({category:c.category,message:c.message,files:c.files,evidence:c.evidence.map(e=>e.reason)})),stats:result.stats};const enhanced=await enhanceText({kind:'commit',summary,deterministic:result.message});if(enhanced.used)result.message=enhanced.text;else process.stderr.write(`wHACKiest: LLM enhancement skipped (${enhanced.reason}); using deterministic suggestion.\n`);}if(flags.json)process.stdout.write(`${JSON.stringify(result,null,2)}\n`);else process.stdout.write(formatSuggestion(result,{explain:flags.explain}));return staged.files.length===0?EMPTY:OK;}
function validate(flags,positional){const message=flags.file?readFileSync(flags.file,'utf8'):positional.join(' ');if(isGitGenerated(message)){process.stdout.write('Git-generated message (merge, revert, fixup, squash): not checked.\n');return OK;}const result=validateMessage(message);for(const e of result.errors)process.stderr.write(`error: ${e}\n`);for(const w of result.warnings)process.stderr.write(`warning: ${w}\n`);if(result.valid)process.stdout.write(`OK: ${result.prefix} (${PREFIXES[result.prefix]})\n`);return result.valid?OK:FAIL;}
async function readme(flags){const root=process.cwd(),analysis=analyzeRepository(root),preview=generateReadme(root,{analysis});let generatedContent=null;if(flags.llm){const start=preview.content.indexOf(README_START),end=preview.content.indexOf(README_END)+README_END.length,baseline=preview.content.slice(start,end);const summary={name:analysis.name,projectType:analysis.projectType,description:analysis.description,languages:analysis.languages,frameworks:analysis.frameworks,manifests:analysis.manifests,entryPoints:analysis.entryPoints,topLevelDirectories:analysis.topLevelDirectories,scripts:analysis.scripts,environmentVariables:analysis.environmentVariables,problemStatement:analysis.problemStatement};const enhanced=await enhanceText({kind:'readme',summary,deterministic:baseline});generatedContent=enhanced.text;if(!enhanced.used)process.stderr.write(`wHACKiest: LLM enhancement skipped (${enhanced.reason}); using deterministic README.\n`);}const result=writeReadme(root,{check:flags.check,analysis,generatedContent});if(flags.check){process.stdout.write(result.changed?'README needs update.\n':'README is current.\n');return result.changed?FAIL:OK;}process.stdout.write(result.changed?`Updated ${result.file}.\n`:`${result.file} is already current.\n`);return OK;}
function analyze(flags){const r=analyzeRepository(process.cwd());if(flags.json)process.stdout.write(`${JSON.stringify(r,null,2)}\n`);else{process.stdout.write(`${r.name} | ${r.projectType}${r.monorepo?' monorepo':''}\n`);if(r.description)process.stdout.write(`${r.description}\n`);process.stdout.write(`Languages: ${r.languages.map(x=>x.name).join(', ')||'not detected'}\nFrameworks: ${r.frameworks.join(', ')||'not detected'}\nEntry points: ${r.entryPoints.join(', ')||'not detected'}\nCommands: ${r.scripts.map(s=>`${s.name} (${s.package})`).join(', ')||'not detected'}\nEnvironment names: ${r.environmentVariables.join(', ')||'not detected'}\nProblem statement: ${r.problemStatement?.path||'not found'}\n`);}return OK;}
async function main(argv){const [command='suggest',...rest]=argv;if(['help','--help','-h'].includes(command)){process.stdout.write(HELP);return OK;}if(command==='suggest'||command.startsWith('--')){const {flags}=parse(command.startsWith('--')?argv:rest);return suggest(flags);}if(command==='validate'){const {flags,positional}=parse(rest);return validate(flags,positional);}if(command==='install-hooks'){const {flags}=parse(rest),result=flags.uninstall?uninstallHooks():installHooks(process.cwd(),fileURLToPath(import.meta.url));process.stdout.write(`${flags.uninstall?'Removed':'Installed'} wHACKiest hooks in ${result.root}: ${result.hooks.join(', ')}\n`);return OK;}if(command==='analyze'){const {flags}=parse(rest);return analyze(flags);}if(command==='readme'){const {flags}=parse(rest);return readme(flags);}if(command==='hook'){const [kind,...args]=rest;return runHook(kind,args);}process.stderr.write(`Unknown command "${command}".\n\n${HELP}`);return FAIL;}
try{process.exitCode=await main(process.argv.slice(2));}catch(error){process.stderr.write(`whack: ${error instanceof GitError||error instanceof Error?error.message:error}\n`);process.exitCode=FAIL;}
