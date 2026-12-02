import type {Page, BrowserContext, Locator} from '@playwright/test';
import sharp from 'sharp';
import jsQR from 'jsqr';
import {must} from './helpers';
import {boardSchema} from '../src/lib/board';
import {readFileSync} from 'node:fs';
// The bundled model list (best first), read directly: the catalog module imports JSON, which Playwright cannot load.
const models=JSON.parse(readFileSync(new URL('../src/data/models.json',import.meta.url),'utf8')) as {name:string;provider:string}[];
import {test,expect} from '@playwright/test';
const state=async(page: Page)=>boardSchema.parse(await page.evaluate((): unknown=>JSON.parse(localStorage.getItem('tier-studio-v1') ?? 'null')));
// Keep tests deterministic: no real Toy SDK (it needs a Bilibili login). Tests that need one stub it.
const noSdk=(ctx: BrowserContext)=>ctx.route('**/toy-sdk.js',r=>r.abort());
/** Replace the SDK with a fake whose content check rejects any text containing 违规. */
const fakeSdk=async(page: Page)=>{
 const body=`window.toy={isSupport:async a=>a==='checkInputSafety',checkInputSafety:async({text})=>text.includes('违规')?{passed:false,status:'rejected'}:{passed:true,status:'ok'}};`;
 await page.context().unroute('**/toy-sdk.js');await page.context().route('**/toy-sdk.js',r=>r.fulfill({contentType:'text/javascript',body}));await page.reload();
};
/** Toolbar 导出图片 opens the export options; 保存图片 makes the image. */
const exportImage=async(page: Page)=>{await page.getByRole('button',{name:'导出图片'}).click();await page.getByRole('button',{name:'保存图片'}).click();};
const exportAndDecode=async(page: Page,file: string)=>{
 const dl=page.waitForEvent('download');await exportImage(page);await (await dl).saveAs(file);
 const {data,info}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 return jsQR(new Uint8ClampedArray(data),info.width,info.height)?.data;
};
test.beforeEach(async({page})=>{await noSdk(page.context());await page.goto('/');await page.evaluate(()=>localStorage.clear());await page.reload();});
test('desktop: drag across tiers, edit, undo, templates, persistence and exports',async({page})=>{
 const errors: string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await expect(page.getByRole('textbox',{name:'榜单标题'})).toBeVisible();
 const before=await state(page);const first=must(before.pool[0]);
 const handle=page.locator(`[data-item-id="${first.id}"] .drag-handle`);const target=page.locator(`[data-container="${must(before.rows[0]).id}"]`);
 const h=must(await handle.boundingBox()),t=must(await target.boundingBox());await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x+12,h.y-12,{steps:3});await page.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:30});await page.mouse.up();
 await expect.poll(async()=>must((await state(page)).rows[0]).items.length).toBe(1);
 await page.getByRole('button',{name:'撤销',exact:true}).click();await expect.poll(async()=>(await state(page)).pool.length).toBe(before.pool.length);
 await page.getByRole('button',{name:'自定义选手',exact:true}).click();await page.getByRole('textbox',{name:'名称',exact:true}).fill('自定义选手测试');await page.getByRole('radiogroup',{name:'放到哪里'}).getByRole('radio',{name:must(before.rows[1]).label,exact:true}).click();await page.getByRole('button',{name:'添加选手',exact:true}).click();await expect.poll(async()=>must(must((await state(page)).rows[1]).items[0])?.name).toBe('自定义选手测试');
 await page.getByRole('button',{name:'等级预设'}).click();await page.getByRole('menuitemradio',{name:'从夯到拉'}).click();await expect(page.locator('.tier-label').first()).toHaveText('夯');await expect(page.locator('.tier-label')).toHaveCount(5);
 await page.reload();await expect(page.locator('.tier-label').first()).toHaveText('夯');await expect(page.getByRole('button',{name:'编辑 自定义选手测试',exact:true})).toBeVisible();
 const json=page.waitForEvent('download');await page.getByRole('button',{name:'更多操作'}).click();await page.getByRole('menuitem',{name:'保存 JSON'}).click();const jf=await json;expect(jf.suggestedFilename()).toBe('tier-studio.json');await jf.saveAs('artifacts/tier-studio-export.json');
 await page.getByRole('button',{name:`编辑 ${first.name}`,exact:true}).click();await page.getByRole('radiogroup',{name:'放到哪里'}).getByRole('radio',{name:must((await state(page)).rows[0]).label,exact:true}).click();await page.getByRole('button',{name:'保存',exact:true}).click();await expect(page.locator('.tier-board .brand-avatar')).toHaveCount(1);
 const png=page.waitForEvent('download');await exportImage(page);const pf=await png;expect(pf.suggestedFilename()).toMatch(/\.png$/);await pf.saveAs('artifacts/tier-studio-export.png');
 await page.screenshot({path:'artifacts/tier-studio-desktop.png',fullPage:true});expect(errors).toEqual([]);
});
test('mobile: no horizontal overflow, catalog search, edit and real touch drag',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});await noSdk(context);const page=await context.newPage();await page.goto('/');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'打开选手库'}).tap();await page.getByRole('textbox',{name:'搜索模型或厂商'}).fill('deepseek');await expect(page.locator('.catalog-item').first()).toBeVisible();await page.getByRole('button',{name:'关闭选手库'}).tap();
 const s=await state(page),item=must(s.pool[0]);await page.locator(`[data-item-id="${item.id}"] .tile-main`).tap();await page.getByRole('radiogroup',{name:'放到哪里'}).getByRole('radio',{name:must(s.rows[3]).label,exact:true}).tap();await page.getByRole('button',{name:'保存',exact:true}).tap();
 await page.locator(`[data-item-id="${item.id}"]`).evaluate(el=>el.scrollIntoView({block:'center'}));const h=must(await page.locator(`[data-item-id="${item.id}"] .tile-main`).boundingBox()),target=must(await page.locator(`[data-container="${must(s.rows[2]).id}"]`).boundingBox());
 const cdp=await context.newCDPSession(page);const x=h.x+h.width/2,y=h.y+h.height/2,tx=target.x+target.width/2,ty=target.y+target.height/2;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await page.waitForTimeout(250);
 for(let i=1;i<=20;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(tx-x)*i/20,y:y+(ty-y)*i/20}]});await page.waitForTimeout(20);}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect.poll(async()=>must((await state(page)).rows[2]).items.some(i=>i.id===item.id)).toBe(true);
 await expect(page.locator('.overlay')).toHaveCount(0);await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'artifacts/tier-studio-mobile.png',fullPage:true});await context.close();
});
test('row editing, item preservation, custom image and JSON import',async({page})=>{
 const s=await state(page);
 await page.getByRole('button',{name:'编辑等级 S+',exact:true}).click();await page.getByRole('textbox',{name:'等级名称'}).fill('超级喜欢');await page.getByRole('button',{name:'保存修改'}).click();
 await page.getByRole('button',{name:'自定义选手',exact:true}).click();await page.getByRole('textbox',{name:'名称',exact:true}).fill('图片选手');
 const png=await page.locator('.wordmark').screenshot();
 await page.getByRole('tab',{name:'上传图片'}).click();await page.locator('[role="dialog"] input[type=file]').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:png});
 await expect(page.locator('.dropzone img')).toBeVisible();await page.getByRole('radiogroup',{name:'放到哪里'}).getByRole('radio',{name:'超级喜欢',exact:true}).click();await page.getByRole('button',{name:'添加选手',exact:true}).click();
 await expect.poll(async()=>must(must((await state(page)).rows[0]).items[0])?.image?.startsWith('data:image/png')).toBe(true);
 await page.getByRole('button',{name:'编辑等级 超级喜欢',exact:true}).click();await page.getByRole('button',{name:'删除等级',exact:true}).click();await expect.poll(async()=>(await state(page)).pool.some(i=>i.name==='图片选手')).toBe(true);
 const restored=await state(page);restored.title='导入的榜单';
 await page.locator('input[type=file][accept="application/json,.json"]').setInputFiles({name:'board.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(restored))});await page.getByRole('button',{name:'导入榜单',exact:true}).click();await expect(page.getByRole('textbox',{name:'榜单标题'})).toHaveValue('导入的榜单');
 await page.getByRole('button',{name:'切换明暗主题'}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','light');
});
test('tiers can be dragged as a whole; clicking a tier still edits it',async({page})=>{
 const before=await state(page);const label=page.getByRole('button',{name:'编辑等级 S+',exact:true});const target=page.getByRole('button',{name:'编辑等级 B',exact:true});
 const l=must(await label.boundingBox()),t=must(await target.boundingBox());await page.mouse.move(l.x+l.width/2,l.y+l.height/2);await page.mouse.down();await page.mouse.move(l.x+l.width/2,l.y+l.height/2+12,{steps:3});await page.mouse.move(t.x+t.width/2,t.y+t.height/2+10,{steps:25});await page.mouse.up();
 await expect.poll(async()=>(await state(page)).rows.map(r=>r.label).join(',')).toBe('S,A,B,S+,C,D');
 expect(must((await state(page)).rows[3]).id).toBe(must(before.rows[0]).id);
 await page.getByRole('button',{name:'撤销',exact:true}).click();await expect.poll(async()=>must((await state(page)).rows[0]).label).toBe('S+');
 await page.getByRole('button',{name:'编辑等级 A',exact:true}).click();await expect(page.getByRole('textbox',{name:'等级名称'})).toHaveValue('A');
});
test('right-click menus and the trash',async({page})=>{
 const s=await state(page),first=must(s.pool[0]),second=must(s.pool[1]);
 // Tile menu: move to tier A
 await page.locator(`[data-item-id="${first.id}"] .tile-main`).click({button:'right'});await page.getByRole('menuitem',{name:'移到'}).hover();await page.getByRole('menuitem',{name:'A',exact:true}).click();
 await expect.poll(async()=>must(must((await state(page)).rows[2]).items[0])?.id).toBe(first.id);
 // Row menu: delete tier A sends its items to the pool
 await page.getByRole('button',{name:'编辑等级 A',exact:true}).click({button:'right'});await page.getByRole('menuitem',{name:'删除这一级'}).click();
 await expect.poll(async()=>(await state(page)).rows.map(r=>r.label).join(',')).toBe('S+,S,B,C,D');
 expect((await state(page)).pool.some(i=>i.id===first.id)).toBe(true);
 // Drag a tile into the trash, then undo from the toolbar
 const dragTo=async(from: Locator,getTarget: ()=>Locator)=>{const h=must(await from.boundingBox());await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x+h.width/2+10,h.y+h.height/2+10,{steps:3});await expect(page.locator('.trash.visible')).toBeVisible();const t=must(await getTarget().boundingBox());await page.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:20});await expect(page.locator('.trash.over')).toBeVisible();await page.mouse.up();};
 await dragTo(page.locator(`[data-item-id="${second.id}"] .drag-handle`),()=>page.locator('.trash'));
 await expect.poll(async()=>(await state(page)).pool.some(i=>i.id===second.id)).toBe(false);
 await page.locator('.icon-btn[aria-label="撤销"]').click(); // the toolbar button, not the row-deletion toast's
 await expect.poll(async()=>(await state(page)).pool.some(i=>i.id===second.id)).toBe(true);
 // Drag a whole tier into the trash
 await dragTo(page.getByRole('button',{name:'编辑等级 D',exact:true}),()=>page.locator('.trash'));
 await expect.poll(async()=>(await state(page)).rows.map(r=>r.label).join(',')).toBe('S+,S,B,C');
});
test('the trash catches a tile dropped near it, without a toast, so deletes can follow one another',async({page})=>{
 const s=await state(page),ids=[must(s.pool[0]).id,must(s.pool[1]).id];
 for(const id of ids){
  const h=must(await page.locator(`[data-item-id="${id}"] .drag-handle`).boundingBox());
  await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x+h.width/2+10,h.y+h.height/2+10,{steps:3});
  const t=must(await page.locator('.trash').boundingBox());
  await page.mouse.move(t.x+t.width+30,t.y-30,{steps:15}); // beside the pill, not on it
  await expect(page.locator('.trash.over')).toBeVisible();
  await page.mouse.up();
  await expect.poll(async()=>(await state(page)).pool.some(i=>i.id===id)).toBe(false);
 }
 await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
});
test('community template with logos, then share link round-trip',async({page,browser})=>{
 await page.getByRole('button',{name:'模板中心'}).click();
 await page.getByRole('button',{name:/编程语言排位/}).click();
 await expect.poll(async()=>(await state(page)).title).toBe('编程语言排位');
 const s=await state(page);expect(s.pool.length).toBe(16);expect(must(s.pool[0]).asset).toMatch(/^community\/programming-languages\/[a-f0-9]{12}\.webp$/);
 await expect.poll(()=>page.locator('.pool .tile img').first().evaluate(img=>img instanceof HTMLImageElement && img.complete&&img.naturalWidth)).toBe(128);
 await page.getByRole('button',{name:'编辑 Rust',exact:true}).click();await page.getByRole('radiogroup',{name:'放到哪里'}).getByRole('radio',{name:'S+',exact:true}).click();await page.getByRole('button',{name:'保存',exact:true}).click();
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByRole('button',{name:'生成分享链接'}).click();
 const url=await page.getByRole('textbox',{name:'分享链接'}).inputValue();expect(url).toMatch(/index\.html\?t=[bc]/);
 const other=await page.context().newPage();await other.goto(url);await other.getByRole('button',{name:'打开',exact:true}).click();
 await expect.poll(async()=>must(must((await state(other)).rows[0]).items[0])?.name).toBe('Rust');
 expect(new URL(other.url()).searchParams.has('t')).toBe(false);
 await expect(other.locator('.tier-board .tile img').first()).toBeVisible();await other.close();
});
test('links from before the binary format still open; one from a newer version asks for a refresh',async({page})=>{
 const legacy=JSON.parse(readFileSync(new URL('./fixtures/share-legacy.json',import.meta.url),'utf8')) as {name:string;code:string}[];
 await page.goto(`/index.html?t=${must(legacy.find(f=>f.name==='snacks')).code}`);await page.getByRole('button',{name:'打开',exact:true}).click();
 await expect.poll(async()=>must(must((await state(page)).rows[0]).items[0])?.name).toBe('薯片');
 // Claims to rely on 2^20 registry entries, more than this build has
 await page.goto('/index.html?t=bBBBBCAAA');await expect(page.getByText('这个分享链接来自新版本，刷新页面后再打开')).toBeVisible();
});
test('sharing is blocked when the platform content check rejects the text',async({page})=>{
 // Bad text that didn't come through the editor's inputs (an imported or older saved board)
 await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('tier-studio-v1')??'{}');s.title='违规标题';localStorage.setItem('tier-studio-v1',JSON.stringify(s));});
 await fakeSdk(page);
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByRole('button',{name:'生成分享链接'}).click();
 await expect(page.getByText('不能公开的内容')).toBeVisible();await expect(page.getByRole('textbox',{name:'分享链接'})).toHaveCount(0);
 await page.getByRole('button',{name:'关闭'}).click();
 const title=page.getByRole('textbox',{name:'榜单标题'});await title.fill('正常标题');await title.press('Enter');
 await expect.poll(async()=>(await state(page)).title).toBe('正常标题');
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByRole('button',{name:'生成分享链接'}).click();
 await expect(page.getByRole('textbox',{name:'分享链接'})).toBeVisible();
});
test('sharing right after load still waits for the SDK and runs the content check',async({page})=>{
 await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('tier-studio-v1')??'{}');s.title='违规标题';localStorage.setItem('tier-studio-v1',JSON.stringify(s));});
 const body=`window.toy={isSupport:async a=>a==='checkInputSafety',checkInputSafety:async({text})=>text.includes('违规')?{passed:false,status:'rejected'}:{passed:true,status:'ok'}};`;
 await page.context().unroute('**/toy-sdk.js');
 await page.context().route('**/toy-sdk.js',async r=>{await new Promise(f=>setTimeout(f,2000));await r.fulfill({contentType:'text/javascript',body});});
 await page.reload({waitUntil:'domcontentloaded'}); // the async SDK script is still in flight
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByRole('button',{name:'生成分享链接'}).click();
 await expect(page.getByText('不能公开的内容')).toBeVisible();await expect(page.getByRole('textbox',{name:'分享链接'})).toHaveCount(0);
});
test('template credit, follow link, export QR code and ?tpl= deep link',async({page})=>{
 await fakeSdk(page);
 const decodeQr=async(file:string)=>{const {data,info}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});return jsQR(new Uint8ClampedArray(data),info.width,info.height)?.data;};
 await page.getByRole('button',{name:'模板中心'}).click();
 await expect(page.locator('.template-author').first()).toContainText('卡普迪姆');
 await page.getByRole('button',{name:/编程语言排位/}).click();
 await expect(page.locator('.credit-bar')).toContainText('模板来自 @卡普迪姆');
 await expect(page.locator('.credit-bar .follow-btn')).toHaveAttribute('href','https://space.bilibili.com/312249633');
 const dl=page.waitForEvent('download');await exportImage(page);const file='/tmp/tier-list-credit.png';await (await dl).saveAs(file);
 expect(await decodeQr(file)).toBe('https://www.bilibili.com/toy/tier-list/?tpl=programming-languages');
 await expect(page.locator('.qr')).toBeHidden(); // QR only exists in the export
 // Turning the QR off removes it from exports
 await page.getByRole('button',{name:'导出图片'}).click();await page.getByRole('checkbox',{name:/带二维码/}).click();
 const dl2=page.waitForEvent('download');await page.getByRole('button',{name:'保存图片'}).click();await (await dl2).saveAs('/tmp/tier-list-noqr.png');
 expect(await decodeQr('/tmp/tier-list-noqr.png')).toBeUndefined();
 // Scanning the code lands on the same template, with credit
 await page.goto('/?tpl=drinks');await page.getByRole('button',{name:'打开',exact:true}).click();
 await expect.poll(async()=>(await state(page)).title).toBe('今天喝什么');
 expect((await state(page)).credit?.bilibili).toBe('312249633');
 expect(new URL(page.url()).searchParams.has('tpl')).toBe(false);
});
test('the Toy author is followable and credited on the built-in AI template',async({page})=>{
 await fakeSdk(page);
 await expect(page.locator('.toy-author .follow-btn')).toHaveAttribute('href','https://space.bilibili.com/312249633');
 expect((await state(page)).credit).toEqual({template:'ai-models',author:'卡普迪姆',bilibili:'312249633'});
 await expect(page.locator('.credit-bar')).toContainText('模板来自 @卡普迪姆');
 const dl=page.waitForEvent('download');await exportImage(page);const file='/tmp/tier-list-ai.png';await (await dl).saveAs(file);
 const {data,info}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 expect(jsQR(new Uint8ClampedArray(data),info.width,info.height)?.data).toBe('https://www.bilibili.com/toy/tier-list/?tpl=ai-models');
 expect(info.width).toBe(1080);
 // A blank board drops the credit; the AI deep link brings it back
 await page.getByRole('button',{name:'模板中心'}).click();await page.getByRole('button',{name:/空白/}).click();
 expect((await state(page)).credit).toBeUndefined();
 await page.goto('/?tpl=ai-models');await page.getByRole('button',{name:'打开',exact:true}).click();
 await expect.poll(async()=>(await state(page)).credit?.template).toBe('ai-models');
 expect((await state(page)).pool.length).toBeGreaterThan(5);
});
test('tiles never scale while another tile is dragged over them',async({page})=>{
 // Put a very short and a very long name side by side, then drag the short one across the long one.
 await page.goto('/?tpl=programming-languages');await page.getByRole('button',{name:'打开',exact:true}).click();
 await expect.poll(async()=>(await state(page)).pool.length).toBe(16);
 const s=await state(page),short=must(s.pool.find(i=>i.name==='C')),long=must(s.pool.find(i=>i.name==='JavaScript'));
 const h=must(await page.locator(`[data-item-id="${short.id}"] .drag-handle`).boundingBox()),t=must(await page.locator(`[data-item-id="${long.id}"]`).boundingBox());
 await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x+10,h.y+10,{steps:3});
 const scales:number[]=[];
 for(let i=1;i<=12;i++){await page.mouse.move(h.x+(t.x+t.width/2-h.x)*i/12,h.y+(t.y+t.height/2-h.y)*i/12);
  scales.push(...await page.locator('.pool .tile:not(.dragging)').evaluateAll(els=>els.map(el=>{const m=new DOMMatrix(getComputedStyle(el).transform);return Math.max(Math.abs(m.a-1),Math.abs(m.d-1));})));}
 await page.mouse.up();
 expect(Math.max(...scales)).toBe(0);
});
test('random drags across tiers never crash the page (tile ping-pong between containers)',async({page})=>{
 // Seed 1 crashed on its 4th drag before the settle guard in Board: a tile moved between two tiers in a
 // loop within one frame until React threw "Maximum update depth exceeded" and the page went blank.
 test.setTimeout(120_000);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const ids=async()=>{const b=await state(page);return new Set(b.rows.flatMap(r=>r.items).concat(b.pool).map(i=>i.id)).size;};const before=await ids();
 let seed=1;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
 for(let i=0;i<30;i++){
  const tiles=await page.locator('.tile').all();const src=must(tiles[Math.floor(rnd()*tiles.length)]);const sb=await src.boundingBox({timeout:1000}).catch(()=>null);
  const targets=await page.locator('.tile, .tier-items, .pool-items, .tier-label').all();const tb=await must(targets[Math.floor(rnd()*targets.length)]).boundingBox({timeout:1000}).catch(()=>null);
  if(!sb||!tb)continue;
  await page.mouse.move(sb.x+sb.width/2,sb.y+sb.height/2);await page.mouse.down();await page.mouse.move(sb.x+sb.width/2+8,sb.y+sb.height/2+8,{steps:2});
  const steps=5+Math.floor(rnd()*15);
  for(let k=1;k<=steps;k++)await page.mouse.move(sb.x+(tb.x+tb.width*rnd()-sb.x)*k/steps,sb.y+(tb.y+tb.height*rnd()-sb.y)*k/steps);
  await page.mouse.up();
 }
 expect(errors).toEqual([]);
 await expect(page.locator('.app-shell')).toBeVisible();
 expect(await ids()).toBe(before);
});
test('follow button turns into 已关注 once the visitor follows the Toy author',async({page})=>{
 const fake=`window.__following=false;window.toy={isSupport:async a=>a==='getAuthorRelation'||a==='checkInputSafety',checkInputSafety:async()=>({passed:true,status:'ok'}),getAuthorRelation:async()=>({status:'ok',data:{isFollowing:window.__following}})};`;
 await page.context().unroute('**/toy-sdk.js');await page.context().route('**/toy-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:fake}));await page.reload();
 await expect(page.locator('.toy-author .follow-btn')).toHaveText('去关注');
 // The visitor goes to the author's space, follows, and comes back: the page re-checks when it becomes visible.
 await page.evaluate(()=>{(window as unknown as {__following:boolean}).__following=true;document.dispatchEvent(new Event('visibilitychange'));});
 await expect(page.locator('.toy-author .follow-btn')).toHaveText('已关注');
 await expect(page.locator('.credit-bar .follow-btn')).toHaveText('已关注');
});
test('provider combobox: search, pick, closes, and the filtered models show',async({page})=>{
 await page.getByRole('tab',{name:/全部模型/}).click();
 await page.getByRole('button',{name:'筛选厂商'}).click();
 await page.getByPlaceholder(/搜索 \d+ 个厂商/).fill('step');
 await page.getByRole('option',{name:/StepFun/}).click();
 await expect(page.getByRole('option')).toHaveCount(0); // popover closed
 await expect(page.getByRole('button',{name:'筛选厂商'})).toContainText('StepFun');
 await expect(page.locator('.catalog-item').first()).toContainText(must(models.find(m=>m.provider==='StepFun')).name);
 await expect(page.locator('.catalog-item').first()).toBeInViewport();
 await expect(page.locator('.library-foot')).toBeInViewport({ratio:1});
});
test('mobile: adding a model closes the library and shows the new tile',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});await noSdk(context);const page=await context.newPage();await page.goto('/');
 await page.getByRole('button',{name:'打开选手库'}).tap();
 await page.getByRole('textbox',{name:'搜索模型或厂商'}).fill('Step 5');
 await page.getByRole('button',{name:'添加 Step 5 Preview'}).tap();
 await expect(page.getByRole('textbox',{name:'搜索模型或厂商'})).toHaveCount(0); // drawer closed
 await expect(page.locator('.tile',{hasText:'Step 5 Preview'})).toBeInViewport();
 await context.close();
});
test('the library follows the template: its own contestants, or nothing for a blank board',async({page})=>{
 await page.getByRole('button',{name:'模板中心'}).click();await page.getByRole('button',{name:/今天喝什么/}).click();
 await expect(page.locator('.library-source')).toContainText('今天喝什么');
 await expect(page.locator('.library .catalog-item')).toHaveCount(10);
 await expect(page.locator('.library')).not.toContainText('Gemini');
 await expect(page.getByRole('button',{name:'已添加 拿铁'})).toBeDisabled();
 // Remove 拿铁 from the board, then add it back from the library
 await page.getByRole('button',{name:'编辑 拿铁',exact:true}).click();await page.getByRole('button',{name:'删除选手'}).click();
 await page.getByRole('button',{name:'添加 拿铁'}).click();
 await expect.poll(async()=>(await state(page)).pool.some(i=>i.name==='拿铁'&&i.emoji==='🥛')).toBe(true);
 // Blank board: no library of its own
 await page.getByRole('button',{name:'模板中心'}).click();await page.getByRole('button',{name:/空白/}).click();
 await expect(page.locator('.library-blank')).toContainText('没有自带选手');
});
test('content check: bad text is refused where it is typed, and only checked content carries the author',async({page})=>{
 // No SDK (outside Bilibili): nothing can be checked, so the author's name appears nowhere
 await expect(page.locator('.credit-bar')).toHaveCount(0);
 expect(await exportAndDecode(page,'/tmp/tier-list-unchecked.png')).toBeUndefined();
 await fakeSdk(page);
 await expect(page.locator('.credit-bar')).toContainText('模板来自 @卡普迪姆');
 expect(await exportAndDecode(page,'/tmp/tier-list-checked.png')).toBe('https://www.bilibili.com/toy/tier-list/?tpl=ai-models');
 // Title: refused on commit, reverted
 const title=page.getByRole('textbox',{name:'榜单标题'});
 await title.fill('违规标题');await expect(page.locator('.credit-bar')).toHaveCount(0); // hidden mid-edit
 await title.press('Enter');
 await expect(page.getByText('标题有不能公开的内容')).toBeVisible();
 await expect(title).toHaveValue('2026 AI 大模型排位');expect((await state(page)).title).toBe('2026 AI 大模型排位');
 await expect(page.locator('.credit-bar')).toBeVisible();
 // Tier label and contestant name: refused in the dialog, not saved
 await page.getByRole('button',{name:'编辑等级 S+',exact:true}).click();await page.getByRole('textbox',{name:'等级名称'}).fill('违规');await page.getByRole('button',{name:'保存修改'}).click();
 await expect(page.getByRole('alert')).toContainText('等级名有不能公开的内容');expect((await state(page)).rows[0].label).toBe('S+');
 await page.getByRole('button',{name:'关闭'}).click();
 await page.getByRole('button',{name:'自定义选手',exact:true}).click();await page.getByRole('textbox',{name:'名称',exact:true}).fill('违规选手');await page.getByRole('button',{name:'添加选手',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('选手名有不能公开的内容');expect((await state(page)).pool.some(i=>i.name==='违规选手')).toBe(false);
 await page.getByRole('button',{name:'关闭'}).click();
 // Text that arrived some other way (imported file, saved board): no author line, and export is refused
 await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('tier-studio-v1')??'{}');s.title='违规导入';localStorage.setItem('tier-studio-v1',JSON.stringify(s));});await page.reload();
 await expect(page.locator('.credit-bar')).toHaveCount(0);
 let downloaded=false;page.on('download',()=>{downloaded=true;});
 await exportImage(page);await expect(page.getByText('有不能公开的内容，改一下再导出')).toBeVisible();expect(downloaded).toBe(false);
 // Uploaded pictures can't be checked: exported without the credit
 await page.getByRole('textbox',{name:'榜单标题'}).fill('正常标题');await page.getByRole('textbox',{name:'榜单标题'}).press('Enter');
 await expect.poll(async()=>(await state(page)).title).toBe('正常标题');
 await page.getByRole('button',{name:'自定义选手',exact:true}).click();await page.getByRole('textbox',{name:'名称',exact:true}).fill('图');
 await page.getByRole('tab',{name:'上传图片'}).click();await page.locator('[role="dialog"] input[type=file]').setInputFiles({name:'a.png',mimeType:'image/png',buffer:await sharp({create:{width:20,height:20,channels:3,background:'#f00'}}).png().toBuffer()});
 await expect(page.locator('.dropzone img')).toBeVisible();await page.getByRole('button',{name:'添加选手',exact:true}).click();
 await expect(page.locator('.credit-bar')).toHaveCount(0); // on screen too: screenshots exist
 expect(await exportAndDecode(page,'/tmp/tier-list-upload.png')).toBeUndefined();
 await expect(page.getByText('含自己上传的图片')).toBeVisible();
});
test('narrow phones: nothing is wider than the screen and the export button is fully visible',async({browser})=>{
 for(const width of [320,360,375]){
  const context=await browser.newContext({viewport:{width,height:700},isMobile:true,hasTouch:true});await noSdk(context);const page=await context.newPage();await page.goto('/');
  // isMobile zooms out instead of clipping when content is too wide; Bilibili's WebView clips, so require an exact fit
  expect(await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth])).toEqual([width,width]);
  await expect(page.getByRole('button',{name:'导出图片'})).toBeInViewport({ratio:1});
  await context.close();
 }
});
test('in the Bilibili app, export saves to the album, else opens the picture-share panel',async({page})=>{
 const fake=(abilities: string)=>`window.__saved=[];window.toy={isSupport:async a=>${abilities}.includes(a),checkInputSafety:async()=>({passed:true,status:'ok'}),saveImageToAlbum:async i=>{window.__saved.push(['album',i.base64Data])},sharePicture:async i=>{window.__saved.push(['share',i.base64Data])}};`;
 const saved=()=>page.evaluate(()=>(window as unknown as {__saved:[string,string][]}).__saved);
 let downloaded=false;page.on('download',()=>{downloaded=true;});
 await page.context().unroute('**/toy-sdk.js');await page.context().route('**/toy-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:fake(`['checkInputSafety','saveImageToAlbum','sharePicture']`)}));await page.reload();
 await exportImage(page);await expect(page.getByText('已保存到相册')).toBeVisible();
 const [[via,data]]=await saved() as [[string,string]];expect(via).toBe('album');
 expect(data).not.toContain('data:');expect(Buffer.from(data,'base64').subarray(1,4).toString()).toBe('PNG');
 // Preview pages and older apps can't write to the album: the share panel takes over, and nothing claims "saved"
 await page.context().unroute('**/toy-sdk.js');await page.context().route('**/toy-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:fake(`['checkInputSafety','sharePicture']`)}));await page.reload();
 await exportImage(page);await expect.poll(saved).toHaveLength(1);
 expect((await saved())[0]?.[0]).toBe('share');await expect(page.getByText('已保存到相册')).toHaveCount(0);expect(downloaded).toBe(false);
});
test('phone browser without a share sheet: the image opens for a long-press save',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});await noSdk(context);const page=await context.newPage();await page.goto('/');
 await page.evaluate(()=>{Object.defineProperty(navigator,'canShare',{value:undefined});});
 let downloaded=false;page.on('download',()=>{downloaded=true;});
 await exportImage(page);
 await expect(page.getByRole('dialog',{name:'长按图片保存'}).locator('img')).toHaveAttribute('src',/^data:image\/png;base64,/);
 expect(downloaded).toBe(false);await context.close();
});

