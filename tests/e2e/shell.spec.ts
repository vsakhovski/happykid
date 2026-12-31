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
  const schedule = clay.locator('time:visible');
  await expect(schedule).toContainText('18 Apr 2027 · 11:00');
  const timeBottom = await schedule.evaluate((el): number => el.getBoundingClientRect().bottom);
  const titleTop = await clay
    .locator('h3:visible')
    .evaluate((el): number => el.getBoundingClientRect().top);
  expect(timeBottom).toBeLessThanOrEqual(titleTop);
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
  await expect(current.locator('article')).toHaveCount(3);
  await expect(page.locator('footer .chip')).toHaveCount(7);
  const more = page.getByRole('button', { name: 'Show more' });
  await more.scrollIntoViewIfNeeded();
  const scroll = await page.locator('main').evaluate((el): number => el.scrollTop);
  await more.click();
  await expect(current.locator('article')).toHaveCount(13);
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
  await expect(current).toContainText('Max €250');
  while (await more.count()) {
    const cards = page.locator('#current article');
    const before = await cards.count();
    await more.click();
    await expect(cards.nth(before)).toBeAttached();
  }
  await expect(clay).toContainText('€2 above your maximum');
  await send('Remove the budget');
  await expect(clay).toContainText('€252 estimated total');
  await expect(page.locator('details').first()).toBeVisible();
  page.once('dialog', async (dialog): Promise<void> => dialog.accept());
  await click('Reset');
  await expect(current).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('badge recovery expires, pauses on focus and clears on a new edit', async ({
  page,
}): Promise<void> => {
  await page.clock.install();
  await page.goto('/');
  const button = (name: string): import('@playwright/test').Locator =>
    page.getByRole('button', { name, exact: true });
  await button('Birthday').click();
  await button('Remove Birthday').click();
  const undo = button('Undo');
  await undo.focus();
  await page.clock.fastForward(9000);
  await expect(undo).toBeVisible();
  await page.mouse.move(1, 1);
  await page.getByLabel('Your message').focus();
  await page.clock.fastForward(8100);
  await expect(undo).toHaveCount(0);
  await button('Birthday').click();
  await button('Remove Birthday').click();
  await expect(undo).toBeVisible();
  await button('Group activity').click();
  await expect(undo).toHaveCount(0);
});
test('manual path, ambiguity, undo and widening', async ({ page }): Promise<void> => {
  await page.route('**/api/plan', (route): Promise<void> => route.abort());
  await page.goto('/');
  const click = (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await click('Birthday');
  await click('+ Event date');
  await page.getByLabel('Celebration date').fill('2027-04-18');
  await click('Done');
  await click('+ Event location');
  const input = page.getByPlaceholder('Try Bonn or Beuel');
  await input.fill('Demo quarter');
  await expect(page.getByText('Select the event location', { exact: true })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Beuel / })
    .click();
  await expect(input).toHaveValue('Beuel');
  await input.fill('Bonn');
  await input.press('Enter');
  await expect(page.getByText('Find activities')).toHaveCount(0);
  await expect(page.locator('#current')).toContainText('20 venues');
  page.once('dialog', async (dialog): Promise<void> => dialog.dismiss());
  await click('Reset');
  await expect(page.locator('#current')).toContainText('20 venues');
  await click('Remove Bonn and surroundings');
  await expect(page.locator('footer .undo-notice')).toContainText('Bonn and surroundings removed.');
  await expect(page.locator('main .undo-notice')).toHaveCount(0);
  await click('Undo');
  await click('Add or edit preferences');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Bonn and surroundings', exact: true })
    .click();
  await expect(input).toHaveValue('Bonn');
  await input.fill('Beuel');
  await expect(page.getByRole('dialog')).toContainText('Beuel and');
  await click('Done');
  await expect(page.getByRole('heading', { name: 'Edit preferences' })).toBeVisible();
  await click('Close');
  const offer = page.locator('#current .widening-offer');
  await expect(offer).toContainText('more venues');
  await expect(offer.getByRole('button', { name: 'Widen to Bonn and surroundings' })).toBeVisible();
  expect(
    await offer.evaluate((el): boolean =>
      [...document.querySelectorAll('#current article')].every(
        (card): boolean => card.getBoundingClientRect().bottom <= el.getBoundingClientRect().top,
      ),
    ),
  ).toBe(true);
  await click('Keep Beuel');
  await click('Beuel and neighbourhoods');
  await expect(input).toHaveValue('Beuel');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Widen to Bonn and surroundings' })
    .click();
  await expect(page.locator('#current')).toContainText('20 venues');
  await click('Add or edit preferences');
  await click('Show optional preferences');
  const lastOption = page.getByRole('dialog').getByRole('button', { name: 'Time and duration' });
  await expect(lastOption).toBeInViewport({ ratio: 1 });
  await click('Hide optional preferences');
  await expect(lastOption).toHaveCount(0);
  await click('Show optional preferences');
  await click('Adults');
  await page.getByLabel('Adults attending').fill('0');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Edit preferences' })).toBeVisible();
  await click('Budget');
  await page.getByLabel('Budget basis').selectOption('total');
  await page.getByLabel('Amount in euros').fill('250.00');
  await click('Done');
  await click('Close');
  await expect(page.locator('#current')).toContainText('Around €250 total');
  await click('Bonn and surroundings');
  await page.getByRole('dialog').getByText('Back to Beuel').click();
  await expect(page.locator('#current')).toContainText('in Beuel');
  await expect(page.locator('#current')).toContainText('Around €250 total');
  await offer.getByRole('button', { name: 'Widen to Bonn and surroundings' }).click();
  await expect(page.locator('#current')).toContainText('in Bonn and surroundings');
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
  await click('Show optional preferences');
  await click('Food and drinks');
  await click('Bring snacks');
  await page.getByLabel('Bring snacks priority').selectOption('important');
  await click('Done');
  await click('Close');
  await expect(current).toContainText('17 venues');
  await expect(current.locator('article')).toHaveCount(3);
  await click('Show more');
  await expect(current.locator('article')).toHaveCount(13);
  await click('Add or edit preferences');
  await click('Review priorities');
  await page.getByLabel('Bring snacks priority').selectOption('preferred');
  await page.route('**/api/search', (route): Promise<void> => route.fulfill({ body: '{}' }), {
    times: 1,
  });
  await click('Save priorities');
  await click('Close');
  await expect(page.locator('footer')).toContainText('Search unavailable');
  await expect(current.locator('article')).toHaveCount(13);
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
  page.once('dialog', async (dialog): Promise<void> => dialog.accept());
  await click('Reset');
  await page.waitForTimeout(750);
  await expect(page.locator('article')).toHaveCount(0);
  await expect(page.locator('footer')).not.toContainText('children');
});

