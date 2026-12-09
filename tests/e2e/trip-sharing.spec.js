const {test,expect}=require('@playwright/test');
const {openMap}=require('./support');
const KEY='diveatlas-saved-trips-v1';
const SHARE_ID='AbCdEfGhIjK';
const SHARE_URL=`https://share.diveatlas.site/trip/${SHARE_ID}/`;
const site=(id,extra={})=>({id,name:`Site ${id}`,lat:-5.7,lng:131,location:'Banda Sea',depthMin:5,depthMax:18,recordedDepth:null,...extra});
const stored=(trips,extra={})=>JSON.stringify({version:1,active:trips[0]?.id||null,trips,...extra});

// A stand-in for the auth Worker's trip API: records requests and answers
// like the real endpoints, so the page runs its real sync and share code.
async function mockApi(page,{user=null,serverTrips=[],shared=null}={}){
  const api={requests:[],serverTrips:[...serverTrips],shares:[]};
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),body=request.postDataJSON?.()??null;
    api.requests.push({method:request.method(),path:url.pathname,body,headers:request.headers()});
    const json=(status,value)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
    if(url.pathname==='/api/auth/me')return json(200,{user});
    if(url.pathname==='/api/trips/sync'){
      if(!user)return json(401,{error:'sign_in_required'});
      for(const trip of body.trips){
        const index=api.serverTrips.findIndex(item=>item.id===trip.id);
        if(index<0)api.serverTrips.push(trip);
        else if(trip.updatedAt>api.serverTrips[index].updatedAt)api.serverTrips[index]=trip;
      }
      return json(200,{trips:api.serverTrips});
    }
    if(url.pathname==='/api/shared-trips'&&request.method()==='GET')return json(200,{shares:api.shares.filter(item=>item.owner)});
    if(url.pathname==='/api/shared-trips'){
      const share={id:SHARE_ID,mode:body.mode,url:SHARE_URL,tripId:body.tripId,createdAt:Date.now(),owner:!!user};
      api.shares.push(share);
      return json(201,{id:share.id,mode:share.mode,url:share.url,...(user?{}:{deleteToken:'delete-token-1'})});
    }
    if(url.pathname===`/api/shared-trips/${SHARE_ID}`&&request.method()==='DELETE')return json(200,{ok:true});
    if(url.pathname.startsWith('/api/shared-trips/'))return shared?json(shared.status||200,shared.body):json(404,{error:'not_found'});
    return json(404,{error:'not_found'});
  });
  return api;
}

// The share-preview Worker: records card uploads. openMap aborts other
// hosts, so this route is added after it and takes precedence.
async function mockCardUploads(page,{deviceStatus=201}={}){
  const uploads=[];
  await page.route('https://share.diveatlas.site/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const body=request.postDataBuffer();
    uploads.push({method:request.method(),path:url.pathname,render:url.searchParams.get('render'),labels:url.searchParams.get('labels'),contentType:request.headers()['content-type'],body});
    return route.fulfill({status:request.method()==='POST'?deviceStatus:201,headers});
  });
  return uploads;
}
const jpegSize=bytes=>{
  for(let offset=2;offset<bytes.length-9;){
    if(bytes[offset]!==0xff)return null;
    const marker=bytes[offset+1],length=bytes.readUInt16BE(offset+2);
    if(marker>=0xc0&&marker<=0xc3)return {height:bytes.readUInt16BE(offset+5),width:bytes.readUInt16BE(offset+7)};
    offset+=2+length;
  }
  return null;
};

