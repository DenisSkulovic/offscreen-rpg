// D08 design-only executable specimen. No real HTTP, Nest, native auth or DB.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, timingSafeEqual } from 'node:crypto';
const PREFIX = '/api/application/v1/fixtures';
const ORIGIN = 'http://127.0.0.1:3100';
const PRESENTED_TAG = /^v1\.(?:player|staff)\.[0-9a-f]{64}$/;
const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$/;
const routes = new Map([
  [`GET ${PREFIX}/alpha`, 'alpha'], [`GET ${PREFIX}/beta`, 'beta'],
  [`POST ${PREFIX}/compute`, 'compute'],
]);
// Fake proof authority only; models native lookup, never installs a test bypass.
const tag = (account, session) => 'v1.player.' + createHmac('sha256','test-only-secret').update(JSON.stringify(['offscreen.web-owner',1,'player',account,session])).digest('hex');
const A = Object.freeze({accountId:'user-a', ownerTag:tag('user-a','s1')});
const B = Object.freeze({accountId:'user-b', ownerTag:tag('user-b','s2')});
const reply = (status, code, ownerTag) => ({status, headers: {'cache-control':'no-store','x-offscreen-web-protocol':'1', ...(ownerTag ? {'x-offscreen-owner':ownerTag}: {})}, body:typeof code==='string'?{code}:code});
function decode(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength>1024) return null;
  try {
    const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    // Intentionally canonical, flat fixture encoding; no general JSON codec claim.
    const m=/^\{"left":(0|[1-9][0-9]{0,2}),"right":(0|[1-9][0-9]{0,2})\}$(?![\s\S])/.exec(text);
    if (!m) return null;
    return {left:Number(m[1]),right:Number(m[2])};
  } catch { return null; }
}
const deferred = () => {let resolve,reject; const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
function lane({lookup, enabled=true, now=()=>0}) {
  let draining=false, active=null, releases=0, diagnostics=0;
  let calls=0;
  const owner = {alpha:'user-a', beta:'user-b'};
  function start({method,path,headers,bytes=new Uint8Array(), receive}) {
    // This is the already-captured header/body abstraction, not a raw parser.
    const route=routes.get(`${method} ${path}`);
    if (!enabled||!route) return {response:Promise.resolve(reply(404,'web_not_found'))};
    const h=new Map();
    for (const [k,v] of headers) {const name=k.toLowerCase();if(h.has(name))return {response:Promise.resolve(reply(400,'web_malformed'))};h.set(name,v);}
    if(h.has('authorization')||h.has('x-offscreen-user')||h.has('x-offscreen-account'))return {response:Promise.resolve(reply(400,'web_malformed'))};
    if ((h.has('origin')&&h.get('origin')!==ORIGIN)||(route==='compute'&&h.get('origin')!==ORIGIN))return {response:Promise.resolve(reply(403,'invalid_origin'))};
    if (!h.has('x-offscreen-owner'))return {response:Promise.resolve(reply(428,'web_owner_required'))};
    const expected=h.get('x-offscreen-owner');
    if (!PRESENTED_TAG.test(expected))return {response:Promise.resolve(reply(400,'web_malformed'))};
    if (draining||active?.stuck)return {response:Promise.resolve(reply(503,'web_unavailable'))};
    if (active)return {response:Promise.resolve(reply(429,'web_rate_limited'))};
    const permit={stuck:false, ended:false, received:false, settled:deferred()};
    active=permit;
    const startAt=now();const response=deferred();
    const owns=()=>active===permit;
    const finish=(r)=>{if(owns()&&!permit.ended){permit.ended=true;response.resolve(r);}};
    const expired=()=>!owns()||permit.ended||draining||now()-startAt>=4000;
    const refuseLate=()=>finish(reply(503,'web_unavailable'));
    const disconnect=()=>finish(null);
    // Normal IncomingMessage close with a complete message is not a disconnect.
    const requestClose=(complete)=>{if(owns()&&!complete)disconnect();};
    const responseClose=(finished)=>{if(owns()&&!finished)disconnect();};
    void (async()=>{
      try {
        if(expired()){refuseLate();return;}
        if(receive){bytes=await receive();} // actual modeled receive/cleanup promise
        if(receive&&now()-startAt>=2000){refuseLate();return;}
        permit.received=true;
        if(expired()){refuseLate();return;}
        if(bytes.byteLength>1024){finish(reply(413,'web_body_too_large'));return;}
        const input=route==='compute'?decode(bytes):null;
        if ((route==='compute'&&(h.get('content-type')!=='application/json'||!input))||(route!=='compute'&&bytes.byteLength!==0)) {finish(reply(400,'web_malformed'));return;}
        if(expired()){refuseLate();return;}
        const proof=await lookup(h.get('cookie')); // actual promise retained in this model
        if (expired()){finish(reply(503,'web_unavailable'));return;}
        if(!proof){finish(reply(401,'unauthenticated'));return;}
        if(!PLAYER_TAG.test(proof.ownerTag)){finish(reply(503,'web_unavailable'));return;}
        if(expected.length!==proof.ownerTag.length||!timingSafeEqual(Buffer.from(expected),Buffer.from(proof.ownerTag))){finish(reply(409,'web_owner_changed'));return;}
        if(route==='compute'&&proof.accountId!=='user-a'){finish(reply(403,'web_forbidden'));return;}
        if(route!=='compute'&&owner[route]!==proof.accountId){finish(reply(404,'web_not_found'));return;}
        if(expired()){refuseLate();return;}
        calls++;
        finish(reply(200,route==='compute'?{sum:input.left+input.right}:{fixtureId:route,label:route==='alpha'?'Alpha fixture':'Beta fixture'},proof.ownerTag));
      } catch {finish(reply(503,'web_unavailable'));}
      finally {
        if(owns()) { active=null; releases++; permit.settled.resolve(); }
      }
    })();
    return {response:response.promise,settled:permit.settled.promise,
      deadline:()=>{if(owns()&&now()-startAt>=4000)refuseLate();},
      disconnect,requestClose,responseClose,
      markStuck:()=>{if(owns()&&!permit.stuck&&now()-startAt>=20000){permit.stuck=true;diagnostics++;}}};
  }
  return {start,get calls(){return calls},get busy(){return active!==null},get releases(){return releases},get diagnostics(){return diagnostics},
    drain(){draining=true;return active?.settled.promise??Promise.resolve();}};
}

const request=(proof=A, route='alpha', extra=[])=>({method:route==='compute'?'POST':'GET',path:`${PREFIX}/${route}`,headers:[['cookie','opaque'],['x-offscreen-owner',proof.ownerTag],...(route==='compute'?[['origin',ORIGIN],['content-type','application/json']]:[]),...extra],bytes:route==='compute'?Buffer.from('{"left":4,"right":9}'):new Uint8Array()});
const run=async(l,r)=>await l.start(r).response;
test('owned read and exact admitted echo',async()=>{const l=lane({lookup:async()=>A});assert.deepEqual(await run(l,request()),reply(200,{fixtureId:'alpha',label:'Alpha fixture'},A.ownerTag));assert.equal(l.calls,1);});
test('missing or foreign fixture never invokes use case',async()=>{const l=lane({lookup:async()=>A});assert.equal((await run(l,request(A,'beta'))).status,404);assert.equal((await run(l,request(A,'missing'))).status,404);assert.equal(l.calls,0);});
test('replaced session or owner refuses with no tag',async()=>{const l=lane({lookup:async()=>B});const r=await run(l,request(A));assert.equal(r.status,409);assert.equal(r.headers['x-offscreen-owner'],undefined);assert.equal(l.calls,0);});
test('missing auth and lookup failure are distinct',async()=>{for(const [lookup,status] of [[async()=>null,401],[async()=>{throw Error('SECRET')},503]]){const l=lane({lookup});const r=await run(l,request());assert.equal(r.status,status);assert(!JSON.stringify(r).includes('SECRET'));assert.equal(l.calls,0);}});
test('developer capability separate from login',async()=>{const a=lane({lookup:async()=>A});assert.deepEqual((await run(a,request(A,'compute'))).body,{sum:13});const b=lane({lookup:async()=>B});assert.equal((await run(b,request(B,'compute'))).status,403);assert.equal(b.calls,0);});
test('preauth refusal: disabled, wrong path/method, duplicate header, origin, bearer, missing owner',async()=>{let n=0;const lookup=async()=>{n++;return A;};const l=lane({lookup});const cases=[[lane({lookup,enabled:false}),request(),404],[l,{...request(),path:PREFIX+'/alpha?x=1'},404],[l,{...request(),method:'HEAD'},404],[l,request(A,'alpha',[['X-Offscreen-Owner',A.ownerTag]]),400],[l,request(A,'alpha',[['origin','https://foreign.invalid']]),403],[l,request(A,'alpha',[['authorization','Bearer nope']]),400],[l,{...request(),headers:[['cookie','opaque']]},428]];for(const [host,r,s] of cases)assert.equal((await run(host,r)).status,s);assert.equal(n,0);});
test('canonical flat fixture body rejects duplicate keys, overflow, BOM and invalid UTF-8 before auth',async()=>{let n=0;const l=lane({lookup:async()=>{n++;return A;}});for(const bytes of [Buffer.from('{"left":1,"left":2,"right":3}'),Buffer.from('{"left":1000,"right":0}'),Buffer.from('\ufeff{"left":1,"right":2}'),Buffer.from([0xff]),Buffer.from('{"left":1,"right":2}\n')])assert.equal((await run(l,{...request(A,'compute'),bytes})).status,400);assert.equal((await run(l,{...request(A,'compute'),bytes:new Uint8Array(1025)})).status,413);assert.equal(n,0);});
test('deadline retains physical permit, late identity never invokes, stuck refuses',async()=>{const d=deferred();let clock=0;const l=lane({lookup:()=>d.promise,now:()=>clock});const one=l.start(request());assert.equal(l.busy,true);clock=4000;one.deadline();assert.equal((await one.response).status,503);assert.equal((await run(l,request())).status,429);clock=20000;one.markStuck();assert.equal((await run(l,request())).status,503);d.resolve(A);await one.settled;assert.equal(l.busy,false);assert.equal(l.calls,0);assert.equal((await run(l,request())).status,200);});
test('disconnect does not release work; drain waits and suppresses late dispatch',async()=>{const d=deferred();const l=lane({lookup:()=>d.promise});const one=l.start(request());one.disconnect();assert.equal(await one.response,null);assert.equal(l.busy,true);let done=false;const drain=l.drain().then(()=>{done=true});await Promise.resolve();assert.equal(done,false);assert.equal((await run(l,request())).status,503);d.resolve(A);await drain;assert.equal(done,true);assert.equal(l.calls,0);});
test('elapsed deadline refuses invocation even before timer callback',async()=>{const d=deferred();let clock=0;const l=lane({lookup:()=>d.promise,now:()=>clock});const r=l.start(request());clock=4001;d.resolve(A);assert.equal((await r.response).status,503);await r.settled;assert.equal(l.calls,0);});
test('same account new session is a distinct incarnation; new capture may read same stable owner',async()=>{const a2=Object.freeze({accountId:'user-a',ownerTag:tag('user-a','s3')});const l=lane({lookup:async()=>a2});const stale=await run(l,request(A));assert.equal(stale.status,409);assert.equal(stale.headers['x-offscreen-owner'],undefined);assert.equal(l.calls,0);assert.equal((await run(l,request(a2))).status,200);assert.equal(l.calls,1);});
test('valid staff tag is correlation only; valid player session mismatches, missing session remains unauthenticated',async()=>{const staff={ownerTag:'v1.staff.'+'0'.repeat(64)};const l=lane({lookup:async()=>A});const r=await run(l,request(staff));assert.equal(r.status,409);assert.equal(r.headers['x-offscreen-owner'],undefined);assert.equal(l.calls,0);const missing=lane({lookup:async()=>null});assert.equal((await run(missing,request(staff))).status,401);});
test('retired request timers and events cannot poison successor',async()=>{let n=0,clock=0;const d=deferred();const l=lane({lookup:()=>++n===1?Promise.resolve(A):d.promise,now:()=>clock});const first=l.start(request());await first.settled;const second=l.start(request());clock=20000;first.markStuck();first.deadline();first.requestClose(false);first.responseClose(false);first.disconnect();assert.equal(l.diagnostics,0);assert.equal(l.releases,1);assert.equal((await run(l,request())).status,429);second.markStuck();second.markStuck();assert.equal(l.diagnostics,1);assert.equal((await run(l,request())).status,503);d.resolve(A);assert.equal((await second.response).status,503);await second.settled;assert.equal(l.releases,2);second.markStuck();assert.equal(l.diagnostics,1);});
test('complete request close does not cancel delayed auth GET or POST',async()=>{for(const route of ['alpha','compute']){const d=deferred();const l=lane({lookup:()=>d.promise});const r=l.start(request(A,route));r.requestClose(true);d.resolve(A);assert.equal((await r.response).status,200);await r.settled;r.responseClose(true);assert.equal(l.calls,1);assert.equal(l.releases,1);}});
test('drain during lookup without disconnect retains permit until reject or resolve',async()=>{for(const reject of [true,false]){const d=deferred();const l=lane({lookup:()=>d.promise});const r=l.start(request());let drained=false;const drain=l.drain().then(()=>{drained=true;});await Promise.resolve();assert.equal(drained,false);assert.equal(l.busy,true);assert.equal((await run(l,request())).status,503);if(reject)d.reject(Error('native failure'));else d.resolve(A);assert.equal((await r.response).status,503);await drain;assert.equal(l.calls,0);assert.equal(l.releases,1);assert.equal(l.busy,false);}});
test('elapsed before native lookup after receiving body never starts native work',async()=>{const d=deferred();let clock=0,n=0;const l=lane({lookup:async()=>{n++;return A;},now:()=>clock});const r=l.start({...request(A,'compute'),receive:()=>d.promise});clock=4001;d.resolve(request(A,'compute').bytes);assert.equal((await r.response).status,503);await r.settled;assert.equal(n,0);assert.equal(l.releases,1);});
test('premature request close during receive retains cleanup; premature response close after receive retains native promise',async()=>{const d=deferred();let n=0;const l=lane({lookup:async()=>{n++;return A;}});const r=l.start({...request(A,'compute'),receive:()=>d.promise});r.requestClose(false);assert.equal(await r.response,null);assert.equal(l.busy,true);d.reject(Error('receive cleanup'));await r.settled;assert.equal(n,0);assert.equal(l.releases,1);const proof=deferred();const other=lane({lookup:()=>proof.promise});const q=other.start(request());q.requestClose(true);q.responseClose(false);assert.equal(await q.response,null);assert.equal(other.busy,true);proof.resolve(A);await q.settled;assert.equal(other.calls,0);assert.equal(other.releases,1);});
test('positive B read and reciprocal owner denial',async()=>{const l=lane({lookup:async()=>B});assert.deepEqual(await run(l,request(B,'beta')),reply(200,{fixtureId:'beta',label:'Beta fixture'},B.ownerTag));assert.equal((await run(l,request(B,'alpha'))).status,404);assert.equal(l.calls,1);});