test('measure local edits and real search rendering', async ({ page }): Promise<void> => {
  await page.goto('/');
  page.on('dialog', async (dialog): Promise<void> => dialog.accept());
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
    for (let i = 0; i < 21; i++) {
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
    return {
      edit: edits.sort((a, b): number => a - b)[18] ?? Infinity,
      visible: results.sort((a, b): number => a - b)[18] ?? Infinity,
    };
  });
  console.log('p95 ms (20 after warm-up)', measures);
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
  await click('+ Event date');
  await page.getByLabel('Celebration date').fill('2027-04-18');
  await click('Done');
  await click('+ Event location');
  const area = page.getByPlaceholder('Try Bonn or Beuel');
  await area.fill('00000');
  await expect(page.getByRole('dialog')).toContainText('Outside demo coverage');
  await area.fill('53117');
  await expect(page.getByRole('dialog')).toContainText('10 km');
  await area.fill('Bonn center');
  await expect(page.getByRole('dialog')).toContainText('Bonn-Zentrum');
  await expect(area).toHaveValue('Bonn-Zentrum');
  await expect(page.getByLabel('Search area')).toHaveCount(0);
  await area.press('Enter');
  const current = page.locator('#current');
  await expect(current).toContainText('Bonn-Zentrum');
  await expect(current).toContainText('Widen to Bonn and surroundings');
  await click('Add or edit preferences');
  await click('Show optional preferences');
  await click('Children and ages');
  await page.getByLabel(/Children attending/).fill('5');
  await click('Done');
  await expect(current).toContainText('5 children');
  await click('Children and ages');
  await page.getByLabel(/Children attending/).fill('6');
  await click('Done');
  await click('Time and duration');
  await page.getByLabel('Earliest start').fill('11:00');
  await page.getByLabel('Latest start').fill('11:00');
  await click('Done');
  await click('Close');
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
  for (const total of [13, 21]) {
    await activate('Show more');
    await expect(current.locator('article')).toHaveCount(total);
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
  await click('+ Event date');
  await expect(page.getByText('April 2027')).toBeVisible();
  await click('2027-04-18');
  await click('+ Event location');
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
  await click('Show optional preferences');
  await click('Adults');
  await page.getByLabel('Adults attending').fill('3');
  await page.mouse.click(3, 3);
  const list = page.getByRole('heading', { name: 'Edit preferences' });
  await expect(list).toBeVisible();
  await click('Adults');
  await expect(page.getByLabel('Adults attending')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(list).toBeVisible();
  await click('Adults');
  await click('Cancel');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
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
  await expect(current).not.toContainText('previous search');
  expect(searches).toBe(2);
  await send('we must bring our own food');
  await expect(current).toContainText('Bring food (Important)');
  await expect(page.locator('.undo-notice')).toHaveCount(0);
  await send('3 adults');
  await expect(current).toContainText('3 adults');
  await expect(page.locator('.undo-notice')).toHaveCount(0);
  const previous = searches;
  await send('eight children, four adults and painting');
  await expect(current).toContainText('8 children');
  await expect(current).toContainText('4 adults');
  expect(searches).toBe(previous + 1);
  await page.getByRole('button', { name: 'Restore previous preferences' }).click();
  await expect(current).toContainText('3 adults');
  await expect(current).toContainText('1 child');
  await expect(current).toContainText('Bring food (Important)');
  await expect(current.locator('details').first()).not.toContainText('painting');
  await expect(page.locator('.undo-notice')).toHaveCount(0);
  expect(searches).toBe(previous + 2);
});

test('compare without another search and protect the private enquiry', async ({
  page,
}): Promise<void> => {
  const requests: string[] = [];
  page.on('request', (r): void => {
    if (r.url().includes('/api/')) requests.push(r.url() + (r.postData() ?? ''));
  });
  await page.addInitScript((): void => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (): Promise<void> => {
          throw Error();
        },
      },
    });
  });
  await page.goto('/');
  const btn = (name: string): import('@playwright/test').Locator =>
    page.getByRole('button', { name, exact: true }).first();
  const send = async (message: string): Promise<void> => {
    const box = page.getByLabel('Your message');
    await box.fill(message);
    await box.press('Enter');
  };
  await btn('Try an example').click();
  await btn('Send').click();
  await expect(page.locator('main')).toContainText('counted 6');
  await send('Bonn, 18 April 2027');
  await expect(page.locator('#current')).toContainText('From €228');
  await send('4 adults');
  await expect(page.locator('#current')).toContainText('€252');
  const count = requests.length;
  await send('Compare the first three');
  const compare = page.getByRole('dialog', { name: 'Compare activities' });
  await expect(compare).toBeVisible();
  await expect(compare.locator('tbody tr:last-child button')).toHaveText([
    'Draft enquiry',
    'Draft enquiry',
    'Draft enquiry',
  ]);
  await expect(compare.locator('details')).toHaveCount(0);
  await expect(compare.getByText('Price details', { exact: true })).toHaveCount(3);
  await expect(compare).not.toContainText(/Local source preview|Original offer|Venue website/);
  await expect(compare.getByText(/Last checked .*\d{2}:\d{2}/)).toHaveCount(3);
  await expect(compare).toContainText('About the venue');
  await expect(compare).toContainText('Personalised explanations are coming soon');
  expect(await compare.evaluate((el): boolean => el.scrollHeight <= el.clientHeight)).toBe(true);
  expect(
    await compare
      .locator('.table-scroll')
      .evaluate((el): boolean => el.scrollHeight > el.clientHeight),
  ).toBe(true);
  await expect(compare).not.toContainText('Ask about catering');
  await expect(compare.locator('tbody tr').filter({ hasText: 'Catering ·' })).toHaveCount(1);
  expect(requests.length).toBe(count + 1);
  expect(await compare.evaluate((el): boolean => el.scrollWidth <= el.clientWidth)).toBe(true);
  await compare.getByText('Draft enquiry', { exact: true }).first().click();
  const draft = page.getByRole('dialog', { name: 'Venue enquiry' });
  const body = draft.getByLabel('Message', { exact: true });
  await expect(body).toHaveValue(/6 children.*7–10.*4 adults/);
  await expect(body).toHaveValue(/cake/);
  await expect(body).toHaveValue(/activities for adults/);
  await body.fill('private-test-sentinel');
  await draft.getByText('Copy all', { exact: true }).click();
  await expect(draft).toContainText('Clipboard unavailable');
  await page.keyboard.press('Escape');
  page.once('dialog', async (d): Promise<void> => d.dismiss());
  await compare.getByText('Draft enquiry', { exact: true }).nth(1).click();
  await expect(draft).toBeHidden();
  await page.keyboard.press('Escape');
  await btn('Resume enquiry').click();
  await expect(body).toHaveValue('private-test-sentinel');
  await page.keyboard.press('Escape');
  expect(requests.length).toBe(count + 1);
  await send('5 adults');
  await expect(page.locator('#current')).toContainText('€260');
  await btn('Resume enquiry').click();
  await expect(draft).toContainText('details have changed');
  page.once('dialog', async (d): Promise<void> => d.accept());
  await draft.getByText('Regenerate', { exact: true }).click();
  await expect(body).toHaveValue(/5 adults/);
  await page.keyboard.press('Escape');
  page.once('dialog', async (dialog): Promise<void> => dialog.accept());
  await btn('Reset').click();
  await expect(btn('Resume enquiry')).toHaveCount(0);
  expect(requests.join('')).not.toContain('private-test-sentinel');
});
test('measure local comparison and enquiry after warm-up', async ({ page }): Promise<void> => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Birthday', exact: true }).click();
  const box = page.getByLabel('Your message');
  await box.fill('Bonn, 18 April 2027');
  await box.press('Enter');
  await expect(page.getByRole('button', { name: 'Compare activities' })).toBeVisible();
  await page.locator('#current .select-offer input').evaluateAll((nodes): void => {
    for (const node of nodes) if (node instanceof HTMLInputElement) node.click();
  });
  const metrics = await page.evaluate(async (): Promise<number[]> => {
    const frame = (): Promise<void> =>
      new Promise((resolve): number =>
        requestAnimationFrame((): number => requestAnimationFrame((): void => resolve())),
      );
    const compare: number[] = [],
      draft: number[] = [];
    for (let i = 0; i < 21; i++) {
      const start = performance.now();
      document
        .querySelector<HTMLButtonElement>('[aria-label="Compare activities"]:not(dialog)')
        ?.click();
      await frame();
      const mid = performance.now();
      const sheet = document.querySelector<HTMLDialogElement>('dialog.compare[open]');
      const options = sheet?.querySelectorAll<HTMLButtonElement>('.primary');
      options?.[i % 3]?.click();
      await frame();
      const editor = document.querySelector<HTMLDialogElement>('dialog.enquiry[open]');
      if (!editor || !sheet) throw Error('missing dialog');
      if (i) {
        compare.push(mid - start);
        draft.push(performance.now() - mid);
      }
      editor.close();
      sheet.close();
      await frame();
    }
    return [compare, draft].map((xs): number => xs.sort((a, b): number => a - b)[18] ?? Infinity);
  });
  console.log('comparison and enquiry p95 ms', metrics);
  expect(Math.max(...metrics)).toBeLessThan(200);
});

