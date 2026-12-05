import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createClient } from '@supabase/supabase-js';
import { createVerifiedTechnicalClient } from '../js/technical-session.mjs';
import { createLinkedStudyWrites } from '../js/linked-study-writes.mjs';
import { mountLinkedRecovery } from '../js/linked-recovery-ui.mjs';
import { createDraftRecovery } from '../js/draft-recovery.mjs';
import { ownedKey } from '../js/owned-local-state.mjs';
import { PENDING_WRITE_PREFIX } from '../js/verified-write.mjs';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const user=id=>({id,email_confirmed_at:'2026-01-01',is_anonymous:false});
const original={id:7,user_id:A,title:'Original',category:'study',content:'Original private text',question:null,updated_at:'2026-01-01T00:00:00Z'};
function memory(){const values=new Map();return{values,get length(){return values.size},key(i){return[...values.keys()][i]??null},getItem(k){return values.get(k)??null},setItem(k,v){values.set(k,v)},removeItem(k){values.delete(k)}}}
function element(tag='div'){
  return{tag,children:[],dataset:{},style:{},events:{},hidden:false,value:'',textContent:'',innerHTML:'',
    append(...v){this.children.push(...v)},appendChild(v){this.children.push(v);return v},prepend(...v){this.children.unshift(...v)},replaceChildren(...v){this.children=[...v]},
    setAttribute(k,v){this[k]=v},addEventListener(k,v){this.events[k]=v},remove(){this.removed=true},click(){return this.events.click?.({target:this})},
    getContext(){return null},classList:{add(){},remove(){},toggle(){}},querySelectorAll(){return[]}};
}
function dom(){const nodes=new Map([['app',element()]]),events={};return{nodes,events,body:element('body'),documentElement:{scrollTop:0},
  createElement:element,getElementById:id=>nodes.get(id)||null,querySelector:()=>null,querySelectorAll:()=>[],
  addEventListener(k,v){events[k]=v},removeEventListener(){}}}
