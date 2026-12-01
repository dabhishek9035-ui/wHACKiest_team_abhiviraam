import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import { execFileSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { stdin,stdout } from 'node:process';
import { fileURLToPath } from 'node:url';
import { classify } from './classify.mjs';
import { PREFIX_NAMES, isGitGenerated, validateMessage } from './convention.mjs';
import { formatSuggestion } from './format.mjs';
import { repositoryRoot,readStagedChanges } from './git.mjs';

const MARK='wHACKIEST_HOOK_V1';
function git(args,cwd){return execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
function hooksDir(root){const p=git(['rev-parse','--git-path','hooks'],root);return path.isAbsolute(p)?p:path.resolve(root,p);}
function shquote(s){return `'${s.replaceAll("'",`'\\''`)}'`;}
function hookScript(kind,relative){return `#!/bin/sh\n# ${MARK}\nHOOK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit $?\nBACKUP="$HOOK_DIR/${kind}.whackiest-backup"\nif [ -x "$BACKUP" ]; then\n  "$BACKUP" "$@" || exit $?\nfi\nROOT=$(git rev-parse --show-toplevel) || exit $?\nexec node "$ROOT"/${shquote(relative)} hook ${kind} "$@"\n`;}
const names=['pre-commit','prepare-commit-msg','commit-msg'];

export function installHooks(cwd=process.cwd(),toolFile=fileURLToPath(new URL('../bin/whack.mjs',import.meta.url))){
  const root=repositoryRoot(cwd),dir=hooksDir(root),rel=path.relative(root,toolFile).split(path.sep).join('/');fs.mkdirSync(dir,{recursive:true});const installed=[];
  for(const name of names){const target=path.join(dir,name),backup=`${target}.whackiest-backup`;if(fs.existsSync(target)&&!fs.readFileSync(target,'utf8').includes(MARK)&&fs.existsSync(backup))throw new Error(`Refusing to overwrite existing backup ${backup}.`);}
  for(const name of names){const target=path.join(dir,name),backup=`${target}.whackiest-backup`;const old=fs.existsSync(target)?fs.readFileSync(target,'utf8'):'';
    if(old.includes(MARK)){installed.push(name);continue;}
    if(old)fs.renameSync(target,backup);
    const script=hookScript(name,rel);fs.writeFileSync(target,script,{mode:0o755});try{fs.chmodSync(target,0o755)}catch{}installed.push(name);
  }
  return {root,hooks:installed};
}
export function uninstallHooks(cwd=process.cwd()){
  const root=repositoryRoot(cwd),dir=hooksDir(root),removed=[];
  for(const name of names){const target=path.join(dir,name),backup=`${target}.whackiest-backup`;if(!fs.existsSync(target))continue;const source=fs.readFileSync(target,'utf8');if(!source.includes(MARK))continue;fs.rmSync(target);if(fs.existsSync(backup))fs.renameSync(backup,target);removed.push(name);}
  return {root,hooks:removed};
}
function skipHooks(root){if(process.env.WHACK_SKIP_HOOKS==='1')return true;try{return git(['config','--bool','whack.skipHooks'],root)==='true'}catch{return false;}}
function loadResult(root){const staged=readStagedChanges({cwd:root});return {staged,result:classify(staged,{branch:staged.branch})};}
function pendingFile(root){const p=git(['rev-parse','--git-path','whackiest-pending'],root);return path.isAbsolute(p)?p:path.resolve(root,p);}
function amendFile(root){const p=git(['rev-parse','--git-path','whackiest-amend'],root);return path.isAbsolute(p)?p:path.resolve(root,p);}
function fingerprint(root){const bytes=execFileSync('git',['diff','--cached','--binary','--no-ext-diff','--no-textconv','--'],{cwd:root,stdio:['ignore','pipe','pipe'],maxBuffer:64*1024*1024});return createHash('sha256').update(bytes).digest('hex');}
function out(text=''){stdout.write(text.endsWith('\n')?text:`${text}\n`);}
function showSplit(result){out('Split plan (the commit was cancelled; the index and working tree are unchanged):');if(!result.splitSuggested){out('The mixed evidence is within one or more files, so split by hunks instead of paths.');out('  git reset');for(const group of result.groups)out(`  git add -p -- ${group.files.map(shquote).join(' ')}`);}else for(const group of result.groups){const c=result.candidates.find(x=>x.category===group.category);if(!c)continue;out(`\n${c.message}`);for(const file of group.files)out(`  ${file}`);out(`Start this commit with:\n  git reset\n  git add -- ${group.files.map(shquote).join(' ')}`);}out('\n`git reset` only unstages changes; it leaves working files intact. After each commit, stage the next category and run whack suggest again.');}
async function ask(prompt){const rl=readline.createInterface({input:stdin,output:stdout});try{return (await rl.question(prompt)).trim().toLowerCase()}finally{rl.close()}}
async function chooseMessage(result){let message=result.message;if(!message)return null;out(formatSuggestion(result));
  if(!stdin.isTTY||!stdout.isTTY){out('Non-interactive session: message prefilled; review it in your configured editor.');return message;}
  if(result.status==='mixed'){
    const a=await ask('[s]plit by category, [c]ontinue with best guess, [p]ick a category, [e]dit, [a]bort: ');
    if(a==='s'){showSplit(result);return null;} if(a==='a'||!a)return null;
    if(a==='p'){const picked=await ask(`Choose prefix (${PREFIX_NAMES.join(', ')}): `);if(!PREFIX_NAMES.includes(picked))throw new Error(`Unknown category ${picked}.`);message=result.candidates.find(x=>x.category===picked)?.message||`${picked}: update related changes`;}
    if(a==='e'){const edited=await ask('Commit subject: ');if(!validateMessage(edited).valid)throw new Error('Edited message must use a valid wHACKiest prefix and description.');message=edited;}
    if(!['c','p','e'].includes(a))return null;
  }else if(result.status==='ambiguous'){
    const a=await ask('[p]ick a category, [e]dit the subject, [a]bort: ');
    if(a==='p'){const picked=await ask(`Choose prefix (${PREFIX_NAMES.join(', ')}): `);if(!PREFIX_NAMES.includes(picked))throw new Error(`Unknown category ${picked}.`);message=`${picked}: ${result.candidates.find(x=>x.category===picked)?.message?.split(': ').slice(1).join(': ')||'update related changes'}`;}
    else if(a==='e'){message=await ask('Commit subject: ');if(!validateMessage(message).valid)throw new Error('Edited message must use a valid wHACKiest prefix and description.');}
    else return null;
  }else{
    const a=await ask('[a]ccept suggestion, [p]ick another category, [e]dit, [q]uit: ');
    if(a==='q'||!a)return null;
    if(a==='p'){const picked=await ask(`Choose prefix (${PREFIX_NAMES.join(', ')}): `);if(!PREFIX_NAMES.includes(picked))throw new Error(`Unknown category ${picked}.`);message=`${picked}: ${result.message.split(': ').slice(1).join(': ')}`;}
    else if(a==='e'){message=await ask('Commit subject: ');if(!validateMessage(message).valid)throw new Error('Edited message must use a valid wHACKiest prefix and description.');}
    else if(a!=='a')return null;
  }
  return message;
}

export async function runHook(kind,args=[],cwd=process.cwd()){
  const root=repositoryRoot(cwd),pending=pendingFile(root);if(skipHooks(root)){if(kind==='pre-commit')try{fs.rmSync(pending)}catch{};return 0;}
  if(kind==='pre-commit'){try{fs.rmSync(pending)}catch{};const {staged,result}=loadResult(root);if(staged.files.length){out(formatSuggestion(result));fs.writeFileSync(pending,JSON.stringify({at:Date.now(),fingerprint:fingerprint(root)}));}return 0;}
  if(kind==='prepare-commit-msg'){
    const [messageFile,source]=args;if(!messageFile)throw new Error('prepare-commit-msg hook did not receive its message file.');
    let token;try{token=JSON.parse(fs.readFileSync(pending,'utf8'));}catch{}try{fs.rmSync(pending)}catch{}
    if(!token||Date.now()-token.at>10000||token.fingerprint!==fingerprint(root))return 0;
    const before=fs.readFileSync(messageFile,'utf8');if(isGitGenerated(before))return 0;
    if(source==='commit'){fs.writeFileSync(amendFile(root),JSON.stringify({at:Date.now(),hash:createHash('sha256').update(before).digest('hex')}));return 0;}
    if(['message','template','merge','squash','commit-amend'].includes(source))return 0;
    const {staged,result}=loadResult(root);if(staged.files.length===0||!result.message)return 0;
    const message=await chooseMessage(result);if(!message){out('Commit cancelled; staged files are unchanged.');return 1;}
    fs.writeFileSync(messageFile,`${message}\n\n`);out(`Review this subject in your editor: ${message}`);return 0;
  }
  if(kind==='commit-msg'){
    const [messageFile]=args;if(!messageFile)throw new Error('commit-msg hook did not receive its message file.');
    const message=fs.readFileSync(messageFile,'utf8');let amend;try{amend=JSON.parse(fs.readFileSync(amendFile(root),'utf8'));}catch{}try{fs.rmSync(amendFile(root))}catch{}if((process.env.GIT_REFLOG_ACTION||'').includes('amend')||amend&&Date.now()-amend.at<10000&&amend.hash===createHash('sha256').update(message).digest('hex'))return 0;if(isGitGenerated(message))return 0;
    const check=validateMessage(message);if(!check.valid){for(const e of check.errors)console.error(`wHACKiest: ${e}`);return 1;}return 0;
  }
  throw new Error(`Unknown hook ${kind}.`);
}