test('manual comparison, evidence preview, copy and recovery without chat', async ({
  page,
}): Promise<void> => {
  await page.route('**/api/plan', (route): Promise<void> => route.abort());
  await page.addInitScript((): void => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string): Promise<void> => {
          document.body.dataset['copy'] = value;
        },
      },
    });
  });
  await page.goto('/');
  const click = async (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await click('Birthday');
  await click('+ Event date');
  await page.getByLabel('Celebration date').fill('2027-04-18');
  await click('Done');
  await click('+ Event location');
  await page.getByPlaceholder('Try Bonn or Beuel').fill('Bonn');
  await page.getByPlaceholder('Try Bonn or Beuel').press('Enter');
  await expect(page.locator('#current')).toContainText('20 venues');
  await click('View details');
  const details = page.getByRole('dialog', { name: 'Activity details' });
  await details.getByText('Experience source').click();
  await expect(page.getByRole('dialog', { name: 'Local source preview' })).toContainText(
    'Review by',
  );
  await page.keyboard.press('Escape');
  await details.getByText('Select for comparison').click();
  const compare = page.getByRole('dialog', { name: 'Compare activities' });
  const button = page.getByRole('button', { name: 'Compare activities' });
  await expect(button).toBeDisabled();
  await expect(page.locator('#current').getByRole('checkbox', { checked: true })).toHaveCount(1);
  await page.locator('#current').getByRole('checkbox', { checked: false }).first().click();
  await expect(page.locator('#current').getByRole('checkbox', { checked: true })).toHaveCount(2);
  await button.click();
  await expect(compare.getByText('Draft enquiry')).toHaveCount(2);
  await expect(compare.locator('th svg')).toHaveCount(2);
  await page.mouse.click(2, 2);
  await expect(compare).toBeHidden();
  await page.locator('#current article .picture').first().click();
  await details.getByText('Draft enquiry').click();
  const draft = page.getByRole('dialog', { name: 'Venue enquiry' });
  await draft.getByLabel('Subject').fill('My edited subject');
  await draft.getByLabel('Message', { exact: true }).fill('My edited message');
  await draft.getByText('Copy all', { exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-copy',
    'My edited subject\n\nMy edited message',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await click('Show more');
  await click('Compare activities');
  await expect(compare.getByText('Draft enquiry')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await click('Remove Bonn and surroundings');
  await click('Resume enquiry');
  await expect(draft).toContainText('unavailable');
  await expect(draft.getByLabel('Subject')).toHaveValue('My edited subject');
  await expect(draft.getByText('Regenerate')).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Birthday', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume enquiry' })).toHaveCount(0);
});

