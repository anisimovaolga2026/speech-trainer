// End-to-end checks in a real browser, in local mode (no cloud).
// Run: npm run test:e2e   (needs `npm install` and `npx playwright install chromium` once)
// Set CHROME_PATH to use an already installed Chrome instead of Playwright's own build.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import playwright from 'playwright';

const root = fileURLToPath(new URL('../../', import.meta.url));
const types = {'.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.pdf': 'application/pdf'};
let server, base, browser;

test.before(async () => {
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // Local mode: an empty cloud configuration keeps the tests offline and away from real accounts.
    if (path === '/config.mjs') {res.writeHead(200, {'content-type': types['.mjs']}); return res.end('export const SUPABASE_URL="";export const SUPABASE_PUBLISHABLE_KEY="";');}
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root)) {res.writeHead(403); return res.end();}
    try {const body = await readFile(file); res.writeHead(200, {'content-type': types[extname(file)] || 'application/octet-stream'}); res.end(body);}
    catch {res.writeHead(404); res.end();}
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await playwright.chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
});
test.after(async () => {await browser?.close(); server?.close();});

const speech = `Слайд 1. Вступ · 30 с
Доброго дня, шановна комісія. Сьогодні я представлю свою роботу.

Слайд 2. Методи · 1 хв
Ми використали три методи оцінювання якості тестових артефактів.

Слайд 3. Висновки · 30 с
Дякую за увагу. Готова відповісти на запитання.`;

// Fresh browser profile per test; collects page errors and fails the test if any appear.
async function open(t, {width = 1280, height = 900, clock = true} = {}) {
  const ctx = await browser.newContext({viewport: {width, height}, locale: 'uk-UA', acceptDownloads: true, permissions: ['microphone']});
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  if (clock) await page.clock.install();
  t.after(async () => {await ctx.close(); assert.deepEqual(errors, [], 'page errors');});
  return page;
}
async function createProject(page, name = 'Захист') {
  await page.goto(base + '#projects');
  await page.fill('#name', name);
  await page.fill('#speech', speech);
  await page.click('#create');
  await page.waitForSelector('#workspace:not([hidden])');
}
const rehearseTab = page => page.click('#tabRehearse');
const notice = page => page.locator('#notice .notice-text').textContent();
const stat = (page, n) => page.locator('#stats .stat').nth(n).locator('strong').textContent();

test('creating a project splits slides and derives the time limit from titles', async t => {
  const page = await open(t);
  await page.goto(base + '#projects');
  assert.equal(await page.isDisabled('#create'), true, 'empty project cannot be created');
  await createProject(page);
  assert.equal(await page.locator('#nav button').count(), 3);
  assert.equal(await page.textContent('#targetInfo'), 'Регламент: 02:00');
  await page.click('#nav button >> nth=1');
  assert.match(await page.textContent('#blockTitle'), /Методи/);
});

test('learning progress survives a reload', async t => {
  const page = await open(t, {clock: false});
  await createProject(page);
  await page.click('#levels button >> text=50%');
  assert.ok(await page.locator('#practice .blank').count() > 0, 'words are hidden');
  await page.locator('#practice .blank').first().click();
  await page.click('#markKnown');
  assert.match(await notice(page), /Вступ/);
  await page.click('#checkSummary');
  await page.fill('#answer', 'Доброго дня, шановна комісія. Сьогодні я представлю свою роботу.');
  await page.click('#check');
  assert.match(await page.textContent('#result'), /100%/);
  await page.reload();
  await page.waitForSelector('#workspace:not([hidden])');
  assert.equal(await stat(page, 0), '33%');
  assert.equal(await stat(page, 2), '100%');
  assert.match(await page.textContent('#nav button >> nth=0'), /✓/);
});

test('full rehearsal: too short is rejected, a real run is counted and can be undone', async t => {
  const page = await open(t);
  await createProject(page);
  await rehearseTab(page);
  await page.click('#timer');
  await page.clock.runFor(10_000);
  await page.click('#rehearsal');
  assert.match(await notice(page), /Ще не зараховано: 00:10/);
  assert.equal(await stat(page, 3), '0');

  await page.clock.runFor(140_000);
  assert.equal(await page.getAttribute('#clock', 'class'), 'over', 'clock turns red past the limit');
  await page.click('#rehearsal');
  assert.match(await notice(page), /зараховано: 02:30 — довше на 00:30/);
  assert.equal(await stat(page, 3), '1');
  assert.equal(await page.textContent('#clock'), '00:00');

  await page.click('#notice .notice-action');
  assert.equal(await stat(page, 3), '0');
  assert.equal(await page.textContent('#clock'), '02:30', 'undo returns the time to the timer');
});