function fixture(transport,storage=memory()){
  let session={access_token:'token-a',user:user(A)},listener;
  const calls=[],verified=createVerifiedTechnicalClient((url,key,options)=>{
    const sdk=createClient(url,key,{...options,auth:{...options.auth,persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    sdk.auth.getSession=async()=>({data:{session},error:null});
    sdk.auth.getUser=async token=>({data:{user:user(token==='token-b'?B:A)},error:null});
    sdk.auth.onAuthStateChange=fn=>{listener=fn;return{data:{subscription:{unsubscribe(){}}}}};return sdk;
  },'https://ulgrfumbwjovbjzjiems.supabase.co','sb_publishable_fixture',{requireMutationLease:true,fetchImpl:async(url,init)=>{
    calls.push({url:new URL(url),init});
    if(transport)return transport(new URL(url),init);
    if(init.method==='GET')return Response.json([original]);
    const body=init.body?JSON.parse(init.body):original;
    const data=Array.isArray(body)?body.map((r,i)=>({id:30+i,...r})):{id:30,...body};
    return Response.json(new Headers(init.headers).get('accept')?.includes('object')?data:Array.isArray(data)?data:[data]);
  }});
  const doc=dom();let observer;
  const globals={console,URL,Blob,Headers,Request,Response,crypto,structuredClone,Intl,setTimeout,clearTimeout,
    document:doc,localStorage:storage,location:{href:'https://fixture.invalid/script-reader.html',origin:'https://fixture.invalid',pathname:'/script-reader.html'},
    window:{supabase:{createClient(){}},addEventListener(){},scrollY:0,scrollTo(){}},confirm:()=>true,alert(){},
    installEditorHold(){},createLinkedStudyWrites,mountLinkedRecovery,ownedKey,
    createVerifiedTechnicalClient:()=>({client:verified.client,gate:verified.gate}),
    observeVerifiedUser:(_gate,fn)=>{observer=fn;return{ready:Promise.resolve()}}};
  function load(name,expose){let source=readFileSync(new URL('../'+name,import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    source=source.replace(/^import .*;\s*$/gm,'').replace(/\ninit\(\);\s*$/,'').replace('window.animeReader=new AnimeReader();','');
    const context=vm.createContext(globals);new vm.Script(source+'\n'+expose,{filename:name}).runInContext(context);return context.exposed;}
  return{...verified,storage,calls,doc,globals,load,get observer(){return observer},change(id){session={access_token:id===A?'token-a':'token-b',user:user(id)};listener('SIGNED_IN',session)},
    receipts(){return[...storage.values].filter(([k])=>k.startsWith(PENDING_WRITE_PREFIX)).map(([,v])=>JSON.parse(v))}};
}
function scriptPage(f){const page=f.load('script-reader.html','globalThis.exposed={state,studyWrites,recoveryUI,saveScript,updateScript,deleteScript,saveWordLink,removeWordLink,captureScriptDraft,loadAll,init,attachListeners,setRender(fn){render=fn},setContext(value){displayedContext=value}};');
  page.state.user=user(A);page.state.scripts=[structuredClone(original)];page.state.scriptWords=[{script_id:7,word_id:8,surface_form:'語'}];page.state.selectedScript=page.state.scripts[0];page.state.loading=false;
  page.renders=0;page.setRender(()=>{page.renders++});return page;}
function animePage(f){const{AnimeReader}=f.load('anime-reader.html','globalThis.exposed={AnimeReader};');const app=Object.create(AnimeReader.prototype);
  Object.assign(app,{user:user(A),receiptStorage:f.storage,selectedAnime:'Fixture anime',selectedEpisode:1,savedAnimeWords:{},allTokens:[],dialogueLines:[],selected:new Set(),sheet:null,rawText:'',srtFile:null,_srtText:null,_displayedContext:null,
    toast(){},render(){this.renders=(this.renders||0)+1},_syncTokenClasses(){},showWordPopup(token){this.wordPopup=token}});
  app.studyWrites=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>app.user?.id});
  app.recoveryUI=mountLinkedRecovery({document:f.doc,gate:f.gate,storage:f.storage,getOwner:()=>app.user?.id,pending:app.studyWrites.pending});return app;}

test('shipped script creation preserves the owner and exact content before confirming UI',async()=>{
  const f=fixture(),p=scriptPage(f);let confirmed=0;
  await p.saveScript('New','study','private content',null,()=>confirmed++);
  assert.equal(confirmed,1);assert.equal(p.state.scripts[0].user_id,A);assert.equal(p.state.scripts[0].content,'private content');assert.equal(f.receipts().length,0);
  assert.equal(JSON.parse(f.calls[0].init.body).user_id,A);f.gate.close();
});

test('lost script insert acknowledgement survives reload and holds duplicate dispatch',async()=>{
  const f=fixture(async()=>{throw Error('lost acknowledgement')}),p=scriptPage(f);
  await p.saveScript('New','study','keep me',null);assert.equal(p.state.scripts.length,1);assert.equal(f.receipts()[0].payload.row.content,'keep me');
  const next=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>A});
  await assert.rejects(next.createScript({title:'New',category:'study',content:'keep me'}));assert.equal(f.calls.length,1);assert.equal(f.receipts().length,2);f.gate.close();
});

test('uncertain script creation holds edited proposals and single/bulk mode changes after reload',async()=>{
  for(const firstMode of ['single','bulk']){
    const f=fixture(async()=>{throw Error('lost acknowledgement')});
    const writer=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>A});
    if(firstMode==='single')await assert.rejects(writer.createScript({title:'Original',content:'first private draft'}));
    else await assert.rejects(writer.createScripts([{title:'Original',content:'first private draft'}],'original raw bulk input'));
    const reloaded=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>A});
    await assert.rejects(reloaded.createScript({title:'Edited',content:'corrected private draft'}));
    await assert.rejects(reloaded.createScripts([{title:'Edited batch',content:'a third proposal'}],'third raw input'));
    assert.equal(f.calls.length,1);const receipts=f.receipts();assert.equal(receipts.length,3);
    assert.ok(receipts.every(r=>r.ownerId===A&&r.target==='script:create'));
    assert.equal(receipts[1].status,'held');assert.equal(receipts[1].payload.row.content,'corrected private draft');
    assert.equal(receipts[2].payload.originalText,'third raw input');
    assert.equal(firstMode==='single'?receipts[0].payload.row.content:receipts[0].payload.rows[0].content,'first private draft');
    f.gate.close();
  }
});

