const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'allow'});
const LOG='diveatlas-dive-log-v1',TRIPS='diveatlas-saved-trips-v1';
const entry=(id,name,country)=>({id,name,lat:-8.3,lng:115.6,country,region:'Bali',date:'2026-05-14',loggedAt:1,updatedAt:1});

// Load a page once so sw.js installs, then again so the page and its files are saved.
async function visitTwice(page,path){
  await page.goto(path);
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(()=>page.evaluate(async p=>{for(const name of await caches.keys())if(name.startsWith('diveatlas-pages-')&&await (await caches.open(name)).match(p))return true;return false;},path)).toBe(true);
}

test('the map page links an installable manifest',async({page,request})=>{
  await page.goto('/contributions/');
  const manifest=await (await request.get('/manifest.json')).json();
  expect(manifest).toMatchObject({name:'DiveAtlas',start_url:'/',display:'standalone'});
  expect(manifest.icons.map(icon=>icon.sizes)).toEqual(['192x192','512x512','512x512']);
  for(const icon of manifest.icons)expect((await request.get(icon.src)).ok()).toBe(true);
  const html=await (await request.get('/')).text();
  expect(html).toContain('<link rel="manifest" href="/manifest.json" />');
});

test('a page opened before still opens offline, with its scripts',async({page,context})=>{
  await page.addInitScript(([key,value])=>{if(!localStorage.getItem(key))localStorage.setItem(key,value);},[LOG,JSON.stringify({version:1,entries:[entry('a','Tulamben Wreck','Indonesia')]})]);
  await page.route(/unpkg\.com|openfreemap/,route=>route.abort());
  await visitTwice(page,'/dive-log/');
  await expect(page.locator('.dive-log-list, main')).toContainText('Tulamben Wreck');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('h1')).toHaveText('My dive log');
  await expect(page.locator('main')).toContainText('Tulamben Wreck');
  await context.setOffline(false);
});

test('an unsaved page offline shows trips, the dive log and saved pages from this device',async({page,context})=>{
  await page.addInitScript(([log,logValue,trips,tripValue])=>{localStorage.setItem(log,logValue);localStorage.setItem(trips,tripValue);},
    [LOG,JSON.stringify({version:1,entries:[entry('a','Tulamben Wreck','Indonesia')]}),TRIPS,JSON.stringify({version:1,active:'t',trips:[{id:'t',name:'Bali in May',month:5,sites:[{id:'s',name:'Crystal Bay',lat:-8.7,lng:115.4}],context:null}]})]);
  await page.route(/unpkg\.com|openfreemap/,route=>route.abort());
  await visitTwice(page,'/dive-log/');
  await context.setOffline(true);
  await page.goto('/compare/');
  await expect(page.locator('h1')).toHaveText('You’re offline');
  await expect(page.locator('#offlineTrips')).toContainText('Bali in May · May');
  await expect(page.locator('#offlineTrips')).toContainText('Crystal Bay');
  await expect(page.locator('#offlineLog')).toContainText('Tulamben Wreck — 2026-05-14 · Bali · Indonesia');
  await expect(page.locator('#offlinePages a',{hasText:'My dive log'})).toHaveAttribute('href','/dive-log/');
  await context.setOffline(false);
});

test('API requests are left to the network',async({page})=>{
  await visitTwice(page,'/contributions/');
  await page.evaluate(()=>fetch('/api/auth/me').catch(()=>null));
  const cached=await page.evaluate(async()=>{const urls=[];for(const name of await caches.keys())for(const r of await (await caches.open(name)).keys())urls.push(new URL(r.url).pathname);return urls;});
  expect(cached.filter(path=>path.startsWith('/api/'))).toEqual([]);
  expect(cached).toContain('/offline.html');
});
