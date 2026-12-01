// Source-grounded design witness, NOT actual D02/D01 codecs, validators, SQL, or storage.
// D02 row shape: 5c2c0ec161551d29fe3f1b8d258f11defe8c2fd4.
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
const json = JSON.stringify;
const bytes = x => Buffer.byteLength(typeof x === 'string' ? x : json(x));
const sha = x => createHash('sha256').update(x).digest('hex');
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12,'0')}`;
const maxUuid = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const maxSha = 'f'.repeat(64), maxInt=2147483647;
// Selected 3-entry successor, empty trusted genesis provenance, four distinct mounts.
// This models the real originalOpening tuple and R06 row shape. It is not the package codec.
function witness(body){
 n=0;
 const ownerId='\x01'.repeat(256), clientKey=uuid(), intentId=uuid(), budgetId=uuid();
 const campaignId=uuid(),operationId=uuid(),missionId=uuid(),sceneId=uuid(),libraryId=uuid(),scopeId=uuid(),genesisRootId=uuid(),attachmentSetId=uuid(),storyAttachmentId=uuid();
 const scope={ownerId,campaignId,operationId,missionId};
 const namespace={storageScopeId:scopeId,namespaceDigest:maxSha};
 const entries=[['STORY_PROMPT.md','premise',body],['STORYTELLER_PROFILE.md','creative-guidance','\x00'.repeat(32768)],['START.md','orientation','\x00'.repeat(32768)]].map(([path,role,body])=>({slotId:uuid(),versionId:uuid(),documentId:uuid(),path,metadata:{role,authority:'source',visibility:'storyteller-private',title:'"'.repeat(240),provenance:[]},body}));
 const attachments=Array.from({length:4},(_,i)=>{const attachmentId=uuid(),releaseId=uuid(),libraryId=uuid(),purpose=i%2?'rules':'world';return {attachmentId,alias:`a${i}${'x'.repeat(30)}`,purpose,releaseId,root:{libraryId,rootId:uuid(),digest:maxSha,format:'library.root.v1'},label:'"'.repeat(240),releaseEpoch:maxInt,grantId:uuid(),issuer:{permissionId:uuid(),epoch:maxInt,ownerId,libraryId,purpose,releaseId}}});
 const grantSelection=attachments.map(a=>[a.attachmentId,a.releaseId,a.releaseEpoch,a.grantId,1]);
 const tupleM=m=>[m.role,m.authority,m.visibility,m.title,[]];
 const entryTuples=entries.map(e=>[e.slotId,e.versionId,e.documentId,e.path,tupleM(e.metadata),e.body]);
 const attTuples=attachments.map(a=>[a.attachmentId,a.alias,a.purpose,a.releaseId,[a.root.libraryId,a.root.rootId,a.root.digest,a.root.format],a.label,a.releaseEpoch,a.grantId,1,[a.issuer.permissionId,a.issuer.epoch,a.issuer.ownerId,a.issuer.libraryId,a.issuer.purpose,a.issuer.releaseId]]);
 const O=['library.opening-intent.v2',intentId,ownerId,clientKey,budgetId,[ownerId,campaignId,operationId,missionId],sceneId,libraryId,[scopeId,maxSha],genesisRootId,attachmentSetId,storyAttachmentId,entryTuples,attTuples];
 const original=json(O), digest=sha(original);
 const attempt=attemptNumber=>({attemptNumber,attemptId:maxUuid,executorId:'x'.repeat(128*6),permitId:maxUuid,state:'retired-unknown',outcomeCode:'x'.repeat(64*6),confirmedRef:{documentId:maxUuid,revisionId:maxSha,generation:Number.MAX_SAFE_INTEGER}});
 const permits=entryTuples.map(e=>({originalItemId:e[2],originalCanonical:json(e),originalDigest:sha(json(e)),attemptCount:2,attempts:[attempt(1),attempt(2)],disposition:'quarantined'}));
 // R06 row-accounting order (row-accounting.ts 160–182), canonical column decoded once.
 const row=[intentId,campaignId,ownerId,clientKey,digest,O,operationId,missionId,sceneId,libraryId,genesisRootId,attachmentSetId,storyAttachmentId,scopeId,maxSha,budgetId,grantSelection,'quarantined',maxSha,2,permits];
 const reservation={budgetId,scope,sceneId,libraryId,namespace,intentId,clientKey,requestDigest:digest,base:{kind:'opening',genesisRootId,attachmentSetId,storyAttachmentId,grants:grantSelection}};
 const sourceCapture={reservation,entries,attachments},issuerCapture=attachments.map(a=>a.issuer);
 const fixtureRow=[intentId,ownerId,clientKey,'opening','reserved',O,digest,operationId,campaignId,null,sourceCapture,issuerCapture,null,null,String(1776*1024)];
 const physicalSum=bytes(original)+bytes(sourceCapture)+bytes(issuerCapture);
 // D01 genesis record, JCS keys in ordinal order for this fixed record/content.
 const record={content:{body,kind:'markdown'},documentId:entries[0].documentId,format:'offscreen.document-revision.v1',generation:1,parent:null};
 const recordBytes=Buffer.from(json(record));
 const twoCopies=['storyteller.prepare.v1',['opening-prompt',body],['storyteller.pack.v1',['opening-prompt',body]]];
 const result={units:body.length,raw:bytes(body),escaped:bytes(json(body)),canonical:bytes(original),row:bytes(row),fixtureRow:bytes(fixtureRow),fixturePhysicalSum:physicalSum,d01Logical:recordBytes.length,d01PhysicalSample:13+deflateSync(recordBytes,{level:6}).length,d05TwoCopiesMinimum:bytes(twoCopies)};
 assert(result.units===24000&&result.raw<=72000);
 assert(result.canonical<=1572864&&result.row<=2097152&&result.fixtureRow<=2097152&&result.fixturePhysicalSum<=2097152&&result.d01Logical<=1048576);
 // Escapes remain ordinary encoded text rather than raw NUL SQL data.
 assert(!original.includes('\x00')&&!json(permits).includes('\x00'));
 assert(JSON.parse(JSON.parse(json(permits))[0].originalCanonical)[5]===body);
 return result;
}
for(const [name,body] of [['ascii','a'.repeat(24000)],['CJK','界'.repeat(24000)],['astral','😀'.repeat(12000)],['escape-heavy','\x00'.repeat(24000)]]) console.log(name,JSON.stringify(witness(body)));
