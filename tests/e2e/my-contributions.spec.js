const {test,expect}=require('@playwright/test');

const USER={id:'u1',name:'Ada Diver',email:'ada@example.com'};
const PHOTOS=[
  {id:'p1',siteId:'63f070f6-b921-41ac-a228-99de11454e81',siteName:'Crater de San Andrés',status:'approved',submittedAt:'2026-11-01T09:00:00.000Z',reviewedAt:'2026-11-03T09:00:00.000Z'},
  {id:'p2',siteId:'00000000-0000-4000-8000-000000000002',siteName:'Blue Corner',status:'pending',submittedAt:'2026-11-20T09:00:00.000Z',reviewedAt:null}
];
const SUGGESTIONS=[
  {id:'s1',siteName:'Hidden Pinnacle',region:'Raja Ampat',status:'declined',submittedAt:'2026-10-05T09:00:00.000Z',updatedAt:'2026-10-05T09:00:00.000Z'}
];

// A stand-in for the auth and photo Workers; everything else is served by the local site.
async function mockApi(page,{user=USER,photos=PHOTOS,suggestions=SUGGESTIONS}={}){
  const requests=[];
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());
    requests.push(url.pathname);
    const json=(status,value)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
    if(url.pathname==='/api/auth/me')return json(200,{user});
    if(url.pathname==='/api/site-photo-submissions/mine')return user?json(200,{success:true,photos}):json(401,{success:false,error:'not_signed_in'});
    if(url.pathname==='/api/site-suggestions/mine')return user?json(200,{success:true,suggestions}):json(401,{success:false,error:'not_signed_in'});
    return json(404,{success:false});
  });
  return requests;
}

test('signed-in divers see their photos and suggestions with review status',async({page})=>{
  await mockApi(page);
  await page.goto('/contributions/',{waitUntil:'domcontentloaded'});
  const lists=page.locator('[data-contributions-lists]');
  await expect(lists).toBeVisible();
  const items=lists.locator('.my-contributions__item');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Crater de San Andrés');
  await expect(items.nth(0).locator('[data-status]')).toHaveText('Published');
  await expect(items.nth(0).locator('a')).toHaveAttribute('href','/dive-site.html?id=crater-de-san-andres-63f070f6-b921-41ac-a228-99de11454e81');
  await expect(items.nth(1).locator('[data-status]')).toHaveText('In review');
  await expect(items.nth(2)).toContainText('Hidden Pinnacle');
  await expect(items.nth(2)).toContainText('Raja Ampat');
  await expect(items.nth(2).locator('[data-status]')).toHaveText('Not used');
  await expect(page.locator('[data-contributions-sign-in]')).toBeHidden();
  await expect(page.locator('#authContributionsLink')).toHaveAttribute('href','/contributions/');
});

test('empty lists explain where to contribute',async({page})=>{
  await mockApi(page,{photos:[],suggestions:[]});
  await page.goto('/contributions/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('.my-contributions__empty')).toHaveCount(2);
  await expect(page.locator('.my-contributions__empty').first()).toContainText('dive site page');
});

test('signed-out visitors are asked to sign in and come back afterwards',async({page})=>{
  const requests=await mockApi(page,{user:null});
  await page.goto('/contributions/',{waitUntil:'domcontentloaded'});
  const signIn=page.locator('[data-contributions-sign-in]');
  await expect(signIn).toBeVisible();
  await expect(page.locator('[data-contributions-lists]')).toBeHidden();
  expect(requests).not.toContain('/api/site-photo-submissions/mine');
  await signIn.locator('a').evaluate(link=>link.addEventListener('click',event=>event.preventDefault(),{once:true}));
  await signIn.locator('a').click();
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('diveatlas-return-after-sign-in')));
  expect(saved.path).toBe('/contributions/');
});

test('the page follows the chosen language',async({page})=>{
  await mockApi(page);
  await page.addInitScript(()=>localStorage.setItem('global-coral-map-lang','zh'));
  await page.goto('/contributions/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('h1')).toHaveText('我的贡献');
  await expect(page.locator('.my-contributions__item [data-status]').first()).toHaveText('已发布');
});
