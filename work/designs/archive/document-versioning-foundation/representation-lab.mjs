// Offline design specimen, not production code. Run with node representation-lab.mjs.
import {createHash} from 'node:crypto';
import {deflateSync,inflateSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const MAX=1048576, B=64, MAXOPS=16384;
const sha=b=>createHash('sha256').update(b).digest('hex');
const zip=b=>deflateSync(b,{level:6});
const unzip=b=>inflateSync(b,{maxOutputLength:MAX, rejectGarbageAfterEnd:true});
const u32=n=>{let b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
// Fixed source blocks, first matching prefix candidate only. Scan target bytewise;
// verify exact 64 bytes before extending. COPY consumes all matched bytes; no quadratic search.
function patch(base,target){
 const idx=new Map();for(let i=0;i+B<=base.length;i+=B){let k=base.readBigUInt64LE(i);if(!idx.has(k))idx.set(k,i)}
 let i=0,start=0,ops=[];
 const add=(s,e)=>{if(e>s)ops.push(Buffer.concat([Buffer.from([1]),u32(e-s),target.subarray(s,e)]))};
 while(i+B<=target.length){let off=idx.get(target.readBigUInt64LE(i));if(off===undefined||!target.subarray(i,i+B).equals(base.subarray(off,off+B))){i++;continue}
 add(start,i);let n=B;while(i+n<target.length&&off+n<base.length&&target[i+n]===base[off+n])n++;
 ops.push(Buffer.concat([Buffer.from([0]),u32(off),u32(n)]));i+=n;start=i;if(ops.length>MAXOPS)return null;
 }add(start,target.length);if(ops.length>MAXOPS)return null;const out=Buffer.concat(ops);return out.length<=MAX?out:null;
}
function apply(base,p,n){assert(n<=MAX);let out=Buffer.alloc(n),i=0,w=0,ops=0;while(i<p.length){assert(++ops<=MAXOPS);let tag=p[i++];assert(i+4<=p.length);let a=p.readUInt32BE(i);i+=4;if(tag===0){assert(i+4<=p.length);let len=p.readUInt32BE(i);i+=4;assert(len>0&&a+len<=base.length&&w+len<=n);base.copy(out,w,a,a+len);w+=len}else{assert(tag===1&&a>0&&i+a<=p.length&&w+a<=n);p.copy(out,w,i,i+a);i+=a;w+=a}}assert(w===n);return out}
let seed=123456789;function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}const words='harbor gate candle merchant silver tower river witness caravan shadow stone court oath distant weather archive hidden keeper dispute lantern forest copper mountain bridge rumor council winter northern passage'.split(' ');
function line(i){return `${i}: ${Array.from({length:18},()=>words[rand()%words.length]).join(' ')} (${rand().toString(16)})`;}
function* history(kind,n){let rows=Array.from({length:160},(_,i)=>line(i));for(let i=0;i<n;i++){if(i){if(kind==='rewrite')rows=rows.map((_,j)=>line(j));else if(kind==='append')rows.push(line(rows.length));else if(kind==='scattered')for(let k=0;k<8;k++){let j=rand()%rows.length;rows[j]=line(j)}else{let j=rand()%rows.length;rows[j]=line(j)}}let content=kind==='json'?{kind:'json',schemaId:'fixture.v1',data:rows.map((text,j)=>({id:j,text,active:j%3===0}))}:{kind:'markdown',body:rows.join('\n')+'\n'};yield content}}
// Fixture keys are ordinary ASCII; explicit recursive key emission mirrors the proposed ordering, not full JCS validation.
function canonical(v){return v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'}
function record(content,g,parent){return Buffer.from(canonical({content,documentId:'123e4567-e89b-42d3-a456-426614174000',format:'offscreen.document-revision.v1',generation:g,parent}));}
function test(kind,n){let raw=0,snap=0,chain=0,anchor=0,dict=0,anchorCount=0,dictCount=0,enc=0,dec=0,prev,base,baseGen=0,dBase,dGen=0,hash=null,max=0;let i=0;for(let content of history(kind,n)){i++;let b=record(content,i,hash&&{documentId:'123e4567-e89b-42d3-a456-426614174000',generation:i-1,revisionId:hash});hash=sha(b);assert(b.length<=MAX);max=Math.max(max,b.length);raw+=b.length;let t=performance.now();let s=zip(b);let snapshotTime=performance.now()-t;snap+=13+s.length;let cp=prev&&patch(prev,b);chain+=cp?Math.min(13+s.length,53+zip(cp).length):13+s.length; if(cp)assert(apply(prev,cp,b.length).equals(b)); t=performance.now();
 let p=base&&i-baseGen<32?patch(base,b):null,z=p&&zip(p);let use=z&&53+z.length<=.65*(13+s.length);enc+=snapshotTime+performance.now()-t;t=performance.now();if(use){anchor+=53+z.length;assert(sha(apply(base,unzip(z),b.length))===hash)}else{base=b;baseGen=i;anchorCount++;anchor+=13+s.length;assert(sha(unzip(s))===hash)}dec+=performance.now()-t;
 let dz=dBase&&i-dGen<32?deflateSync(b,{level:6,dictionary:dBase.subarray(-32768)}):null;if(dz&&53+dz.length<=.65*(13+s.length)){dict+=53+dz.length;assert(sha(inflateSync(dz,{dictionary:dBase.subarray(-32768),maxOutputLength:MAX}))===hash)}else{dBase=b;dGen=i;dictCount++;dict+=13+s.length}prev=b;
 }return {kind,n,raw,snap,chain,anchor,dict,anchorCount,dictCount,max,encodeMs:Math.round(enc),decodeMs:Math.round(dec)} }
const base=Buffer.from('A'.repeat(100)+'B'.repeat(100)),target=Buffer.from('A'.repeat(100)+'C'.repeat(100));let p=patch(base,target);assert(apply(base,p,target.length).equals(target));assert.throws(()=>apply(base,Buffer.from([0,0,0,0,0,255,255,255,255]),target.length));assert.throws(()=>apply(base,p,target.length-1));assert.notEqual(sha(apply(Buffer.from('X'.repeat(200)),p,target.length)),sha(target));assert.throws(()=>inflateSync(zip(Buffer.alloc(1024)),{maxOutputLength:100}));
const results=[test('small',10000),test('append',300),test('scattered',300),test('json',300),test('rewrite',100)];
console.log(JSON.stringify({node:process.version,zlib:process.versions.zlib,peakProcessRSSKiB:process.resourceUsage().maxRSS,results},null,2));
