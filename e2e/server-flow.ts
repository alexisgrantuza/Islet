import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createService } from '../packages/server/src/index';
import { launch } from './lib.mjs';

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const now = Date.now();
const minutesAgo = (m: number) => new Date(now - m * 60_000);

const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//e2e//EN\r\nBEGIN:VEVENT\r\nUID:sync@e2e\r\nDTSTAMP:${stamp(new Date())}\r\nDTSTART:${stamp(minutesAgo(63))}\r\nDTEND:${stamp(minutesAgo(3))}\r\nSUMMARY:Proposal sync with Dana\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

const fakeFetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.host === 'api.github.com' && url.pathname === '/user') return Response.json({ login: 'octocat' });
  if (url.host === 'api.github.com' && url.pathname === '/search/issues') {
    const merged = {
      number: 42,
      title: 'Fix login redirect loop on Safari',
      html_url: 'https://github.com/acme/web/pull/42',
      closed_at: minutesAgo(2).toISOString(),
      repository_url: 'https://api.github.com/repos/acme/web',
      pull_request: { merged_at: minutesAgo(2).toISOString() },
    };
    return Response.json({ items: (url.searchParams.get('q') ?? '').includes('is:pr') ? [merged] : [] });
  }
  if (url.host === 'calendar.test') return new Response(ics, { headers: { 'content-type': 'text/calendar' } });
  return new Response('not found', { status: 404 });
}) as typeof fetch;

const dataDir = await mkdtemp(join(tmpdir(), 'islet-e2e-'));
const service = await createService({ dataDir, port: 0, autoPoll: false, env: {}, fetch: fakeFetch, uiDir: resolve('packages/ui/dist') });
const browser = await launch();
const problems: string[] = [];

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`));
  const shot = (name: string, clip = { x: 300, y: 0, width: 680, height: 700 }) => page.screenshot({ path: `e2e/out/${name}.png`, clip });
  const mode = () => page.locator('.cluster').getAttribute('data-mode');
  const quiet = async () => {
    await page.mouse.move(10, 700);
    for (let i = 0; i < 40; i++) {
      await page.waitForSelector('.cluster[data-mode="collapsed"]', { timeout: 30_000 });
      await page.waitForTimeout(700);
      if ((await mode()) === 'collapsed') return;
    }
  };

  await page.goto(service.url);
  await page.waitForSelector('.island');
  assert.equal(await page.locator('.demo').count(), 0, 'real mode must not show demo controls');
  assert.match((await page.locator('.pill-level').textContent()) ?? '', /Lv 1/);
  console.log('ok  connected to the local service, no demo controls');

  // hand the agent some notes
  await page.locator('.pill').click();
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await page.getByRole('tab', { name: /Notes/ }).click();
  await page.locator('textarea[aria-label="Note text"]').fill(
    ['# Kickoff follow-ups', '- [ ] Ship the login fix https://github.com/acme/web/pull/42', '- [ ] Call with Dana about the proposal', "- [ ] Reply to Sam's email"].join('\n'),
  );
  await page.getByRole('button', { name: 'Extract tasks' }).click();
  await page.getByRole('button', { name: 'Add 3 tasks' }).click();
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await page.waitForSelector('.task:has-text("Call with Dana")', { timeout: 10_000 });
  assert.equal(await page.locator('.task').count(), 3);
  await shot('s1-tasks-extracted');
  console.log('ok  note turned into 3 tasks');

  // connect the integrations from the settings screen, like a user would; each save polls straight away
  await page.getByRole('tab', { name: /Settings/ }).click();
  await page.getByLabel('Personal access token').fill('ghp_e2e_token_123456');
  await page.getByRole('button', { name: 'Save' }).nth(1).click();
  await page.getByLabel('Secret address in iCal format').fill('https://calendar.test/secret.ics');
  await page.getByRole('button', { name: 'Save' }).nth(2).click();
  await page.waitForFunction(() => document.body.innerText.includes('Connected'), undefined, { timeout: 5000 });
  assert.ok(!(await page.content()).includes('ghp_e2e_token_123456'), 'the token must not be echoed back into the page');
  console.log('ok  saved GitHub token and calendar address; secrets are not echoed');

  // Only the linked PR completes automatically. The calendar item must wait for a decision.
  await page.waitForFunction(
    async (url: string) => {
      const s = await (await fetch(url + '/api/state', { headers: { 'x-islet-token': (document.querySelector('meta[name="islet-token"]') as HTMLMetaElement).content } })).json();
      return s.snapshot.state.tasks.filter((t: any) => t.status === 'done').length === 1 &&
        s.snapshot.state.proposals.some((p: any) => p.status === 'pending' && p.event.kind === 'meeting_ended');
    },
    service.url,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(1500);
  await shot('s2-after-poll');
  const before = service.engine.snapshot().state.activity.length;
  await page.getByRole('button', { name: /Check connections now/ }).click();
  await page.waitForTimeout(1500);
  assert.equal(service.engine.snapshot().state.activity.length, before, 'polling again must not repeat what was already handled');
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await page.locator('#panel-tasks').getByRole('button', { name: 'Yes, done' }).click();
  await page.locator('#panel-tasks').getByRole('button', { name: 'Yes, done' }).waitFor({ state: 'hidden' });
  await page.mouse.click(40, 700); // click away: the panel closes
  await quiet();

  const state = (await (await fetch(`${service.url}/api/state`, { headers: { 'x-islet-token': service.token } })).json()) as any;
  const byTitle = Object.fromEntries(state.snapshot.state.tasks.map((t: any) => [t.title, t]));
  assert.equal(byTitle['Ship the login fix acme/web#42'].status, 'done');
  assert.equal(byTitle['Ship the login fix acme/web#42'].completion.by, 'integration');
  assert.equal(byTitle['Call with Dana about the proposal'].status, 'done');
  assert.equal(byTitle["Reply to Sam's email"].status, 'open');
  assert.ok(state.snapshot.state.progress.xp > 0);
  assert.equal(state.snapshot.state.integrations.github.lastError, undefined);
  console.log(`ok  PR merge and meeting end completed their tasks (xp ${state.snapshot.state.progress.xp})`);

  // the activity log explains why
  await page.locator('.pill').click();
  await page.getByRole('tab', { name: /Activity/ }).click();
  const text = await page.locator('#panel-activity').innerText();
  assert.match(text, /PR #42 merged/);
  assert.match(text, /Proposal sync with Dana/);
  await shot('s3-activity');
  console.log('ok  activity log shows the reasons');

  // everything survives a reload
  await page.reload();
  await page.waitForSelector('.island');
  await page.waitForFunction(() => /Lv \d/.test(document.querySelector('.pill-level')?.textContent ?? ''));
  const xpAfterReload = await page.locator('.pill-bar i').getAttribute('style');
  assert.ok(xpAfterReload && !xpAfterReload.includes('width: 0%'), 'progress persists across reload');
  console.log('ok  state restored after reload');

  assert.deepEqual(problems, [], `browser problems:\n${problems.join('\n')}`);
  console.log('server-mode end-to-end flow passed');
} finally {
  await browser.close();
  await service.stop();
  await rm(dataDir, { recursive: true, force: true });
}