test('manual time limit, history and deleting a run', async t => {
  const page = await open(t);
  await createProject(page);
  await rehearseTab(page);
  await page.click('#rehearsalSummary');
  await page.fill('#targetMinutes', '3');
  await page.press('#targetMinutes', 'Tab');
  assert.equal(await page.textContent('#targetInfo'), 'Регламент: 03:00');
  await page.click('#timer');
  await page.clock.runFor(150_000);
  await page.click('#rehearsal');
  assert.match(await page.textContent('#rehearsalList'), /02:30.*запас 00:30.*таймер/s);
  assert.equal(await page.locator('#rehearsalChart .bar.ok').count(), 1);
  await page.click('#rehearsalList button');
  assert.equal(await stat(page, 3), '0');
  await page.fill('#targetMinutes', '');
  await page.press('#targetMinutes', 'Tab');
  assert.equal(await page.textContent('#targetInfo'), 'Регламент: 02:00', 'empty field returns to the sum of slides');
});

test('leaving a project pauses the run instead of losing it', async t => {
  const page = await open(t);
  await createProject(page);
  await rehearseTab(page);
  await page.click('#timer');
  await page.clock.runFor(45_000);
  await page.click('#home');
  await page.waitForSelector('#library:not([hidden])');
  assert.match(await notice(page), /на паузу \(00:45\)/);
  await page.clock.runFor(60_000);
  await page.click('#projects button');
  await page.waitForSelector('#workspace:not([hidden])');
  assert.equal(await page.textContent('#clock'), '00:45');
  assert.match(await page.textContent('#tabTimer'), /00:45/, 'the tab shows the paused run');
  assert.match(await page.textContent('#timer'), /Продовжити/);
});

test('voice recording runs together with the timer and is counted once', async t => {
  const page = await open(t);
  await createProject(page);
  await rehearseTab(page);
  await page.check('#rehearsalRecord');
  await page.click('#timer');
  await page.waitForFunction(() => document.querySelector('#audioState').textContent.includes('Йде запис'));
  assert.equal(await page.isDisabled('#rehearsalRecord'), true, 'the switch is locked during a run');
  await page.waitForTimeout(1500); // real time, so the recorder produces audio data
  await page.clock.runFor(40_000);
  await page.click('#timer'); // pause pauses the recording too
  assert.match(await page.textContent('#audioState'), /на паузі/);
  await page.click('#timer');
  await page.click('#rehearsal');
  assert.match(await notice(page), /зараховано: 00:4\d/);
  await page.waitForSelector('#audioHistory .audio-row');
  assert.equal(await stat(page, 3), '1', 'counted once, not twice');
  assert.match(await page.textContent('#rehearsalList'), /запис голосу/);
  assert.match(await page.textContent('#audioHistory'), /Повна репетиція/);
});

test('resetting a recorded run discards its recording', async t => {
  const page = await open(t);
  await createProject(page);
  await rehearseTab(page);
  await page.check('#rehearsalRecord');
  await page.click('#timer');
  await page.waitForFunction(() => document.querySelector('#audioState').textContent.includes('Йде запис'));
  await page.waitForTimeout(1200);
  await page.clock.runFor(20_000);
  await page.click('#timerReset');
  await page.waitForFunction(() => !document.querySelector('#audioState').textContent);
  await page.waitForTimeout(300);
  assert.match(await page.textContent('#audioHistory'), /Записів поки немає/);
  assert.equal(await stat(page, 3), '0');
});

test('a single slide can be recorded from the slide card', async t => {
  const page = await open(t, {clock: false});
  await createProject(page);
  await page.click('#slideRecord');
  await page.waitForFunction(() => document.querySelector('#slideRecord').textContent.includes('Зупинити'));
  await page.waitForTimeout(1500);
  await page.click('#slideRecord');
  await page.waitForFunction(() => document.querySelector('#notice .notice-text')?.textContent.includes('Запис слайда збережено'));
  assert.equal(await stat(page, 3), '0', 'a slide recording is not a rehearsal');
  await rehearseTab(page);
  assert.match(await page.textContent('#audioHistory'), /Вступ/);
});

test('project settings: rename, materials, danger zone and the empty-speech state', async t => {
  const page = await open(t, {clock: false});
  await createProject(page, 'Старa назва');
  assert.equal(await page.getAttribute('#projectSettings', 'open'), null, 'settings start collapsed');
  assert.match(await page.textContent('#projectSummary'), /3 слайдів · без презентації · регламент 02:00/);
  await page.click('#projectSettingsSummary');
  await page.fill('#renameProject', 'Захист магістерської');
  await page.click('#saveName');
  assert.equal(await page.textContent('#projectName'), 'Захист магістерської');
  await page.click('#removeSpeech');
  assert.equal(await page.isVisible('#noSpeech'), true);
  assert.equal(await page.isVisible('#trainingArea'), false);
  assert.match(await page.textContent('#noSpeech'), /«⚙ Налаштування проєкту»/);
  await page.click('#editSpeechAll');
  await page.fill('#allSpeech', speech);
  await page.click('#saveSpeechAll');
  assert.equal(await page.isVisible('#trainingArea'), true);
});