test('confirmed creation releases its hold without holding a different verified owner',async()=>{
  const f=fixture(),writer=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>A});
  await writer.createScript({title:'One',content:'first'});await writer.createScripts([{title:'Two',content:'second'}],'second');
  assert.equal(f.calls.length,2);assert.equal(f.receipts().length,0);f.gate.close();
  const held=fixture(async()=>{throw Error('unconfirmed')}),first=createLinkedStudyWrites({gate:held.gate,storage:held.storage,owner:()=>A});
  await assert.rejects(first.createScript({title:'A',content:'A private'}));held.change(B);
  const second=createLinkedStudyWrites({gate:held.gate,storage:held.storage,owner:()=>B});await assert.rejects(second.createScript({title:'B',content:'B private'}));
  assert.equal(held.calls.length,2);assert.equal(JSON.parse(held.calls[1].init.body).user_id,B);
  assert.deepEqual(held.receipts().map(r=>r.ownerId),[A,B]);held.gate.close();
});

test('script bulk acknowledgement must cover each original row with distinct returned IDs',async()=>{
  let sent;const f=fixture(async(_url,init)=>{sent=JSON.parse(init.body);return Response.json([{id:31,...sent[0]}])});
  const writer=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>A});let committed=0;
  await assert.rejects(writer.createScripts([{title:'one',content:'first'},{title:'two',content:'second'}],'original bulk text',()=>committed++));
  assert.equal(sent.length,2);assert.equal(committed,0);assert.equal(f.receipts()[0].payload.originalText,'original bulk text');assert.equal(f.receipts()[0].payload.rows.length,2);f.gate.close();
});

test('script update compares the original server record and accepts normalized timestamp confirmation',async()=>{
  const f=fixture(async(_url,init)=>{if(init.method==='GET')return Response.json([original]);const patch=JSON.parse(init.body);return Response.json({...original,...patch,updated_at:patch.updated_at.replace('Z','+00:00')})});
  const p=scriptPage(f);await p.updateScript(7,{title:'Changed',content:'New draft',category:'study'});
  assert.equal(p.state.scripts[0].title,'Changed');assert.equal(f.receipts().length,0);assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].url.searchParams.get('user_id'),'eq.'+A);f.gate.close();
});

test('changed original script blocks overwrite before PATCH and retains the proposed draft',async()=>{
  const f=fixture(async()=>Response.json([{...original,content:'another tab changed this'}])),p=scriptPage(f);
  await p.updateScript(7,{title:'Changed',content:'keep proposal',category:'study'});
  assert.equal(f.calls.length,1);assert.equal(p.state.scripts[0].content,original.content);assert.equal(f.receipts()[0].payload.patch.content,'keep proposal');f.gate.close();
});

test('empty script DELETE keeps the known script and blocks an unresolved repeat',async()=>{
  const f=fixture(async(_url,init)=>Response.json(init.method==='GET'?[original]:[])),p=scriptPage(f);
  await p.deleteScript(7);assert.equal(p.state.scripts.length,1);assert.equal(p.state.scriptWords.length,1);assert.equal(p.renders,0);assert.equal(f.receipts().length,1);
  await p.deleteScript(7);assert.equal(f.calls.length,2);f.gate.close();
});

test('script-word link verifies parent ownership and exact returned target',async()=>{
  const f=fixture(async(_url,init)=>Response.json(init.method==='GET'?[original]:[{script_id:7,word_id:9,surface_form:'new'}])),p=scriptPage(f);
  await p.saveWordLink(7,'new',9);assert.equal(p.state.scriptWords.length,2);assert.equal(f.receipts().length,0);assert.equal(p.renders,1);f.gate.close();
  const wrong=fixture(async()=>Response.json([{...original,user_id:B}])),q=scriptPage(wrong);
  await q.saveWordLink(7,'new',9);assert.equal(wrong.calls.length,1);assert.equal(q.state.scriptWords.length,1);assert.equal(wrong.receipts().length,1);wrong.gate.close();
});

test('account change between parent read and child write prevents a replacement-account dispatch',async()=>{
  let finish;const f=fixture(()=>new Promise(resolve=>{finish=resolve})),p=scriptPage(f);
  const promise=p.saveWordLink(7,'new',9);while(!finish)await new Promise(r=>setTimeout(r,0));f.change(B);p.state.user=user(B);p.state.scriptWords=[];finish(Response.json([original]));await promise;
  assert.equal(f.calls.length,1);assert.equal(p.state.scriptWords.length,0);assert.equal(p.renders,0);assert.equal(f.receipts()[0].ownerId,A);f.gate.close();
});