test("export can be signed with the exporter’s Bilibili avatar and nickname, only where the SDK can give them",async({page})=>{
 await expect(page.getByRole('button',{name:'导出图片'})).toBeVisible();
 await page.getByRole('button',{name:'导出图片'}).click();
 await expect(page.getByRole('checkbox',{name:/带二维码/})).toBeVisible();await expect(page.getByRole('checkbox',{name:/署上我的名字/})).toHaveCount(0);
 await page.keyboard.press('Escape');
 const face='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>').toString('base64');
 const body=`window.__profileCalls=0;window.toy={isSupport:async a=>['checkInputSafety','getUserProfile'].includes(a),checkInputSafety:async()=>({passed:true,status:'ok'}),getUserProfile:async()=>{window.__profileCalls++;return {face:${JSON.stringify(face)},uname:'测试排位人'}}};`;
 await page.context().unroute('**/toy-sdk.js');await page.context().route('**/toy-sdk.js',r=>r.fulfill({contentType:'text/javascript',body}));await page.reload();
 await page.evaluate(()=>{new MutationObserver(()=>{const el=document.querySelector('.sc-sharer');if(el)(window as unknown as {__sharer:string}).__sharer=el.textContent??'';}).observe(document.body,{subtree:true,childList:true});});
 // Off by default: no profile request, no name
 const dl=page.waitForEvent('download');await exportImage(page);await dl;
 expect(await page.evaluate(()=>(window as unknown as {__profileCalls:number}).__profileCalls)).toBe(0);
 await page.getByRole('button',{name:'导出图片'}).click();await page.getByRole('checkbox',{name:/署上我的名字/}).click();
 const dl2=page.waitForEvent('download');await page.getByRole('button',{name:'保存图片'}).click();await dl2;
 expect(await page.evaluate(()=>(window as unknown as {__sharer?:string}).__sharer)).toBe('@测试排位人 的排位');
 expect((await state(page)).exportSelf).toBe(true);
});
test('share dialog: copy works where the Clipboard API is blocked, and 分享图片 goes to the share panel',async({page})=>{
 const body=`window.__saved=[];window.toy={isSupport:async a=>['checkInputSafety','saveImageToAlbum','sharePicture'].includes(a),checkInputSafety:async()=>({passed:true,status:'ok'}),saveImageToAlbum:async i=>{window.__saved.push('album')},sharePicture:async i=>{window.__saved.push('share')}};`;
 await page.context().unroute('**/toy-sdk.js');await page.context().route('**/toy-sdk.js',r=>r.fulfill({contentType:'text/javascript',body}));await page.reload();
 // Bilibili's iframe has no clipboard-write permission: the async API rejects
 await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new DOMException('blocked','NotAllowedError'))}});});
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByRole('button',{name:'生成分享链接'}).click();
 await page.getByRole('button',{name:'复制链接'}).click();await expect(page.getByText('链接已复制')).toBeVisible();
 await expect(page.getByRole('button',{name:'二维码',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'分享图片（带二维码）'}).click();
 await expect(page.getByRole('dialog',{name:'分享图片'})).toBeVisible();
 await page.getByRole('dialog',{name:'分享图片'}).getByRole('button',{name:'分享图片'}).click();
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {__saved:string[]}).__saved)).toEqual(['share']);
});