test('tabs switch modes with mouse and keyboard', async t => {
  const page = await open(t, {clock: false});
  await createProject(page);
  assert.equal(await page.isVisible('#learnPanel'), true);
  assert.equal(await page.isVisible('#rehearsePanel'), false);
  await page.focus('#tabLearn');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.isVisible('#rehearsePanel'), true);
  assert.equal(await page.getAttribute('#tabRehearse', 'aria-selected'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tabRehearse');
  await page.click('#tabLearn');
  assert.equal(await page.isVisible('#learnPanel'), true);
});

test('project list, new-project form and continue card on the home page', async t => {
  const page = await open(t, {clock: false});
  await page.goto(base + '#projects');
  assert.equal(await page.getAttribute('#newProjectCard', 'open'), '', 'form is open while there are no projects');
  await createProject(page, 'Перший');
  await page.goto(base + '#projects');
  await page.waitForSelector('#library:not([hidden])');
  assert.equal(await page.getAttribute('#newProjectCard', 'open'), null, 'form is collapsed once projects exist');
  assert.match(await page.textContent('#projects'), /Вивчено 0 з 3 слайдів · репетицій: 0 · відкрито/);
  await page.click('#newProjectToggle');
  assert.equal(await page.isVisible('#name'), true);
  assert.equal(await page.textContent('#syncBadge'), 'Локально');
  await page.goto(base + '#home');
  await page.waitForSelector('#continueCard:not([hidden])');
  assert.equal(await page.textContent('#continueName'), 'Перший');
  await page.click('#continueLink');
  await page.waitForSelector('#workspace:not([hidden])');
  assert.equal(await page.textContent('#projectName'), 'Перший');
});

test('the new-project form collapses after the first project, however it was created', async t => {
  const page = await open(t, {clock: false});
  await page.goto(base + '#projects');
  await page.click('#demo');
  await page.waitForSelector('#workspace:not([hidden])');
  await page.click('#home');
  await page.waitForSelector('#library:not([hidden])');
  assert.equal(await page.getAttribute('#newProjectCard', 'open'), null);
});

test('backup JSON keeps rehearsals and the time limit', async t => {
  const page = await open(t);
  await createProject(page);
  await rehearseTab(page);
  await page.click('#rehearsalSummary');
  await page.fill('#targetMinutes', '4');
  await page.press('#targetMinutes', 'Tab');
  await page.click('#timer');
  await page.clock.runFor(70_000);
  await page.click('#rehearsal');
  await page.click('#projectSettingsSummary');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const file = await download.path();
  const data = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(data.project.targetSeconds, 240);
  assert.equal(data.project.rehearsalHistory[0].seconds, 70);
  await page.goto(base + '#projects');
  await page.click('#newProjectToggle');
  await page.setInputFiles('#import', file);
  await page.waitForSelector('#workspace:not([hidden])');
  assert.equal(await stat(page, 3), '1');
  await rehearseTab(page);
  assert.equal(await page.textContent('#targetInfo'), 'Регламент: 04:00');
});

for (const width of [360, 390, 1280]) {
  test(`layout at ${width}px: nothing overflows and no button text is clipped`, async t => {
    const page = await open(t, {width, height: 800});
    await createProject(page);
    await page.click('#projectSettingsSummary');
    await rehearseTab(page);
    await page.click('#rehearsalSummary');
    await page.check('#rehearsalRecord');
    await page.click('#timer');
    await page.waitForFunction(() => document.querySelector('#audioState').textContent.includes('Йде запис'));
    await page.waitForTimeout(1200);
    await page.clock.runFor(60_000);
    await page.click('#rehearsal');
    await page.waitForSelector('#audioHistory .audio-row');
    for (const route of ['#rehearse', '#learn', '#home', '#projects', '#account']) {
      if (route === '#learn') await page.click('#tabLearn');
      else if (route !== '#rehearse') {await page.goto(base + route); await page.waitForTimeout(100);}
      if (route === '#projects') await page.click('#newProjectToggle');
      const problems = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth, bad = [];
        if (document.documentElement.scrollWidth > vw) bad.push('page scrolls sideways');
        for (const el of document.querySelectorAll('button, .filebtn, select, header nav a')) {
          if (!el.offsetParent) continue;
          const r = el.getBoundingClientRect();
          if (r.right > vw + 1 || r.left < -1) bad.push(`outside screen: ${el.id || el.textContent.trim()}`);
          if (el.scrollWidth > el.clientWidth + 1) bad.push(`clipped: ${el.id || el.textContent.trim()}`);
        }
        return bad;
      });
      assert.deepEqual(problems, [], `${route} at ${width}px`);
    }
  });
}