test('quota failure retains linked intent in memory and dispatches no request',async()=>{
  const storage=memory();storage.setItem=()=>{throw Error('quota')};const f=fixture(undefined,storage),p=scriptPage(f);
  await p.saveScript('New','study','keep open',null);assert.equal(f.calls.length,0);assert.equal(p.studyWrites.pending.size,1);assert.equal([...p.studyWrites.pending.values()][0].payload.row.content,'keep open');f.gate.close();
});

test('shipped script auth cleanup checkpoints visible fields under A and clears private selection for B',async()=>{
  const f=fixture(),p=scriptPage(f);p.setContext({ownerId:A,view:'edit',scriptId:7});f.doc.nodes.set('editContent',{value:'latest typed text'});
  await p.init();f.change(B);f.observer(null);assert.equal(p.state.selectedScript,null);assert.equal(p.state.popup,null);assert.equal(p.state.selectedFolder,null);
  const reader=createDraftRecovery({storage:f.storage,gate:f.gate});await assert.rejects(reader.withOwner(A,()=>{}));f.change(A);
  let variants;await reader.withOwner(A,r=>{variants=r.variants});assert.equal(variants[0].payload.form.editContent,'latest typed text');f.gate.close();
});

test('shipped anime save confirms original-owner metadata and empty removal preserves saved state',async()=>{
  let deleting=false;const f=fixture(async(_url,init)=>{if(init.method==='DELETE'){deleting=true;return Response.json([])}return Response.json([{id:44,...JSON.parse(init.body)}])}),app=animePage(f);
  const token={surface:'語',base:'語',type:'unknown',vocabEntry:{hiragana:'ご'}};app.allTokens=[token];app.dialogueLines=[{tokens:[token]}];app.wordPopup=token;
  await app.saveWord(token);assert.equal(app.savedAnimeWords.語.user_id,A);assert.equal(token.type,'saved');assert.equal(app.wordPopup.type,'saved');assert.equal(f.receipts().length,0);
  await app.removeWord(token);assert.equal(deleting,true);assert.equal(token.type,'saved');assert.equal(app.savedAnimeWords.語.user_id,A);assert.equal(f.receipts().length,1);f.gate.close();
});

test('removing an inflected anime word clears the verified canonical row and all its aliases',async()=>{
  const saved={id:44,user_id:A,base_form:'戻る',surface_form:'戻って'},other={id:45,user_id:A,base_form:'進む',surface_form:'進んで'};
  const f=fixture(async()=>Response.json([saved])),app=animePage(f);
  const inflected={surface:'戻って',type:'saved',savedEntry:saved},base={surface:'戻る',type:'saved',savedEntry:{...saved}},alias={surface:'戻った',type:'saved',savedEntry:{...saved}},unrelated={surface:'進んで',type:'saved',savedEntry:other};
  app.savedAnimeWords={'戻る':saved,'戻って':saved,'進む':other};app.allTokens=[inflected,base,alias,unrelated];app.dialogueLines=[{tokens:[inflected,base,alias,unrelated]}];app.wordPopup=inflected;
  await app.removeWord(inflected);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].url.searchParams.get('base_form'),'eq.戻る');
  assert.deepEqual(Object.keys(app.savedAnimeWords),['進む']);assert.ok([inflected,base,alias].every(t=>t.type==='unknown'&&t.savedEntry===null));
  assert.equal(unrelated.type,'saved');assert.equal(app.wordPopup.type,'unknown');assert.equal(f.receipts().length,0);f.gate.close();
});

test('late anime save cannot repaint another account and retains original receipt',async()=>{
  let finish;const f=fixture((_url,init)=>new Promise(resolve=>{finish=()=>resolve(Response.json([{id:44,...JSON.parse(init.body)}]))})),app=animePage(f);
  const token={surface:'語',base:'語',type:'unknown'};app.allTokens=[token];const promise=app.saveWord(token);
  while(!finish)await new Promise(r=>setTimeout(r,0));f.change(B);app.user=user(B);app.savedAnimeWords={};app.allTokens=[];finish();await promise;
  assert.deepEqual(app.savedAnimeWords,{});assert.equal(f.receipts()[0].ownerId,A);assert.equal(f.receipts()[0].payload.row.base_form,'語');f.gate.close();
});