test('untrusted evidence remains plain text and comparison never replays after reset', async ({
  page,
}): Promise<void> => {
  const excerpt = '<img src="bad" onerror="alert(1)">';
  await page.route('**/api/search', async (route): Promise<void> => {
    const response = await route.fetch();
    const lines = (await response.text()).trim().split('\n');
    const result = JSON.parse(lines[0] ?? '{}');
    for (const e of result.recommendations[0].evidence) e.excerpt = excerpt;
    lines[0] = JSON.stringify(result);
    await route.fulfill({ response, body: lines.join('\n') + '\n' });
  });
  await page.goto('/');
  const click = async (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  await click('Birthday');
  const input = page.getByLabel('Your message');
  await input.fill('Bonn, 18 April 2027');
  await input.press('Enter');
  await click('View details');
  await click('Experience source');
  const preview = page.getByRole('dialog', { name: 'Local source preview' });
  await expect(preview).toContainText(excerpt);
  await expect(preview.locator('img')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  let release = (): void => {};
  const hold = new Promise<void>((resolve): void => {
    release = resolve;
  });
  await page.route('**/api/plan', async (route): Promise<void> => {
    const response = await route.fetch();
    await hold;
    await route.fulfill({ response });
  });
  await input.fill('Compare the first three');
  const pending = page.waitForRequest('**/api/plan');
  await input.press('Enter');
  const request = await pending;
  page.once('dialog', async (dialog): Promise<void> => dialog.accept());
  await click('Reset');
  release();
  await request.response();
  // Reset aborts the browser request before Playwright has finished its delayed route.
  await page.unrouteAll({ behavior: 'wait' });
  await expect(page.getByRole('button', { name: 'Birthday', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('problem solving refines the confirmed birthday in Bonn without losing the date', async ({
  page,
}): Promise<void> => {
  const searches: string[] = [];
  page.on('request', (request): void => {
    if (request.url().endsWith('/api/search')) searches.push(request.postData() ?? '');
  });
  await page.goto('/');
  const input = page.getByLabel('Your message');
  const send = async (message: string): Promise<void> => {
    await input.fill(message);
    await input.press('Enter');
  };
  await send(
    'We need some Inspiration. Our daughter turns 11 in 2 weeks on Friday and she wants to selebrate it with 3 Friends (all Girls from her class) and a smaller sister aged 7. What could be a suitable Event for this? Make us surprised!',
  );
  for (const name of ['Confirm 5 children', 'Confirm Ages 7–11', 'Confirm Fri, 16 Apr 2027']) {
    await page.getByRole('button', { name }).click();
  }
  await send('Bonn');
  const current = page.locator('#current');
  await expect(current).toContainText('7 venues');
  await expect(page.locator('main')).not.toContainText('Please choose date');
  const cards = current.locator('article');
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).not.toContainText('Puzzle workshop');
  await send('she likes to solve problems');
  await expect(cards.first()).toContainText('Puzzle workshop');
  await expect(page.locator('footer')).not.toContainText('Search paused');
  await expect(current).toContainText('puzzles');
  expect(searches).toHaveLength(2);
  expect(JSON.parse(searches[1] ?? '{}').criteria).toEqual({
    ...JSON.parse(searches[0] ?? '{}').criteria,
    interests: [{ value: 'solve problems', key: 'puzzles', strength: 'preferred' }],
  });
  await send('Compare the first three');
  const dialog = page.getByRole('dialog', { name: 'Compare activities' });
  await expect(dialog).toContainText('Ask whether the children can try puzzles');
  await expect(dialog).not.toContainText('Ask venue about Activity');
});
test('review family estimates independently before searching', async ({ page }): Promise<void> => {
  const searches: string[] = [];
  page.on('request', (request): void => {
    if (request.url().endsWith('/api/search')) searches.push(request.postData() ?? '');
  });
  await page.goto('/');
  const click = async (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  const input = page.getByLabel('Your message');
  await input.fill(
    'We need some Inspiration. Our daughter turns 11 in 2 weeks on Friday and she wants to selebrate it with 3 Friends (all Girls from her class) and a smaller sister aged 7. What could be a suitable Event for this? Make us surprised!',
  );
  await input.press('Enter');
  await expect(page.locator('main')).toContainText(
    'counted 5 children including the birthday child',
  );
  await expect(page.locator('main')).not.toContainText('How many children');
  await expect(page.getByRole('button', { name: 'Confirm Ages 7–11' })).toBeVisible();
  const eventLocation = page.getByRole('button', { name: '+ Event location', exact: true });
  await expect(eventLocation).toHaveCount(1);
  await expect(page.locator('main')).toContainText(
    'Please select the city, district or ZIP for event location.',
  );
  await expect(page.getByText(/Remove group context/)).toHaveCount(0);
  await expect(page.locator('.undo-notice')).toHaveCount(0);
  const table = page.getByRole('table', { name: 'Event details' });
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.locator('.chip')).toHaveCount(3);
  await expect(
    table
      .locator('.chip')
      .filter({ hasText: '5 children' })
      .getByRole('button', { name: 'Remove estimate 5 children' }),
  ).toBeVisible();
  await expect(table.getByRole('button', { name: '+ Event date' })).toHaveCount(0);
  const rightEdges = await table
    .getByRole('button', { name: /^Confirm / })
    .evaluateAll((buttons): number[] =>
      buttons.map((b): number => b.getBoundingClientRect().right),
    );
  expect(new Set(rightEdges).size).toBe(1);
  await expect(table.getByRole('button', { name: /^Remove estimate/ })).toHaveCount(3);
  await expect(
    page.locator('.review-estimates').getByRole('button', { name: '+ Event location' }),
  ).toBeVisible();
  await click('5 children');
  await expect(page.getByLabel(/Children attending/)).toHaveValue('5');
  await page.keyboard.press('Escape');
  await click('Confirm 5 children');
  await expect(page.getByRole('button', { name: '5 children', exact: true })).toBeVisible();
  await expect(page.locator('.undo-notice')).toHaveCount(0);
  await click('Ages 7–11');
  await page.getByLabel('Ages or range').fill('7-12');
  await click('Done');
  await input.fill('Bonn');
  await input.press('Enter');
  await expect(
    page
      .locator('footer .badges')
      .getByRole('button', { name: 'Bonn and surroundings', exact: true }),
  ).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Please choose date');
  await expect(page.getByRole('button', { name: 'Confirm Fri, 16 Apr 2027' })).toBeVisible();
  expect(searches).toHaveLength(0);
  await click('Confirm Fri, 16 Apr 2027');
  await expect(page.locator('#current')).toBeVisible();
  expect(searches).toHaveLength(1);
  expect(JSON.parse(searches[0] ?? '{}').criteria).toMatchObject({
    childCount: 5,
    birthdayChildAge: 11,
    childAges: { min: 7, max: 12 },
    date: '2027-04-16',
  });
  page.once('dialog', async (dialog): Promise<void> => dialog.accept());
  await click('Reset');
  let release!: () => void;
  const hold = new Promise<void>((resolve): void => {
    release = resolve;
  });
  await page.route(
    '**/api/plan',
    async (route): Promise<void> => {
      await hold;
      await route.continue();
    },
    { times: 1 },
  );
  await input.fill('About 8 children');
  await input.press('Enter');
  const loading = page.locator('.plan-loading');
  await expect(loading).toContainText('Reading your plan');
  await expect(page.locator('footer .badge-area .plan-loading')).toBeVisible();
  await expect(table).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /^\+ (Occasion|Event date|Event location)$/ }),
  ).toHaveCount(0);
  release();
  await expect(loading).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Confirm 8 children' })).toBeVisible();
  for (const name of ['+ Occasion', '+ Event date', '+ Event location']) {
    await expect(table.getByRole('button', { name, exact: true })).toBeVisible();
    await expect(page.locator('footer').getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await click('Remove estimate 8 children');
  await expect(table.locator('.chip')).toHaveCount(0);
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(
    page.locator('main').getByRole('button', { name: '+ Event location' }),
  ).toBeVisible();
  await expect(
    page.locator('footer').getByRole('button', { name: '+ Event location' }),
  ).toHaveCount(0);
  await eventLocation.click();
  await expect(page.getByPlaceholder('Try Bonn or Beuel')).toBeVisible();
});

test('live mode stays visible after drafting with one displayed activity', async ({
  page,
}): Promise<void> => {
  await page.route('**/health/ready', async (route): Promise<void> => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), planningMode: 'live' } });
  });
  await page.route('**/api/search', async (route): Promise<void> => {
    const response = await route.fetch();
    const lines = (await response.text()).trim().split('\n');
    const result = JSON.parse(lines[0] ?? '{}');
    result.recommendations = result.recommendations.slice(0, 1);
    result.needsConfirmation = [];
    result.alternatives = [];
    result.eligibleVenueCount = result.eligibleOfferingCount = 1;
    lines[0] = JSON.stringify(result);
    await route.fulfill({ response, body: lines.join('\n') + '\n' });
  });
  await page.goto('/');
  const click = async (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  const send = async (message: string): Promise<void> => {
    const box = page.getByLabel('Your message');
    await box.fill(message);
    await box.press('Enter');
  };
  await click('Birthday');
  await send('Bonn, 18 April 2027');
  await click('View details');
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0);
  await click('Draft enquiry');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Live chat · Synthetic venues', { exact: true })).toBeVisible();
  await send('Compare the first two');
  await expect(page.locator('main')).toContainText('Show at least two activities');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('budget uncertainty in comparison asks for the missing attendance', async ({
  page,
}): Promise<void> => {
  await page.goto('/');
  const click = async (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  const box = page.getByLabel('Your message');
  await click('Try an example');
  await click('Send');
  await expect(page.locator('main')).toContainText('counted 6');
  await box.fill('Bonn, 18 April 2027');
  await box.press('Enter');
  await expect(page.locator('#current')).toContainText('17 venues');
  await box.fill('maximum €250');
  await box.press('Enter');
  await click('For everyone');
  await expect(page.locator('#current')).toContainText('Max €250');
  const more = page.getByRole('button', { name: 'Show more' });
  while (await more.count()) {
    const cards = page.locator('#current article');
    const before = await cards.count();
    await more.click();
    await expect(cards.nth(before)).toBeAttached();
  }
  await page
    .locator('#current article')
    .filter({ hasText: 'Paint a pottery keepsake' })
    .locator('.picture')
    .click();
  await click('Select for comparison');
  await expect(page.locator('#current').getByRole('checkbox', { checked: true })).toHaveCount(1);
  await page.locator('#current').getByRole('checkbox', { checked: false }).first().click();
  await expect(page.locator('#current').getByRole('checkbox', { checked: true })).toHaveCount(2);
  await click('Compare activities');
  const sheet = page.getByRole('dialog', { name: 'Compare activities' });
  await expect(sheet).toContainText('Specify Adults attending');
  await expect(sheet).not.toContainText('Specify Budget');
});

test('pick up to three from the results and refine the same plan', async ({
  page,
}): Promise<void> => {
  const submitted: string[] = [];
  page.on('request', (request): void => {
    if (request.url().endsWith('/api/search')) submitted.push(request.postData() ?? '');
  });
  await page.goto('/');
  const input = page.getByLabel('Your message');
  const send = async (message: string): Promise<void> => {
    await input.fill(message);
    await input.press('Enter');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  };
  await page.getByRole('button', { name: 'Birthday', exact: true }).click();
  await send('Bonn, 18 April 2027');
  const current = page.locator('#current');
  const cards = current.locator('article');
  const compare = page.getByRole('button', { name: 'Compare activities' });
  await expect(cards).toHaveCount(3);
  await expect(compare).toBeDisabled();
  const first = cards.first();
  if (page.viewportSize()?.width === 375) {
    const picture = first.locator('.picture');
    const session = await page.context().newCDPSession(page);
    const press = async (): Promise<void> => {
      // Results may scroll into place between the cancelled and completed gestures.
      const box = await picture.boundingBox();
      if (!box) throw Error('Expected a visible card illustration');
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + 12, y: box.y + 12 }],
      });
    };
    await press();
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.waitForTimeout(550);
    await expect(first).not.toHaveClass(/selected/);
    await press();
    await expect(first).toHaveClass(/selected/);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
  } else await first.getByRole('checkbox').check();
  await expect(first.getByRole('checkbox')).toBeChecked();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(compare).toBeDisabled();
  await cards.nth(1).getByRole('checkbox').check();
  await expect(compare).toBeEnabled();
  await cards.nth(2).getByRole('checkbox').check();
  await current.getByRole('button', { name: 'Show more' }).click();
  await expect(cards).toHaveCount(13);
  await expect(cards.nth(3).getByRole('checkbox')).toBeDisabled();
  await compare.click();
  const dialog = page.getByRole('dialog', { name: 'Compare activities' });
  await expect(dialog.getByRole('columnheader')).toHaveCount(3);
  await expect(dialog.locator('tbody tr').nth(1).getByRole('cell')).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath('compare.png') });
  await page.mouse.click(2, 2);
  await expect(dialog).toBeHidden();
  await send('She loves painting');
  await expect(current).toContainText('painting');
  await expect(compare).toBeDisabled();
  await send('4 adults');
  await expect(current).toContainText('4 adults');
  await send('puzzles instead of painting');
  await expect(current).toContainText('puzzles');
  expect(submitted).toHaveLength(5);
  expect(JSON.parse(submitted[4] ?? '{}').criteria).toEqual({
    ...JSON.parse(submitted[0] ?? '{}').criteria,
    adultCount: 4,
    interests: [{ value: 'puzzles', strength: 'preferred' }],
  });
});

