'use strict';
const {run}=require('./native-driver.cjs');
run(async t=>{
 const {page,state,snap,guest,wait,invoke}=t;
 try{
  console.log('UI START',page.url(),(await state()).engine);
  await snap('01-home');await page.locator('#demo-run').click();await page.locator('.overview').waitFor();await page.waitForTimeout(900);
  console.log('PREVIEW',(await state()).spaces.map(s=>[s.name,s.status,!!s.preview]));await snap('02-spaces');
  await page.locator('.card.running .thumb').click();await page.locator('.toolbar').waitFor();await snap('03-active');
  console.log('CONTROL',await guest('/controls.html','document.body.innerText'));
  await snap('03-active-control','/controls.html');
  await invoke('demoTask',{mode:'verify',foreground:true});await page.waitForTimeout(800);await snap('04-waiting');
  console.log('CHALLENGE',await guest('/controls.html','document.body.innerText'));
  await guest('/controls.html',"document.getElementById('take').click()");
  await wait(async()=> (await state()).spaces.some(s=>s.status==='manual'));
  await snap('05-manual');await guest('/verify',"document.getElementById('human').click()");
  await wait(async()=> (await state()).spaces.some(s=>s.pages[0]?.url?.endsWith('/verified')));
  await guest('/controls.html',"document.getElementById('take').click()");
  await wait(async()=> (await state()).spaces.filter(s=>s.status==='running').length===2);
  await snap('06-resumed');await invoke('settings');await snap('07-settings');
  console.log('UI PASS',t.errors);
 }finally{await t.close()}
});
