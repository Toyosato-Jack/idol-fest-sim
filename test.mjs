import { chromium } from 'playwright-core';
const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const page = await browser.newPage({viewport:{width:1440,height:900}});
const errs=[];
page.on('pageerror',e=>errs.push('pageerror: '+e.message+'\n'+(e.stack||'')));
page.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text());});

let venue='hall', feeMode='pct', feeVal='45', sec='1';
const a=process.argv.slice(2);
if(a[0]) venue=a[0];
if(a[1]==='yen'){ feeMode='yen'; feeVal=a[2]||'80000'; sec=a[3]||'1'; }
else { if(a[1]) feeVal=a[1]; if(a[2]) sec=a[2]; }

await page.goto('http://localhost:8765/index.html');
await page.waitForTimeout(2500);
await page.click('#bStart');
await page.click(`[data-v="${venue}"]`);
for(let w=0;w<4;w++){
  for(const it of ['enjo','boost','taikyu']){ const b=await page.$(`[data-it="${it}"]:not([disabled])`); if(b){ await page.selectOption('#tgt',{index:w%3}); await page.click(`[data-it="${it}"]:not([disabled])`);} }
  await page.click('#bNext');
}
await page.click('#bEve');

await page.$eval('#sec',(e,v)=>{e.value=v;e.dispatchEvent(new Event('change'))},sec);
// after sec change, page re-renders; wait for fee editor
await page.waitForSelector('#fmPct');

if(feeMode==='yen'){
  await page.click('#fmYen');
  await page.waitForSelector('#feeYen');
  await page.fill('#feeYen', String(feeVal));
  await page.evaluate(()=>document.querySelector('#feeYen').dispatchEvent(new Event('input')));
}else{
  await page.$eval('#fee',(e,v)=>{e.value=v;e.dispatchEvent(new Event('input'));},feeVal);
  // also exercise the number input
  await page.fill('#feeNum', String(feeVal));
  await page.evaluate(()=>document.querySelector('#feeNum').dispatchEvent(new Event('input')));
}
const evePreview=await page.evaluate(()=>document.querySelector('#feeSum')?.innerText+' | '+document.querySelector('#projFee')?.innerText);
console.log('eve preview:', evePreview);
await page.click('#bAnn');
let hb; while((hb=await page.$('[data-h][data-m="sub"]:not([disabled])'))){ await hb.click(); }
while((hb=await page.$('[data-h][data-m="mc"]'))){ await hb.click(); }
await page.click('#bDay');
await page.waitForSelector('#bFeeApply');
await page.click('[data-sp="10"]');
await page.waitForTimeout(5000);

// mid-day change: switch to yen (or a harsher yen) and apply
await page.click('#fmYen');
await page.waitForSelector('#feeYen');
await page.fill('#feeYen', '180000');
await page.evaluate(()=>document.querySelector('#feeYen').dispatchEvent(new Event('input')));
// optional per-group override on first listed group
const ov=await page.$('select[data-ov]');
if(ov){
  await ov.selectOption('yen');
  const id=await ov.getAttribute('data-ov');
  const inp=await page.$(`[data-ovv="${id}"]`);
  if(inp){ await inp.fill('250000'); await page.evaluate(el=>el.dispatchEvent(new Event('input')), inp); }
}
await page.click('#bFeeApply');
await page.waitForTimeout(600);
const mid=await page.evaluate(()=>({
  mode:__game.S.feeMode, yen:__game.S.feeYen, changes:__game.S.feeChanges,
  liveLabel: document.querySelector('#feeLive')?.innerText,
  logs: (__game.D.log||[]).filter(x=>/手数料|ドタキャン|帰宅|抗議|詰め寄|自腹|途中変更/.test(x)).slice(0,15)
}));
console.log('mid-day', JSON.stringify(mid,null,0));
await page.screenshot({path:'screenshot.png'});

await page.click('#bAnn2'); const emg=await page.$('#bEmg'); if(emg) await emg.click();
if(process.env.BROKE)await page.evaluate(()=>{__game.S.fund-=1e9});
await page.click('#bSkip');
await page.waitForTimeout(800);
const res=await page.evaluate(()=>{
  const r=__game.S.res;
  const gs=__game.S.groups.filter(g=>g.inLineup).map(g=>({name:g.name,merch:Math.round(g.merch),feePaid:Math.round(g.feePaid||0),over:!!g.feeOver,canceled:g.canceled,left:!!g.leftEarly}));
  return {phase:__game.S.phase,feeLabel:r.feeLabel,feeInc:Math.round(r.feeInc),selfPay:Math.round(r.selfPay||0),merchTotal:Math.round(r.merchTotal),ticket:r.ticket,total:Math.round(r.total),fund:Math.round(__game.S.fund),rep:__game.S.rep,groups:gs};
});
console.log('RESULT', JSON.stringify(res,null,0));
await page.screenshot({path:'/tmp/result.png'});
const nb=await page.$('#bNextFest'); if(nb){await nb.click(); await page.waitForTimeout(500); console.log('next fest phase', await page.evaluate(()=>__game.S.phase+' '+__game.S.fest));}
else { await page.click('#bOver'); console.log(await page.evaluate(()=>__game.S.phase)); }
console.log('ERRORS:',errs.length?errs.join('\n'):'none');
if(errs.length) process.exitCode=1;
await browser.close();