test('activity requirements survive chat and form changes until acknowledged', async ({
  page,
}): Promise<void> => {
  let searches = 0;
  page.on('request', (request): void => {
    if (request.url().endsWith('/api/search')) searches++;
  });
  await page.goto('/');
  const click = async (name: string): Promise<void> =>
    page.getByRole('button', { name, exact: true }).first().click();
  const send = async (message: string): Promise<void> => {
    await page.getByLabel('Your message').fill(message);
    const response = page.waitForResponse('**/api/plan');
    await click('Send');
    await response;
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  };
  await click('Birthday');
  await send('Bonn');
  await send('18 April 2027');
  await expect(page.locator('#current article').first()).toBeVisible();
  await send('We like pottery and need wheelchair access');
  await expect(page.locator('footer')).toContainText('Search paused');
  await send('She likes origami');
  await click('Add or edit preferences');
  await click('Show optional preferences');
  await click('Children and ages');
  await page.getByLabel(/Children attending/).fill('5');
  await click('Done');
  await click('Close');
  await expect(page.locator('#current')).toContainText('Results for your previous search');
  expect(searches).toBe(1);
  await click("I'll check with the venue");
  await expect(page.locator('#current')).toContainText('5 children');
  await expect(page.locator('footer')).not.toContainText('Search paused');
  expect(searches).toBe(2);
  const title = await page.locator('#current article').first().locator('h3').first().innerText();
  await page.route(
    '**/api/plan',
    async (route): Promise<void> => {
      const request = route.request().postDataJSON();
      await route.fulfill({
        json: {
          revision: request.revision,
          patch: { childCount: 8 },
          question: { field: 'cake', reference: 'first' },
          outcome: 'updated',
          reply: '',
          refreshRequested: true,
        },
      });
    },
    { times: 1 },
  );
  await send('Can we bring cake to the first activity? Make it eight children.');
  await expect(page.locator('.bubble').filter({ hasText: title }).last()).toContainText(/cake/i);
  await expect(page.locator('#current')).toContainText('8 children');
  expect(searches).toBe(3);
});

