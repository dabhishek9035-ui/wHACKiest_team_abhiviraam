import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {installHooks,runHook,uninstallHooks} from '../lib/hooks.mjs';

const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
test('installs hooks idempotently and restores a pre-existing hook on uninstall',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'whack-hooks-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));git(root,'init','-q');const dir=path.join(root,'.git','hooks');fs.mkdirSync(dir,{recursive:true});const prior='#!/bin/sh\necho existing hook\n';fs.writeFileSync(path.join(dir,'pre-commit'),prior,{mode:0o755});
 const tool=path.resolve('bin/whack.mjs');assert.deepEqual(installHooks(root,tool).hooks,['pre-commit','prepare-commit-msg','commit-msg']);const installed=fs.readFileSync(path.join(dir,'pre-commit'),'utf8');assert.ok(installed.includes('wHACKIEST_HOOK_V1'));assert.equal(fs.readFileSync(path.join(dir,'pre-commit.whackiest-backup'),'utf8'),prior);installHooks(root,tool);assert.equal(fs.readFileSync(path.join(dir,'pre-commit'),'utf8'),installed);assert.deepEqual(uninstallHooks(root).hooks,['pre-commit','prepare-commit-msg','commit-msg']);assert.equal(fs.readFileSync(path.join(dir,'pre-commit'),'utf8'),prior);assert.deepEqual(uninstallHooks(root).hooks,[]);
});
test('hook pipeline pre-fills noninteractive messages and enforces the convention',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'whack-hook-run-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));git(root,'init','-q');git(root,'config','user.name','Test');git(root,'config','user.email','test@example.com');fs.mkdirSync(path.join(root,'src','auth'),{recursive:true});fs.writeFileSync(path.join(root,'src','auth','google-login.ts'),'export function loginWithGoogle() {}\n');git(root,'add','-A');
 const message=path.join(root,'COMMIT_EDITMSG');fs.writeFileSync(message,'');assert.equal(await runHook('pre-commit',[],root),0);assert.equal(await runHook('prepare-commit-msg',[message],root),0);assert.match(fs.readFileSync(message,'utf8'),/^whack: add google login/);assert.equal(await runHook('commit-msg',[message],root),0);fs.writeFileSync(message,'feat: wrong type\n');assert.equal(await runHook('commit-msg',[message],root),1);assert.equal(await runHook('prepare-commit-msg',[message],root),0);assert.equal(fs.readFileSync(message,'utf8'),'feat: wrong type\n');assert.equal(await runHook('pre-commit',[],root),0);assert.equal(await runHook('prepare-commit-msg',[message,'commit'],root),0);assert.equal(await runHook('commit-msg',[message],root),0);assert.equal(await runHook('prepare-commit-msg',[message,'merge'],root),0);
});
