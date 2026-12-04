#!/usr/bin/env python3
"""AUTHN-D01 design diagnostic. No repository edits, real OAuth or PostgreSQL.
Explicit --install-scratch permits npm package retrieval into a temporary directory.
The memory adapter and injected faults are test fixtures, not production code.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

BASELINE = 'adb218900880cb468ada1fcad6d80362c200fc02'
PINS = {'better-auth': '1.7.29', 'express': '5.2.1', 'better-call': '1.4.6', '@better-fetch/fetch': '1.3.3'}
SPECIMEN = r'''
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Synthetic provider boundary. Never call the network from SDK fetch.
let providerCalls = [];
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const target = url.origin + url.pathname;
  providerCalls.push(target);
  if (target === 'https://github.com/login/oauth/access_token') {
    return Response.json({access_token:'fixture-access-token',token_type:'bearer',scope:'read:user,user:email'});
  }
  if (target === 'https://api.github.com/user') {
    return Response.json({id:12345,login:'fixture',name:'Fixture',email:'fixture@example.invalid',avatar_url:'https://example.invalid/avatar'});
  }
  if (target === 'https://api.github.com/user/emails') {
    return Response.json([{email:'fixture@example.invalid',primary:true,verified:true,visibility:'private'}]);
  }
  throw new Error('unexpected fixture fetch; no external request sent');
};
const { default: express } = await import('express');
const { betterAuth } = await import('better-auth');
const { toNodeHandler } = await import('better-auth/node');
const { memoryAdapter } = await import('better-auth/adapters/memory');
const { createAuthMiddleware, APIError } = await import('better-auth/api');

// Confirm the actual resolved versions, including the SDK's own transitive imports.
function packageAt(require, name) {
  let dir = dirname(require.resolve(name));
  for (;;) {
    try { const p=JSON.parse(readFileSync(join(dir,'package.json'),'utf8')); if(p.name===name) return p.version; } catch {}
    const parent=dirname(dir); if(parent===dir) throw Error('cannot identify package '+name); dir=parent;
  }
}
const rootRequire=createRequire(import.meta.url);
const sdkRequire=createRequire(rootRequire.resolve('better-auth'));
const coreRequire=createRequire(sdkRequire.resolve('@better-auth/core'));
const versions={node:process.version,express:packageAt(rootRequire,'express'),betterAuth:packageAt(rootRequire,'better-auth'),betterCall:packageAt(sdkRequire,'better-call'),betterFetch:packageAt(coreRequire,'@better-fetch/fetch')};
console.log('VERSIONS '+JSON.stringify(versions));
assert.equal(versions.express,'5.2.1'); assert.equal(versions.betterAuth,'1.7.29'); assert.equal(versions.betterCall,'1.4.6'); assert.equal(versions.betterFetch,'1.3.3');

const app=express();
const server=http.createServer(app);
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const origin='http://127.0.0.1:'+server.address().port;
const db={user:[],account:[],session:[],verification:[],rateLimit:[]};
let fault='none', strictLogout=true, auth, sdkEntries=0, injectHeaderFailure=false;
const unavailable=()=>APIError.from('SERVICE_UNAVAILABLE',{code:'AUTH_UNAVAILABLE',message:'Authentication unavailable'});
const query={disableCookieCache:true,disableRefresh:true};
auth=betterAuth({
  appName:'AUTHN-D01 specimen', baseURL:origin, basePath:'/api/auth',
  secret:'fixture-only-not-a-real-secret-9a7ce11c43d2be58', trustedOrigins:[origin],
  database:memoryAdapter(db), telemetry:{enabled:false}, logger:{disabled:true},
  emailAndPassword:{enabled:false}, socialProviders:{github:{clientId:'fixture-client',clientSecret:'fixture-client-secret'}},
  account:{accountLinking:{enabled:false},encryptOAuthTokens:true},
  session:{expiresIn:604800,disableSessionRefresh:true,cookieCache:{enabled:false}},
  // Deliberately disabled ONLY for this memory-adapter protocol diagnostic.
  // Shared database rate limiting, concurrency and real SQL remain untested.
  rateLimit:{enabled:false},
  advanced:{useSecureCookies:false,trustedProxyHeaders:false,ipAddress:{ipAddressHeaders:['x-offscreen-client-ip']}},
  onAPIError:{errorURL:origin+'/sign-in'},
  databaseHooks:{session:{delete:{before:async()=>{
    if(fault==='throw') throw Error('FIXTURE_PRIVATE_DELETE_SENTINEL');
    if(fault==='noop') return false;
  }}}},
  hooks:{before:createAuthMiddleware(async ctx=>{
    if(ctx.path==='/sign-in/social') {
      const b=ctx.body;
      if(b?.provider!=='github'||b.scopes!==undefined||b.additionalParams!==undefined||b.idToken!==undefined||b.additionalData!==undefined)
        throw APIError.from('BAD_REQUEST',{code:'UNSELECTED_OAUTH_INPUT',message:'Invalid sign-in request'});
    }
    if(ctx.path!=='/sign-out'||!strictLogout) return;
    try {
      const current=await auth.api.getSession({headers:ctx.headers,query});
      if(current) {
        const revoked=await auth.api.revokeSession({headers:ctx.headers,body:{token:current.session.token}});
        if(revoked?.status!==true) throw unavailable();
      }
    } catch { throw unavailable(); }
  })},
});
const native=toNodeHandler(auth), parser=express.json({type:'application/json',limit:65536,strict:true,inflate:false});
const postPaths=new Set(['/api/auth/sign-in/social','/api/auth/sign-out']);
const callback='/api/auth/callback/github';
const hasBody=r=>r.headers['transfer-encoding']!==undefined||Number(r.headers['content-length']||0)>0;
function reject(res,status){res.status(status).json({code:'fixture_refusal'});}
// Only a disposable transport specimen, not a proposed application router.
app.use((req,res,next)=>{
  const path=req.originalUrl.split('?')[0];
  res.setHeader('Cache-Control','no-store');
  const post=req.method==='POST'&&postPaths.has(path);
  const get=req.method==='GET'&&path===callback;
  if(!post&&!get) return reject(res,404);
  if(get&&hasBody(req)) return reject(res,400);
  if(post&&req.headers.origin!==origin) return reject(res,403);
  if(post&&hasBody(req)&&(!/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?$/i.test(req.headers['content-type']||'')||
       (req.headers['content-encoding']!==undefined&&req.headers['content-encoding']!=='identity'))) return reject(res,415);
  const invoke=()=>{
    req.headers.host=new URL(origin).host;
    req.headers['x-forwarded-proto']='http'; delete req.headers[':authority'];
    req.headers['x-offscreen-client-ip']=req.socket.remoteAddress;
    if(injectHeaderFailure){
      const setHeader=res.setHeader.bind(res);
      res.setHeader=(name,value)=>{if(name.toLowerCase()==='set-cookie')throw Error('FIXTURE_PRIVATE_HEADER_SENTINEL');return setHeader(name,value);};
    }
    sdkEntries++;
    Promise.resolve(native(req,res)).catch(next);
  };
  if(post) parser(req,res,err=>err?next(err):invoke()); else invoke();
});
app.use((err,req,res,next)=>{
  if(res.headersSent) {res.destroy();return;}
  reject(res,[400,413,415].includes(err.status)?err.status:500);
});
function request(method,path,{body,headers={}}={}){
  return new Promise((resolve,reject)=>{
    const r=http.request(origin,{method,path,headers},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString('utf8')}));
    });
    r.on('error',reject);r.setTimeout(8000,()=>r.destroy(Error('fixture HTTP timeout')));
    if(body!==undefined)r.write(body);r.end();
  });
}
const signIn='/api/auth/sign-in/social', signOut='/api/auth/sign-out';
const jsonHeaders={origin,'content-type':'application/json'};
const signInBody=JSON.stringify({provider:'github',callbackURL:'/account',errorCallbackURL:'/sign-in'},null,2); // intentionally changes byte count on JSON reserialization
const cookies=r=>r.headers['set-cookie']||[];
const cookieHeader=r=>cookies(r).map(x=>x.split(';')[0]).join('; ');
const live=cookie=>auth.api.getSession({headers:new Headers({cookie}),query});
const noSecrets=r=>!r.text.includes('FIXTURE_PRIVATE_')&&!r.text.includes('fixture-access-token')&&!r.text.includes('fixture-client-secret');
let passes=0, fails=0, sessionCookie;
async function test(name,fn){
  try {const detail=await fn();passes++;console.log('PASS '+name+(detail?' '+detail:''));}
  catch(err){fails++;const scalar=v=>typeof v==='number'||typeof v==='boolean'?String(v):'redacted';const line=String(err?.stack||'').match(/specimen\.mjs:(\d+):(\d+)/)?.[1];console.log('FAIL '+name+' '+(err?.code==='ERR_ASSERTION'?'assertion':'exception')+' '+(err?.name||'Error')+' line='+(line||'?')+' actual='+scalar(err?.actual)+' expected='+scalar(err?.expected));}
}
async function refusal(name,method,path,options,status){await test(name,async()=>{
  const before=sdkEntries;const r=await request(method,path,options);assert.equal(r.status,status);assert.equal(sdkEntries,before);assert.ok(noSecrets(r));return 'status='+r.status;
});}
try {
  await refusal('wrong method','GET',signIn,{},404);
  await refusal('HEAD callback','HEAD',callback,{},404);
  await refusal('unadmitted native get-session','GET','/api/auth/get-session',{},404);
  await refusal('path alias','POST',signIn+'/',{body:signInBody,headers:jsonHeaders},404);
  await refusal('foreign Origin','POST',signIn,{body:signInBody,headers:{...jsonHeaders,origin:'https://example.invalid'}},403);
  await refusal('missing Origin','POST',signIn,{body:signInBody,headers:{'content-type':'application/json'}},403);
  await refusal('malformed JSON','POST',signIn,{body:'{',headers:jsonHeaders},400);
  const large='x'.repeat(65537);
  await refusal('declared body overflow','POST',signIn,{body:large,headers:{...jsonHeaders,'content-length':large.length}},413);
  await refusal('chunked body overflow','POST',signIn,{body:large,headers:{...jsonHeaders,'transfer-encoding':'chunked'}},413);
  await refusal('unsupported media','POST',signIn,{body:'x',headers:{origin,'content-type':'text/plain'}},415);
  await refusal('compressed body','POST',signIn,{body:'x',headers:{...jsonHeaders,'content-encoding':'gzip'}},415);
  await test('extra scopes refused by native hook',async()=>{
    const count=providerCalls.length;const r=await request('POST',signIn,{body:JSON.stringify({provider:'github',callbackURL:'/account',scopes:['repo']}),headers:jsonHeaders});assert.ok(r.status>=400);assert.equal(providerCalls.length,count);assert.ok(noSecrets(r));return 'status='+r.status;
  });
  await test('native callback rejects missing state without provider traffic',async()=>{
    const count=providerCalls.length;const r=await request('GET',callback+'?code=fixture-code');assert.ok([302,303,307,308].includes(r.status));assert.equal(new URL(r.headers.location,origin).pathname,'/sign-in');assert.equal(providerCalls.length,count);assert.ok(noSecrets(r));return 'status='+r.status;
  });
  await test('native OAuth initiation and callback through bounded JSON',async()=>{
    providerCalls=[];
    const begin=await request('POST',signIn,{body:signInBody,headers:{...jsonHeaders,host:'attacker.invalid','x-forwarded-proto':'https','x-offscreen-client-ip':'192.0.2.10'}});
    assert.equal(begin.status,200);assert.ok(noSecrets(begin));
    const u=new URL(JSON.parse(begin.text).url);assert.equal(u.origin,'https://github.com');assert.equal(u.searchParams.get('redirect_uri'),origin+callback);assert.ok(u.searchParams.get('state'));assert.ok(u.searchParams.get('code_challenge'));assert.ok(cookies(begin).length>0);
    const end=await request('GET',callback+'?'+new URLSearchParams({code:'fixture-code',state:u.searchParams.get('state')}),{headers:{cookie:cookieHeader(begin)}});
    assert.ok([302,303,307,308].includes(end.status));assert.equal(new URL(end.headers.location,origin).href,origin+'/account');assert.ok(cookies(end).length>=2);assert.ok(noSecrets(end));
    const session=cookies(end).find(x=>x.split(';')[0].split('=')[0].endsWith('session_token'));assert.ok(session);assert.match(session,/;\s*httponly/i);assert.match(session,/;\s*samesite=lax/i);assert.match(session,/;\s*path=\//i);assert.doesNotMatch(session,/;\s*domain=/i);
    sessionCookie=session.split(';')[0];assert.ok(await live(sessionCookie));
    assert.deepEqual(providerCalls,['https://github.com/login/oauth/access_token','https://api.github.com/user','https://api.github.com/user/emails']);
    return 'callback='+end.status+' cookies='+cookies(end).length+' provider_calls='+providerCalls.length;
  });
  if(sessionCookie){
    await test('plain native signOut deletion-failure diagnostic',async()=>{
      strictLogout=false;fault='throw';
      try {const r=await request('POST',signOut,{headers:{origin,cookie:sessionCookie,'content-length':'0'}});assert.equal(r.status,200);assert.equal(JSON.parse(r.text).success,true);assert.ok(await live(sessionCookie));assert.ok(cookies(r).length>0);return 'REPRODUCED: 200 with live session';}
      finally {strictLogout=true;fault='none';}
    });
    for(const mode of ['throw','noop'])await test('strict signOut refuses '+mode+' deletion',async()=>{
      fault=mode;
      try {const r=await request('POST',signOut,{headers:{origin,cookie:sessionCookie,'content-length':'0'}});assert.ok(r.status>=500);assert.equal(cookies(r).length,0);assert.ok(noSecrets(r));assert.ok(await live(sessionCookie));return 'status='+r.status;}
      finally {fault='none';}
    });
    await test('strict signOut refuses session lookup failure',async()=>{
      const adapter=(await auth.$context).internalAdapter;const findSession=adapter.findSession;
      let r;try {adapter.findSession=async()=>{throw Error('FIXTURE_PRIVATE_LOOKUP_SENTINEL');};r=await request('POST',signOut,{headers:{origin,cookie:sessionCookie,'content-length':'0'}});}finally{adapter.findSession=findSession;}
      assert.ok(r.status>=500);assert.equal(cookies(r).length,0);assert.ok(noSecrets(r));assert.ok(await live(sessionCookie));return 'status='+r.status;
    });
    await test('strict signOut revokes current session',async()=>{
      const r=await request('POST',signOut,{headers:{origin,cookie:sessionCookie,'content-length':'0'}});assert.equal(r.status,200);assert.equal(JSON.parse(r.text).success,true);assert.equal(await live(sessionCookie),null);assert.ok(cookies(r).length>0);return 'status=200; old cookie invalid';
    });
  }else {fails++;console.log('BLOCKED revocation diagnostics: no validated fixture session');}
  await test('injected native response header failure diagnostic',async()=>{
    injectHeaderFailure=true;
    try {const r=await request('POST',signIn,{body:signInBody,headers:jsonHeaders});assert.ok(r.status>=500);return 'status='+r.status+' raw_error_sentinel_exposed='+r.text.includes('FIXTURE_PRIVATE_HEADER_SENTINEL')+' (artificial setter fault, not demonstrated reachable leak)';}
    finally {injectHeaderFailure=false;}
  });
  console.log('SUMMARY '+JSON.stringify({passes,fails,scope:'memory-adapter protocol and injected faults only',postgres:'NOT RUN',providerDeadline:'NOT RUN',nativeNextGateway:'NOT RUN',databaseLimiter:'NOT RUN',realGithub:'NOT RUN'}));
  process.exitCode=fails?1:0;
} finally {await new Promise(resolve=>server.close(resolve));}
'''

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install-scratch',action='store_true',help='Explicit permission to install pinned npm packages in a temporary directory; no repository changes.')
    args=parser.parse_args()
    if not args.install_scratch:
        parser.error('No action taken. --install-scratch is required for isolated package retrieval.')
    node=shutil.which('node'); npm=shutil.which('npm')
    if not node or not npm:
        raise SystemExit('BLOCKED: node and npm must already be installed.')
    version=subprocess.check_output([node,'--version'],text=True).strip()
    if version != 'v24.19.0':
        raise SystemExit(f'BLOCKED: selected repository Node is v24.19.0; found {version}. No packages installed.')
    print('AUTHN-D01 design specimen; baseline '+BASELINE,flush=True)
    print('Installing pinned packages in an isolated temporary directory (no lifecycle scripts, no repository writes).',flush=True)
    with tempfile.TemporaryDirectory(prefix='offscreen-authn-specimen-') as name:
        p=Path(name)
        (p/'package.json').write_text(json.dumps({'name':'authn-d01-specimen','private':True,'type':'module','dependencies':PINS,'overrides':{'better-call':'1.4.6','@better-fetch/fetch':'1.3.3'}},indent=2)+'\n')
        (p/'specimen.mjs').write_text(SPECIMEN)
        # Do not inherit application env, npm credentials, NODE_OPTIONS or project config.
        # npm treats user/global config as different sources and rejects identical paths.
        (p/'user.npmrc').write_text('')
        (p/'global.npmrc').write_text('')
        env={'PATH':os.environ.get('PATH',''),'HOME':str(p),'TMPDIR':str(p),'LANG':'C.UTF-8','npm_config_userconfig':str(p/'user.npmrc'),'npm_config_globalconfig':str(p/'global.npmrc'),'npm_config_cache':str(p/'cache'),'npm_config_registry':'https://registry.npmjs.org/','npm_config_fetch_retries':'0','npm_config_fetch_timeout':'30000','NODE_ENV':'production','BETTER_AUTH_TELEMETRY':'0'}
        try:
            proc=subprocess.run([npm,'install','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],cwd=p,env=env,timeout=180)
        except subprocess.TimeoutExpired:
            raise SystemExit('BLOCKED: scratch npm installation timed out. No SDK tests run.')
        if proc.returncode:
            raise SystemExit('BLOCKED: scratch npm installation failed. No SDK tests run.')
        try:
            proc=subprocess.run([node,'specimen.mjs'],cwd=p,env=env,timeout=90)
        except subprocess.TimeoutExpired:
            raise SystemExit('BLOCKED: diagnostic exceeded 90s; not a successful settlement or proof.')
        return proc.returncode

if __name__=='__main__':
    raise SystemExit(main())
