const {test,expect}=require('@playwright/test');
const LOG='diveatlas-dive-log-v1';
const LIFE='diveatlas-life-list-v1';
const entry=(id,name,country,region,date=null)=>({id,name,lat:4.1,lng:72.9,country,region,date,loggedAt:1,updatedAt:1});
const offMap=page=>page.route(/maplibre-gl@|tiles\.openfreemap\.org/,route=>route.abort());
// Analytics only sends on the production host; a stand-in records the calls.
const recordEvents=page=>page.addInitScript(()=>{ window.__events=[]; window.DiveAtlasAnalytics={track:(name,props)=>window.__events.push([name,props])}; });
const seed=(page,log,life)=>page.addInitScript(([logKey,logValue,lifeKey,lifeValue])=>{
  if(sessionStorage.getItem('seeded')) return;
  localStorage.setItem(logKey,logValue);
  if(lifeValue) localStorage.setItem(lifeKey,lifeValue);
  sessionStorage.setItem('seeded','1');
},[LOG,JSON.stringify({version:1,entries:log}),LIFE,life?JSON.stringify({version:1,species:life}):null]);

test('a species page marks the species seen in the life list',async({page})=>{
  await recordEvents(page);
  await page.goto('/species/whale-shark/',{waitUntil:'domcontentloaded'});
  const toggle=page.locator('.species-seen [data-life-list-species="whale-shark"]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await expect(toggle).toHaveText('I’ve seen it');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(toggle).toHaveText('Seen it');
  await expect(page.locator('#lifeListFeedback')).toContainText('Added to your marine life list');
  await expect(page.locator('#lifeListFeedback a')).toHaveAttribute('href','/dive-log/#life-list');
  const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),LIFE);
  expect(stored.species.map(item=>item.slug)).toEqual(['whale-shark']);
  expect(await page.evaluate(()=>window.__events)).toEqual([['content_save',{kind:'species-seen',surface:'species-page'}]]);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  expect((await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),LIFE)).species).toEqual([]);
});

test('the dive log shows the life list against the catalog and marks species per dive',async({page})=>{
  await offMap(page);
  await recordEvents(page);
  await seed(page,[entry('m1','Maaya Thila','Maldives','Maldives','2025-11-20'),entry('c1','Moalboal','Philippines','Cebu','2019-03-04')],
    [{slug:'whale-shark',seenAt:1,sites:[]}]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  const life=page.locator('#life-list');
  await expect(life.locator('h2')).toHaveText('Marine life seen');
  const total=await page.evaluate(async()=>(await (await fetch('/datasets/species-sightings.json')).json()).species.length);
  await expect(life.locator('[data-dive-career-count]')).toHaveText(`1 of ${total} species`);
  await expect(life.locator('[data-dive-career-seen] a')).toHaveText(['Whale shark']);
  await expect(life.locator('[data-dive-career-seen] a')).toHaveAttribute('href','/species/whale-shark/');
  // Likely species come from the logged destinations and leave out what is already seen.
  const likely=life.locator('[data-dive-career-likely] li');
  await expect(likely.first()).toBeVisible();
  await expect(life.locator('[data-dive-career-likely]')).not.toContainText('Whale shark');
  // Each logged dive lists the species recorded nearby; marking one ties it to that dive.
  const dive=page.locator('[data-dive-log-entry="m1"] .dive-career__dive');
  await dive.locator('summary').click();
  const first=dive.locator('[data-life-list-species]:not([data-life-list-species="whale-shark"])').first();
  const slug=await first.getAttribute('data-life-list-species');
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed','true');
  await expect(life.locator('[data-dive-career-count]')).toHaveText(`2 of ${total} species`);
  const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),LIFE);
  expect(stored.species.find(item=>item.slug===slug).sites).toEqual(['m1']);
  expect(await page.evaluate(()=>window.__events)).toContainEqual(['content_save',{kind:'species-seen',surface:'dive'}]);
  await life.getByRole('button',{name:'Remove: Whale shark'}).click();
  await expect(life.locator('[data-dive-career-count]')).toHaveText(`1 of ${total} species`);
});

test('the footprint sums up countries and diving years and reports being opened',async({page})=>{
  await offMap(page);
  await recordEvents(page);
  await seed(page,[entry('a1','Tulamben','Indonesia','Bali','2018-02-01'),entry('a2','Crystal Bay','Indonesia','Nusa Penida'),
    entry('b1','Blue Corner','Palau','Koror','2024-06-30')]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  const footprint=page.locator('[data-dive-career-footprint]');
  await expect(footprint.locator('h2')).toHaveText('Footprint');
  await expect(footprint.locator('li')).toHaveText(['Indonesia2','Palau1']);
  await expect(footprint).toContainText('Diving years: 2018–2024');
  await footprint.scrollIntoViewIfNeeded();
  await expect.poll(()=>page.evaluate(()=>window.__events)).toContainEqual(['ui_action',{kind:'footprint',action:'open'}]);
});

test('a shared dive log link carries the life list read-only',async({page,context})=>{
  await offMap(page);
  await seed(page,[entry('m1','Maaya Thila','Maldives','Maldives')],[{slug:'reef-manta-ray',seenAt:1,sites:['m1']},{slug:'dugong',seenAt:1,sites:[]}]);
  await page.goto('/dive-log/',{waitUntil:'domcontentloaded'});
  const url=await page.evaluate(()=>window.DiveAtlasDiveLogShare.link(window.DiveAtlasDiveLog.all(),location.origin,window.DiveAtlasLifeList.all().map(item=>item.slug)));
  expect(url).toContain('/dive-log/#log=');
  const friend=await context.newPage();
  await offMap(friend);
  await friend.addInitScript(()=>localStorage.clear());
  await friend.goto(url,{waitUntil:'domcontentloaded'});
  const life=friend.locator('#life-list');
  await expect(life.locator('h2')).toHaveText('Marine life they have seen');
  await expect(life.locator('[data-dive-career-seen] a')).toHaveText(['Dugong','Reef manta ray']);
  await expect(life.locator('button')).toHaveCount(0);
  await expect(friend.locator('[data-dive-career-footprint] li')).toHaveText(['Maldives1']);
  expect(await friend.evaluate(key=>localStorage.getItem(key),LIFE)).toBeNull();
});
