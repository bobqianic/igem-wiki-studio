import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { build } from 'vite';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { common } from './build-options.mjs';

// One second of a 64x48 solid green test card, VP9/WebM.
const video = Buffer.from(
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHNTbuMU6uEElTDZ1OsggEa7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpyrXsYMPQkBNgI1MYXZmNjIuMTIuMTAxV0GNTGF2ZjYyLjEyLjEwMRZUrmvIrgEAAAAAAAA/14EBc8WIkmNa8xM4ziScgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QHc1lA4JCwgUC6gTCagQJVsIRVuYEBElTDZ9xzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYyLjEyLjEwMXNztmPAi2PFiJJjWvMTOM4kZ8ilRaOHRU5DT0RFUkSHmExhdmM2Mi4yOC4xMDEgbGlidnB4LXZwOR9DtnVAwOeBAKOogQAAgIJJg0IAA/AC9gA4JBwYSgAAMGAAABzf//1IjAAGX///8kwgAKOTgQB9AIYAQJKcAFAAAAMgAABUcKOTgQD6AIYAQJKcAE7gAAMgAABUcKOTgQF3AIYAQJKcAFAAAAMgAABUcKOTgQH0AIYAQJKcAE1AAAMgAABUcKOTgQJxAIYAQJKcAFAAAAMgAABUcKOTgQLuAIYAQJKcAE7gAAMgAABUcKOTgQNrAIYAQJKcAFAAAAMgAABUcA==',
  'base64',
);
const audio = Buffer.alloc(8044);
audio.write('RIFF');
audio.writeUInt32LE(audio.length - 8, 4);
audio.write('WAVEfmt ', 8);
audio.writeUInt32LE(16, 16);
audio.writeUInt16LE(1, 20);
audio.writeUInt16LE(1, 22);
audio.writeUInt32LE(8000, 24);
audio.writeUInt32LE(16000, 28);
audio.writeUInt16LE(2, 32);
audio.writeUInt16LE(16, 34);
audio.write('data', 36);
audio.writeUInt32LE(8000, 40);
const image =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="teal"/></svg>';
const dir = await mkdtemp(path.resolve('work/frame-media-'));
const relative = path.relative(process.cwd(), dir).replaceAll('\\', '/');
const entry = `import {createRoot} from 'react-dom/client';
import {ArtFrame} from '/app/renderer/art-frame';
import {CustomHtmlBlock} from '/app/custom-html-block';
import {loadPublishedArt} from '/app/frame-media';
import {emptyLayout,newNode,safeMediaURL,validateLayout} from '/app/document/schema';
import {emptyDesign,validateDesign} from '/app/document/template-design';
import {htmlDocument,loadHtmlFrame} from '/app/html-document';
const mode=new URLSearchParams(location.search).get('mode');
const published=mode==='published';
const preview=mode==='ticket'||mode==='review';
const temp='/mcp/media/11223344-5566-4777-8444-111111111111.png?ticket=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const checkDesign=block=>{try{validateDesign({...emptyDesign(),components:[{id:'test',name:'Media',blocks:[block]}]});return true}catch{return false}};
const untrusted='<img src="'+temp+'">';
const validators=[
  safeMediaURL(temp),safeMediaURL(location.origin+temp),
  validateLayout({...emptyLayout,nodes:[{...newNode('photo','image'),src:temp}]}),
  validateLayout({...emptyLayout,nodes:[{...newNode('custom','html'),html:untrusted}]}),
  checkDesign({id:'photo',kind:'image',src:temp}),
  checkDesign({id:'custom',kind:'widget',artwork:{markup:untrusted}}),
];
document.body.dataset.validators=JSON.stringify(validators);

const path=file=>published?'/wiki/assets/media/'+file:preview?location.origin+'/mcp/media/'+file+'?ticket=test-ticket':'/api/media/'+file;
const template=published?'/wiki/templates/asset.svg':'/templates/asset.svg';
const html='<div id="row"><img id="photo" src="'+path('abc1.svg')+'"><img id="logo" src="'+template+'"><video loop playsinline muted preload="auto" poster="'+template+'"><source src="'+path('abc2.webm')+'"></video><audio muted src="'+path('abc3.wav')+'" preload="auto"></audio><svg viewBox="0 0 5 5"><circle r="2"></circle></svg><button>Go</button></div>';
const css='#row{background-image:url("'+path('abc1.svg')+'")} video,svg{width:60px}';
const javascript='document.querySelector("button").onclick=()=>document.body.dataset.ok="yes"';
const art={markup:html,css,javascript,height:240};
const node={kind:'html',html,css,javascript,name:'Test HTML'};
if(published){
 const widget=document.createElement('iframe');widget.className='ds-art-frame';widget.sandbox='allow-scripts';
 widget.dataset.dsArt=JSON.stringify(art);document.body.append(widget);loadPublishedArt(widget);
 const custom=document.createElement('iframe');custom.className='custom-html-frame';custom.sandbox='allow-scripts allow-same-origin allow-presentation';
 document.body.append(custom);loadHtmlFrame(custom,htmlDocument(node),document.baseURI);
}else{
 createRoot(document.querySelector('#root')).render(<><ArtFrame art={art}/><CustomHtmlBlock node={node}/><ArtFrame art={{markup:'<p>Original inline artwork</p>'}} title="inline"/></>);
}
`;
await writeFile(path.join(dir, 'entry.tsx'), entry);
await writeFile(
  path.join(dir, 'index.html'),
  '<div id="root"></div><script type="module" src="./entry.tsx"></script>',
);
await build({
  ...common,
  build: {
    outDir: path.join(dir, 'out'),
    rolldownOptions: { input: path.join(dir, 'index.html') },
  },
});
const leaks = [];
let mode;
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname.includes('/media/') || u.pathname.includes('/templates/')) {
    if (
      (u.pathname.startsWith('/api/') && u.search !== '?inline=1') ||
      (u.pathname.startsWith('/mcp/') && u.search !== '?ticket=test-ticket') ||
      req.headers.referer?.includes('parent-secret')
    ) {
      leaks.push(u.pathname);
      res.writeHead(403).end();
      return;
    }
    const [contentType, data] = u.pathname.endsWith('.svg')
      ? ['image/svg+xml', image]
      : u.pathname.endsWith('.wav')
        ? ['audio/wav', audio]
        : ['video/webm', video];
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': Buffer.byteLength(data),
    });
    res.end(data);
    return;
  }
  if (u.pathname === '/host') {
    res
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end(
        '<iframe width="1190" height="890" id="host" src="/studio-preview?mode=review&key=parent-secret"></iframe>',
      );
    return;
  }
  try {
    const route = ['/mcp/preview', '/studio-preview'].includes(u.pathname)
      ? relative + '/index.html'
      : u.pathname;
    const data = await readFile(path.join(dir, 'out', route));
    res.writeHead(200, {
      'Content-Type': u.pathname.endsWith('.js')
        ? 'text/javascript'
        : 'text/html',
    });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: process.platform==='win32'?'msedge':undefined, headless: true });
