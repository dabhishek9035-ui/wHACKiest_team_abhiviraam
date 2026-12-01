import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));const ACTION=path.join(HERE,'..','action','index.mjs');
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});

test('GitHub Action generates README, commits just that file, and is idempotent',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'whack-action-')),repo=path.join(root,'repo');fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));git(repo,'init','-q','-b','main');git(repo,'config','user.name','Test');git(repo,'config','user.email','test@example.com');fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({name:'pay-web',description:'A web app for payment reconciliation.',dependencies:{react:'1'},scripts:{dev:'vite'}}));fs.writeFileSync(path.join(repo,'PROBLEM_STATEMENT.md'),'Build a secure payment reconciliation web app for local businesses.');fs.writeFileSync(path.join(repo,'app.js'),'export function reconcilePayment() {}');fs.writeFileSync(path.join(repo,'README.md'),'# Manual introduction\n\nPreserve this.\n');git(repo,'add','-A');git(repo,'commit','-q','-m','initial');
 const env={...process.env,GITHUB_WORKSPACE:repo,GITHUB_REF_NAME:'main',WHACK_COMMIT_README:'true',WHACK_PUSH_README:'false',WHACK_USE_LLM:'false'};const first=spawnSync(process.execPath,[ACTION],{cwd:repo,env,encoding:'utf8'});assert.equal(first.status,0,first.stderr);assert.match(first.stdout,/README managed section updated/);assert.match(fs.readFileSync(path.join(repo,'README.md'),'utf8'),/Preserve this/);assert.match(git(repo,'log','-1','--format=%s'),/^scribble:/);const second=spawnSync(process.execPath,[ACTION],{cwd:repo,env,encoding:'utf8'});assert.equal(second.status,0,second.stderr);assert.match(second.stdout,/already current/);assert.equal(git(repo,'rev-list','--count','main').trim(),'2');
});
