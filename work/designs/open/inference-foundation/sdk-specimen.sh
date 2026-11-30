#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
[[ "$(git branch --show-current)" == main ]] || { echo 'Expected main' >&2; exit 1; }
git merge-base --is-ancestor c69c9b684ffa7fb5a30c8655ca10bec98a8e14d4 HEAD || { echo 'Evidence revision is not an ancestor' >&2; exit 1; }
git diff --quiet c69c9b684ffa7fb5a30c8655ca10bec98a8e14d4 -- packages/ai/agent-core apps/agent-worker pnpm-lock.yaml pnpm-workspace.yaml || { echo 'Relevant source/pin drift; stop' >&2; exit 1; }
printf 'HEAD: %s\n' "$(git rev-parse HEAD)"
# Isolated process environment; fixed synthetic model and no credential lookup.
# No server, database, provider, install, build, or repo mutation.
env -i PATH="$PATH" node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
const req = createRequire(resolve('packages/ai/agent-core/package.json'));
const workerReq = createRequire(resolve('apps/agent-worker/package.json'));
const pins = {'ai':'7.0.183','@ai-sdk/provider':'4.0.39','@temporalio/vercel-ai-sdk':'2.0.0','@temporalio/activity':'1.24.0','@temporalio/workflow':'1.24.0','@temporalio/worker':'1.24.0','@ai-sdk/mcp':'2.0.66'};
for (const [name, version] of Object.entries(pins)) {
  const a = realpathSync(req.resolve(name)), b = realpathSync(workerReq.resolve(name));
  assert.equal(a,b,`${name}: different physical entrypoint`);
  let dir=dirname(a), pkg;
  for (;;) { try { const p=JSON.parse(readFileSync(resolve(dir,'package.json'),'utf8')); if(p.name===name){pkg=p;break;} } catch {} const parent=dirname(dir); if(parent===dir) throw Error('missing package '+name); dir=parent; }
  assert.equal(pkg.version,version);
  console.log('PIN',name,version,createHash('sha256').update(readFileSync(a)).digest('hex'));
}
let networkAttempts=0;
globalThis.fetch=async()=>{networkAttempts++;throw Error('network-refused')};
const {generateText, Output, tool, isStepCount}=await import(pathToFileURL(req.resolve('ai')).href);
const {z}=await import(pathToFileURL(req.resolve('zod')).href);
const {createActivities}=req('@temporalio/vercel-ai-sdk');
const {Context,asyncLocalStorage}=req('@temporalio/activity');
const schema=z.strictObject({answer:z.string()});
const argsSchema=z.strictObject({id:z.string()});
const usage={inputTokens:{total:10,noCache:8,cacheRead:2,cacheWrite:0},outputTokens:{total:3,text:3,reasoning:0}};
const modelId='fixture-only-v1';
let observations=[],toolRuns=0,downloads=0,heartbeats=0,mode='normal';
const result=(content,finish='stop')=>({content,finishReason:{unified:finish,raw:undefined},usage,warnings:[],request:{body:{canary:'strip-request'}},response:{id:'fixture',modelId,body:{canary:'strip-response'}}});
const fake={specificationVersion:'v4',provider:'fixture',modelId,supportedUrls:{},async doStream(){throw Error('stream-refused')},async doGenerate(options){
  const ctx=Context.current(); assert.equal(options.abortSignal,ctx.cancellationSignal);
  assert.equal(ctx.info.workflowExecution.workflowId,'fixture-workflow');
  assert.equal(ctx.info.workflowExecution.runId,'fixture-run');
  assert.equal(ctx.info.namespace,'fixture-namespace'); assert.equal(ctx.info.attempt,1);
  observations.push({activityId:ctx.info.activityId,toolCount:options.tools?.length??0,toolChoice:options.toolChoice?.type??null,schemaType:options.responseFormat?.type??null});
  if(mode==='cancel') {await new Promise((_,reject)=>{if(options.abortSignal.aborted)return reject(Error('fixture-cancelled'));options.abortSignal.addEventListener('abort',()=>reject(Error('fixture-cancelled')),{once:true});});}
  if(mode==='fail')throw Error('fixture-failed');
  if(mode==='invalid')return result([{type:'text',text:'{"answer":5}'}]);
  assert.equal(options.responseFormat?.type,'json'); assert.equal(options.responseFormat.schema.properties.answer.type,'string');
  if(options.tools?.length){assert.equal(options.tools.length,1);assert.equal(options.tools[0].name,'readSource');assert.equal(options.toolChoice.type,'tool');assert.equal(options.toolChoice.toolName,'readSource');return result([{type:'tool-call',toolCallId:'fixture-call',toolName:'readSource',input:'{"id":"fixture-doc"}'}],'tool-calls');}
  if(mode==='normal'){const parts=options.prompt.filter(m=>m.role==='tool').flatMap(m=>m.content);assert.equal(parts.length,1);assert.equal(parts[0].toolCallId,'fixture-call');assert.equal(parts[0].toolName,'readSource');assert.match(JSON.stringify(parts[0].output),/fixture-value/);}
  return result([{type:'text',text:'{"answer":"fixture-value"}'}]);
}};
const provider={specificationVersion:'v4',languageModel(id){assert.equal(id,modelId);return fake;},embeddingModel(){throw Error('embedding-refused')},imageModel(){throw Error('image-refused')}};
const activities=createActivities(provider,undefined,{download:async()=>{downloads++;throw Error('download-refused')}});
let serial=0;
async function invoke(options,controller=new AbortController(),heartbeatTimeoutMs=100){
  const id='fixture-activity-'+(++serial); const now=Date.now();
  const info={activityId:id,activityType:'invokeModel',workflowExecution:{workflowId:'fixture-workflow',runId:'fixture-run'},workflowNamespace:'fixture-namespace',namespace:'fixture-namespace',activityNamespace:'fixture-namespace',workflowType:'fixture',taskQueue:'fixture',inWorkflow:true,isLocal:false,attempt:1,scheduledTimestampMs:now,currentAttemptScheduledTimestampMs:now,scheduleToCloseTimeoutMs:40000,startToCloseTimeoutMs:40000,heartbeatTimeoutMs};
  const ctx=new Context(info,new Promise(()=>{}),controller.signal,()=>{heartbeats++},undefined,{}, {}, {});
  const {abortSignal,...rest}=options;
  // Local JSON boundary stand-in. The real Workflow proxy is inspected, not executed here.
  const received=JSON.parse(JSON.stringify(rest));
  const r=await asyncLocalStorage.run(ctx,()=>activities.invokeModel({modelId,options:received}));
  assert.equal(r.request?.body,undefined);assert.equal(r.response?.body,undefined);
  return r;
}
const bridge={specificationVersion:'v4',provider:'fixture-bridge',modelId,supportedUrls:{},doGenerate:invokeBridge,async doStream(){throw Error('stream-refused')}};
function invokeBridge(options){return invoke(options)}
const config={model:bridge,prompt:'fixture-question',maxRetries:0,maxOutputTokens:32,output:Output.object({schema,name:'fixture_result'}),experimental_telemetry:{isEnabled:false}};
const r=await generateText({...config,tools:{readSource:tool({inputSchema:argsSchema,execute:async ({id})=>{assert.equal(id,'fixture-doc');toolRuns++;return 'fixture-value';}})},stopWhen:isStepCount(2),prepareStep:({stepNumber})=>stepNumber===0?{activeTools:['readSource'],toolChoice:{type:'tool',toolName:'readSource'}}:{activeTools:[],toolChoice:'none'}});
assert.deepEqual(r.output,{answer:'fixture-value'});assert.equal(toolRuns,1);assert.equal(observations.length,2);assert.equal(observations[0].toolCount,1);assert.equal(observations[1].toolCount,0);assert.equal(observations[1].schemaType,'json');assert.notEqual(observations[0].activityId,observations[1].activityId);
console.log('PASS tool-then-typed',JSON.stringify(observations));
mode='direct';const direct=await generateText(config);assert.deepEqual(direct.output,{answer:'fixture-value'});console.log('PASS direct-typed');
mode='invalid';let before=observations.length;await assert.rejects(generateText(config));assert.equal(observations.length,before+1);console.log('PASS invalid-typed-no-retry');
mode='fail';before=observations.length;await assert.rejects(generateText(config));assert.equal(observations.length,before+1);console.log('PASS failure-no-retry');
mode='cancel';const controller=new AbortController();const h0=heartbeats;const timer=setTimeout(()=>controller.abort(),160);try{await assert.rejects(invoke({prompt:[{role:'user',content:[{type:'text',text:'fixture'}]}]},controller,100),/fixture-cancelled/);}finally{clearTimeout(timer)}assert.ok(heartbeats>h0);console.log('PASS activity-cancel-heartbeat');
mode='direct';before=observations.length;await assert.rejects(invoke({prompt:[{role:'user',content:[{type:'file',mediaType:'image/png',data:{type:'url',url:'https://invalid.example/fixture.png'}}]}]}),/download-refused/);assert.equal(downloads,1);assert.equal(observations.length,before);console.log('PASS download-refused-before-model');
assert.equal(networkAttempts,0);console.log('PASS all offline SDK specimens; no native Workflow, SQL, or provider tested');
NODE
