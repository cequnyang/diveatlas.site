const {test,expect}=require('@playwright/test');
const SITE='63f070f6-b921-41ac-a228-99de11454e81';

test('the embed card shows a site’s monthly conditions without calling any API',async({page})=>{
  const apiCalls=[];
  page.on('request',request=>{ if(new URL(request.url()).pathname.startsWith('/api/'))apiCalls.push(request.url()); });
  await page.setViewportSize({width:360,height:440});
  await page.goto(`/embed/site/?id=${SITE}&month=8&lang=en&theme=light`,{waitUntil:'domcontentloaded'});
  const card=page.locator('#embedCard');
  await expect(card).toHaveAttribute('data-ready','true',{timeout:30000});
  await expect(page.locator('#embedName')).toHaveText('1 Crater De San Andres');
  await expect(page.locator('#embedPlace')).toHaveText('Spain');
  await expect(page.locator('#embedMonth')).toHaveValue('8');
  await expect(page.locator('#embedMetrics dt')).toHaveText(['Water','Visibility','Current','Waves']);
  await expect(page.locator('#embedMetrics dd[data-state]')).toHaveCount(4);
  await expect(page.locator('#embedLink')).toHaveAttribute('href',`https://diveatlas.site/dive-site.html?id=1-crater-de-san-andres-${SITE}`);
  await expect(page.locator('#embedLink')).toHaveAttribute('target','_blank');
  // Changing the month queries the same static data again.
  await page.locator('#embedMonth').selectOption('2');
  await expect(card).toHaveAttribute('aria-busy','false');
  expect(apiCalls).toEqual([]);
  await expect(page.locator('script[src*="analytics"]')).toHaveCount(0);
});

test('the embed card follows language, units and theme parameters',async({page})=>{
  await page.goto(`/embed/site/?id=${SITE}&month=8&lang=zh&units=imperial&theme=dark`,{waitUntil:'domcontentloaded'});
  await expect(page.locator('#embedCard')).toHaveAttribute('data-ready','true',{timeout:30000});
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('#embedMetrics dt').first()).toHaveText('水温');
  const temperature=page.locator('dd[data-metric="temperature"]');
  if(await temperature.getAttribute('data-state')==='available')await expect(temperature).toContainText('°F');
});

test('an unknown site id explains that the site was not found',async({page})=>{
  await page.goto('/embed/site/?id=not-a-site&lang=en',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#embedStatus')).toHaveText('This dive site could not be found.');
  await page.goto('/embed/site/?id=00000000-0000-4000-8000-000000000000&lang=en',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#embedStatus')).toHaveText('This dive site could not be found.');
});

test('the dive site share dialog offers ready-to-paste embed code',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/dive-sites/1-crater-de-san-andres/',{waitUntil:'domcontentloaded'});
  await page.locator('#siteTitleShareButton').click();
  const embed=page.locator('#shareEmbed');
  await expect(embed).toBeVisible();
  await embed.locator('summary').click();
  const code=await page.locator('#shareEmbedCode').inputValue();
  expect(code).toContain(`src="https://diveatlas.site/embed/site/?id=${SITE}&lang=en"`);
  expect(code).toMatch(/^<iframe [^>]*width="360" height="440"[^>]*><\/iframe>$/);
  await page.locator('#shareEmbedCopy').click();
  await expect(page.locator('#shareEmbedCopy')).toHaveText('Copied');
});
