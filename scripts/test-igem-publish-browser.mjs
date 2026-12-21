// Exercise the installed editor, uploader, login, GitLab client and recovery
// together. All remote pages are fulfilled in a dedicated test browser.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { OfficialSites } from '../selfhost-dist/upload-helper/sites.mjs';
import { verifyRuntimeAsset } from '../selfhost-dist/upload-helper/files.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await mkdtemp(path.resolve('work/direct-publish-'));
console.log('Fixture',dir);
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
const changes=[],errors=[],uploads=new Set(),branches=new Map();
const folders=['','logos','banners','icons','images','documents','fonts','models','runtime'];
const team='studio-test', year='2027';
const wiki='https://'+year+'.igem.wiki/'+team+'/';
let main='a'.repeat(40), attempts=0, merged=0, request, checked=0, hold=true, protection=false;
const root='https://gitlab.igem.org/'+year+'/'+team;
const base='/api/v4/projects/'+encodeURIComponent(year+'/'+team);
const git=async route=>{
  const req=route.request(), u=new URL(req.url()), p=u.pathname.slice(base.length);
  const ok=(json,status=200)=>route.fulfill({json,status});
  if(u.pathname==='/'+year+'/'+team)return route.fulfill({contentType:'text/html',body:'<main>Test team</main>'});
  if(u.pathname==='/api/v4/user')return ok({id:1});
  if(!u.pathname.startsWith(base))throw Error(u.pathname);
  if(!p)return ok({id:145,path_with_namespace:year+'/'+team,default_branch:'main'});
  if(p==='/repository/branches/main')return ok({commit:{id:main}});
  if(p.startsWith('/repository/branches/')){
    const head=branches.get(p.split('/').at(-1));
    return head?ok({commit:{id:head}}):ok({message:'No branch'},404);
  }
  if(p.startsWith('/repository/files/'))return ok({message:'Missing file'},404);
  if (p==='/repository/commits'){
    const body=req.postDataJSON();
    assert.notEqual(body.branch,'main');
    const id=String(branches.size+changes.length+1).padStart(40,'b');
    branches.set(body.branch,id);
    changes.push(...body.actions);
    return ok({id},201);
  }
  if(p==='/merge_requests'&&req.method()==='GET')return ok(request&&request.source_branch===u.searchParams.get('source_branch')?[request]:[]);
  if(p==='/merge_requests'){
    const body=req.postDataJSON();
    request={...body,web_url:root+'/-/merge_requests/33',id:33,sha:branches.get(body.source_branch),source_project_id:145,target_project_id:145,state:'opened',detailed_merge_status:'mergeable'};
    return ok(request,201);
  }
  if(p==='/merge_requests/33')return ok({...request,detailed_merge_status:protection?'not_approved':'mergeable'});
  if(p==='/merge_requests/33/merge'){
    assert.equal(req.method(),'PUT');assert(!protection);
    assert.equal(req.postDataJSON().sha,request.sha);
    merged++;
    main=request.sha;
    request.state='merged';request.merge_commit_sha=main;
    return ok(request);
  }
  if(p==='/pipelines')return ok([{id:456,sha:main,ref:'main',status:'success'}]);
  throw Error('Unexpected endpoint '+p);
};
class BrowserFixture extends OfficialSites {
  async browser(){
    if(this.context)return this.context;
    this.context=await browser.newContext({serviceWorkers:'block'});
    await this.context.route('**/*',async route=>{
      try{
        const u=new URL(route.request().url());
        if(u.hostname==='gitlab.igem.org')return await git(route);
        assert.equal(u.hostname,'teams.igem.org');
        assert.equal(u.pathname,'/8123/deliverables/wiki/uploads');
        const links=folders.map(f=>'<a href="'+u.pathname+'?path='+f+'">'+f+'</a>').join('');
        await route.fulfill({contentType:'text/html',body:'<button>New folder</button>'+links+'<input type="file"><button id="send">Upload</button><script>send.onclick=()=>{const a=document.createElement("a"); a.href="https://static.igem.wiki/teams/8123/"+document.querySelector("input").files[0].name; document.body.append(a);console.log(a.href)}</script>'});
      }catch(e){
        errors.push(e.message);await route.abort();
      }
    });
    this.context.on('page',page=>page.on('console',m=>{if(m.text().startsWith('https://static.igem.wiki/'))uploads.add(m.text())}));
    return this.context;
  }
  async close(){await this.context?.close()}
  async assetBatch(...args){
    await super.assetBatch(...args);
    // Interrupt once to verify that completed files are reused on retry.
    if(!attempts++)throw Error('Connection interrupted for test.');
  }
  async plan(...args){
    while(hold&&!this.stopped)await new Promise(resolve=>setTimeout(resolve,100));
    return super.plan(...args);
  }
}
const adapter={
  factory:log=>new BrowserFixture(log),
  verify:(row,_,selected)=>verifyRuntimeAsset(row,async (url,options)=>{
    assert.equal(options.headers.Origin,new URL(wiki).origin);
    assert(uploads.has(url));checked++;
    return new Response(await readFile(row.localFile),{headers:{'Content-Type':url.endsWith('.wasm')?'application/wasm':'application/javascript','Access-Control-Allow-Origin':new URL(wiki).origin}})
  },selected),
  delay:async()=>{},
};
let server=await localEditor(0,dir,adapter);
const origin='http://127.0.0.1:'+server.address().port;
const {api,project}=studioFixture(origin);
const tab=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
tab.setDefaultTimeout(30000);
await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
tab.on('pageerror',e=>errors.push(e.message));
tab.on('download',()=>errors.push('Unwanted ZIP download'));
const btn=name=>tab.getByRole('button',{name,exact:true});
const open=()=>tab.locator('.nb-bar').getByRole('button',{name:'Publish wiki',exact:true}).click();
const screen=async name=>{
  await tab.waitForTimeout(300);
  await tab.screenshot({path:path.join(dir,name+'.png')});
};
const wait=async (id,condition)=>{
  for(let i=0;i<150;i++){
    const state=await api('igem/publish',null,id);
    if(condition(state.job))return state.job;
    if(!state.job?.running)throw Error(JSON.stringify(state.job));
    await tab.waitForTimeout(350);
  }
  throw Error('Timed out '+JSON.stringify(await api('igem/publish',null,id)));
};
try {
  const id=await project('regelerate'),other=await project('blank');
  const command=body=>api('igem/publish',body,id);
  await tab.goto(origin+'/?studio=1&project='+id+'&design=1');
  const bar = tab.locator('.nb-bar');
  await bar.getByRole('button', { name: 'Publish wiki' }).waitFor();
  assert.equal(await bar.getByRole('button', { name: 'Move and resize' }).count(), 0);
  await tab.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 760, 800, 1020, 1021, 1024, 1040, 1080, 1280, 1440]) {
    await tab.setViewportSize({ width, height: 900 });
    const result = await bar.evaluate(header => {
      const row = header.getBoundingClientRect();
      const buttons = Array.from(header.querySelectorAll('button'))
        .map(button => button.getBoundingClientRect()).filter(rect => rect.width);
      return {
        height: row.height,
        fits: buttons.every((rect, i) => rect.left >= (buttons[i-1]?.right ?? 0) - 0.5 &&
          rect.right <= row.right && rect.top >= row.top && rect.bottom <= row.bottom),
        lines: Array.from(header.querySelectorAll('.nb-tools:last-child .nb-move span'),
          label => Math.round(label.offsetHeight / parseFloat(getComputedStyle(label).lineHeight))),
      };
    });
    assert(result.fits && result.height <= 60, 'Toolbar controls overlap at ' + width);
    assert.deepEqual(result.lines, width >= 500 ? [1] : [0], 'Toolbar labels at ' + width);
    if (width === 1024) await bar.screenshot({ path: path.join(dir, 'toolbar.png') });
  }
  console.log('PASS toolbar stays on one line at phone, tablet and desktop widths.');
  await open();
  const panel=tab.getByRole('dialog');
  const input=panel.getByLabel('Wiki URL or team name',{exact:true});
  const season=panel.getByLabel('Year',{exact:true});
  await input.fill(wiki+'results/#data');
  assert.equal(await input.inputValue(),team);
  assert.equal(await season.inputValue(),year);
  await panel.getByText(wiki,{exact:true}).waitFor();
  await assert.rejects(command({action:'start',requestId:randomUUID(),team:wiki,year:'2028',teamId:'8123',merge:true}),/year does not match/);
  assert(await btn('Publish to iGEM').isDisabled());
  await panel.getByLabel('Team ID',{exact:true}).fill('8123');
  await season.fill('20');
  assert(await btn('Publish to iGEM').isDisabled());
  await season.fill(year);
  await panel.getByText(/of 5 MiB/).waitFor();
  const reviewOnly = panel.getByRole('switch', {name: 'Create a merge request only'});
  await reviewOnly.click();
  assert(await btn('Send for review').isEnabled());
  await reviewOnly.click();
  assert.equal(await panel.locator('.wiki-actions button').count(),1);
  assert.equal(await panel.getByRole('button',{name:/export|download/i}).count(),0);
  await screen('publish');
  await tab.setViewportSize({width:390,height:810});
  await screen('phone');
  await tab.setViewportSize({width:1440,height:900});
  await btn('Publish to iGEM').click();
  const stalled=await wait(id,j=>j?.phase==='error');
  assert.match(stalled.message,/Connection interrupted for test/);
  const before=uploads.size;assert(before>0);
  console.log('PASS real export, asset upload via isolated fixture and interruption',before);
  await btn('Retry').click();
  const sending=await wait(id,j=>j?.phase==='source');
  assert.equal((await api('igem/publish',null,other)).job,null);
  await assert.rejects(command({action:'start',requestId:randomUUID(),team,teamId:'8123',merge:true}),/already running/);
  await screen('running');await tab.reload();await open();
  await panel.getByText('Updating GitLab').waitFor();
  hold=false;
  const published=await wait(id,j=>!j.running);
  assert.equal(published.phase,'deployed',published.message);
  assert.equal(published.wiki,wiki);
  assert.equal(published.year,year);
  const config=JSON.parse(changes.find(a=>a.file_path==='publication/config.json').content);
  assert.equal(config.year,year);
  assert.equal(config.repository,root);
  assert.equal(config.teamSlug,team);
  assert.equal(sending.id,published.id);assert.equal(merged,1);
  assert(checked>0);
  const targets=changes.map(a=>a.file_path);
  for(const f of ['publication/media-map.json','publication/fonts.css','.gitlab-ci.yml','LICENSE','publication/config.json'])assert(targets.includes(f),f);
  assert(!targets.some(p=>p.endsWith('.md')||p.includes('state.json')));
  const mapping=JSON.parse(changes.find(a=>a.file_path==='publication/media-map.json').content);
  assert(Object.values(mapping).every(url=>uploads.has(url)));
  await panel.getByText('Deployment succeeded').waitFor();
  const wikiLink=panel.getByRole('link',{name:'Open team wiki'});
  assert.equal(await wikiLink.getAttribute('href'),wiki);
  await screen('done');
  console.log('PASS editor reopen, permission-scoped job, mappings, guarded merge and pipeline',uploads.size,changes.length);
  protection=true;
  const next={action:'start',requestId:randomUUID(),team:wiki,teamId:'8123',merge:true};
  const live=await command(next);
  assert.equal((await command(next)).job.id,live.job.id);
  await assert.rejects(command({...next,team,year:'2028'}),/settings changed/);
  await assert.rejects(command({...next,teamId:'8000'}),/settings changed/);
  await assert.rejects(command({action:'disconnect',id:published.id}),/active publish changed/);
  const blocked=await wait(id,j=>!j.running);
  assert.equal(blocked.phase,'review',blocked.message);assert.equal(merged,1);
  assert.match(blocked.message,/approval/);
  console.log('PASS GitLab approval blocked automatic merging. Duplicate request reused.');
  const snapshot=await api('website',null,id);
  await api('website',{name:'update_site_metadata',args:{title:'Changed title',ifVersion:snapshot.metadata.version}},id);
  await assert.rejects(command({action:'retry',id:blocked.id}),/changed/);
  console.log('PASS stale snapshot blocked');
  protection=false;
  const reviewJob=await command({...next,requestId:randomUUID(),merge:false});
  const ready=await wait(id,j=>!j.running);
  assert.equal(ready.phase,'review',ready.message);
  assert.equal(merged,1);
  request.state='merged';
  main=request.sha;
  request.merge_commit_sha=main;
  await command({action:'retry',id:reviewJob.job.id});
  const external=await wait(id,j=>!j.running);
  assert.equal(external.phase,'deployed',external.message);
  assert.equal(merged,1);
  console.log('PASS review-only checked the external merge without issuing a merge request to the API.');
  const cancel=await command({...next,requestId:randomUUID()});
  await command({action:'disconnect',id:cancel.job.id});
  const stopped=await wait(id,j=>!j.running);
  assert.match(stopped.message,/Stopped/);
  assert.equal(merged,1);
  console.log('PASS stopped in-progress publishing');
  assert.deepEqual(errors,[]);
} catch(e){
  console.error((await tab.locator('body').innerText()).slice(-500),errors.slice(0,5));
  await screen('failure');throw e;
} finally {
  hold=false;
  server.close();server.closeAllConnections();
  await browser.close();
}
