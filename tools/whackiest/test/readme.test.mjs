import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {writeReadme,README_START,README_END} from '../lib/readme.mjs';

test('preserves manual README text and is idempotent',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'whack-readme-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'tiny-cli',description:'A small developer command line tool.',scripts:{start:'node app.mjs'}}));fs.writeFileSync(path.join(root,'README.md'),'# Handwritten title\n\nKeep this section.\n');
 const a=writeReadme(root);assert.equal(a.changed,true);const content=fs.readFileSync(a.file,'utf8');assert.ok(content.startsWith('# Handwritten title'));assert.ok(content.includes('Keep this section.'));assert.ok(content.includes(README_START));assert.ok(content.includes(README_END));assert.equal(writeReadme(root).changed,false);
});
test('README category sections are evidence-based and not generic filler',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'whack-readme-web-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'plain-lib'}));fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'src','index.js'),'export function parseRecord() {}');
 const generated=writeReadme(root).content;assert.ok(generated.includes('Project overview'));assert.ok(!generated.includes('Models, datasets and evaluation'));assert.ok(!generated.includes('Financial workflow'));
});