test('signed-out visitors share a snapshot link, are told live links need sign-in, and can revoke it',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const api=await mockApi(page);
  await openMap(page,{localStorage:{[KEY]:stored([{id:'trip-1',name:'Banda in May',month:5,sites:[site('a'),site('b')],context:'lat=1'}])}});
  const uploads=await mockCardUploads(page);
  await page.locator('#savedTripsButton').click();
  const panel=page.locator('#savedTripsPanel');
  await panel.getByRole('button',{name:'Share trip',exact:true}).click();
  const dialog=page.locator('.saved-trips-dialog');
  await expect(dialog.getByRole('heading',{name:'Share trip'})).toBeVisible();
  await expect(dialog.locator('input[name="shareMode"]')).toHaveCount(0);
  await expect(dialog.getByRole('link',{name:/Sign in to share a live link/})).toHaveAttribute('href','/api/auth/google');
  await dialog.getByRole('button',{name:'Create link',exact:true}).click();
  await expect(dialog.locator('#tripshareCopyButton')).toBeVisible();
  // Like the other share dialogs, the raw URL stays hidden behind Copy link.
  await expect(dialog.locator('[data-share-url]')).toHaveCount(0);
  const create=api.requests.find(item=>item.method==='POST'&&item.path==='/api/shared-trips');
  // Public snapshots carry only what the read-only view renders.
  expect(create.body).toEqual({mode:'snapshot',tripId:'trip-1',trip:{name:'Banda in May',month:5,sites:[
    {id:'a',name:'Site a',lat:-5.7,lng:131,location:'Banda Sea'},{id:'b',name:'Site b',lat:-5.7,lng:131,location:'Banda Sea'}]}});
  expect(api.requests.some(item=>item.path==='/api/trips/sync')).toBe(false);
  // The creator's browser draws the 1200×630 card and uploads it for the link.
  await expect.poll(()=>uploads.length,{timeout:20000}).toBe(1);
  expect(uploads[0]).toMatchObject({method:'POST',path:`/trip-preview-upload/${SHARE_ID}`,contentType:'image/jpeg'});
  expect(jpegSize(uploads[0].body)).toEqual({width:1200,height:630});
  // The link gets the same preview and destination row as the other share dialogs.
  await expect(dialog.locator('.share-preview-frame canvas')).toHaveCount(1);
  await expect(dialog.locator('#tripshareImageButton')).toBeVisible();
  await dialog.locator('#tripshareCopyButton').click();
  await expect(dialog.getByRole('status')).toContainText('Link copied.');
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(SHARE_URL);
  const local=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  expect(local.shares).toEqual([expect.objectContaining({id:SHARE_ID,tripId:'trip-1',mode:'snapshot',deleteToken:'delete-token-1'})]);
  await dialog.locator('.saved-trips-share-links summary').click();
  await dialog.getByRole('button',{name:'Revoke',exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('Link revoked');
  const revoke=api.requests.find(item=>item.method==='DELETE');
  expect(revoke.path).toBe(`/api/shared-trips/${SHARE_ID}`);
  expect(revoke.headers['x-share-delete-token']).toBe('delete-token-1');
  await expect(dialog.locator('.saved-trips-share-link')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Create link',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(panel.getByRole('button',{name:'Share trip',exact:true})).toBeFocused();
});

test('signing in from the share dialog comes back to the same trip share dialog',async({page})=>{
  let user=null;
  await mockApi(page);
  // The auth Worker always returns to the home page after sign-in.
  await page.route('**/api/auth/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/auth/google'){user={id:'user-1',name:'Test Diver',email:'diver@example.test'};return route.fulfill({status:302,headers:{Location:'/?auth_notice=signed-in'}});}
    if(path==='/api/auth/me')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({user})});
    return route.fallback();
  });
  await openMap(page,{localStorage:{[KEY]:stored([{id:'trip-2',name:'Other trip',month:null,sites:[site('c')],context:null},{id:'trip-1',name:'Banda in May',month:5,sites:[site('a')],context:null}])}});
  await page.locator('#savedTripsButton').click();
  await page.getByRole('button',{name:'Choose trip',exact:true}).click();
  await page.locator('#savedTripsMenu').getByText('Banda in May').click();
  await page.locator('#savedTripsPanel').getByRole('button',{name:'Share trip',exact:true}).click();
  await page.locator('.saved-trips-dialog').getByRole('link',{name:'Sign in to share a live link'}).click();
  await page.waitForURL(/auth_notice=signed-in/,{waitUntil:'domcontentloaded'});
  const dialog=page.locator('.saved-trips-dialog');
  await expect(dialog.getByRole('heading',{name:'Share trip'})).toBeVisible();
  await expect(dialog.locator('.saved-trips-share-trip')).toContainText('Banda in May');
  await expect(dialog.getByRole('radio',{name:/Live/})).toBeVisible();
  // The request is used once: a later reload does not reopen the dialog.
  expect(await page.evaluate(()=>sessionStorage.getItem('diveatlas-resume-trip-share'))).toBeNull();
});

test('a failed device card upload asks the Worker to draw the card with the creator labels',async({page})=>{
  await mockApi(page);
  await openMap(page,{localStorage:{[KEY]:stored([{id:'trip-1',name:'Banda in May',month:5,sites:['a','b','c','d','e','f','g'].map(id=>site(id)),context:null}])}});
  const uploads=await mockCardUploads(page,{deviceStatus:503});
  await page.locator('#savedTripsButton').click();
  await page.locator('#savedTripsPanel').getByRole('button',{name:'Share trip',exact:true}).click();
  await page.locator('.saved-trips-dialog').getByRole('button',{name:'Create link',exact:true}).click();
  await expect.poll(()=>uploads.length,{timeout:20000}).toBe(2);
  expect(uploads[1]).toMatchObject({method:'GET',path:`/trip-preview-upload/${SHARE_ID}`,render:'1'});
  expect(JSON.parse(uploads[1].labels)).toEqual({count:'7 saved dive sites',month:'May',more:'+2'});
});

