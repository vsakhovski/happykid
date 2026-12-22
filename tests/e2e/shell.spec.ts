import { expect, test } from '@playwright/test';

let unexpected: string[];
test('explains capacity without suggesting a different guest list', async ({
  page,
}): Promise<void> => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('main')).toContainText('counted 6');
  const input = page.getByLabel('Your message');
  await input.fill('Bonn, 18 April 2027');
  await input.press('Enter');
  const current = page.locator('#current');
  await expect(current).toContainText('17 venues');
  await input.fill('99 children');
  await input.press('Enter');
  await expect(current).toContainText('No matching activities');
  await expect(current).toContainText('99 children');
  await expect(current).toContainText('maximum of');
  await expect(current).not.toContainText('Check group size');
});
test.beforeEach(async ({ page, baseURL }): Promise<void> => {
  unexpected = [];
  await page.route('**/*', (route): Promise<void> => {
    if (new URL(route.request().url()).origin === baseURL) return route.continue();
    unexpected.push(route.request().resourceType());
    return route.abort();
  });
});
test.afterEach((): void => {
  expect(unexpected).toEqual([]);
});

test('shell reaches real test database through proxy', async ({ page }): Promise<void> => {
  const calls: string[] = [];
  page.on('request', (r): void => {
    if (r.url().endsWith('/health/ready')) calls.push(r.method());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'HappyKid' })).toBeVisible();
  await expect(page.getByText('Recorded chat · Demo')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('System ready');
  expect(calls).toEqual(['GET']);
  expect(
    await page.evaluate((): boolean => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});

test('loading, failed responses and explicit retry', async ({ page }): Promise<void> => {
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve): void => {
    release = resolve;
  });
  await page.route('**/health/ready', async (route): Promise<void> => {
    count++;
    if (count === 1) {
      await gate;
      return route.fulfill({
        status: 503,
        json: { status: 'unavailable', providerMode: 'fixture' },
      });
    }
    if (count === 2) return route.fulfill({ json: { status: 'bad' } });
    if (count === 3) return route.abort();
    return route.continue();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('status')).toContainText('Checking connection');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeDisabled();
  release();
  for (let i = 1; i <= 3; i++) {
    await expect(page.getByRole('status')).toContainText('Connection unavailable');
    expect(count).toBe(i);
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect.poll((): number => count).toBe(i + 1);
  }
  await expect(page.getByRole('status')).toContainText('System ready');
});

test('family chat, details, refinement and budget', async ({ page }): Promise<void> => {
  const errors: string[] = [];
  page.on('pageerror', (e): number => errors.push(e.message));
  let searches = 0;
  page.on('request', (r): void => {
    if (r.url().endsWith('/api/search')) searches++;
  });
  await page.goto('/');
  const click = (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  const input = page.getByLabel('Your message');
  const send = async (s: string): Promise<void> => {
    await input.fill(s);
    await click('Send');
  };
  await page.screenshot({ path: test.info().outputPath('welcome.png') });
  await click('Try an example');
  await click('Send');
  await expect(page.locator('main').getByText(/counted 6/)).toBeVisible();
  expect(searches).toBe(0);
  await send('Bonn, 18 April 2027');
  const current = page.locator('#current');
  await expect(current).toContainText('17 venues');
  expect(searches).toBe(1);
  await expect(current.locator('article').first()).toBeInViewport({ ratio: 0.35 });
  expect(await page.locator('footer').evaluate((f): number => f.clientHeight)).toBeLessThanOrEqual(
    162,
  );
  if (page.viewportSize()?.width === 375) {
    await expect(current.locator('article').nth(2)).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 320, height: 640 });
    await current.evaluate((el): void => el.scrollIntoView());
    await expect(current.locator('article').nth(2)).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 375, height: 720 });
    await current.evaluate((el): void => el.scrollIntoView());
  }
  await page.screenshot({ path: test.info().outputPath('results.png') });
  const clay = current.locator('article').filter({ hasText: 'Demo Clay Studio' }).first();
  await expect(clay).toContainText('From €228');
  await expect(clay).toContainText('One adult must stay');
  if (page.viewportSize()?.width === 375)
    await expect(current.locator('article').nth(2)).toBeInViewport({ ratio: 1 });
  await click('View details');
  await expect(page.getByRole('dialog')).toContainText('Supporting sources');
  await page.screenshot({ path: test.info().outputPath('activity.png') });
  await page.getByRole('dialog').getByText('Original offer').click();
  await expect(page.getByRole('dialog', { name: 'Local source preview' })).toBeVisible();
  await page.keyboard.press('Escape');
  await click('Close');
  const more = page.getByRole('button', { name: 'Show more' });
  await more.scrollIntoViewIfNeeded();
  const scroll = await page.locator('main').evaluate((el): number => el.scrollTop);
  await more.click();
  await expect(current.locator('article')).toHaveCount(11);
  await expect
    .poll((): Promise<number> => page.locator('main').evaluate((el): number => el.scrollTop))
    .toBe(scroll);
  await click('Show more');
  await expect(current).toContainText('Demo Paper House');
  const paper = current.locator('article').filter({ hasText: 'Demo Paper House' }).first();
  await expect(paper).toContainText('Bring meals · No');
  await expect(paper).toContainText('Group size 6–10');
  await expect(current).toContainText('Adult price unknown');
  await send('We must bring our own meals');
  await expect(current).toContainText('17 venues');
  await send('Cake is enough');
  await expect(current).toContainText('17 venues');
  await send('She loves painting');
  await expect(current).toContainText('painting');
  await send('Painting is especially important');
  await expect(current).toContainText('painting (Important)');
  await send('There will be four adults');
  await expect(clay).toContainText('€252 estimated total');
  await click('Group budget');
  await send('Around €250');
  await expect(clay).toContainText('€2 above target');
  await send('Maximum €250');
  await page.getByRole('button', { name: /Other options/ }).click();
  await expect(clay).toContainText('€2 above your maximum');
  await send('Remove the budget');
  await expect(clay).toContainText('€252 estimated total');
  await expect(page.locator('details').first()).toBeVisible();
  await click('Reset');
  await expect(current).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('manual path, ambiguity, undo and widening', async ({ page }): Promise<void> => {
  await page.route('**/api/plan', (route): Promise<void> => route.abort());
  await page.goto('/');
  const click = (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await click('Birthday');
  await click('Choose date');
  await page.getByLabel('Celebration date').fill('2027-04-18');
  await click('Done');
  await click('Choose area');
  const input = page.getByPlaceholder('Try Bonn or Beuel');
  await input.fill('Demo quarter');
  await expect(page.getByText('Choose an area', { exact: true })).toBeVisible();
  await input.fill('Bonn');
  await input.press('Enter');
  await expect(page.getByText('Find activities')).toHaveCount(0);
  await expect(page.locator('#current')).toContainText('20 venues');
  await click('Remove Bonn and surroundings');
  await click('Undo');
  await click('Add or edit preferences');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Bonn and surroundings', exact: true })
    .click();
  await input.fill('Beuel');
  await expect(page.getByRole('dialog')).toContainText('Beuel and');
  await click('Done');
  await click('Keep Beuel');
  await click('Beuel and neighbourhoods');
  await click('Widen to the Bonn area');
  await expect(page.locator('#current')).toContainText('20 venues');
  await click('Add or edit preferences');
  await click('Add preference');
  await click('Adults');
  await page.getByLabel('Adults attending').fill('0');
  await page.keyboard.press('Enter');
  await click('Add or edit preferences');
  await click('Add preference');
  await click('Budget');
  await page.getByLabel('Budget basis').selectOption('total');
  await page.getByLabel('Amount in euros').fill('250.00');
  await click('Done');
  await expect(page.locator('#current')).toContainText('Around €250 total');
  await click('Bonn and surroundings');
  await page.getByRole('dialog').getByText('Back to Beuel').click();
  await expect(page.locator('#current')).toContainText('in Beuel');
  await expect(page.locator('#current')).toContainText('Around €250 total');
  for (const width of [320, 375, 430, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    expect(
      await page.evaluate(
        (): boolean =>
          document.documentElement.scrollWidth <= innerWidth &&
          (document.querySelector('main')?.scrollWidth ?? Infinity) <= innerWidth,
      ),
    ).toBe(true);
  }
});

test('advisory food, manual priorities and stale responses', async ({ page }): Promise<void> => {
  const click = (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await page.goto('/');
  await click('Try an example');
  await click('Send');
  await expect(page.locator('main')).toContainText('counted 6');
  await page.getByLabel('Your message').fill('Bonn, 18 April 2027');
  await click('Send');
  const current = page.locator('#current');
  await expect(current).toContainText('17 venues');
  await click('Add or edit preferences');
  await click('Add preference');
  await click('Food and drinks');
  await click('Bring snacks');
  await page.getByLabel('Bring snacks priority').selectOption('important');
  await click('Done');
  await expect(current).toContainText('17 venues');
  await expect(current.locator('article')).toHaveCount(6);
  await click('Show more');
  await expect(current.locator('article')).toHaveCount(11);
  await click('Add or edit preferences');
  await click('Review priorities');
  await page.getByLabel('Bring snacks priority').selectOption('preferred');
  await page.route('**/api/search', (route): Promise<void> => route.fulfill({ body: '{}' }), {
    times: 1,
  });
  await click('Save priorities');
  await expect(page.locator('footer')).toContainText('Search unavailable');
  await expect(current.locator('article')).toHaveCount(11);
  await click('Retry');
  await expect(current).toContainText('17 venues');
  await page.route('**/api/search', (route): Promise<void> => route.fulfill({ status: 409 }), {
    times: 1,
  });
  await click('Show more');
  await expect(page.locator('footer')).toContainText('Restart');
  await click('Retry');
  await expect(page.getByText('Restart', { exact: false })).toHaveCount(0);
  await page.route('**/api/plan', async (route): Promise<void> => {
    const result = await route.fetch();
    await new Promise((r): NodeJS.Timeout => setTimeout(r, 600));
    await route.fulfill({ response: result }).catch((): void => {});
  });
  await page.getByLabel('Your message').fill('Actually, eight children');
  await click('Send');
  await click('Reset');
  await page.waitForTimeout(750);
  await expect(page.locator('article')).toHaveCount(0);
  await expect(page.locator('footer')).not.toContainText('children');
});

test('measure local edits and real search rendering', async ({ page }): Promise<void> => {
  await page.goto('/');
  const measures = await page.evaluate(async (): Promise<{ edit: number; visible: number }> => {
    function element<T>(value: T | null | undefined): T {
      if (value == null) throw Error('Missing planner element');
      return value;
    }
    const btn = (name: string): HTMLButtonElement =>
      element(
        [...document.querySelectorAll('button')].find(
          (b): boolean => b.textContent?.trim() === name,
        ),
      );
    const frame = (): Promise<unknown> =>
      new Promise((resolve): number => requestAnimationFrame(resolve));
    const wait = async (fn: () => boolean): Promise<void> => {
      while (!fn()) await frame();
      await frame();
    };
    const edits: number[] = [],
      results: number[] = [];
    for (let i = 0; i < 11; i++) {
      const start = performance.now();
      btn('Birthday').click();
      await wait((): boolean => !!document.querySelector('.chip'));
      if (i) edits.push(performance.now() - start);
      const area = element(document.querySelector('textarea'));
      area.value = 'Bonn, 18 April 2027';
      area.dispatchEvent(new Event('input', { bubbles: true }));
      const search = performance.now();
      element(document.querySelector<HTMLButtonElement>('[aria-label="Send"]')).click();
      await wait((): boolean => !!document.querySelector('article'));
      if (i) results.push(performance.now() - search);
      btn('Reset').click();
      await wait((): boolean => !document.querySelector('article'));
    }
    return { edit: Math.max(...edits), visible: Math.max(...results) };
  });
  console.log('p95 ms (10 after warm-up)', measures);
  expect(measures.edit).toBeLessThan(100);
  expect(measures.visible).toBeLessThan(2000);
});

test('contextual pickers, correction, time, location scope and keyboard', async ({
  page,
}): Promise<void> => {
  const click = (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await page.goto('/');
  await click('Try an example');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toContainText('counted 6');
  await click('Choose date');
  await page.getByLabel('Celebration date').fill('2027-04-18');
  await click('Done');
  await click('Choose area');
  const area = page.getByPlaceholder('Try Bonn or Beuel');
  await area.fill('00000');
  await expect(page.getByRole('dialog')).toContainText('Outside demo coverage');
  await area.fill('53117');
  await expect(page.getByRole('dialog')).toContainText('10 km');
  await area.fill('Bonn center');
  await expect(page.getByRole('dialog')).toContainText('Bonn-Zentrum');
  await expect(page.getByLabel('Search area')).toHaveCount(0);
  await area.press('Enter');
  const current = page.locator('#current');
  await expect(current).toContainText('Bonn-Zentrum');
  await expect(current).toContainText('Search the Bonn area');
  await click('Add or edit preferences');
  await click('Add preference');
  await click('Children and ages');
  await page.getByLabel(/Children attending/).fill('5');
  await click('Done');
  await expect(current).toContainText('5 children');
  await click('Add or edit preferences');
  await click('Add preference');
  await click('Children and ages');
  await page.getByLabel(/Children attending/).fill('6');
  await click('Done');
  await click('Add or edit preferences');
  await click('Add preference');
  await click('Time and duration');
  await page.getByLabel('Earliest start').fill('11:00');
  await page.getByLabel('Latest start').fill('11:00');
  await click('Done');
  await expect(current.locator('article').first()).toBeVisible();
  await expect(current).toContainText('11:00 (Nice to have)');
  await click('View details');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'View details' }).first()).toBeFocused();
  await page.getByLabel('Your message').fill('A request outside the demo');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toContainText('recorded example');
  await expect(current.locator('article').first()).toBeVisible();
});

test('keyboard search, card artwork, larger text and a delayed replacement', async ({
  page,
}): Promise<void> => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const activate = async (name: string): Promise<void> => {
    const button = page.getByRole('button', { name, exact: true }).first();
    await button.focus();
    await page.keyboard.press('Enter');
  };
  await activate('Try an example');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toContainText('counted 6');
  await page.keyboard.type('Bonn, 18 April 2027');
  await page.keyboard.press('Enter');
  const current = page.locator('#current');
  await expect(current.locator('article').first()).toBeInViewport();
  expect(await page.locator('footer').evaluate((f): number => f.clientHeight)).toBeLessThanOrEqual(
    162,
  );
  for (let i = 1; i <= 3; i++) {
    await activate('Show more');
    await expect(current.locator('article')).toHaveCount(Math.min(20, (i + 1) * 5) + 1);
  }
  const art = await page
    .locator('article svg')
    .evaluateAll((nodes): string[] => Array.from(new Set(nodes.map((n): string => n.outerHTML))));
  expect(art.length).toBeGreaterThanOrEqual(7);
  const gallery = await page.context().newPage();
  await gallery.setContent('<style>svg{width:300px}</style>' + art.join(''));
  await gallery.screenshot({ path: test.info().outputPath('activities.png'), fullPage: true });
  await gallery.close();
  await page.evaluate((): string => (document.body.style.fontSize = '24px'));
  await page.setViewportSize({ width: 320, height: 480 });
  expect(
    await page.locator('main').evaluate((el): boolean => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  await activate('Bonn and surroundings');
  await activate('Cancel');
  await page.route('**/api/search', async (route): Promise<void> => {
    const response = await route.fetch();
    await new Promise((resolve): NodeJS.Timeout => setTimeout(resolve, 500));
    await route.fulfill({ response }).catch((): void => {});
  });
  await page.getByLabel('Your message').fill('We must bring our own meals');
  const request = page.waitForRequest('**/api/search');
  await activate('Send');
  await request;
  await activate('Remove Bonn and surroundings');
  await page.waitForTimeout(650);
  await expect(current).toContainText('17 venues');
  await expect(current).toContainText('previous search');
});

test('calendar and outside cancellation leave applied criteria unchanged', async ({
  page,
}): Promise<void> => {
  let calls = 0;
  page.on('request', (r): void => {
    if (r.url().endsWith('/api/search')) calls++;
  });
  const click = (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await page.goto('/');
  await click('Birthday');
  await click('Choose date');
  await expect(page.getByText('April 2027')).toBeVisible();
  await click('2027-04-18');
  await click('Choose area');
  await page.getByPlaceholder('Try Bonn or Beuel').fill('Bonn');
  await page.keyboard.press('Enter');
  await expect(page.locator('#current')).toContainText('20 venues');
  await click('18 Apr 2027');
  await page.getByLabel('Celebration date').fill('2027-04-19');
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await click('Add or edit preferences');
  for (const heading of ['Required', 'Optional details', 'Preferred'])
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adults', exact: true })).toHaveCount(0);
  await click('Add preference');
  await click('Adults');
  await page.getByLabel('Adults attending').fill('3');
  await page.mouse.click(3, 3);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(calls).toBe(1);
  await expect(page.getByRole('button', { name: '18 Apr 2027', exact: true })).toBeVisible();
});

test('family discovery, card facts, held edits and a single resume', async ({
  page,
}): Promise<void> => {
  let searches = 0;
  page.on('request', (req): void => {
    if (req.url().endsWith('/api/search')) searches++;
  });
  await page.goto('/');
  const input = page.getByLabel('Your message');
  const send = async (message: string): Promise<void> => {
    await input.fill(message);
    await input.press('Enter');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  };
  await send(
    'Just our son, who’s turning eight, and both of us. Something we can do together in Bonn on 18 April 2027 for his birthday.',
  );
  const current = page.locator('#current');
  await expect(current).toContainText('Family pottery session');
  await expect(current).toContainText('€35');
  await send('Does the second one allow cake?');
  await expect(page.locator('.bubble').last()).toContainText(/cake/i);
  await send('maximum €250');
  await expect(page.getByText('Search paused', { exact: false })).toBeVisible();
  await expect(current).toContainText('previous search');
  await send('4 adults');
  await expect(current).toContainText('€35');
  expect(searches).toBe(1);
  await page.getByRole('button', { name: 'For everyone' }).click();
  await expect(current).toContainText('€45');
  expect(searches).toBe(2);
  await send('we must bring our own food');
  await expect(current).toContainText('Bring food (Important)');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(current).not.toContainText('Bring food (Important)');
});
