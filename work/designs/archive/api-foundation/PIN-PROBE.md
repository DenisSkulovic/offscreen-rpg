# Installed-pin evidence request | API Foundation E1

Purpose: inspect actual installed Nest/Express and Temporal client implementations, not trust newer public docs or assume a native behavior from a fake. First probe completed on 2026-11-29; its results are recorded in [RUNTIME](RUNTIME.md). The targeted follow-up also returned on 2026-11-29; evidence and limits in [RUNTIME](RUNTIME.md) and [DEFENSE](DEFENSE.md). No further owner experiment requested at this stage. This is read-only, offline, from repository root on main or a current owner-verified checkout. No dependency install, cluster access, credentials, provider spend, file mutation or startup. Missing dependency or pin mismatch is evidence unavailable, not a pass. Do not dump `.env`, kube credentials or lockfile wholesale.

Run this bounded source/metadata probe and return stdout. The package roots are resolved from the actual API and Temporal Runtime importers (not globally installed packages). The probe prints versions and bounded matching source contexts; it makes no native connection. Use existing Node 24 and installed workspace dependencies.

```bash
node --input-type=module <<'JS'
import { createRequire } from 'node:module';
import { existsSync, readFileSync, realpathSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
const inputs = [
  ['apps/api/package.json', '@nestjs/core', '12.0.3', ['nest-application.js', 'nest-application-context.js'], /async (close|dispose|listen)\(|forceCloseConnections|enableShutdownHooks|callBeforeShutdownHook|callShutdownHook/],
  ['apps/api/package.json', '@nestjs/platform-express', '12.0.3', ['express-adapter.js'], /useBodyParser\(|registerParserMiddleware|async close\(|forceCloseConnections|initHttpServer\(/],
  ['packages/platform/temporal-runtime/package.json', '@temporalio/client', '1.24.0', ['connection.js','workflow-client.js'], /withDeadline\(|withAbortSignal\(|firstExecutionRunId|async fetchHistory\(|async describe\(|async result\(|async close\(|getWorkflowExecutionHistory\(|followRuns/],
];
for (const [importer, pkg, expected, names, pattern] of inputs) {
  try {
    const req = createRequire(resolve(importer));
    let root = dirname(realpathSync(req.resolve(pkg)));
    while (true) {
      const path = join(root, 'package.json');
      if (existsSync(path) && JSON.parse(readFileSync(path, 'utf8')).name === pkg) break;
      const parent = dirname(root);
      if (parent === root) throw Error('package root not found');
      root = parent;
    }
    const meta = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    console.log(`\n=== ${pkg} ${meta.version} expected=${expected} match=${meta.version === expected} ===`);
    const files = readdirSync(root, { recursive: true }).filter(p => names.includes(p.split('/').at(-1)) && !p.includes('node_modules/')).slice(0, 8);
    for (const f of files) {
      const lines = readFileSync(join(root,f),'utf8').split('\n');
      const hits = lines.flatMap((l,i) => pattern.test(l) ? [i] : []).slice(0, 14);
      const selected = new Set(hits.flatMap(i => Array.from({length: 13},(_,n)=>i+n-3).filter(j=>j>=0&&j<lines.length)));
      console.log(`--- ${f} (${hits.length} bounded matches) ---`);
      for (const i of [...selected].sort((a,b)=>a-b)) console.log(`${i+1}: ${lines[i]}`);
    }
    if (!files.length) console.log('SOURCE FILE NOT FOUND');
    if (pkg === '@nestjs/platform-express') {
      const r = createRequire(join(root,'package.json'));
      for (const dep of ['express','body-parser']) {
        try { console.log(`${dep} ${r(`${dep}/package.json`).version}`); }
        catch { console.log(`${dep}: metadata unavailable`); }
      }
    }
  } catch(e) { console.log(`UNAVAILABLE ${pkg}: ${e.code ?? e.message}`); }
}
JS
```

Interpretation: verify actual pin; inspect client-only connection and per-RPC abort/deadline scoping, first acknowledged Run ID, exact handle semantics, first-page history and terminal result behavior; inspect Nest listener creation/close, parser limits/verify and shutdown hooks. If output misses a decisive section, request only that source range. Static source is not runtime proof. Follow with a small isolated Nest loopback HTTP/fake-client specimen and explicit native joint test later, only as required by the selected architecture. Do not run Worker, connect to a live namespace or alter current role state for this probe.

## Targeted follow-up