test('chat widens Beuel once and confirms tentative refinements in place', async ({
  page,
}): Promise<void> => {
  const calls: string[] = [];
  page.on('request', (req): void => {
    if (req.url().endsWith('/api/search')) calls.push(req.postData() ?? '');
  });
  await page.goto('/');
  const button = (name: string): import('@playwright/test').Locator =>
    page.getByRole('button', { name, exact: true });
  const send = async (value: string): Promise<void> => {
    await page.getByLabel('Your message').fill(value);
    const response = page.waitForResponse('**/api/plan');
    await button('Send').click();
    await response;
    await expect(button('Send')).toBeEnabled();
  };
  await button('Birthday').click();
  await send('Beuel');
  await send('18 April 2027');
  await expect(button('Beuel and neighbourhoods')).toBeVisible();
  await expect.poll((): number => calls.length).toBe(1);
  await send('Maybe widen');
  await button('Remove estimate Bonn').click();
  await send('Maybe Bonn, 24 April');
  await button('Remove estimate Bonn · 24 Apr 2027').click();
  await expect(button('Beuel and neighbourhoods')).toBeVisible();
  await expect(button('18 Apr 2027')).toBeVisible();
  expect(calls.length).toBe(1);
  await send('widen search to the whole of bonn');
  await expect(button('Confirm Bonn')).toBeVisible();
  expect(calls).toHaveLength(1);
  await button('Confirm Bonn').click();
  await expect(button('Bonn and surroundings')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(
    /Search paused|Review location|confirm the event location change separately/i,
  );
  await expect.poll((): number => calls.length).toBe(2);
  expect(JSON.parse(calls[1] ?? '{}').criteria).toEqual({
    ...JSON.parse(calls[0] ?? '{}').criteria,
    location: { kind: 'city', placeId: 'fixture:bonn:city' },
  });
  await send('Beuel');
  await send('Maybe Bonn');
  await expect(button('Confirm Bonn')).toBeVisible();
  await expect(button('Beuel and neighbourhoods')).toBeVisible();
  await expect(page.locator('footer')).not.toContainText('Search paused');
  await expect.poll((): number => calls.length).toBe(3);
  await button('Confirm Bonn').click();
  await expect(button('Bonn and surroundings')).toBeVisible();
  await expect(button('Send')).toBeEnabled();
  await expect.poll((): number => calls.length).toBe(4);
  await send('Perhaps 3 adults');
  await button('Remove estimate 3 adults').click();
  await expect(button('Confirm 3 adults')).toHaveCount(0);
  await expect(button('Bonn and surroundings')).toBeVisible();
  expect(calls.length).toBe(4);
  await send('Perhaps 4 adults');
  await button('Confirm 4 adults').click();
  await expect(button('4 adults')).toBeVisible();
  await expect(button('Send')).toBeEnabled();
  await expect.poll((): number => calls.length).toBe(5);
  await send('demo quarter');
  await expect(
    page.locator('.review-estimates').getByRole('button', { name: /^Confirm / }),
  ).toHaveCount(2);
  await expect(page.locator('footer')).not.toContainText('Search paused');
  await page
    .locator('.review-estimates')
    .getByRole('button', { name: /^Confirm / })
    .first()
    .click();
  await expect(button('Send')).toBeEnabled();
  await expect.poll((): number => calls.length).toBe(6);
  await send('Maybe Bonn, 24 April');
  await expect(button('Confirm Bonn · 24 Apr 2027')).toBeVisible();
  expect(calls.length).toBe(6);
  await button('Confirm Bonn · 24 Apr 2027').click();
  await expect(button('Send')).toBeEnabled();
  expect(calls.length).toBe(7);
  expect(JSON.parse(calls[6] ?? '{}').criteria).toEqual({
    ...JSON.parse(calls[5] ?? '{}').criteria,
    location: { kind: 'city', placeId: 'fixture:bonn:city' },
    date: '2027-04-24',
  });
});

test('restoring an earlier search refreshes its criteria and clears pending changes', async ({
  page,
}): Promise<void> => {
  const criteria: unknown[] = [];
  page.on('request', (req): void => {
    if (req.url().endsWith('/api/search')) criteria.push(req.postDataJSON().criteria);
  });
  await page.goto('/');
  const button = (name: string): import('@playwright/test').Locator =>
    page.getByRole('button', { name, exact: true });
  const send = async (value: string): Promise<void> => {
    const response = page.waitForResponse('**/api/plan');
    await page.getByLabel('Your message').fill(value);
    await button('Send').click();
    await response;
    await expect(button('Send')).toBeEnabled();
  };
  await button('Birthday').click();
  await send('Bonn, 18 April 2027');
  await expect(page.locator('#current article')).toHaveCount(3);
  let release!: () => void;
  const wait = new Promise<void>((resolve): void => {
    release = resolve;
  });
  await page.route(
    '**/api/plan',
    async (route): Promise<void> => {
      await wait;
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByLabel('Your message').fill('She loves painting');
  await button('Send').click();
  const overlay = page.locator('.plan-loading');
  await expect(overlay).toBeVisible();
  expect(
    await overlay.evaluate((el): boolean => {
      const rect = el.getBoundingClientRect();
      const badges = document.querySelector('.badges')?.getBoundingClientRect();
      return !!badges && rect.top <= badges.top && rect.bottom >= badges.bottom;
    }),
  ).toBe(true);
  await expect(overlay.locator('.plan-spinner')).toHaveCSS('animation-name', 'plan-spin');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(overlay.locator('.plan-spinner')).toHaveCSS('animation-name', 'none');
  release();
  await expect(page.locator('#current')).toContainText('painting');
  await send('maximum €250');
  await expect(page.locator('footer')).toContainText('Search paused');
  const earlier = page.locator('details').filter({ hasText: 'Earlier search' }).first();
  await earlier.locator('summary').click();
  await earlier.getByRole('button', { name: 'Restore this search' }).click();
  await expect.poll((): number => criteria.length).toBe(3);
  expect(criteria[2]).toEqual(criteria[0]);
  await expect(page.locator('footer')).not.toContainText(/painting|Search paused/);
  await expect(page.locator('#current article')).toHaveCount(3);
  await expect(page.getByText(/^Earlier search/)).toHaveCount(2);
  await expect(page.getByText(/^Earlier search/).last()).toContainText('Added painting');
});

test('date refinements preserve the current plan and only search for accepted dates', async ({
  page,
}): Promise<void> => {
  const searches: string[] = [];
  page.on('request', (request): void => {
    if (request.url().endsWith('/api/search')) searches.push(request.postData() ?? '');
  });
  const button = (name: string): import('@playwright/test').Locator =>
    page.getByRole('button', { name, exact: true });
  const send = async (value: string): Promise<void> => {
    const response = page.waitForResponse('**/api/plan');
    await page.getByLabel('Your message').fill(value);
    await button('Send').click();
    await response;
    await expect(button('Send')).toBeEnabled();
  };
  await page.goto('/');
  await button('Birthday').click();
  await send('4 adults');
  await send('Bonn, 18 April');
  await expect(page.locator('#current article')).toHaveCount(3);
  await send('Change the event date to 24 April 2027');
  await expect(button('24 Apr 2027')).toBeVisible();
  await expect.poll((): number => searches.length).toBe(2);
  const original = JSON.parse(searches[0] ?? '{}').criteria;
  expect(JSON.parse(searches[1] ?? '{}').criteria).toEqual({ ...original, date: '2027-04-24' });
  await send('Maybe move it to 25 April');
  await expect(button('Confirm 25 Apr 2027')).toBeVisible();
  await expect(button('24 Apr 2027')).toBeVisible();
  await expect(page.locator('footer')).not.toContainText('Search paused');
  await expect(page.locator('#current')).not.toContainText('previous search');
  await button('25 Apr 2027').click();
  await expect(page.getByLabel('Celebration date')).toHaveValue('2027-04-25');
  await page.keyboard.press('Escape');
  expect(searches).toHaveLength(2);
  await button('Confirm 25 Apr 2027').click();
  await expect.poll((): number => searches.length).toBe(3);
  expect(JSON.parse(searches[2] ?? '{}').criteria).toEqual({ ...original, date: '2027-04-25' });
  await expect(page.getByText(/^Earlier search/).last()).toContainText('18 Apr 2027 → 24 Apr 2027');
  await send('Maybe 26 April 2027');
  await button('Remove estimate 26 Apr 2027').click();
  await send('Move it to next weekend');
  await expect(button('Choose a new date')).toBeVisible();
  await button('Keep 25 Apr 2027').click();
  await expect(button('25 Apr 2027')).toBeVisible();
  await expect(page.locator('#current')).not.toContainText('previous search');
  expect(searches).toHaveLength(3);
});

test('shows every detected interest, including animals, above the composer', async ({
  page,
}): Promise<void> => {
  const searches: string[] = [];
  page.on('request', (r): void => {
    if (r.url().endsWith('/api/search')) searches.push(r.postData() ?? '');
  });
  await page.goto('/');
  const send = async (message: string): Promise<void> => {
    const response = page.waitForResponse('**/api/plan');
    await page.getByLabel('Your message').fill(message);
    await page.getByLabel('Your message').press('Enter');
    await response;
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  };
  await page.getByRole('button', { name: 'Birthday', exact: true }).click();
  await send('Bonn, 18 April');
  await send('She likes painting, puzzles and climbing');
  const badges = page.locator('footer .badges');
  const badge = (name: string): import('@playwright/test').Locator =>
    badges.getByRole('button', { name, exact: true });
  await badges.evaluate((el): void => {
    el.scrollTop = el.scrollHeight;
  });
  await send('she likes animals');
  await expect(badge('animals')).toBeInViewport();
  for (const interest of ['animals', 'painting', 'puzzles', 'climbing'])
    await expect(badge(interest)).toHaveCount(1);
  await expect.poll((): number => searches.length).toBe(3);
  expect(JSON.parse(searches[2] ?? '{}').criteria.interests).toContainEqual({
    value: 'animals',
    strength: 'preferred',
  });
  await badge('animals').click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'animals', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await badge('Remove animals').click();
  await expect(badge('animals')).toHaveCount(0);
  await expect(badge('painting')).toBeVisible();
  await expect.poll((): number => searches.length).toBe(4);
  await send('She likes origami and Japanese calligraphy');
  await badge('Japanese calligraphy').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Japanese calligraphy priority').selectOption('important');
  await dialog.getByLabel('Interest', { exact: true }).fill('model trains');
  await dialog.getByRole('button', { name: 'Add interest', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect.poll((): number => searches.length).toBe(6);
  expect(JSON.parse(searches[5] ?? '{}').criteria.interests).toContainEqual({
    value: 'Japanese calligraphy',
    strength: 'important',
  });
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await send('Remove origami');
  await expect(badge('origami')).toHaveCount(0);
  for (const value of ['Japanese calligraphy', 'model trains', 'painting'])
    await expect(badge(value)).toHaveCount(1);
});

test('ordered custom interests and German references follow the displayed results', async ({
  page,
}): Promise<void> => {
  let searches = 0;
  page.on('request', (request): void => {
    if (request.url().endsWith('/api/search')) searches++;
  });
  const button = (name: string): import('@playwright/test').Locator =>
    page.getByRole('button', { name, exact: true });
  const send = async (message: string): Promise<void> => {
    const response = page.waitForResponse('**/api/plan');
    await page.getByLabel('Your message').fill(message);
    await button('Send').click();
    await response;
    await expect(button('Send')).toBeEnabled();
  };
  await page.goto('/');
  await button('Birthday').click();
  await send('Bonn, 18 April 2027');
  await send('She likes Japanese calligraphy and marine biology');
  await send('Replace the first interest with pottery');
  const interests = page
    .locator('footer .badges')
    .getByRole('button', { name: /^(pottery|marine biology|Malen)$/ });
  await expect(interests).toHaveText(['pottery', 'marine biology']);
  await button('Remove pottery').click();
  await expect(button('Send')).toBeEnabled();
  await send('Ersetze das erste Interesse durch Malen');
  await expect(interests).toHaveText(['Malen']);
  expect(searches).toBe(5);
  const cards = page.locator('#current article');
  const title = async (i: number): Promise<string> =>
    cards.nth(i).locator('h3').first().innerText();
  const second = await title(1);
  await send('Ist Kuchen bei der zweiten Aktivität erlaubt?');
  await expect(page.locator('.bubble').last()).toContainText(second);
  await page.locator('#current').getByRole('button', { name: 'Show more' }).click();
  await expect(cards).toHaveCount(13);
  const titles = await Promise.all([0, 1, 2].map(title));
  await send('Was kostet das dritte Angebot?');
  await expect(page.locator('.bubble').last()).toContainText(titles[2] ?? '');
  await send('Vergleiche die ersten drei');
  await expect(
    page.getByRole('dialog', { name: 'Compare activities' }).locator('th small'),
  ).toHaveText(titles);
  expect(searches).toBe(6);
});

for (const mode of ['recorded', 'fake provider']) {
  test(
    mode + ' handles exclusions and unavailable days without duplicate searches',
    async ({ page }): Promise<void> => {
      const searches: string[] = [];
      const offers = new Set<string>();
      page.on('request', (request): void => {
        if (request.url().endsWith('/api/search') && !request.postDataJSON().cursor)
          searches.push(request.postData() ?? '');
      });
      await page.route('**/api/search', async (route): Promise<void> => {
        const response = await route.fetch();
        const text = await response.text();
        for (const id of ['fixture:bonn:clay:party', 'fixture:bonn:clay:group'])
          if (text.includes('"offeringId":"' + id + '"')) offers.add(id);
        await route.fulfill({ response });
      });
      const excluded = 'Anything but painting would be fine';
      const unavailable = 'We definitely cannot come tomorrow.';
      let sends = 0;
      if (mode === 'fake provider') {
        const { planningProvider } = await import('../../apps/api/dist/planning/live.js');
        const { interpret } = await import('../../apps/api/dist/planning.js');
        const db = {
          connect: async (): Promise<unknown> => ({
            query: async (): Promise<{ rowCount: number }> => ({ rowCount: 1 }),
            release(): void {},
          }),
        } as unknown as import('pg').Pool;
        await page.route('**/api/plan', async (route): Promise<void> => {
          const q = route.request().postDataJSON();
          if (![excluded, unavailable].includes(q.message)) return route.fallback();
          const model = planningProvider(
            db,
            {
              PLANNING_MODE: 'live',
              PLANNING_MODEL: 'mock',
              OPENAI_API_KEY: 'synthetic',
              PLANNING_MAX_INPUT_TOKENS: '8192',
              PLANNING_MAX_OUTPUT_TOKENS: '1000',
              PLANNING_INPUT_USD_PER_MILLION: '2',
              PLANNING_OUTPUT_USD_PER_MILLION: '5',
              PLANNING_DAILY_USD: '1',
              PLANNING_DAILY_REQUESTS: '10',
            },
            async (): Promise<Response> => {
              sends++;
              const value =
                q.message === excluded
                  ? { field: 'exclude', value: 'painting' }
                  : {
                      field: 'unavailableDate',
                      value: { anchor: 'today', days: 1, weekday: null },
                    };
              const text = JSON.stringify({
                edits: [{ ...value, quote: q.message, strength: 'required', tentative: false }],
              });
              return Response.json({
                status: 'completed',
                output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
                usage: { input_tokens: 100, output_tokens: 40 },
              });
            },
          );
          const { searchRequested: _legacy, ...json } = await interpret(
            q,
            async (): Promise<never> => {
              throw Error('unexpected lookup');
            },
            model.interpret,
            '2027-04-01',
          );
          await route.fulfill({ json });
        });
      }
      const button = (name: string): import('@playwright/test').Locator =>
        page.getByRole('button', { name, exact: true }).first();
      const send = async (message: string): Promise<void> => {
        const input = page.getByLabel('Your message');
        await input.fill(message);
        const plan = page.waitForResponse('**/api/plan');
        await input.press('Enter');
        await plan;
        await expect(button('Send')).toBeEnabled();
      };
      const all = async (): Promise<void> => {
        while (await button('Show more').count()) {
          const cards = page.locator('#current article');
          const before = await cards.count();
          await button('Show more').click();
          await expect.poll((): Promise<number> => cards.count()).toBeGreaterThan(before);
        }
      };
      await page.goto('/');
      await send('Group activity in Bonn on 17 April 2027 for six children aged eight');
      await expect(page.locator('#current article').first()).toBeVisible();
      await all();
      expect(offers.has('fixture:bonn:clay:party')).toBe(true);
      expect(offers.has('fixture:bonn:clay:group')).toBe(true);
      offers.clear();
      await send(excluded);
      await expect(button('No painting')).toBeVisible();
      await all();
      expect(offers.has('fixture:bonn:clay:party')).toBe(false);
      expect(offers.has('fixture:bonn:clay:group')).toBe(true);
      await send(excluded);
      expect(searches).toHaveLength(2);
      await send('2 April 2027');
      await expect.poll((): number => searches.length).toBe(3);
      await expect(button('Send')).toBeEnabled();
      await send(unavailable);
      await expect(page.locator('main')).toContainText('2 Apr 2027 unavailable');
      await expect(page.locator('main')).toContainText('Results for your previous search');
      await button('Choose another date').click();
      await page.keyboard.press('Escape');
      expect(searches).toHaveLength(3);
      await button('Choose another date').click();
      await page.getByLabel('Celebration date').fill('2027-04-03');
      await button('Done').click();
      await expect(button('Send')).toBeEnabled();
      await expect.poll((): number => searches.length).toBe(4);
      await expect(page.locator('#current')).not.toContainText('Results for your previous search');
      expect(JSON.parse(searches[3] ?? '{}').criteria.date).toBe('2027-04-03');
      const history = page
        .locator('details')
        .filter({ has: page.locator('summary').filter({ hasText: '2 Apr 2027' }) })
        .last();
      await history.locator('summary').click();
      const confirmation = page.waitForEvent('dialog');
      const restoring = history.getByRole('button', { name: 'Restore this search' }).click();
      const dialog = await confirmation;
      expect(dialog.message()).toContain('2 Apr 2027');
      await dialog.dismiss();
      await restoring;
      await expect(button('3 Apr 2027')).toBeVisible();
      expect(searches).toHaveLength(4);
      expect(sends).toBe(mode === 'recorded' ? 0 : 3);
    },
  );
}
test('chat failures preserve input and only temporary failures offer retry', async ({
  page,
}): Promise<void> => {
  await page.goto('/');
  const input = page.getByLabel('Your message');
  let calls = 0;
  for (const [code, label] of [
    ['input_limit', 'Shorten your message'],
    ['usage_limit', 'usage limit'],
    ['planning_unavailable', 'Chat unavailable'],
    ['unexpected', 'Chat unavailable'],
  ] as const) {
    await page.route(
      '**/api/plan',
      async (route): Promise<void> => {
        calls++;
        await route.fulfill({ status: 503, json: { code } });
      },
      { times: 1 },
    );
    await input.fill('Test message');
    await input.press('Enter');
    await expect(page.getByText(new RegExp(label))).toBeVisible();
    await expect(input).toHaveValue('Test message');
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(
      label === 'Chat unavailable' ? 1 : 0,
    );
  }
  await input.fill('x'.repeat(2001));
  await input.press('Enter');
  await expect(page.getByText(/Shorten your message/)).toBeVisible();
  expect(calls).toBe(4);
});
