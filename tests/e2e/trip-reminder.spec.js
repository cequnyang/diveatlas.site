const {test,expect}=require('@playwright/test');
const {openMap}=require('./support');
const KEY='diveatlas-saved-trips-v1';
const site=(id,extra={})=>({id,name:`Site ${id}`,lat:-8.27,lng:115.59,location:'Bali',depthMin:5,depthMax:18,recordedDepth:null,...extra});
const stored=trips=>JSON.stringify({version:1,active:trips[0]?.id||null,trips});
const user={id:'user-1',name:'Test Diver',email:'diver@example.test'};

// The auth Worker's session and trip sync endpoints, recording each sync.
async function mockApi(page,{signedIn=true}={}){
  const syncs=[],server=[];
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    const json=(status,value)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
    if(url.pathname==='/api/auth/me')return json(200,{user:signedIn?user:null});
    if(url.pathname==='/api/trips/sync'){
      const body=request.postDataJSON();
      syncs.push(body);
      for(const trip of body.trips){const i=server.findIndex(t=>t.id===trip.id);if(i<0)server.push(trip);else if(trip.updatedAt>server[i].updatedAt)server[i]=trip;}
      return json(200,{trips:server});
    }
    return json(404,{error:'not_found'});
  });
  return syncs;
}
const reminderOf=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).trips[0].reminder,KEY);

test('a signed-in visitor turns on a trip reminder with the month’s conditions, and it syncs',async({page})=>{
  test.setTimeout(90000);
  const syncs=await mockApi(page);
  const sites=['a','b','c','d','e','f'].map(id=>site(id));
  await openMap(page,{localStorage:{[KEY]:stored([{id:'trip-1',name:'Bali',month:3,sites,context:null,updatedAt:10}])}});
  await page.locator('#savedTripsButton').click();
  const panel=page.locator('#savedTripsPanel');
  await expect(panel.locator('label').filter({hasText:'Travel month'})).toBeVisible();
  const remind=panel.getByRole('checkbox',{name:'Email me a month before this trip'});
  await expect(remind).not.toBeChecked();
  await remind.check();
  await expect(panel.locator('[data-remind-status]')).toHaveText('We’ll email you this trip’s typical March conditions about a month before.',{timeout:60000});
  const reminder=await reminderOf(page);
  expect(reminder).toMatchObject({lang:'en',units:'metric',key:JSON.stringify([3,['a','b','c','d','e']])});
  expect(reminder.sites.map(s=>s.name)).toEqual(['Site a','Site b','Site c','Site d','Site e']);
  for(const s of reminder.sites)for(const metric of ['temperature','visibility','current'])expect(s[metric]===null||typeof s[metric]==='number').toBe(true);
  await expect.poll(()=>syncs.some(body=>body.trips.some(t=>t.reminder?.key===reminder.key)),{timeout:10000}).toBe(true);

  // A new month redoes the summary for that month.
  await panel.getByLabel('Travel month').evaluate(select=>{select.value='4';select.dispatchEvent(new Event('change',{bubbles:true}))});
  await expect(panel.locator('[data-remind-status]')).toHaveText(/typical April conditions/);
  await expect.poll(async()=>(await reminderOf(page))?.key,{timeout:60000}).toBe(JSON.stringify([4,['a','b','c','d','e']]));

  await remind.uncheck();
  expect(await reminderOf(page)).toBeNull();
  await expect.poll(()=>syncs.at(-1)?.trips.find(t=>t.id==='trip-1')?.reminder,{timeout:10000}).toBeNull();
});

test('signed-out visitors are asked to sign in, and trips without a month or sites show no reminder',async({page})=>{
  await mockApi(page,{signedIn:false});
  await openMap(page,{localStorage:{[KEY]:stored([{id:'trip-1',name:'Bali',month:3,sites:[site('a')],context:null,updatedAt:10},{id:'trip-2',name:'Later',month:null,sites:[site('b')],context:null,updatedAt:5}])}});
  await page.locator('#savedTripsButton').click();
  const panel=page.locator('#savedTripsPanel');
  const row=panel.locator('[data-reminder-row]');
  await expect(row).toContainText('Sign in to get an email a month before this trip.');
  await expect(row.getByRole('link',{name:'Sign in'})).toHaveAttribute('href','/api/auth/google');
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await panel.getByLabel('Travel month').evaluate(select=>{select.value='';select.dispatchEvent(new Event('change',{bubbles:true}))});
  await expect(row).toBeHidden();
});
