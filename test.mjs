import { chromium } from 'playwright-core';

const errsOf = (page, bag) => {
  page.on('pageerror', e => bag.push('pageerror: ' + e.message + '\n' + (e.stack || '')));
  page.on('console', m => { if (m.type() === 'error') bag.push('console: ' + m.text()); });
};

async function playThrough(page, { venue='hall', feeMode='pct', feeVal='25', sec='1', midAkire=false, shot=null, mobile=false, weekShot=null } = {}) {
  await page.goto(`http://localhost:${process.env.IFS_PORT || 8765}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.setItem('ifs-skipfx', '1'); } catch (e) {} });
  await page.waitForTimeout(2200);
  await page.click('#bStart');
  await page.click(`[data-v="${venue}"]`);
  for (let w = 0; w < 4; w++) {
    for (const it of ['enjo', 'boost', 'taikyu']) {
      const b = await page.$(`[data-it="${it}"]:not([disabled])`);
      if (b) { await page.selectOption('#tgt', { index: w % 3 }); await page.click(`[data-it="${it}"]:not([disabled])`); }
    }
    if (weekShot && w === 1) {
      await page.evaluate(() => { try { localStorage.setItem('ifs-skipfx', '0'); } catch (e) {} });
      await page.click('#bNext');
      await page.waitForSelector('#evShow.on', { timeout: 4000 });
      await page.waitForTimeout(480);
      await page.screenshot({ path: 'screenshot-event.png', fullPage: false });
      const skipBtn = await page.$('#evSkip');
      if (skipBtn) await skipBtn.click();
      else await page.evaluate(() => __game.closeWeekReveal && __game.closeWeekReveal());
      await page.waitForFunction(() => !document.querySelector('#evShow.on'), { timeout: 3000 });
      await page.evaluate(() => {
        try { localStorage.setItem('ifs-skipfx', '1'); } catch (e) {}
        const p = document.querySelector('#panel');
        if (p) p.scrollTop = 0;
      });
      await page.waitForTimeout(250);
      const ui = await page.evaluate(() => {
        const t = document.querySelector('#panel')?.innerText || '';
        return {
          events: !!document.querySelector('.etbl'),
          rank: !!document.querySelector('.rtbl'),
          money: /主催取り分/.test(t),
          evTitle: /今週の出来事/.test(t),
          prepUi: document.body.classList.contains('prep-ui'),
          cats: /煽りアイテム|炎上|主催収入/.test(t),
          spark: !!document.querySelector('svg.spark'),
          overlayOff: !document.querySelector('#evShow.on'),
        };
      });
      console.log('week-ui', JSON.stringify(ui));
      if (!ui.events || !ui.rank || !ui.money || !ui.evTitle || !ui.prepUi || !ui.spark || !ui.overlayOff) {
        throw new Error('week dashboard missing: ' + JSON.stringify(ui));
      }
      await page.screenshot({ path: weekShot, fullPage: false });
    } else {
      await page.click('#bNext');
    }
  }
  await page.click('#bEve');
  await page.waitForSelector('#fmPct, #fmYen');
  const secEl = await page.$('#sec');
  if (secEl) await page.$eval('#sec', (e, v) => { e.value = v; e.dispatchEvent(new Event('change')); }, sec);
  await page.waitForSelector('#fmPct');
  if (feeMode === 'yen') {
    await page.click('#fmYen');
    await page.waitForSelector('#feeYen');
    await page.fill('#feeYen', String(feeVal));
    await page.evaluate(() => document.querySelector('#feeYen').dispatchEvent(new Event('input')));
  } else {
    await page.fill('#feeNum', String(feeVal));
    await page.evaluate(() => document.querySelector('#feeNum').dispatchEvent(new Event('input')));
  }
  await page.click('#bAnn');
  let hb;
  while ((hb = await page.$('[data-h][data-m="sub"]:not([disabled])'))) await hb.click();
  while ((hb = await page.$('[data-h][data-m="mc"]'))) await hb.click();
  await page.click('#bDay');
  // day UI: fee locked, fullscreen button present
  await page.waitForTimeout(600);
  // if panels collapsed (fullscreen succeeded), open 運営 so we can click skip later
  const skipVisible = await page.$('#bSkip');
  if (!skipVisible || !(await skipVisible.isVisible())) {
    const dock = await page.$('#dockPanel');
    if (dock && await dock.isVisible()) await dock.click();
    else {
      const tab = await page.$('#tabbar [data-tab="panel"]');
      if (tab && await tab.isVisible()) await tab.click();
    }
    await page.waitForTimeout(200);
  }
  const dayCheck = await page.evaluate(() => {
    const body = document.body.innerText;
    return {
      hasApply: !!document.querySelector('#bFeeApply'),
      hasFmYen: !!document.querySelector('#fmYen'),
      hasFeeSlider: !!document.querySelector('#fee'),
      feeLive: document.querySelector('#feeLive')?.innerText || '',
      locked: /開催中は変更不可/.test(document.querySelector('#feeLive')?.innerText || body),
      fsBtn: document.querySelector('#fsBtn')?.innerText || '',
      layBtn: document.querySelector('#layBtn')?.innerText || '',
      mobile: document.body.classList.contains('mobile'),
      akireHud: /呆れ度/.test(body),
    };
  });
  if (dayCheck.hasApply || dayCheck.hasFmYen || dayCheck.hasFeeSlider) {
    throw new Error('fee controls still present on day: ' + JSON.stringify(dayCheck));
  }
  if (!dayCheck.locked) throw new Error('fee lock text missing: ' + JSON.stringify(dayCheck));
  console.log('day-check', JSON.stringify(dayCheck));

  if (midAkire) {
    // open 状況 not required; force events and screenshot the 3D
    await page.evaluate(() => {
      if (__game.D) { __game.D.speed = 0; }
      __game.forceAkireEvents();
    });
    // mid-event: staggered throws last ~20–40s at 1x; wait ~3.5s so many sticks are in the air
    await page.waitForTimeout(4500);
    const ev = await page.evaluate(() => ({
      akire: __game.D.akire,
      dbg: __game.scene3d._dbg(),
      logs: (__game.D.log || []).filter(x => /サイリウム|プロデューサー|呆れ|雲上/.test(x)),
    }));
    console.log('akire-events', JSON.stringify(ev));
    if (!ev.logs.some(x => /サイリウム/.test(x))) throw new Error('cyalume log missing');
    if (!ev.logs.some(x => /プロデューサー/.test(x))) throw new Error('surf log missing');
    if (!(ev.dbg.sticks > 8)) throw new Error('too few cyalume sticks mid-event: ' + ev.dbg.sticks);
    if (!ev.dbg.cyalumeOn) throw new Error('cyalume festival ended too soon: ' + JSON.stringify(ev.dbg));
    if (!ev.dbg.surf) throw new Error('surfer not active');
    if (shot) await page.screenshot({ path: shot });
    await page.evaluate(() => { if (__game.D) __game.D.speed = 10; });
  }

  // speed up and screenshot venue if requested
  const b10 = await page.$('[data-sp="10"]');
  if (b10 && await b10.isVisible()) await b10.click();
  else await page.evaluate(() => { if (__game.D) __game.D.speed = 10; });
  await page.waitForTimeout(mobile ? 2500 : 4000);
  if (shot && !midAkire) await page.screenshot({ path: shot });

  const bSkip = await page.$('#bSkip');
  if (bSkip && await bSkip.isVisible()) await bSkip.click();
  else await page.evaluate(() => {
    const D = __game.D;
    if (!D || D.finished) return;
    D.skipping = true;
    // stepMinute is not exported; click may have failed due to layout
  });
  // if skip button wasn't visible, force finish via many minutes using a hook
  await page.evaluate(() => {
    if (__game.D && !__game.D.finished) {
      // expose nothing; try clicking programmatically created path
    }
  });
  // wait for result or force skip by calling hidden path
  const finished = await page.evaluate(() => __game.S.phase === 'result');
  if (!finished) {
    await page.evaluate(() => {
      const btn = document.getElementById('bSkip');
      if (btn) btn.click();
    });
    // if still not, the panel may be collapsed
    if (!await page.evaluate(() => __game.S.phase === 'result')) {
      // last resort: dispatch click after uncollapse
      await page.evaluate(() => {
        const p = document.getElementById('panel');
        if (p) { p.classList.remove('collapsed'); p.style.display = 'block'; }
        const btn = document.getElementById('bSkip');
        if (btn) btn.click();
      });
    }
  }
  await page.waitForTimeout(700);
  const res = await page.evaluate(() => {
    const r = __game.S.res || {};
    return { phase: __game.S.phase, feeLabel: r.feeLabel, feeInc: Math.round(r.feeInc || 0), akire: r.akire, sat: r.sat, total: Math.round(r.total || 0) };
  });
  console.log('RESULT', JSON.stringify(res));
  if (res.phase !== 'result') throw new Error('did not reach result, phase=' + res.phase);
  await page.waitForTimeout(500);
  const ui = await page.evaluate(() => {
    const t = document.querySelector('#panel')?.innerText || '';
    return {
      kpi: !!document.querySelector('.kpi-grid'),
      tables: document.querySelectorAll('#panel table').length,
      hasMoney: /最終収支/.test(t),
      hasGroups: /グループ別/.test(t),
      hasTrouble: /トラブル集計/.test(t),
      resultUi: document.body.classList.contains('result-ui'),
    };
  });
  console.log('result-ui', JSON.stringify(ui));
  if (!ui.kpi || ui.tables < 2 || !ui.hasMoney || !ui.hasGroups || !ui.hasTrouble || !ui.resultUi) {
    throw new Error('result dashboard missing: ' + JSON.stringify(ui));
  }
  if (shot === 'screenshot.png') await page.screenshot({ path: 'screenshot-result.png', fullPage: false });
  if (shot === 'screenshot-mobile.png') await page.screenshot({ path: 'screenshot-result-mobile.png', fullPage: false });
  if (shot === 'screenshot.png') {
    await checkShare(page, { kind: 'result', shot: 'screenshot-share.png' });
    await page.evaluate(() => { __game.S.fund = -2345678; __game.S.phase = 'over'; __game.render(); });
    await page.waitForTimeout(400);
    await checkShare(page, { kind: 'over', shot: 'screenshot-yonige-share.png' });
  }
  if (shot === 'screenshot-mobile.png') {
    await checkShare(page, { kind: 'result', shot: 'screenshot-share-mobile.png' });
    await page.evaluate(() => { __game.S.fund = -1234567; __game.S.phase = 'over'; __game.render(); });
    await page.waitForTimeout(400);
    await checkShare(page, { kind: 'over', shot: 'screenshot-yonige-share-mobile.png' });
  }
  return res;
}


async function checkShare(page, { kind, shot }) {
  await page.evaluate(() => {
    const b = document.querySelector('#shareBox');
    if (b) b.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(300);
  const info = await page.evaluate(async (kind) => {
    const vis = (sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; };
    const href = document.querySelector('#bShareX')?.getAttribute('href') || '';
    const text = __game.shareText(kind);
    const blob = await __game.shareCardBlob(kind);
    const buf = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
    const sig = [...buf.slice(0, 8)].join(',');
    const dv = blob ? new DataView(buf.buffer) : null;
    const dims = dv ? [dv.getUint32(16), dv.getUint32(20)] : null;
    const hOverflow = document.documentElement.scrollWidth > innerWidth + 1;
    const copied = await __game.copyShareText(kind);
    return {
      kind, phase: __game.S.phase, boxKind: document.querySelector('#shareBox')?.dataset.kind,
      box: vis('#shareBox'), x: vis('#bShareX'), save: vis('#bShareImg'), copy: vis('#bShareCopy'),
      native: vis('#bShareNative'), canNative: __game.canNativeShare(),
      xTarget: document.querySelector('#bShareX')?.getAttribute('target'),
      href, text, xlen: __game.xPostLen(text), pngType: blob?.type, pngSize: blob?.size, sig, dims, hOverflow,
      copied, toast: document.querySelector('#toast')?.innerText || '',
    };
  }, kind);
  console.log('share-' + kind, JSON.stringify({ ...info, text: undefined }));
  console.log('share-text-' + kind + ':\n' + info.text);
  const url = new URL(info.href);
  if (url.origin + url.pathname !== 'https://twitter.com/intent/tweet') throw new Error('bad intent url ' + info.href);
  if (url.searchParams.get('text') !== info.text) throw new Error('intent text mismatch');
  if (info.xTarget !== '_blank') throw new Error('X link not new tab');
  if (info.boxKind !== kind) throw new Error('share box kind ' + info.boxKind);
  if (!/#課金フェス運営シミュレーター/.test(info.text) || !info.text.includes('https://toyosato-jack.github.io/idol-fest-sim/')) throw new Error('tag/url missing');
  if (info.xlen > 280) throw new Error('too long ' + info.xlen);
  if (kind === 'over' && (!/第\d+回目で夜逃げ/.test(info.text) || /週目/.test(info.text))) throw new Error('over wording wrong: ' + info.text);
  if (!info.box || !info.x || !info.save || !info.copy) throw new Error('share buttons not visible ' + JSON.stringify(info));
  if (info.canNative && !info.native) throw new Error('native share supported but hidden');
  if (!info.canNative && info.native) throw new Error('native share unsupported but shown');
  if (info.sig !== '137,80,78,71,13,10,26,10' || info.pngSize < 5000) throw new Error('png not generated ' + info.sig);
  if (info.hOverflow) throw new Error('horizontal overflow');
  if (!info.copied || !/コピー/.test(info.toast)) throw new Error('copy failed ' + info.toast);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#bShareImg')]);
  console.log('download-' + kind, dl.suggestedFilename());
  await page.evaluate(() => { const b = document.querySelector('#shareBox'); if (b) b.scrollIntoView({ block: 'start' }); const t=document.querySelector('#toast'); if(t) t.style.display='none'; });
  await page.waitForTimeout(200);
  if (shot) await page.screenshot({ path: shot });
  return info;
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});

const deskErrs = [];
const desk = await browser.newPage({ viewport: { width: 1440, height: 900 } });
errsOf(desk, deskErrs);
console.log('=== DESKTOP ===');
await playThrough(desk, { venue: 'hall', feeVal: '25', sec: '1', shot: 'screenshot.png', weekShot: 'screenshot-week.png' });
// second desktop: force akire events mid-day
console.log('=== AKIRE ===');
const akireErrs = [];
const akirePage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
errsOf(akirePage, akireErrs);
await playThrough(akirePage, { venue: 'hall', feeVal: '40', sec: '0', midAkire: true, shot: 'screenshot-akire.png' });

console.log('=== MOBILE ===');
const mobErrs = [];
const mobile = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
errsOf(mobile, mobErrs);
await playThrough(mobile, { venue: 'live', feeMode: 'yen', feeVal: '30000', sec: '2', shot: 'screenshot-mobile.png', mobile: true });

const all = [...deskErrs, ...akireErrs, ...mobErrs];
console.log('ERRORS:', all.length ? all.join('\n') : 'none');
if (all.length) process.exitCode = 1;
await browser.close();
