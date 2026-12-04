#!/usr/bin/env python3
"""AI-D01 investigation only. Run from repository main. No install or tracked writes.
Uses existing pinned dependencies; temporary specimens; no provider, worker or DB calls.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys

BASE='c4c5ec414cce3e85228130f2e4e57ae5dc562c39'
ORIGINS={'https://github.com/DenisSkulovic/offscreen-rpg','https://github.com/DenisSkulovic/offscreen-rpg.git','git@github.com:DenisSkulovic/offscreen-rpg.git','ssh://git@github.com/DenisSkulovic/offscreen-rpg.git'}
PINS={'ai':'7.0.183','@ai-sdk/provider':'4.0.39','@temporalio/vercel-ai-sdk':'2.0.0','@temporalio/workflow':'1.24.0','zod':'4.6.7','typescript':'5.9.3'}
TEST=r'''import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateText, streamText, Output, tool, isStepCount, simulateReadableStream, wrapLanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';

globalThis.fetch = async () => { throw new Error('network forbidden in specimen'); };
const usage = {inputTokens:{total:3,noCache:3},outputTokens:{total:5,text:5}};
const text = (value, reason='stop') => ({content:[{type:'text',text:value}],finishReason:{unified:reason,raw:undefined},usage,warnings:[]});
const calls = (...content) => ({content,finishReason:{unified:'tool-calls',raw:undefined},usage,warnings:[]});
const call = (id,name,input) => ({type:'tool-call',toolCallId:id,toolName:name,input});
const base = {prompt:'Fixture question',maxRetries:0,maxOutputTokens:128,abortSignal:AbortSignal.timeout(5000)};
const schema=z.strictObject({answer:z.string()});
const modelFor=(...responses)=>new MockLanguageModelV4({doGenerate:responses});

test('native text and structured output',async()=>{
 const m=modelFor(text('hello')); const r=await generateText({...base,model:m});
 assert.equal(r.text,'hello'); assert.equal(r.finishReason,'stop'); assert.equal(m.doGenerateCalls.length,1);
 const typed=await generateText({...base,model:modelFor(text('{"answer":"ok"}')),output:Output.object({schema})});
 assert.deepEqual(typed.output,{answer:'ok'});
});
test('invalid structured data is not success',async()=>{
 await assert.rejects(async()=>{const r=await generateText({...base,model:modelFor(text('{"answer":42}')),output:Output.object({schema})});return r.output;});
});
test('native tool loop, one effect and two model rounds',async()=>{
 const seen=[]; const m=modelFor(calls(call('c1','lookup','{"id":"a"}')),text('done'));
 const r=await generateText({...base,model:m,stopWhen:isStepCount(3),tools:{lookup:tool({inputSchema:z.object({id:z.string()}),execute:async({id})=>{seen.push(id);return 'found';}})}});
 assert.deepEqual(seen,['a']); assert.equal(m.doGenerateCalls.length,2); assert.equal(r.text,'done');
});
test('parallel tool cap is reserved before await and prevents next round',async()=>{
 let effects=0,blocked=false;
 const m=modelFor(calls(call('c1','lookup','{"id":"a"}'),call('c2','lookup','{"id":"b"}'),call('c3','lookup','{"id":"c"}')),text('must not run'));
 try {await generateText({...base,model:m,stopWhen:[isStepCount(3),()=>blocked],tools:{lookup:tool({inputSchema:z.object({id:z.string()}),execute:async()=>{if(effects>=2){blocked=true;throw new Error('limit');}effects++;await Promise.resolve();return 'found';}})}});}catch(e){if(!blocked)throw e;}
 assert.equal(blocked,true); assert.equal(effects,2); assert.equal(m.doGenerateCalls.length,1);
});
test('invalid tool arguments and unknown tool do not dispatch',async()=>{
 for(const c of [call('c1','lookup','{"id":42}'),call('c2','foreign','{"id":"a"}')]){
  let effects=0; const m=modelFor(calls(c));
  try {const r=await generateText({...base,model:m,stopWhen:isStepCount(1),tools:{lookup:tool({inputSchema:z.object({id:z.string()}),execute:async()=>{effects++;return 'found';}})}}); console.log('invalid/unknown SDK finish:',r.finishReason,JSON.stringify(r.steps.map(s=>({finish:s.finishReason,calls:s.toolCalls.map(t=>({name:t.toolName,invalid:t.invalid,providerExecuted:t.providerExecuted}))}))));}catch(e){console.log('invalid/unknown SDK error:',e.name);}
  assert.equal(effects,0); assert.equal(m.doGenerateCalls.length,1);
 }
});
test('native stream terminal and usage',async()=>{
 const m=new MockLanguageModelV4({doStream:async()=>({stream:simulateReadableStream({chunks:[{type:'text-start',id:'t'},{type:'text-delta',id:'t',delta:'hello'},{type:'text-delta',id:'t',delta:' world'},{type:'text-end',id:'t'},{type:'finish',finishReason:{unified:'stop',raw:undefined},usage}]})})});
 const r=streamText({...base,model:m}); let s='';for await(const part of r.textStream)s+=part;
 assert.equal(s,'hello world');assert.equal(await r.finishReason,'stop');console.log('stream usage:',JSON.stringify(await r.usage));assert.equal(m.doStreamCalls.length,1);
});
test('middleware denial precedes model invocation (not financial authority)',async()=>{
 const inner=modelFor(text('must not run'));
 const model=wrapLanguageModel({model:inner,middleware:{specificationVersion:'v4',wrapGenerate:async()=>{throw new Error('fixture-denied');},wrapStream:async()=>{throw new Error('fixture-denied');}}});
 await assert.rejects(generateText({...base,model}));assert.equal(inner.doGenerateCalls.length,0);
 const r=streamText({...base,model,onError:()=>{}});let delivered='';let failed=false;try{for await(const p of r.fullStream){if(p.type==='error')failed=true;if(p.type==='text-delta')delivered+=p.text;}}catch{failed=true;}
 assert.equal(failed,true);assert.equal(delivered,'');assert.equal(inner.doStreamCalls.length,0);
});
test('abort signal reaches mock generation; no retry',async()=>{
 const controller=new AbortController();let observed=false;
 const m=new MockLanguageModelV4({doGenerate:async(options)=>{await new Promise((resolve,reject)=>{const s=options.abortSignal;const abort=()=>{observed=true;reject(new Error('aborted'));};if(s?.aborted)abort();else s?.addEventListener('abort',abort,{once:true});setTimeout(()=>{if(!observed)reject(new Error('abort not propagated'));},1000).unref();controller.abort();});throw new Error('unexpected');}});
 await assert.rejects(generateText({...base,model:m,abortSignal:controller.signal}));assert.equal(observed,true);assert.equal(m.doGenerateCalls.length,1);
});
'''
TYPES=r'''import { generateText, streamText, Output, isStepCount, tool, wrapLanguageModel, type LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4Middleware } from '@ai-sdk/provider';
import { z } from 'zod';
import { ActivityCancellationType, proxyActivities } from '@temporalio/workflow';
import { TemporalLanguageModel } from '@temporalio/vercel-ai-sdk/workflow';
import { AiSdkPlugin } from '@temporalio/vercel-ai-sdk';
export const direct = (model:LanguageModel, signal:AbortSignal) => generateText({model,instructions:'fixture',prompt:'fixture',output:Output.object({schema:z.object({answer:z.string()})}),maxOutputTokens:128,maxRetries:0,abortSignal:AbortSignal.any([signal,AbortSignal.timeout(1000)])});
export const streaming = (model:LanguageModel) => streamText({model,prompt:'fixture',maxRetries:0,maxOutputTokens:128});
const middleware:LanguageModelV4Middleware={specificationVersion:'v4',wrapGenerate:async()=>{throw new Error('deny');},wrapStream:async()=>{throw new Error('deny');}};
export const wrapped = wrapLanguageModel({model:new MockLanguageModelV4(),middleware});
export type PluginOptions = ConstructorParameters<typeof AiSdkPlugin>[0];
export async function fixtureWorkflow(operationId:string){
 const {lookup}=proxyActivities<{lookup(input:{operationId:string;id:string}):Promise<string>}>({startToCloseTimeout:'10s',scheduleToCloseTimeout:'20s',retry:{maximumAttempts:1}});
 return generateText({model:new TemporalLanguageModel('fixture-only',{startToCloseTimeout:'15s',scheduleToCloseTimeout:'30s',heartbeatTimeout:'2s',retry:{maximumAttempts:1},cancellationType:ActivityCancellationType.WAIT_CANCELLATION_COMPLETED}),prompt:'fixture',maxOutputTokens:128,maxRetries:0,stopWhen:isStepCount(3),tools:{lookup:tool({inputSchema:z.object({id:z.string()}),execute:({id})=>lookup({operationId,id})})}});
}
'''
def cmd(cwd,*args,ok=(0,),env=None,timeout=60):
    p=subprocess.run(args,cwd=cwd,env=env,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
    if p.stdout: print(p.stdout,end='',flush=True)
    if p.returncode not in ok: raise RuntimeError(f'{args[0]} exited {p.returncode}')
    return p.stdout.strip()
def readgit(cwd,*args):
    return subprocess.check_output(['git',*args],cwd=cwd,text=True).strip()
def main():
    cwd=Path.cwd().resolve()
    root=Path(readgit(cwd,'rev-parse','--show-toplevel')).resolve()
    if root!=cwd or readgit(root,'symbolic-ref','--short','HEAD')!='main': raise RuntimeError('run from primary main root')
    if readgit(root,'remote','get-url','origin') not in ORIGINS: raise RuntimeError('wrong repository')
    cmd(root,'git','merge-base','--is-ancestor',BASE,'HEAD')
    head=readgit(root,'rev-parse','HEAD');print('HEAD:',head,flush=True)
    print('\n=== Committed consumer census (no local changes included) ===',flush=True)
    cmd(root,'git','grep','-n','-I','-E','@offscreen/(models|agents|storyteller-developer)|executeTypedMission|executeMission|missionWorkflowId|storytellerDeveloperMissionV1','HEAD','--','apps','packages','tools','scripts','.github','pnpm-lock.yaml',ok=(0,1))
    modules=root/'packages/ai/agents/node_modules'
    if not modules.is_dir():raise RuntimeError('existing Agents node_modules unavailable; no install performed')
    print('\n=== Installed pin checks ===',flush=True)
    for name,pin in PINS.items():
        package=modules/name/'package.json'
        if not package.is_file():raise RuntimeError(f'missing installed {name}; no install performed')
        actual=json.loads(package.read_text())['version'];print(name,actual,flush=True)
        if actual!=pin:raise RuntimeError(f'pin drift: {name} expected {pin}, got {actual}')
    node=shutil.which('node')
    if not node:raise RuntimeError('node unavailable')
    with tempfile.TemporaryDirectory(prefix='ai-d01-specimens-') as tmp:
        d=Path(tmp);(d/'node_modules').symlink_to(modules,target_is_directory=True)
        (d/'package.json').write_text('{"type":"module","private":true}\n')
        (d/'native.test.mjs').write_text(TEST);(d/'seams.ts').write_text(TYPES)
        # Do not inherit provider credentials, telemetry endpoints, NODE_OPTIONS or proxy config.
        env={'PATH':os.environ.get('PATH','/usr/bin:/bin'),'HOME':str(d),'TMPDIR':str(d),'LANG':'C.UTF-8','CI':'true','OTEL_SDK_DISABLED':'true'}
        print('\n=== Pinned type seams (compile only; no Temporal runtime) ===',flush=True)
        failed=False
        try:cmd(d,node,str(modules/'typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext','seams.ts',env=env)
        except RuntimeError as e: print('TYPE CHECK FAIL:',e);failed=True
        print('\n=== Native provider-free specimens ===',flush=True)
        try:cmd(d,node,'--test','native.test.mjs',env=env)
        except RuntimeError as e: print('SPECIMEN FAIL:',e);failed=True
    print('\nNOT RUN: live provider, adapter wire/price proof, native Temporal worker/replay, financial custody, live history census.')
    if failed:raise RuntimeError('one or more local checks failed; return complete output')
    print('PASS: bounded offline checks only; no repository changes.')
if __name__=='__main__':
    try:main()
    except (RuntimeError,OSError,subprocess.SubprocessError) as e:print('STOP:',e,file=sys.stderr);sys.exit(1)