test('anime episode and scene reads share the original operation across account changes',async()=>{
  let finish;const f=fixture(()=>new Promise(resolve=>{finish=resolve})),app=animePage(f);
  const promise=app.loadEpisodeDialogue('A private episode',1);while(!finish)await new Promise(r=>setTimeout(r,0));f.change(B);app.user=user(B);app.dialogueLines=[];const renders=app.renders;
  finish(Response.json([{id:1,dialogue:'A private sentence',line_number:1}]));await promise;
  assert.equal(f.calls.length,1);assert.equal(app.dialogueLines.length,0);assert.equal(app.renders,renders);f.gate.close();
});

test('late local subtitle read retains A file text without rendering it under B',async()=>{
  let finish;const f=fixture(),app=animePage(f);app.importMode='srt';app.srtFile={name:'private.srt',text:()=>new Promise(resolve=>{finish=resolve})};
  const promise=app.startFromFile();f.change(B);app.user=user(B);app.srtFile=null;app.rawText='';finish('1\n00:00:00,000 --> 00:00:01,000\n秘密');await promise;
  assert.equal(app.dialogueLines.length,0);assert.equal(app.renders||0,0);f.change(A);
  let variants;await createDraftRecovery({storage:f.storage,gate:f.gate}).withOwner(A,r=>{variants=r.variants});assert.equal(variants[0].payload.filename,'private.srt');assert.match(variants[0].payload.text,/秘密/);f.gate.close();
});

test('new anime bookmarks are account-bound and never read or replace the old unowned key',()=>{
  const f=fixture(),app=animePage(f);f.storage.setItem('animeBM_Fixture anime_1','9');
  assert.equal(app._bmKey(),'animeBM_Fixture anime_1:account:'+A);app.user=user(B);assert.equal(app._bmKey(),'animeBM_Fixture anime_1:account:'+B);
  app._restoreBookmark();assert.equal(f.storage.getItem('animeBM_Fixture anime_1'),'9');f.gate.close();
});

test('confirmed script batch and child deletion preserve their existing contracts',async()=>{
  const f=fixture(),writer=createLinkedStudyWrites({gate:f.gate,storage:f.storage,owner:()=>A});let saved;
  await writer.createScripts([{title:'one',content:'first'},{title:'two',content:'second'}],'both original entries',rows=>{saved=rows});
  assert.equal(saved.length,2);assert.ok(saved.every(row=>row.user_id===A));assert.equal(f.receipts().length,0);f.gate.close();
  const next=fixture(async(_url,init)=>Response.json(init.method==='GET'?[original]:[{script_id:7,word_id:8,surface_form:'語'}])),p=scriptPage(next);
  await p.removeWordLink(7,8);assert.equal(p.state.scriptWords.length,0);assert.equal(next.receipts().length,0);next.gate.close();
});

test('late file import cannot replace a newer file or navigation in the same account',async()=>{
  for(const change of ['file','view']){
    let finish;const f=fixture(),app=animePage(f);app.importMode='srt';app.currentView='import';app.srtFile={name:'first.srt',text:()=>new Promise(resolve=>{finish=resolve})};
    const promise=app.startFromFile();
    if(change==='file')app.srtFile={name:'second.srt'};else app.currentView='browse';
    finish('1\n00:00:00,000 --> 00:00:01,000\nFirst private text');await promise;
    assert.equal(app.dialogueLines.length,0);assert.equal(app.currentView,change==='file'?'import':'browse');assert.equal(app.renders||0,0);f.gate.close();
  }
});

test('late episode results cannot replace a newer import workflow',async()=>{
  let finish;const f=fixture((_url,init)=>new Promise(resolve=>{finish=resolve})),app=animePage(f);app._navigationRevision=0;
  const promise=app.loadEpisodeDialogue('Old episode',1);while(!finish)await new Promise(r=>setTimeout(r,0));
  app.advanceNavigation();app.currentView='import';app.rawText='newer imported draft';const renders=app.renders;
  finish(Response.json([{id:1,line_number:1,dialogue:'old'}]));
  const first=finish;while(finish===first)await new Promise(r=>setTimeout(r,0));finish(Response.json([]));await promise;
  assert.equal(app.currentView,'import');assert.equal(app.rawText,'newer imported draft');assert.equal(app.dialogueLines.length,0);assert.equal(app.loading,false);assert.equal(app.renders,renders);f.gate.close();
});

