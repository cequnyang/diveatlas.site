const {test,expect}=require('@playwright/test');
const {openMap,clickFixture}=require('./support');
const KEY='diveatlas-dive-log-v1';
const entry=(id,name,country,region,extra={})=>({id,name,lat:-8.5,lng:115.5,country,region,date:null,loggedAt:1,...extra});

test('a dive site card checks the site in and out of the dive log',async({page})=>{
  await openMap(page);
  await page.evaluate(()=>window.__DIVEATLAS_TEST__.addDiveSite(-5.7,131,'dive-log-test',{withFallbackPhoto:true}));
  await clickFixture(page,'dive-log-test');
  const toggle=page.locator('[data-dive-log-site="dive-log-test"]');
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await expect(toggle).toHaveText('I dived here');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(toggle).toHaveText('Dived here');
  await expect(page.locator('#diveLogFeedback')).toContainText('Added to your dive log');
  await expect(page.locator('#diveLogFeedback a')).toHaveAttribute('href','/dive-log/');
  const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  expect(stored.entries).toHaveLength(1);
  expect(stored.entries[0]).toMatchObject({id:'dive-log-test',lat:-5.7,lng:131,date:null});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#diveLogFeedback')).toContainText('Removed from your dive log');
  expect((await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY)).entries).toHaveLength(0);
  await expect(page.locator('#diveLogMenuLink')).toHaveAttribute('href','/dive-log/');
});

test('the dive log page counts sites and countries, groups the list, and edits entries',async({page})=>{
  // Keep the footprint map off the network; the counts and list must not depend on it.
  await page.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await page.addInitScript(([key,value])=>{ if(!sessionStorage.getItem('seeded')){ localStorage.setItem(key,value); sessionStorage.setItem('seeded','1'); } },[KEY,JSON.stringify({version:1,entries:[
    entry('a1','Tulamben Wreck','Indonesia','Bali'),
    entry('a2','Manta Point','Indonesia','Nusa Penida'),
    entry('b1','Blue Corner','Palau','Koror'),
    {id:'bad id',name:'Broken',lat:0,lng:0}
  ]})]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-dive-log-count="sites"]')).toHaveText('3');
  await expect(page.locator('[data-dive-log-count="countries"]')).toHaveText('2');
  await expect(page.locator('[data-dive-log-count="regions"]')).toHaveText('3');
  await expect(page.locator('.dive-log__country')).toHaveText(['Indonesia','Palau']);
  await expect(page.locator('.dive-log__item').first()).toContainText('Manta Point');
  await expect(page.locator('.dive-log__name').first()).toHaveAttribute('href','/dive-site.html?id=manta-point-a2');
  await page.getByLabel('Dive date: Blue Corner').fill('2025-04-12');
  await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).entries.find(e=>e.id==='b1').date,KEY)).toBe('2025-04-12');
  await page.getByRole('button',{name:'Remove: Blue Corner'}).click();
  await expect(page.locator('[data-dive-log-count="countries"]')).toHaveText('1');
  await expect(page.locator('.dive-log__country')).toHaveText(['Indonesia']);
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-dive-log-count="sites"]')).toHaveText('2');
});

test('an empty dive log points to the map',async({page})=>{
  await page.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-dive-log-empty]')).toBeVisible();
  await expect(page.locator('[data-dive-log-stats]')).toBeHidden();
  await expect(page.locator('#diveLogMap')).toBeHidden();
});

test('the dive log page follows the chosen language',async({page})=>{
  await page.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem('global-coral-map-lang','zh'));
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('h1')).toHaveText('我的潜水记录');
});

// A stand-in for the auth Worker: a signed-in session and a dive log sync endpoint.
async function mockAccount(page,{serverEntries=[]}={}){
  const api={uploads:[]};
  await page.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());
    const json=value=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
    if(url.pathname==='/api/auth/me')return json({user:{id:'u1',name:'Ada',email:'ada@example.com'}});
    if(url.pathname==='/api/dive-log/sync'){
      const sent=route.request().postDataJSON().entries;
      api.uploads.push(sent);
      const merged=new Map(serverEntries.map(item=>[item.id,item]));
      for(const item of sent)if(!merged.has(item.id)||merged.get(item.id).updatedAt<item.updatedAt)merged.set(item.id,item);
      serverEntries=[...merged.values()];
      return json({entries:serverEntries});
    }
    return route.fulfill({status:404,body:''});
  });
  return api;
}