test('a trip link can be saved as a vertical share image with a QR code',async({page})=>{
  test.setTimeout(90000);
  await mockApi(page);
  await openMap(page,{localStorage:{[KEY]:stored([{id:'trip-1',name:'Banda in May',month:5,sites:['a','b','c','d','e','f'].map(id=>site(id)),context:null}])}});
  await mockCardUploads(page);
  const scripts=[];
  page.on('request',request=>{if(/share-poster|qrcode-generator/.test(request.url()))scripts.push(new URL(request.url()).pathname);});
  await page.locator('#savedTripsButton').click();
  await page.locator('#savedTripsPanel').getByRole('button',{name:'Share trip',exact:true}).click();
  const dialog=page.locator('.saved-trips-dialog');
  await dialog.getByRole('button',{name:'Create link',exact:true}).click();
  await expect(dialog.locator('#tripshareImageButton')).toBeVisible();
  // Nothing extra loads until the image is asked for; desktops download it.
  expect(scripts).toEqual([]);
  const download=page.waitForEvent('download',{timeout:60000});
  await dialog.getByRole('button',{name:'Save image',exact:true}).click();
  const file=await download;
  expect(file.suggestedFilename()).toBe('banda-in-may-diveatlas.jpg');
  const body=require('fs').readFileSync(await file.path());
  expect(jpegSize(body)).toEqual({width:1080,height:1440});
  expect(scripts).toEqual(expect.arrayContaining(['/js/share-poster.js','/js/vendor/qrcode-generator-1.4.4.js']));
});

test('signed-in users merge local and account trips, sync edits and deletions, and choose snapshot or live links',async({page})=>{
  const user={id:'user-1',name:'Test Diver',email:'diver@example.test'};
  const api=await mockApi(page,{user,serverTrips:[{id:'cloud-trip',updatedAt:50,name:'Cloud trip',month:null,sites:[site('c')],context:null}]});
  await openMap(page,{localStorage:{[KEY]:stored([{id:'local-trip',name:'Local trip',month:3,sites:[site('a')],context:null}])}});
  await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).owner,KEY)).toBe('user-1');
  const first=api.requests.find(item=>item.path==='/api/trips/sync');
  // A browser that never synced uploads everything it holds.
  expect(first.body.trips.map(item=>item.id)).toEqual(['local-trip']);
  let local=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  expect(local.trips.map(item=>item.id).sort()).toEqual(['cloud-trip','local-trip']);
  expect(local.dirty).toEqual([]);

  await page.locator('#savedTripsButton').click();
  const panel=page.locator('#savedTripsPanel');
  await expect(panel).toContainText('Synced to your account');
  await panel.getByRole('button',{name:/Remove Site a/}).click();
  await expect.poll(()=>api.requests.filter(item=>item.path==='/api/trips/sync').length).toBe(2);
  const edit=api.requests.filter(item=>item.path==='/api/trips/sync')[1];
  expect(edit.body.trips).toEqual([expect.objectContaining({id:'local-trip',sites:[]})]);

  await expect(panel.getByRole('button',{name:'Share trip',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Choose trip',exact:true}).click();
  await page.locator('#savedTripsMenu').getByText('Cloud trip').click();
  await panel.getByRole('button',{name:'Share trip',exact:true}).click();
  const dialog=page.locator('.saved-trips-dialog');
  await expect(dialog.getByRole('radio',{name:/Snapshot/})).toBeChecked();
  await expect(dialog.getByRole('link',{name:/Sign in/})).toHaveCount(0);
  await dialog.getByRole('radio',{name:/Live/}).check();
  await dialog.getByRole('button',{name:'Create link',exact:true}).click();
  await expect(dialog.locator('#tripshareCopyButton')).toBeVisible();
  const create=api.requests.find(item=>item.method==='POST'&&item.path==='/api/shared-trips');
  expect(create.body).toEqual({mode:'live',tripId:'cloud-trip'});
  await expect(dialog.locator('.saved-trips-share-link')).toContainText('Live');
  await page.keyboard.press('Escape');

  await page.getByRole('button',{name:'Choose trip',exact:true}).click();
  await page.getByRole('button',{name:'Delete trip Cloud trip',exact:true}).click();
  await page.getByRole('dialog',{name:'Delete trip?'}).getByRole('button',{name:'Delete',exact:true}).click();
  await expect.poll(()=>api.serverTrips.find(item=>item.id==='cloud-trip')?.deleted).toBe(true);
  await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).tombstones,KEY)).toEqual([]);
});

