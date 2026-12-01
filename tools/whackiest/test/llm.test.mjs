import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {enhanceText} from '../lib/llm.mjs';

test('optional LLM sends only summary and rejects convention-breaking output',async t=>{
 let body;const server=createServer(async(req,res)=>{let s='';for await(const c of req)s+=c;body=JSON.parse(s);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'whack: add account login'}}]}));});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const out=await enhanceText({kind:'commit',summary:{candidates:[{message:'whack: add login'}]},deterministic:'whack: add login',config:{endpoint:`http://127.0.0.1:${server.address().port}`,key:'test',model:'test'}});assert.equal(out.used,true);assert.equal(out.text,'whack: add account login');assert.equal(JSON.stringify(body).includes('full source'),false);
 server.removeAllListeners('request');server.on('request',(_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'feat: add login'}}]}));});const fallback=await enhanceText({kind:'commit',summary:{},deterministic:'whack: add login',config:{endpoint:`http://127.0.0.1:${server.address().port}`,key:'test',model:'test'}});assert.equal(fallback.used,false);assert.equal(fallback.text,'whack: add login');
});
test('LLM is opt-in and missing configuration keeps deterministic text',async()=>{const r=await enhanceText({kind:'commit',summary:{},deterministic:'whack: add login',config:{}});assert.equal(r.used,false);assert.equal(r.text,'whack: add login');});