test('signing in merges this browser’s log with the account’s',async({page})=>{
  const api=await mockAccount(page,{serverEntries:[{...entry('b1','Blue Corner','Palau','Koror'),updatedAt:5}]});
  await page.addInitScript(([key,value])=>{ if(!sessionStorage.getItem('seeded')){ localStorage.setItem(key,value); sessionStorage.setItem('seeded','1'); } },[KEY,JSON.stringify({version:1,entries:[{...entry('a1','Tulamben Wreck','Indonesia','Bali'),updatedAt:7}]})]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-dive-log-count="sites"]')).toHaveText('2');
  expect(api.uploads[0].map(item=>item.id)).toEqual(['a1']);
  await expect(page.locator('[data-dive-log-note]')).toContainText('Synced with your account');
  const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  expect(stored.owner).toBe('u1');
  expect(stored.dirty).toEqual([]);
  // Removing a synced check-in sends a tombstone.
  await page.getByRole('button',{name:'Remove: Blue Corner'}).click();
  await expect.poll(()=>api.uploads.at(-1)?.find(item=>item.id==='b1')?.deleted).toBe(true);
});

test('a browser last synced with another account takes this account’s log instead',async({page})=>{
  const api=await mockAccount(page,{serverEntries:[{...entry('b1','Blue Corner','Palau','Koror'),updatedAt:5}]});
  await page.addInitScript(([key,value])=>{ if(!sessionStorage.getItem('seeded')){ localStorage.setItem(key,value); sessionStorage.setItem('seeded','1'); } },[KEY,JSON.stringify({version:1,owner:'someone-else',dirty:[],tombstones:[],entries:[{...entry('a1','Tulamben Wreck','Indonesia','Bali'),updatedAt:7}]})]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('.dive-log__name')).toHaveText([/Blue Corner/]);
  expect(api.uploads[0]).toEqual([]);
});

test('sharing the dive log gives a link that shows the sites read-only',async({page,context,browser})=>{
  await page.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.addInitScript(([key,value])=>{ if(!sessionStorage.getItem('seeded')){ localStorage.setItem(key,value); sessionStorage.setItem('seeded','1'); } },[KEY,JSON.stringify({version:1,entries:[
    entry('a1','Tulamben Wreck','Indonesia','Bali',{date:'2025-04-12'}),
    entry('b1','Blue Corner','Palau','Koror')
  ]})]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  const button=page.getByRole('button',{name:'Share my dive log'});
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator('[data-dive-log-share-status]')).toContainText('Link copied');
  const url=await page.evaluate(()=>navigator.clipboard.readText());
  expect(url).toMatch(/\/dive-log\/#log=z[A-Za-z0-9_-]+$/);

  // A friend's browser with an empty log of its own.
  const friendContext=await browser.newContext();
  const friend=await friendContext.newPage();
  await friend.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await friend.goto(url,{waitUntil:'domcontentloaded'});
  await expect(friend.locator('h1')).toHaveText('A shared dive log');
  await expect(friend.locator('[data-dive-log-count="sites"]')).toHaveText('2');
  await expect(friend.locator('[data-dive-log-count="countries"]')).toHaveText('2');
  await expect(friend.locator('.dive-log__name')).toHaveText([/Tulamben Wreck/,/Blue Corner/]);
  await expect(friend.locator('.dive-log__date-text')).toHaveAttribute('datetime','2025-04-12');
  await expect(friend.locator('.dive-log__remove, .dive-log__date')).toHaveCount(0);
  await expect(friend.locator('[data-dive-log-share]')).toBeHidden();
  await expect(friend.locator('[data-dive-log-empty]')).toBeHidden();
  await expect(friend.getByRole('link',{name:'Start your own dive log'})).toHaveAttribute('href','/dive-log/');
  // Viewing a shared log never writes it into the viewer's own log.
  expect(await friend.evaluate(key=>localStorage.getItem(key),KEY)).toBeNull();
  await friendContext.close();
});

test('a damaged shared dive log link says so',async({page})=>{
  await page.route(/unpkg\.com\/maplibre-gl|tiles\.openfreemap\.org/,route=>route.abort());
  await page.goto('/dive-log/#log=zAAAA',{waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-dive-log-note]')).toHaveText('This dive log link is incomplete or damaged.');
  await expect(page.locator('[data-dive-log-stats]')).toBeHidden();
  await expect(page.getByRole('link',{name:'Start your own dive log'})).toBeVisible();
});