try {
  for (mode of ['studio', 'ticket', 'review', 'published']) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 940 } });
    p.setDefaultTimeout(7500);
    const origin = 'http://127.0.0.1:' + server.address().port;
    await p.route('**/*', (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    const pathName =
      mode === 'review'
        ? '/host'
        : mode === 'ticket'
          ? '/mcp/preview'
          : '/' + relative + '/index.html';
    await p.goto(origin + pathName + '?mode=' + mode + '&key=parent-secret');
    const view = mode === 'review' ? p.frameLocator('#host') : p;
    const expected = mode === 'ticket' || mode === 'review';
    const validation = await view
      .locator('body')
      .getAttribute('data-validators');
    assert.deepEqual(
      JSON.parse(validation),
      Array(6).fill(expected),
      mode + ' ticket URL guards',
    );
    for (const cls of ['ds-art-frame', 'custom-html-frame']) {
      const target = view.locator('iframe.' + cls).first();
      const fr = await (await target.elementHandle()).contentFrame();
      await fr.locator('button').click();
      const stats = await fr.evaluate(async () => {
        const v = document.querySelector('video'),
          a = document.querySelector('audio');
        const play = async (m) => {
          m.muted = true;
          try {
            return await Promise.race([
              m.play().then(() => true),
              new Promise((r) => setTimeout(() => r(false), 1800)),
            ]);
          } catch {
            return false;
          }
        };
        let isolated = false;
        try {
          void parent.document;
        } catch {
          isolated = true;
        }
        const video = await play(v),
          audio = await play(a);
        const bg = new Image();
        bg.src = getComputedStyle(
          document.querySelector('#row'),
        ).backgroundImage.slice(5, -2);
        await bg.decode().catch(() => {});
        const ok = document.body.dataset.ok === 'yes';
        const secrets = /test-ticket|parent-secret/.test(
          document.documentElement.outerHTML +
            document.baseURI +
            document.referrer,
        );
        return {
          images: [...document.images].map((i) => i.naturalWidth),
          bg: bg.naturalWidth,
          inline: !!document.querySelector('circle'),
          video,
          width: v.videoWidth,
          audio,
          isolated,
          ok,
          secrets,
        };
      });
      assert.deepEqual(
        stats,
        {
          images: [32, 32],
          bg: 32,
          inline: true,
          video: true,
          width: 64,
          audio: true,
          isolated: true,
          ok: true,
          secrets: false,
        },
        mode + ' ' + cls + ': ' + JSON.stringify(stats),
      );
    }
    if (mode !== 'published') {
      const f = await (
        await view.locator('iframe[title="inline"]').elementHandle()
      ).contentFrame();
      assert.doesNotMatch(
        await f.evaluate(() => document.baseURI + document.referrer),
        /parent-secret/,
      );
    }
    await p.close();
    console.log(
      'PASS',
      mode,
      'both frame types, SVG assets, CSS, video, audio, script, origin and URL isolation',
    );
  }
  assert.deepEqual(leaks, []);
} finally {
  await browser.close();
  server.close();
}
