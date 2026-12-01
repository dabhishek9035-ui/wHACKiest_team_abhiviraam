import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const CLI=path.join(ROOT,'bin','whack.mjs');
function project(t){const p=fs.mkdtempSync(path.join(os.tmpdir(),'whack-cli-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));fs.writeFileSync(path.join(p,'package.json'),JSON.stringify({name:'cli-project',description:'A small offline developer tool.',scripts:{test:'node --test'}}));fs.writeFileSync(path.join(p,'README.md'),'# Manual docs\n\nKeep the original.\n');return p;}
function run(cwd,...args){return spawnSync(process.execPath,[CLI,...args],{cwd,encoding:'utf8'});}
test('CLI analyzer returns machine-readable repository facts',t=>{const p=project(t),r=run(p,'analyze','--json');assert.equal(r.status,0,r.stderr);const x=JSON.parse(r.stdout);assert.equal(x.name,'Cli Project');assert.ok(x.scripts.some(s=>s.name==='test'));});
test('CLI README check is read-only and reports drift, then generation is stable',t=>{const p=project(t);const check=run(p,'readme','--check');assert.equal(check.status,1);assert.equal(fs.readFileSync(path.join(p,'README.md'),'utf8').includes('whackiest:begin'),false);assert.equal(run(p,'readme').status,0);assert.equal(run(p,'readme','--check').status,0);assert.equal(run(p,'readme').status,0);});
test('CLI hook installer and uninstaller are callable from a subdirectory',t=>{const p=project(t);fs.mkdirSync(path.join(p,'src'));const git=spawnSync('git',['init','-q'],{cwd:p});assert.equal(git.status,0);const a=run(path.join(p,'src'),'install-hooks');assert.equal(a.status,0,a.stderr);assert.match(a.stdout,/Installed wHACKiest hooks/);assert.equal(run(p,'install-hooks').status,0);const b=run(p,'install-hooks','--uninstall');assert.equal(b.status,0,b.stderr);assert.match(b.stdout,/Removed wHACKiest hooks/);});
