// Triage: a suggested next step on every row, section bulk actions, dismiss, Review still fed.
// usage: node harness_triage.js <demo.html> <outdir>
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const fake = require(require('path').resolve(__dirname, '../../scripts/demo/fake.js'));
const [, , SRC, OUT] = process.argv; fs.mkdirSync(OUT, { recursive: true });
const page = path.join(OUT, 'page.html');
fs.writeFileSync(page, '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>[hidden]{display:none!important}body{margin:0}</style></head><body>' + fs.readFileSync(SRC, 'utf8') + '</body></html>');
(async () => {
  const b = await chromium.launch(); const errs = []; const res = [];
  global.results_dump = () => res.join('\n'); const ok = (n, c, x) => res.push((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await pg.addInitScript(fake);
  const tap = () => { const u = window.claude.use; window.__prompts = []; window.claude.use = async (n) => { const x = await u(n); if (n !== 'sample' || !x) return x; const f = async (inp, o) => { window.__prompts.push(typeof inp === 'string' ? inp : JSON.stringify(inp)); return x(inp, o); }; Object.assign(f, x); return f; }; }; await pg.addInitScript(tap);
  await pg.goto('file://' + page); await pg.waitForTimeout(2200);
  const calls = () => pg.evaluate(() => window.__calls.filter((c) => c.server === 'Gmail').map((c) => ({ tool: c.tool, input: c.input })));
  const writes = async () => (await calls()).filter((c) => /label_thread|unlabel_thread|create|send|reply|forward|trash/.test(c.tool));
  const clear = () => pg.evaluate(() => { window.__calls = []; });
  const closeToast = () => pg.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  const chip = (id) => pg.evaluate((i) => { const e = document.querySelector('.thread[data-id="' + i + '"] .nxgo'); return e ? e.textContent.trim() : null; }, id);
  await closeToast(); await clear();

  await pg.click('#triageBtn'); await pg.waitForTimeout(1600);
  const pr = await pg.evaluate(() => window.__prompts.find((p) => p.includes('You triage their inbox')) || '');
  ok('prompt offers every step this copy can do', ['next.do', "'reply'", "'task'", "'route'", "'snooze'", "'unsub'", "'contact'", "'move'", "'archive'", 'handoff', 'Today is'].every((w) => pr.includes(w)), pr.slice(0, 200));
  ok('no mail changed by Triage', (await writes()).length === 0, JSON.stringify(await writes()));
  const want = { t1: 'Say yes', t2: 'Hand off to Sam in Slack', t3: 'Ask a question', t6: 'Add contact', t5: 'Unsubscribe…', t4: 'Move to Finance', t7: 'Move to Finance', t8: 'Archive' };
  const got = {}; for (const id of Object.keys(want)) got[id] = await chip(id);
  ok('each row shows its suggested next step', Object.keys(want).every((id) => got[id] === want[id]), JSON.stringify(got));
  ok('chip carries the reply hint as a tooltip', ((await pg.getAttribute('.thread[data-id="t1"] .nxgo', 'title')) || '').includes('Yes to gold by Friday'));
  ok('toast explains the next steps and Review', /next step/.test(await pg.textContent('.toast')) && /Review/.test(await pg.textContent('.toast')));
  ok('archive and move still wait in Review (3)', (await pg.textContent('#reviewCount')) === '3');
  const heads = await pg.$$eval('#list .lsec', (x) => x.map((e) => e.textContent.trim()));
  ok('Needs you offers Pre-draft, FYI offers Clear', heads.includes('Needs youPre-draft 33') && heads.includes('Worth readingMark 1 read1') && heads.includes('FYIClear 44'), heads.join(' | '));
  ok('section titles stay headings', (await pg.$$eval('#list .lsec [role="heading"]', (x) => x.map((e) => e.textContent))).join(',') === 'Needs you,Worth reading,FYI');
  await closeToast();

  // a reply step opens the thread and drafts with that intent and hint
  await clear(); await pg.click('.thread[data-id="t1"] .nxgo'); await pg.waitForTimeout(2600);
  const dp = await pg.evaluate(() => window.__prompts.filter((p) => p.includes('What the reply should do')).pop() || '');
  ok('Say yes opens the thread and drafts a yes', (await pg.textContent('#subject')) === 'Sponsorship for the spring summit' && dp.includes("Say yes to what they're asking") && dp.includes('Specifically: Yes to gold by Friday'), dp.slice(0, 160));
  ok('the reply box opens with the draft, nothing sent', !(await pg.evaluate(() => document.getElementById('compose').classList.contains('folded'))) && (await pg.inputValue('#body')).length > 10 && (await writes()).length === 0);
  ok('the reply chip stays until you send', (await chip('t1')) === 'Say yes');
  await closeToast();

  // archive from the chip
  await clear(); await pg.click('.thread[data-id="t8"] .nxgo'); await pg.waitForTimeout(900);
  let w = await writes();
  ok('Archive chip archives that thread only', w.length === 1 && w[0].tool === 'unlabel_thread' && w[0].input.threadId === 't8' && JSON.stringify(w[0].input.labelIds) === '["INBOX"]', JSON.stringify(w));
  ok('its row goes, its Review entry goes', !(await pg.$('.thread[data-id="t8"]')) && (await pg.textContent('#reviewCount')) === '2' && (await pg.textContent('.toast')).includes('Undo'));
  await closeToast();

  // move from the chip
  await clear(); await pg.click('.thread[data-id="t4"] .nxgo'); await pg.waitForTimeout(900);
  w = await writes();
  ok('Move chip files it in Finance and takes it out of the inbox', w.some((c) => c.tool === 'label_thread' && c.input.threadId === 't4' && c.input.labelIds.length === 1 && c.input.labelIds[0] !== 'INBOX') && w.some((c) => c.tool === 'unlabel_thread' && c.input.threadId === 't4' && c.input.labelIds[0] === 'INBOX') && w.length === 2, JSON.stringify(w));
  ok('Review now holds 1', (await pg.textContent('#reviewCount')) === '1');
  await closeToast();

  // dismiss
  await clear(); await pg.click('.thread[data-id="t6"] .nxx'); await pg.waitForTimeout(300);
  ok('× dismisses the step without touching mail', (await chip('t6')) === null && (await writes()).length === 0 && !!(await pg.$('.thread[data-id="t6"]')));
  ok('and records it for Learn now', await pg.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const v = localStorage.getItem(localStorage.key(i)) || ''; if (v.includes('"rejects"') && v.includes('"op":"contact"') && v.includes('Intro: Alex, meet Jordan')) return true; } return false; }));
  await closeToast();

  // route opens Route
  await pg.click('.thread[data-id="t2"] .nxgo'); await pg.waitForTimeout(2600);
  ok('Hand off chip opens that thread and Route', (await pg.textContent('#subject')) === 'Venue walkthrough' && (await pg.isVisible('#modalBack')));
  await pg.click('#modalClose'); await pg.waitForTimeout(200); await closeToast();

  // Clear FYI: confirm, then archive or file each
  // the demo's fake Gmail doesn't keep label changes, so a reload brings archived rows back; count what's there now
  const nf = await pg.evaluate(() => { const h = [...document.querySelectorAll('#list .lsec')].find((e) => e.textContent.startsWith('FYI')); let n = 0, e = h && h.nextElementSibling; while (e && e.classList.contains('thread')) { n++; e = e.nextElementSibling; } return n; });
  await clear(); const cb = '#list [data-bulk="clear"]';
  await pg.click(cb); await pg.waitForTimeout(200);
  ok('Clear asks once before it runs', (await pg.textContent(cb)).trim() === 'Yes, clear ' + nf && (await writes()).length === 0, await pg.textContent(cb));
  await pg.click(cb); await pg.waitForTimeout(1500);
  w = await writes();
  ok('Clear archives t5 and files t7 in Finance', w.some((c) => c.tool === 'unlabel_thread' && c.input.threadId === 't5') && w.some((c) => c.tool === 'label_thread' && c.input.threadId === 't7') && w.some((c) => c.tool === 'unlabel_thread' && c.input.threadId === 't7') && !w.some((c) => ['t1', 't2', 't3', 't6'].includes(c.input.threadId)), JSON.stringify(w));
  ok('cleared rows leave; toast counts them with one Undo', !(await pg.$('.thread[data-id="t5"]')) && !(await pg.$('.thread[data-id="t7"]')) && (await pg.textContent('.toast')).includes('Cleared ' + nf + ' (1 filed, ' + (nf - 1) + ' archived)') && (await pg.textContent('.toast')).includes('Undo'), await pg.textContent('.toast'));
  ok('Review is empty after', (await pg.isHidden('#reviewCount')));
  await clear(); await pg.click('.toast [data-undo]'); await pg.waitForTimeout(1200);
  w = await writes();
  ok('Undo puts both back in the inbox', ['t5', 't7'].every((id) => w.some((c) => c.tool === 'label_thread' && c.input.threadId === id && c.input.labelIds.includes('INBOX'))), JSON.stringify(w));
  // Pre-draft writes each thread's options from that thread's own context. Dana's thread is open with a brief and web
  // context; Priya's has neither, and her options must not be written from Dana's.
  const c2 = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p2 = await c2.newPage(); p2.on('pageerror', (e) => errs.push(e.message));
  await p2.addInitScript(fake); await p2.addInitScript(tap); await p2.goto('file://' + page); await p2.waitForTimeout(2200);
  await p2.click('.thread[data-id="t1"]'); await p2.waitForTimeout(2600);
  await p2.click('[data-ctx="more"]'); await p2.waitForTimeout(2600);
  await p2.evaluate(() => { const c = document.getElementById('compose'); if (c.classList.contains('folded')) document.getElementById('composeTog').click(); }); await p2.click('label:has(#webChk)');
  await p2.click('#triageBtn'); await p2.waitForTimeout(1600); await p2.click('#list [data-bulk="predraft"]');
  await p2.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /^Pre-drafted \d/.test(t.textContent)), null, { timeout: 30000 }).catch(() => {});
  const pd = (await p2.evaluate(() => window.__prompts)).filter((p) => p.includes('put the replies inside the JSON'));
  const forDana = pd.find((p) => p.includes('From: Dana Ruiz')) || '', forPriya = pd.find((p) => p.includes('From: Priya Shah')) || '';
  ok('Pre-draft uses the open thread\'s brief and web context for that thread', forDana.includes('other systems say') && forDana.includes('sponsor deck') && forDana.includes('Public web information'), forDana.slice(0, 120));
  ok('a thread with no brief isn\'t drafted from the open thread\'s', !!forPriya && !forPriya.includes('other systems say') && !forPriya.includes('sponsor deck'), (/other systems say[^\n]*\n[^\n]*/.exec(forPriya) || [''])[0].slice(-120));
  ok('or from the open thread\'s web context', !!forPriya && !forPriya.includes('Public web information'), (/Public web information[^\n]*\n[^\n]*/.exec(forPriya) || [''])[0].slice(-120));
  await c2.close();
  // A verdict is for the thread as Triage read it. A newer message on a skip or read thread takes it out of its group,
  // so Clear and Mark read can't act on mail Triage never saw, and its tidy-up leaves Review.
  const c3 = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p3 = await c3.newPage(); p3.on('pageerror', (e) => errs.push(e.message));
  await p3.addInitScript(fake); await p3.addInitScript(tap); await p3.goto('file://' + page); await p3.waitForTimeout(2200);
  await p3.click('#triageBtn'); await p3.waitForTimeout(1600);
  const heads3 = () => p3.$$eval('#list .lsec', (x) => x.map((e) => e.textContent.trim()));
  const under = (h) => p3.evaluate((h) => { const s = [...document.querySelectorAll('#list .lsec')].find((e) => e.textContent.startsWith(h)); const ids = []; let e = s && s.nextElementSibling; while (e && e.classList.contains('thread')) { ids.push(e.dataset.id); e = e.nextElementSibling; } return ids.sort().join(','); }, h);
  ok('triaged: t8 is FYI, t6 is Worth reading, 3 tidy-ups in Review', (await under('FYI')) === 't4,t5,t7,t8' && (await under('Worth reading')) === 't6' && (await p3.textContent('#reviewCount')) === '3', (await heads3()).join(' | '));
  await p3.evaluate(() => { window.__newer = { t8: 'mt8b', t6: 'mt6b' }; document.querySelectorAll('.toast').forEach((t) => t.remove()); });
  await p3.click('#refreshBtn'); await p3.waitForTimeout(1500);
  ok('new mail on a skip thread takes it out of FYI', (await under('FYI')) === 't4,t5,t7', (await heads3()).join(' | '));
  ok('new mail on a read thread takes it out of Worth reading', (await under('Worth reading')) === '', await under('Worth reading'));
  ok('both go back to Not sorted yet, with no next step', (await under('Not sorted yet')) === 't6,t8' && !(await p3.$('.thread[data-id="t8"] .nxgo')) && !(await p3.$('.thread[data-id="t6"] .nxgo')), await under('Not sorted yet'));
  ok('the stale tidy-up leaves Review', (await p3.textContent('#reviewCount')) === '2', await p3.textContent('#reviewCount'));
  ok('the row shows the new message, not the one before it', (await p3.textContent('[data-prev="t8"]')).includes('A newer message'), await p3.textContent('[data-prev="t8"]'));
  await p3.evaluate(() => { window.__calls = []; }); await p3.click('#list [data-bulk="clear"]'); await p3.waitForTimeout(200); await p3.click('#list [data-bulk="clear"]'); await p3.waitForTimeout(1500);
  const w3 = (await p3.evaluate(() => window.__calls.filter((c) => c.server === 'Gmail' && /label_thread/.test(c.tool)).map((c) => c.tool + ' ' + c.input.threadId)));
  ok('Clear leaves the thread with new mail in the inbox', w3.some((x) => x === 'unlabel_thread t5') && !w3.some((x) => / t8$| t6$/.test(x)), w3.join(', '));
  await p3.evaluate(() => { window.__prompts = []; }); await p3.click('#triageBtn'); await p3.waitForTimeout(1600);
  const row8 = (/\{"id":"t8"[^}]*\}/.exec(await p3.evaluate(() => window.__prompts.find((p) => p.includes('You triage their inbox')) || '')) || [''])[0];
  ok('Triage again is given the new message to read', row8.includes('A newer message'), row8.slice(0, 220));
  await c3.close();
  // A rule's suggestion is for the thread as the rule read it, whether or not Triage ever ran. Both Stripe receipts match
  // a rule when the list loads; a newer message on one of them takes its suggestion out of Review.
  const c4 = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p4 = await c4.newPage(); p4.on('pageerror', (e) => errs.push(e.message));
  const stripeRule = () => { try { localStorage.setItem('cm.rules', JSON.stringify([{ id: 'r1', text: 'Receipts from Stripe', from: 'receipts@stripe.example', op: 'archive' }])); } catch (e) {} };
  await p4.addInitScript(fake); await p4.addInitScript(stripeRule);
  await p4.goto('file://' + page); await p4.waitForTimeout(2600);
  ok('rules queue both receipts in Review, with no Triage run', (await p4.textContent('#reviewCount')) === '2' && !(await p4.$('#list .lsec')), await p4.textContent('#reviewCount'));
  await p4.evaluate(() => { window.__newer = { t4: 'mt4b' }; document.querySelectorAll('.toast').forEach((t) => t.remove()); });
  await p4.click('#refreshBtn'); await p4.waitForTimeout(1500);
  ok('new mail on a thread takes its rule suggestion out of Review', (await p4.textContent('#reviewCount')) === '1', await p4.textContent('#reviewCount'));
  await p4.click('#toolsBtn'); await p4.click('#reviewBtn'); await p4.waitForTimeout(200);
  await p4.evaluate(() => { window.__calls = []; }); await p4.click('#rvApply'); await p4.waitForTimeout(900);
  const w4 = await p4.evaluate(() => window.__calls.filter((c) => c.server === 'Gmail' && /label_thread/.test(c.tool)).map((c) => c.tool + ' ' + c.input.threadId));
  ok('Apply archives the receipt the rule read, not the thread with new mail', w4.join(', ') === 'unlabel_thread t7', w4.join(', '));
  await c4.close();
  // And when new mail lands while a plain-words rule is still with the model: its answer is about the older thread, so
  // it never reaches Review. (The model's reply is held here until the list has refreshed.)
  const c5 = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p5 = await c5.newPage(); p5.on('pageerror', (e) => errs.push(e.message));
  await p5.addInitScript(fake); await p5.addInitScript(() => {
    try { localStorage.setItem('cm.rules', JSON.stringify([{ id: 'r2', text: 'Newsletters', op: 'archive' }])); } catch (e) {}
    const u = window.claude.use; window.claude.use = async (n) => { const x = await u(n); if (n !== 'sample' || !x) return x; const f = async (inp, o) => { if (!String(inp).includes('email rules. Reply with JSON')) return x(inp, o); await new Promise((r) => { window.__rulesGo = r; }); return { text: JSON.stringify([{ id: 't5', rule: 'r2', why: 'newsletter' }]) }; }; Object.assign(f, x); return f; };
  });
  await p5.goto('file://' + page); await p5.waitForTimeout(2600);
  const held = await p5.evaluate(() => typeof window.__rulesGo === 'function');
  await p5.evaluate(() => { window.__newer = { t5: 'mt5b' }; }); await p5.click('#refreshBtn'); await p5.waitForTimeout(1500);
  await p5.evaluate(() => window.__rulesGo && window.__rulesGo()); await p5.waitForTimeout(600);
  ok('a rule answer that arrives after new mail on its thread is not queued', held && (await p5.textContent('#reviewCount')) === '0', 'rule check held: ' + held + ', Review: ' + (await p5.textContent('#reviewCount')));
  await c5.close();
  // Review open while the list updates. The suggestion for t4 is ticked, t7's is unticked, then t4 gets new mail and
  // its suggestion is dropped: its row leaves the open list, and Apply goes by thread, not by place in the queue.
  // (Refresh is pressed from script because the modal covers it. A reply that finishes sending updates the list too.)
  const c6 = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p6 = await c6.newPage(); p6.on('pageerror', (e) => errs.push(e.message));
  await p6.addInitScript(fake); await p6.addInitScript(stripeRule); await p6.goto('file://' + page); await p6.waitForTimeout(2600);
  await p6.click('#toolsBtn'); await p6.click('#reviewBtn'); await p6.waitForTimeout(200);
  await (await p6.$$('[data-rv]'))[1].uncheck();
  await p6.evaluate(() => { window.__newer = { t4: 'mt4b' }; window.__calls = []; document.getElementById('refreshBtn').click(); }); await p6.waitForTimeout(1500);
  const rv6 = await p6.$$eval('[data-rv]', (x) => x.map((c) => c.checked));
  ok('a suggestion dropped while Review is open leaves the open list', rv6.length === 1 && rv6[0] === false && (await p6.textContent('#modalTitle')) === 'Review (1)', JSON.stringify(rv6) + ' ' + (await p6.textContent('#modalTitle')));
  await p6.click('#rvApply'); await p6.waitForTimeout(900);
  const w6 = await p6.evaluate(() => window.__calls.filter((c) => c.server === 'Gmail' && /label_thread/.test(c.tool)).map((c) => c.tool + ' ' + c.input.threadId));
  ok('Apply leaves the suggestion that was unticked alone', w6.length === 0 && (await p6.textContent('#reviewCount')) === '1', w6.join(', ') + ' | Review: ' + (await p6.textContent('#reviewCount')));
  await c6.close();
  // A preview that was being fetched when new mail arrived answers late, with the older message: it must not replace
  // the newer preview. (The first read of t5 is held here until the list has refreshed.)
  const c7 = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p7 = await c7.newPage(); p7.on('pageerror', (e) => errs.push(e.message));
  await p7.addInitScript(fake); await p7.addInitScript(() => {
    const u = window.claude.use; let held = false;
    window.claude.use = async (n) => { const x = await u(n); if (n !== 'mcp') return x; return Object.assign({}, x, { async callTool(s, t, i, o) { const r = await x.callTool(s, t, i, o); if (t === 'get_thread' && i.threadId === 't5' && !held) { held = true; await new Promise((go) => { window.__prevGo = go; }); } return r; } }); };
  });
  await p7.goto('file://' + page); await p7.waitForTimeout(2600);
  const held7 = await p7.evaluate(() => typeof window.__prevGo === 'function');
  await p7.evaluate(() => { window.__newer = { t5: 'mt5b' }; }); await p7.click('#refreshBtn'); await p7.waitForTimeout(1500);
  const fresh7 = await p7.textContent('[data-prev="t5"]');
  await p7.evaluate(() => window.__prevGo && window.__prevGo()); await p7.waitForTimeout(500);
  ok('a late answer for the older message does not replace the newer preview', held7 && fresh7.includes('A newer message') && (await p7.textContent('[data-prev="t5"]')).includes('A newer message'), 'held: ' + held7 + ' | after refresh: ' + fresh7.slice(0, 40) + ' | after the late answer: ' + (await p7.textContent('[data-prev="t5"]')).slice(0, 40));
  await c7.close();
  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(res.join('\n')); console.log('PASSED ' + res.filter((x) => x.startsWith('PASS')).length + ' of ' + res.length);
  if (res.some((r) => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch((e) => { console.log(results_dump()); console.log('CRASH', e.message.slice(0, 600)); process.exit(1); });