test('a browser last synced with another account takes the new account trips instead of uploading',async({page})=>{
  const api=await mockApi(page,{user:{id:'user-2',name:'Other',email:'other@example.test'},serverTrips:[{id:'theirs',updatedAt:5,name:'Their trip',month:null,sites:[],context:null}]});
  await openMap(page,{localStorage:{[KEY]:stored([{id:'mine',name:'My trip',month:null,sites:[site('a')],context:null,updatedAt:9}],{owner:'user-1'})}});
  await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).owner,KEY)).toBe('user-2');
  expect(api.requests.find(item=>item.path==='/api/trips/sync').body.trips).toEqual([]);
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).trips.map(item=>item.id),KEY)).toEqual(['theirs']);
});

test('a shared link opens read-only and can be saved as a copy',async({page})=>{
  await mockApi(page,{shared:{body:{id:SHARE_ID,mode:'snapshot',updatedAt:Date.UTC(2026,11,1),trip:{name:'Banda in May',month:5,sites:[site('a'),site('b')]}}}});
  await openMap(page,{url:`/?__diveatlas_test=1&lat=-5.7&lng=131&z=7&trip=${SHARE_ID}`,localStorage:{[KEY]:stored([{id:'mine',name:'Banda in May',month:null,sites:[],context:null}])}});
  const panel=page.locator('#savedTripsPanel');
  await expect(panel.getByRole('heading',{name:'Shared trip'})).toBeVisible();
  await expect(panel).toContainText('Banda in May · May');
  await expect(panel).toContainText('Snapshot from');
  await expect(panel.locator('[data-shared-site]')).toHaveCount(2);
  await expect(panel.locator('[data-remove]')).toHaveCount(0);
  await expect(panel.locator('[data-share]')).toHaveCount(0);
  await panel.getByRole('button',{name:'Save a copy to my trips',exact:true}).click();
  await expect(panel.getByRole('heading',{name:'My trips'})).toBeVisible();
  await expect(page.locator('.saved-trips-picker')).toHaveText('Banda in May (2)');
  await expect(page.locator('.saved-trips-feedback')).toContainText('Saved a copy as Banda in May (2).');
  const local=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
  expect(local.trips.map(item=>[item.name,item.sites.length,item.month])).toEqual([['Banda in May',0,null],['Banda in May (2)',2,5]]);
  expect(new URL(page.url()).searchParams.has('trip')).toBe(false);
});

test('a first visit from a shared link shows the trip, not the welcome, and keeps it behind other menus',async({page})=>{
  await mockApi(page,{shared:{body:{id:SHARE_ID,mode:'snapshot',updatedAt:Date.UTC(2026,11,1),trip:{name:'Banda in May',month:5,sites:[site('a'),site('b')]}}}});
  // Real links carry only ?trip=, so the map has no shared view of its own and a new visitor would get the welcome.
  await openMap(page,{url:`/?__diveatlas_test=1&trip=${SHARE_ID}`});
  const panel=page.locator('#savedTripsPanel');
  await expect(panel.getByRole('heading',{name:'Shared trip'})).toBeVisible();
  await expect(panel.locator('[data-shared-site]')).toHaveCount(2);
  await expect(page.getByRole('button',{name:'Close welcome'})).toBeHidden();
  expect(new URL(page.url()).searchParams.get('trip')).toBe(SHARE_ID);
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  await expect(panel).toBeHidden();
  expect(new URL(page.url()).searchParams.get('trip')).toBe(SHARE_ID);
  await page.keyboard.press('Escape');
  await page.locator('#savedTripsButton').click();
  await expect(panel.getByRole('heading',{name:'Shared trip'})).toBeVisible();
});

test('missing and deleted shared trips explain themselves and lead back to my trips',async({page})=>{
  await mockApi(page,{shared:{status:410,body:{error:'trip_removed'}}});
  await openMap(page,{url:`/?__diveatlas_test=1&lat=-5.7&lng=131&z=7&trip=${SHARE_ID}`});
  const panel=page.locator('#savedTripsPanel');
  await expect(panel.getByRole('alert')).toHaveText('The owner has deleted this trip.');
  await panel.getByRole('button',{name:'My trips',exact:true}).click();
  await expect(panel).toContainText('No saved trips yet');
});