test('late anime catalog reads do not rerender or keep loading over a newer import draft',async()=>{
  for(const method of ['loadAnimeList','loadEpisodes']){
    let finish;const f=fixture(()=>new Promise(resolve=>{finish=resolve})),app=animePage(f);app.currentView='browse';app.episodeList=[];
    const promise=app[method]('Fixture anime');while(!finish)await new Promise(r=>setTimeout(r,0));
    app.advanceNavigation();app.currentView='import';app.rawText='newly typed import';const renders=app.renders||0;
    finish(Response.json([{anime_name:'Old anime',episode:8}]));await promise;
    assert.equal(app.currentView,'import');assert.equal(app.rawText,'newly typed import');assert.equal(app.renders||0,renders);assert.equal(app.loading,false);assert.equal(app.episodeList.length,0);f.gate.close();
  }
});

test('old script-open continuation cannot rerender the replacement account form',async()=>{
  const finishes=[],f=fixture(()=>new Promise(resolve=>finishes.push(resolve))),p=scriptPage(f);
  const link=element();link.dataset.openScript='7';f.doc.querySelectorAll=selector=>selector==='[data-open-script]'?[link]:[];p.attachListeners();
  const promise=link.events.click();while(finishes.length<2)await new Promise(r=>setTimeout(r,0));
  f.change(B);p.state.user=user(B);p.state.view='add';p.state.selectedScript=null;f.doc.nodes.set('addContent',{value:'B active draft'});const renders=p.renders;
  for(const finish of finishes)finish(Response.json([]));await promise;
  assert.equal(p.renders,renders);assert.equal(p.state.view,'add');assert.equal(f.doc.nodes.get('addContent').value,'B active draft');f.gate.close();
});

test('late A recovery failure cannot close the freshly verified B recovery panel',async()=>{
  let owner=A,listener,rejectA,calls=0;const document=dom(),storage=memory();
  const gate={subscribe(fn){listener=fn;return()=>{}},async begin(){return{uid:owner}},assert(){calls++;return calls===1?new Promise((_resolve,reject)=>{rejectA=reject}):Promise.resolve()},release(){}};
  const ui=mountLinkedRecovery({document,gate,storage,getOwner:()=>owner,pending:new Map()});ui.capture(A,'A draft',{text:'A private'});ui.capture(B,'B draft',{text:'B private'});
  const host=document.body.children[0],open=host.children[0],message=host.children[1],panel=host.children[2];
  const first=open.click();while(!rejectA)await new Promise(r=>setTimeout(r,0));owner=B;listener();await open.click();
  assert.equal(panel.hidden,false);assert.match(panel.children[2].textContent,/B private/);
  rejectA(Error('old account rejected'));await first;
  assert.equal(panel.hidden,false);assert.match(panel.children[2].textContent,/B private/);assert.equal(message.textContent,'');ui.close();
});


