// D07/D09 H01 design discriminator only. No React, real Storage, HTTP or SQL.
import test from 'node:test';
import assert from 'node:assert/strict';
const TTL=86400000;
class Model {
  owner=1; gen=1; n=0; now=1; entries=[]; flights=new Map(); bodies=new Set(); calls=[]; valid=true; available=true; fresh=new Map();
  guard(owner=this.owner){if(owner!==this.owner||!this.available||!this.valid) throw Error('custody');}
  slot(kind,c){return kind==='opening'?'opening':c;}
  token(e){return {owner:this.owner,gen:this.gen,key:e.key,rev:e.rev};}
  find(t){this.guard(t.owner);if(t.gen!==this.gen)throw Error('generation');const e=this.entries.find(e=>e.key===t.key&&e.rev===t.rev);if(!e)throw Error('stale');return e;}
  readCurrent(c,eligible){this.fresh.set(c,eligible);}
  begin(kind,c=null,explicit=true){this.guard();const s=this.slot(kind,c);if(!explicit||this.entries.length>=8||this.entries.some(e=>e.mode==='retry'&&this.slot(e.kind,e.c)===s)||[...this.flights.values()].some(e=>e.slot===s)||kind==='decision'&&this.fresh.get(c)!==true)throw Error('excluded');const e={key:++this.n,rev:++this.n,kind,c,mode:'retry',created:this.now};this.entries.push(e);this.bodies.add(e.key);this.fresh.delete(c);this.dispatch(e);return this.token(e);}
  dispatch(e){this.flights.set(e.key,{slot:this.slot(e.kind,e.c),token:++this.n});this.calls.push(e.key);}
  settle(key,token=this.flights.get(key)?.token){if(this.flights.get(key)?.token===token)this.flights.delete(key);}
  reload(){this.owner++;this.flights.clear();this.bodies.clear();this.fresh.clear();}
  changeOwner(){this.owner++;this.bodies.clear();this.fresh.clear();}
  retry(t,observation){const e=this.find(t);if(e.mode!=='retry'||!this.bodies.has(e.key)||this.now<e.created||this.now-e.created>=TTL||this.flights.has(e.key)||!['404','nonterminal'].includes(observation))throw Error('not retryable');this.dispatch(e);}
  observe(t,_outcome){this.find(t);/* observation never changes exclusion or asserts no admission */}
  release(t,confirm){const e=this.find(t);if(!confirm||e.mode!=='retry'||this.flights.has(e.key))throw Error('release refused');e.mode='watch';e.rev=++this.n;this.bodies.delete(e.key);this.fresh.delete(e.c);return this.token(e);}
  forget(t,confirm){const e=this.find(t);if(!confirm||e.mode!=='watch'||this.flights.has(e.key))throw Error('forget refused');this.entries=this.entries.filter(x=>x!==e);this.fresh.delete(e.c);}
  terminal(t){const e=this.find(t);this.entries=this.entries.filter(x=>x!==e);this.bodies.delete(e.key);}
  reset(owner,rawGen,confirm){if(owner!==this.owner||!confirm||!this.available||rawGen!==this.gen||this.flights.size)throw Error('reset refused');this.gen++;this.entries=[];this.valid=true;this.bodies.clear();this.fresh.clear();}
}
const opening=()=>{const m=new Model();const t=m.begin('opening');m.settle(t.key);return [m,t];};
const current=(m,t)=>m.token(m.entries.find(e=>e.key===t.key));
test('busy + reload + 404: explicit release then distinct opening, old identity retained',()=>{let [m,t]=opening();m.reload();t=current(m,t);m.observe(t,'404');assert.throws(()=>m.retry(t,'404'));assert.throws(()=>m.begin('opening'));m.release(t,true);const b=m.begin('opening');assert.notEqual(b.key,t.key);assert.equal(m.entries.length,2);assert.equal(m.entries[0].mode,'watch');});
test('404 then delayed old commit remains observable; not auto retry',()=>{let [m,t]=opening();m.observe(t,'404');let w=m.release(t,true);assert.equal(m.calls.length,1);m.observe(w,'published');m.terminal(w);assert.equal(m.calls.length,1);});
test('exact retry preserves key only with body and allowed observation',()=>{let [m,t]=opening();assert.throws(()=>m.retry(t,'unavailable'));m.retry(t,'404');assert.deepEqual(m.calls,[t.key,t.key]);});
test('explicit release never converts old Retry into Create',()=>{let [m,t]=opening();let w=m.release(t,true);assert.throws(()=>m.retry(w,'404'));assert.throws(()=>m.begin('opening',null,false));assert.equal(m.calls.length,1);});
test('decision release requires fresh current read and separate choice',()=>{let m=new Model();m.readCurrent('A',true);let t=m.begin('decision','A');m.settle(t.key);m.readCurrent('A',true);m.release(t,true);assert.throws(()=>m.begin('decision','A'));m.readCurrent('A',false);assert.throws(()=>m.begin('decision','A'));m.readCurrent('A',true);assert.notEqual(m.begin('decision','A').key,t.key);});
test('unsettled transport cannot be released on deadline or expiry',()=>{let m=new Model();let t=m.begin('opening');m.now+=TTL;assert.throws(()=>m.release(t,true));m.settle(t.key);assert.doesNotThrow(()=>m.release(t,true));});
test('expiry disables resend but permits explicit local disposal; no inferred outcome',()=>{let [m,t]=opening();m.now+=TTL;assert.throws(()=>m.retry(t,'404'));assert.equal(m.entries.length,1);let w=m.release(t,true);m.forget(w,true);assert.equal(m.entries.length,0);assert.equal(m.calls.length,1);});
test('clock rollback refuses resend',()=>{let [m,t]=opening();m.now=0;assert.throws(()=>m.retry(t,'404'));assert.doesNotThrow(()=>m.release(t,true));});
test('full store with unknown entries has bounded explicit recovery',()=>{let m=new Model();let watch=[];for(let i=0;i<8;i++){let t=m.begin('opening');m.settle(t.key);watch.push(m.release(t,true));}assert.throws(()=>m.begin('opening'));assert.throws(()=>m.forget(watch[0],false));m.forget(watch[0],true);assert.equal(m.entries.length,7);assert.doesNotThrow(()=>m.begin('opening'));});
test('corrupt store reset requires confirmation, exact generation and usable storage',()=>{let [m,t]=opening();m.valid=false;assert.throws(()=>m.begin('opening'));assert.throws(()=>m.reset(m.owner,m.gen,false));assert.throws(()=>m.reset(m.owner,m.gen+1,true));m.available=false;assert.throws(()=>m.reset(m.owner,m.gen,true));m.available=true;m.reset(m.owner,m.gen,true);assert.throws(()=>m.terminal(t));assert.doesNotThrow(()=>m.begin('opening'));});
test('old callback cannot remove watch or new entry',()=>{let [m,t]=opening();let w=m.release(t,true);let b=m.begin('opening');assert.throws(()=>m.terminal(t));assert.equal(m.entries.length,2);m.terminal(w);assert.equal(m.entries[0].key,b.key);});
test('owner change during recovery denies old storage mutation',()=>{let [m,t]=opening();m.changeOwner();assert.throws(()=>m.release(t,true));assert.throws(()=>m.reset(t.owner,t.gen,true));assert.equal(m.entries.length,1);});
test('reset cannot discard in-flight local command',()=>{let m=new Model();let t=m.begin('opening');assert.throws(()=>m.reset(m.owner,m.gen,true));m.settle(t.key);m.reset(m.owner,m.gen,true);assert.equal(m.entries.length,0);});
test('old flight settlement does not release newer flight',()=>{let [m,t]=opening();m.retry(t,'404');let old=m.flights.get(t.key).token;m.settle(t.key,old);m.retry(t,'404');m.settle(t.key,old);assert.equal(m.flights.has(t.key),true);});
test('unrelated campaign slots independent, no implicit eviction',()=>{let m=new Model();m.readCurrent('A',true);let a=m.begin('decision','A');m.readCurrent('B',true);let b=m.begin('decision','B');assert.notEqual(a.key,b.key);m.settle(a.key);m.release(a,true);assert.equal(m.entries.find(x=>x.key===b.key).mode,'retry');});