The first probe passed the version check; see [RUNTIME](RUNTIME.md) for evidence and decisions. This second, bounded probe closes missing source anchors and exercises a disposable real Nest listener on a random IPv4 loopback port, with no Temporal server connection, no credentials, no cluster, no provider or repository write. It does not implement the production API or prove native Temporal behavior. Run from repo root with installed dependencies. Source snippets and per-case PASS/FAIL output are sufficient; do not print environment values. The process has a 30s outer bound.

```bash
timeout 30s node --input-type=module <<'JS'
import { createRequire } from 'node:module';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { request } from 'node:http';
import assert from 'node:assert/strict';
const api = createRequire(resolve('apps/api/package.json'));
const runtime = createRequire(resolve('packages/platform/temporal-runtime/package.json'));
function root(req,pkg,version) {
  let d=dirname(realpathSync(req.resolve(pkg)));
  for (;;) {
    const f=join(d,'package.json');
    if (existsSync(f)) {const m=JSON.parse(readFileSync(f,'utf8')); if(m.name===pkg){assert.equal(m.version,version);return d;}}
    const parent=dirname(d);if(parent===d)throw Error('package root not found');d=parent;
  }
}
function show(base,file,patterns) {
  const lines=readFileSync(join(base,file),'utf8').split('\n');
  console.log(`\n=== ${file} ===`);
  const selected=new Set();
  for(const [pattern,after] of patterns){
    const i=lines.findIndex(l=>pattern.test(l));
    if(i<0){console.log('UNAVAILABLE',String(pattern));continue;}
    for(let j=Math.max(0,i-2);j<Math.min(i+after,lines.length);j++)selected.add(j);
  }
  for(const i of [...selected].sort((a,b)=>a-b))console.log(`${i+1}: ${lines[i]}`);
}
const tc=root(runtime,'@temporalio/client','1.24.0');
const ex=root(api,'@nestjs/platform-express','12.0.3');
root(api,'@nestjs/core','12.0.3');
show(tc,'lib/connection.js',[[/static (async )?connect\(/,24],[/static lazy\(/,18],[/async ensureConnected\(/,45],[/max_receive_message_length/,10],[/retryInterceptor|makeGrpcRetryInterceptor/,15]]);
show(tc,'lib/workflow-client.js',[[/^\s+getHandle\(/,32],[/^\s+async _startHandler\(/,65],[/async fetchHistory\(/,28],[/requestId:.*uuid|requestId:.*randomUUID/,12]]);
show(ex,'adapters/express-adapter.js',[[/^\s+(async )?beforeClose\(/,30],[/^\s+(async )?close\(/,25],[/return503OnClosing/,13]]);
const clientReq=createRequire(join(tc,'package.json'));
try {
  const {temporal}=clientReq('@temporalio/proto');
  const enums=temporal.api.enums.v1;
  const reqType=temporal.api.workflowservice.v1.GetWorkflowExecutionHistoryRequest;
  const base={namespace:'offscreen-dev-1',execution:{workflowId:'synthetic-specimen',runId:'11111111-1111-4111-8111-111111111111'},maximumPageSize:1,waitNewEvent:false,skipArchival:true};
  for(const filter of ['HISTORY_EVENT_FILTER_TYPE_ALL_EVENT','HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT']){
    const value=enums.HistoryEventFilterType[filter];assert.equal(typeof value,'number');
    const source={...base,historyEventFilterType:value};
    const decoded=reqType.decode(reqType.encode(reqType.create(source)).finish());
    assert.equal(decoded.execution.workflowId,base.execution.workflowId);assert.equal(decoded.execution.runId,base.execution.runId);
    for(const k of ['namespace','maximumPageSize','waitNewEvent','skipArchival','historyEventFilterType'])assert.equal(decoded[k],source[k]);
    console.log('PASS proto history request',filter,value);
  }
  console.log('WorkflowExecutionStatus',JSON.stringify(enums.WorkflowExecutionStatus));
  console.log('EventType selected',JSON.stringify(Object.fromEntries(Object.entries(enums.EventType).filter(([k])=>/^EVENT_TYPE_WORKFLOW_EXECUTION_(STARTED|COMPLETED|FAILED|CANCELED|TERMINATED|TIMED_OUT|CONTINUED_AS_NEW)$/.test(k)))));
}catch(e){console.log('PROTO FAIL',e.code??e.message);process.exitCode=1;}
const {NestFactory}=api('@nestjs/core');
const {Controller,Post,Body,Module}=api('@nestjs/common');
const express=createRequire(join(ex,'package.json'))('express');
assert.equal(createRequire(join(ex,'package.json'))('express/package.json').version,'5.2.1');
let effects=0;let closing=false;
class ProbeController { submit(body) {effects++;return {accepted:body.input};} }
Controller('specimen')(ProbeController);Post()(ProbeController.prototype,'submit',Object.getOwnPropertyDescriptor(ProbeController.prototype,'submit'));Body()(ProbeController.prototype,'submit',0);
class ProbeModule{};Module({controllers:[ProbeController]})(ProbeModule);
let app;
try {
  app=await NestFactory.create(ProbeModule,{bodyParser:false,abortOnError:false,logger:false});
  const parser=express.json({strict:true,limit:32768,inflate:false,verify(_q,_s,b){new TextDecoder('utf-8',{fatal:true}).decode(b);}});
  app.use((q,s,next)=>{
    s.setHeader('Cache-Control','no-store');s.setHeader('Connection','close');
    if(closing)return s.status(503).json({code:'not-ready'});
    if(q.method!=='POST'||q.path!=='/specimen')return next();
    if(q.headers.origin!==undefined||q.headers.cookie!==undefined||q.headers.authorization!==undefined||q.url.includes('?'))return s.status(400).json({code:'invalid-request'});
    if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(q.headers['content-type']??'')||!/^identity$/i.test(q.headers['content-encoding']??'identity'))return s.status(415).json({code:'unsupported-media'});
    parser(q,s,(err)=>{
      if(err)return s.status(err.status===413?413:err.status===415?415:400).json({code:err.status===413?'body-too-large':err.status===415?'unsupported-media':'invalid-request'});
      const b=q.body;
      if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||typeof b.input!=='string'||!b.input.isWellFormed()||!b.input.trim()||b.input.length>4096)return s.status(400).json({code:'invalid-request'});
      next();
    });
  });
  await app.listen(0,'127.0.0.1');const server=app.getHttpServer();const address=server.address();assert.equal(address.address,'127.0.0.1');
  function call(body,headers={}){const bytes=Buffer.isBuffer(body)?body:Buffer.from(body);return new Promise((ok,fail)=>{const q=request({host:'127.0.0.1',port:address.port,path:'/specimen',method:'POST',agent:false,headers:{'Content-Type':'application/json','Content-Length':bytes.length,...headers}},r=>{const chunks=[];r.on('data',c=>chunks.push(c));r.on('end',()=>ok({status:r.statusCode,body:Buffer.concat(chunks).toString(),cache:r.headers['cache-control']}));r.on('error',fail);});q.setTimeout(2000,()=>q.destroy(Error('HTTP timeout')));q.on('error',fail);q.end(bytes);});}
  const cases=[['valid','{"input":"  hello  "}',201,{}],['malformed','{',400,{}],['extra-key','{"input":"a","other":1}',400,{}],['blank','{"input":"  "}',400,{}],['unpaired-surrogate','{"input":"\\ud800"}',400,{}],['invalid-utf8',Buffer.concat([Buffer.from('{"input":"'),Buffer.from([0xc3,0x28]),Buffer.from('"}')]),400,{}],['large',JSON.stringify({input:'a'.repeat(33000)}),413,{}],['encoding','{"input":"a"}',415,{'Content-Encoding':'gzip'}],['media','input=a',415,{'Content-Type':'application/x-www-form-urlencoded'}],['origin','{"input":"a"}',400,{Origin:'https://example.invalid'}],['cookie','{"input":"a"}',400,{Cookie:'x=y'}]];
  for(const [name,body,status,headers] of cases){const before=effects;const r=await call(body,headers);assert.equal(r.status,status,name);assert.equal(r.cache,'no-store',name);assert.equal(effects-before,status===201?1:0,name);if(name==='valid')assert.equal(JSON.parse(r.body).accepted,'  hello  ');else assert.deepEqual(Object.keys(JSON.parse(r.body)),['code']);console.log('PASS HTTP',name,status);}
  closing=true;const r=await call('{"input":"late"}');assert.equal(r.status,503);assert.equal(effects,1);console.log('PASS HTTP closed admission');
  await app.close();app=undefined;assert.equal(server.listening,false);console.log('PASS Nest listener close');
}finally{if(app)await app.close();}
JS
```

The valid specimen returns Nest's default POST 201 intentionally; real submit must explicitly map acknowledged start to 202, and reconcile to 200. The fake controller echoes the synthetic test value only to prove no trim (real API never echoes input). This checks parser status, controller reachability, cache policy, loopback binding and normal close only. It does not exercise real app socket timers, native RPC, failure/shutdown races, or deployment. If an anchor is unavailable, return that result rather than substitute another library version. No further broad probe is intended; decide remaining pin-specific contracts from this evidence, then defend the selected evolution.
