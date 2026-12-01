import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {analyzeRepository} from '../lib/repository.mjs';

function project(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'whack-repo-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;}
function put(root,name,value){const p=path.join(root,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,value);}

test('analyzes a web project, manifests, commands, challenge statement and env names without values',t=>{
 const root=project(t);put(root,'package.json',JSON.stringify({name:'inventory-dashboard',description:'A web interface for small merchant inventory.',dependencies:{react:'1',vite:'1'},scripts:{dev:'vite --host'}}));put(root,'PROBLEM_STATEMENT.md','Build a secure inventory dashboard for local merchants.');put(root,'.env.example','APP_API_KEY=\nAPP_PORT=3000\n');put(root,'.env','APP_API_KEY=must-never-be-read');put(root,'src/main.tsx','export const Dashboard = () => null;');
 const x=analyzeRepository(root);assert.equal(x.projectType,'web_application');assert.deepEqual(x.frameworks,['Node.js','React','Vite']);assert.equal(x.problemStatement.path,'PROBLEM_STATEMENT.md');assert.ok(x.scripts.some(s=>s.name==='dev'));assert.deepEqual(x.environmentVariables,['APP_API_KEY','APP_PORT']);assert.equal(JSON.stringify(x).includes('must-never-be-read'),false);
});
test('recognizes an AI/ML project from model and data areas',t=>{
 const root=project(t);put(root,'package.json','{}');put(root,'models/README.md','weights');put(root,'data/train.csv','a,b');put(root,'src/train.py','import torch');
 assert.equal(analyzeRepository(root).projectType,'ai_ml');
});
test('recognizes a Tauri desktop application over a generic workspace',t=>{
 const root=project(t);put(root,'package.json',JSON.stringify({name:'desktop-helper',dependencies:{react:'1','@tauri-apps/api':'1'}}));put(root,'src-tauri/tauri.conf.json','{}');put(root,'src-tauri/src/main.rs','fn main() {}');
 const x=analyzeRepository(root);assert.equal(x.projectType,'desktop');assert.ok(x.frameworks.includes('Tauri'));assert.ok(x.frameworks.includes('React'));
});
test('test fixtures do not distort the detected project identity',t=>{
 const root=project(t);put(root,'package.json',JSON.stringify({name:'local-tooling',description:'A local developer command line tool.'}));put(root,'tests/test_model.py','import torch\n');put(root,'src/cli.mjs','export function runCommand() {}');assert.equal(analyzeRepository(root).projectType,'developer_tool');
});
