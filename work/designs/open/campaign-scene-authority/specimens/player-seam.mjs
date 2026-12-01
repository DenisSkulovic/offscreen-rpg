// D04 design-only lab: decoded values, in-memory projections; NOT actual SQL/auth/HTTP/Temporal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
const id = n => `12345678-1234-4234-8234-${String(n).padStart(12,'0')}`;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const bytes=v=>Buffer.byteLength(JSON.stringify(v),'utf8');
const shape=(v,ks)=>{assert.ok(v&&typeof v==='object'&&!Array.isArray(v));assert.deepEqual(Object.keys(v).sort(),[...ks].sort())};
const reasons={held:['authority-revoked','capacity','deadline','preparation-unavailable','execution-unavailable','publication-unavailable'],uncertain:['effect-unsettled','custody-conflict','observation-unavailable'],rejected:['invalid-result','unsupported-input','authority-denied','execution-rejected']};
const terminal=v=>['published','rejected'].includes(v.state);
const int=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max;
function receipt(v){
  shape(v,['clientOperationId','kind','campaignId','version','state','reason','result']);
  assert.ok(uuid.test(v.clientOperationId)&&uuid.test(v.campaignId)&&int(v.version,2147483647));
  assert.ok(['opening','decision'].includes(v.kind));
  assert.ok(['preparing','admitted','running','published',...Object.keys(reasons)].includes(v.state));
  assert.ok(v.state!=='preparing'||v.kind==='opening');
  if(Object.hasOwn(reasons,v.state))assert.ok(reasons[v.state].includes(v.reason));else assert.equal(v.reason,null);
  if(v.state==='published'){
    shape(v.result,['sceneId','sequence']);assert.ok(uuid.test(v.result.sceneId)&&int(v.result.sequence,2048));
    assert.ok(v.kind==='opening'?v.result.sequence===1:v.result.sequence>=2);
  }else assert.equal(v.result,null);
  assert.ok(bytes(v)<=1024);return v;
}
const r=(state='preparing',version=1,extra={})=>({clientOperationId:id(1),kind:'opening',campaignId:id(2),version,state,reason:null,result:null,...extra});
function accept(previous,next,expected){
  receipt(next);assert.equal(next.clientOperationId,expected.key);assert.equal(next.kind,expected.kind);
  if(expected.campaign)assert.equal(next.campaignId,expected.campaign);
  if(next.result&&expected.sequence)assert.equal(next.result.sequence,expected.sequence);
  if(!previous)return next;
  assert.equal(next.campaignId,previous.campaignId);
  if(next.version<previous.version)return previous;
  if(next.version===previous.version||terminal(previous)){assert.deepEqual(next,previous);return previous;}
  return next;
}
const ctx={key:id(1),kind:'opening',campaign:id(2),sequence:1};
test('strict public receipt and no execution-private fields',()=>{
  receipt(r());receipt(r('held',2,{reason:'deadline'}));receipt(r('uncertain',3,{reason:'effect-unsettled'}));receipt(r('rejected',4,{reason:'execution-rejected'}));receipt(r('published',4,{result:{sceneId:id(3),sequence:1}}));
  for(const x of [r('result-ready',2),r('held',2),r('uncertain',2,{reason:'deadline'}),r('published',2,{result:{sceneId:id(3),sequence:2}}),r('preparing',1,{kind:'decision'}),r('running',2,{runId:'private'}),r('running',0),r('rejected',2,{reason:'execution-rejected',result:{sceneId:id(3),sequence:1}})])assert.throws(()=>receipt(x));
});
test('observer correlates exact target, immutable terminal, version and private phase advance',()=>{
  const a=accept(null,r(),ctx);const b=accept(a,r('running',3),ctx);assert.deepEqual(accept(b,r('running',4),ctx),r('running',4));
  assert.equal(accept(b,a,ctx),b);assert.throws(()=>accept(b,r('held',3,{reason:'deadline'}),ctx));
  assert.throws(()=>accept(b,r('running',4,{campaignId:id(99)}),ctx));
  const p=accept(b,r('published',5,{result:{sceneId:id(3),sequence:1}}),ctx);assert.equal(accept(p,{...p},ctx),p);
  assert.throws(()=>accept(p,r('running',6),ctx));assert.throws(()=>accept(p,r('published',6,{result:{sceneId:id(4),sequence:1}}),ctx));
});
const ts='2026-12-01T12:00:00.000Z';
const row=(owner,key,createdAt=ts,campaign=null)=>({owner,createdAt,openingReceipt:r('preparing',1,{clientOperationId:key,campaignId:id(Number(key.slice(-4))+100)}),campaign});
function list(rows,owner,limit,cursor=null){
  assert.ok(int(limit,50));const owned=rows.filter(x=>x.owner===owner);
  if(cursor){shape(cursor,['createdAt','clientOperationId']);assert.ok(owned.some(x=>x.createdAt===cursor.createdAt&&x.openingReceipt.clientOperationId===cursor.clientOperationId));}
  const compare=(x,y)=>x.createdAt===y.createdAt?(x.openingReceipt.clientOperationId<y.openingReceipt.clientOperationId?1:x.openingReceipt.clientOperationId>y.openingReceipt.clientOperationId?-1:0):x.createdAt<y.createdAt?1:-1;
  const sorted=owned.sort(compare).filter(x=>!cursor||x.createdAt<cursor.createdAt||(x.createdAt===cursor.createdAt&&x.openingReceipt.clientOperationId<cursor.clientOperationId));
  const items=sorted.slice(0,limit).map(({owner:_,...item})=>item);const last=items.at(-1);
  return {items,next:sorted.length>limit?{createdAt:last.createdAt,clientOperationId:last.openingReceipt.clientOperationId}:null};
}
test('collection uses stable opening key across admission, with no cross-owner rows or duplicated entry',()=>{
  const rows=[row('a',id(1)),row('a',id(2)),row('a',id(3)),row('b',id(9))];
  const first=list(rows,'a',1);assert.equal(first.items[0].openingReceipt.clientOperationId,id(3));assert.equal(first.items[0].campaign,null);
  const x=rows[2];x.openingReceipt={...x.openingReceipt,state:'admitted',version:2};x.campaign={campaignId:x.openingReceipt.campaignId,viewVersion:1,head:null,activeOperation:x.openingReceipt};
  const second=list(rows,'a',1,first.next);assert.equal(second.items[0].openingReceipt.clientOperationId,id(2));
  assert.equal(list(rows,'a',3).items[0].campaign.activeOperation.state,'admitted');
  assert.throws(()=>list(rows,'a',1,{createdAt:ts,clientOperationId:id(9)}));
  assert.equal(list(rows,'b',10).items.length,1);
});
test('current selector version and fresh eligibility are distinct; history never executable',()=>{
  const head={sceneId:id(3),sequence:1,parentSceneId:null,title:'Scene'};
  const snap={campaignId:id(2),viewVersion:3,head,activeOperation:null};
  const current=(before,after,grant,read=true,write=true)=>{assert.deepEqual(before,after);assert.ok(read);return {viewVersion:after.viewVersion,head:after.head,canChoose:write&&grant&&after.activeOperation===null&&after.head.sequence<2048}};
  assert.deepEqual(current(snap,snap,true),{viewVersion:3,head,canChoose:true});
  assert.deepEqual(current(snap,snap,false),{viewVersion:3,head,canChoose:false});
  assert.deepEqual(current(snap,snap,true,true,false),{viewVersion:3,head,canChoose:false});
  assert.throws(()=>current(snap,snap,true,false,true));
  assert.throws(()=>current(snap,{...snap,viewVersion:4},true));
  const rejected={...r('rejected',5,{reason:'execution-rejected'}),kind:'decision'};const held={...snap,activeOperation:rejected};
  assert.equal(current(held,held,true).canChoose,false);
  const historical=scene=>({scene,canChoose:false});assert.equal(historical(head).canChoose,false);
});
test('worst escaped body and full collection metadata fit logical envelope',()=>{
  const title='x'+'\u0001'.repeat(159);const para='x'+'\0'.repeat(2047);const text='x'+'\u0001'.repeat(499);
  const published=r('published',2147483647,{result:{sceneId:id(3),sequence:1}});
  const meta={sceneId:id(3),sequence:2048,parentSceneId:id(4),title};
  const choices=Array.from({length:6},(_,i)=>({choiceId:id(10+i),label:String(i)+'\u0001'.repeat(119),description:text}));
  const scene={...meta,paragraphs:Array(6).fill(para),offer:{offerId:id(20),prompt:text,choices}};
  assert.ok(bytes({campaignId:id(2),viewVersion:2147483647,activeOperation:r('uncertain',2147483647,{kind:'decision',reason:'observation-unavailable'}),state:'playable',scene,canChoose:false})<=128*1024);
  const item={createdAt:ts,openingReceipt:published,campaign:{campaignId:id(2),viewVersion:2147483647,head:meta,activeOperation:r('uncertain',2147483647,{kind:'decision',reason:'observation-unavailable'})}};
  assert.ok(bytes({items:Array(50).fill(item),next:{createdAt:ts,clientOperationId:id(1)}})<=192*1024);
  assert.ok(bytes({campaignId:id(2),items:Array(50).fill(meta),nextBefore:1})<=128*1024);
});