// Execute the shipped inline handlers with deliberately delayed acknowledgements.
// The original cache update must not close, redraw or overwrite a newer form.
function scriptForm(f, values){
  for(const [id,value] of Object.entries(values)){const node=element();node.value=value;f.doc.nodes.set(id,node)}
}
async function awaitScriptDispatch(ready){
  for(let i=0;i<200&&!ready();i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(ready(),'The expected original request was dispatched');
}

test('late single script creation confirms original row without clearing newly typed content',async()=>{
  let finish;
  const f=fixture((_url,init)=>new Promise(resolve=>{finish=()=>resolve(Response.json({id:31,...JSON.parse(init.body)}))})),p=scriptPage(f);
  try{
    p.state.view='add';p.state.addMode='single';
    scriptForm(f,{addTitle:'First',addCategory:'study',addQuestion:'',addContent:'Original form',saveSingleBtn:''});
    p.attachListeners();const saving=f.doc.nodes.get('saveSingleBtn').click();
    await awaitScriptDispatch(()=>finish);f.doc.nodes.get('addContent').value='Newer private text';finish();await saving;
    assert.equal(p.state.scripts[0].content,'Original form');assert.equal(p.state.view,'add');assert.equal(p.renders,0);
    assert.equal(f.doc.nodes.get('addContent').value,'Newer private text');assert.equal(f.receipts().length,0);
  }finally{f.gate.close()}
});

test('late bulk script creation keeps newer bulk input and current mode',async()=>{
  for(const change of ['input','mode']){
    let finish;
    const f=fixture((_url,init)=>new Promise(resolve=>{finish=()=>resolve(Response.json(JSON.parse(init.body).map((row,i)=>({id:31+i,...row}))))})),p=scriptPage(f);
    try{
      p.state.view='add';p.state.addMode='bulk';
      scriptForm(f,{bulkCategory:'study',bulkContent:'1. First\nOriginal passage',bulkSaveBtn:''});
      p.attachListeners();const saving=f.doc.nodes.get('bulkSaveBtn').click();
      await awaitScriptDispatch(()=>finish);
      if(change==='input')f.doc.nodes.get('bulkContent').value='Newer bulk text';else p.state.addMode='single';
      finish();await saving;
      assert.equal(p.state.scripts[0].content,'Original passage');assert.equal(p.state.view,'add');assert.equal(p.renders,0);
      if(change==='input')assert.equal(f.doc.nodes.get('bulkContent').value,'Newer bulk text');else assert.equal(p.state.addMode,'single');
      assert.equal(f.receipts().length,0);
    }finally{f.gate.close()}
  }
});

test('late script edit confirms the original patch without replacing a newer edit or navigation',async()=>{
  for(const change of ['input','view']){
    let finish;
    const f=fixture((_url,init)=>init.method==='GET'?Response.json([original]):new Promise(resolve=>{
      finish=()=>resolve(Response.json({...original,...JSON.parse(init.body)}));
    })),p=scriptPage(f);
    try{
      p.state.view='edit';
      scriptForm(f,{editTitle:'Original',editCategory:'study',editQuestion:'',editContent:'Submitted edit',saveEditBtn:''});
      p.attachListeners();const saving=f.doc.nodes.get('saveEditBtn').click();
      await awaitScriptDispatch(()=>finish);
      if(change==='input')f.doc.nodes.get('editContent').value='Newer unsaved edit';else p.state.view='add';
      finish();await saving;
      assert.equal(p.state.scripts[0].content,'Submitted edit');assert.equal(p.renders,0);
      assert.equal(p.state.view,change==='input'?'edit':'add');
      if(change==='input')assert.equal(f.doc.nodes.get('editContent').value,'Newer unsaved edit');
      assert.equal(f.receipts().length,0);
    }finally{f.gate.close()}
  }
});

test('late script deletion preserves the newer draft while removing the acknowledged original cache row',async()=>{
  let finish;
  const f=fixture((_url,init)=>init.method==='GET'?Response.json([original]):new Promise(resolve=>{finish=()=>resolve(Response.json([original]))})),p=scriptPage(f);
  try{
    p.state.view='edit';scriptForm(f,{editContent:'At deletion'});
    const deleting=p.deleteScript(7);await awaitScriptDispatch(()=>finish);
    f.doc.nodes.get('editContent').value='Keep this newer work';finish();await deleting;
    assert.equal(p.state.scripts.length,0);assert.equal(p.state.scriptWords.length,0);
    assert.equal(p.renders,0);assert.equal(p.state.view,'edit');assert.equal(f.doc.nodes.get('editContent').value,'Keep this newer work');
    assert.equal(f.receipts().length,0);
  }finally{f.gate.close()}
});

test('late word-link save or removal cannot dismiss a newer popup in the same script',async()=>{
  for(const action of ['save','remove']){
    let finish;
    const result=action==='save'?[{script_id:7,word_id:9,surface_form:'new'}]:[{script_id:7,word_id:8,surface_form:'語'}];
    const f=fixture((_url,init)=>init.method==='GET'?Response.json([original]):new Promise(resolve=>{finish=()=>resolve(Response.json(result))})),p=scriptPage(f);
    try{
      p.state.view='read';p.state.popup={surface:'語',wordId:8};
      const saving=action==='save'?p.saveWordLink(7,'new',9):p.removeWordLink(7,8);
      await awaitScriptDispatch(()=>finish);
      const newer={surface:'別',wordId:null};p.state.popup=newer;scriptForm(f,{addWordMeaning:'Newer translation'});
      finish();await saving;
      assert.equal(p.state.popup,newer);assert.equal(p.renders,0);assert.equal(f.doc.nodes.get('addWordMeaning').value,'Newer translation');
      assert.equal(p.state.scriptWords.length,action==='save'?2:0);assert.equal(f.receipts().length,0);
    }finally{f.gate.close()}
  }
});
