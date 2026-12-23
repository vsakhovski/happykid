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
  await click('Close');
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
  await expect(compare.getByText('Draft enquiry', { exact: true })).toHaveCount(3);
  expect(requests.length).toBe(count + 1);
  expect(await compare.evaluate((el): boolean => el.scrollWidth <= el.clientWidth)).toBe(true);
  await compare.getByText('Draft enquiry', { exact: true }).first().click();
  const draft = page.getByRole('dialog', { name: 'Venue enquiry' });
  const body = draft.getByLabel('Message', { exact: true });
  await expect(body).toHaveValue(/6 children.*7–10.*4 adults/);
  await expect(body).toHaveValue(/cake/);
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
  await details.getByText('Compare', { exact: true }).click();
  const compare = page.getByRole('dialog', { name: 'Compare activities' });
  await expect(compare.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await compare.getByRole('checkbox', { checked: false }).first().check();
  await compare.getByText('Compare selected (2)').click();
  await expect(compare.getByText('Draft enquiry')).toHaveCount(2);
  await page.keyboard.press('Escape');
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
  await expect(cards.filter({ hasText: 'Puzzle workshop' })).toHaveCount(1);
  await expect(cards.first()).not.toContainText('Puzzle workshop');
  await send('she likes to solve problems');
  await expect(cards.first()).toContainText('Puzzle workshop');
  await expect(page.locator('footer')).not.toContainText('Search paused');
  await expect(current).toContainText('puzzles');
  expect(searches).toHaveLength(2);
  expect(JSON.parse(searches[1] ?? '{}').criteria).toEqual({
    ...JSON.parse(searches[0] ?? '{}').criteria,
    interests: [{ value: 'puzzles', strength: 'preferred' }],
  });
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
  await expect(page.locator('main')).toContainText('counted 5 children including your daughter');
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
  await expect(page.locator('main')).toContainText('Bonn.');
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
  await expect(loading).toContainText('Reading your plans');
  expect(
    await loading.evaluate((el): boolean => {
      const box = el.getBoundingClientRect();
      return (
        Math.abs(box.x + box.width / 2 - innerWidth / 2) < 1 &&
        Math.abs(box.y + box.height / 2 - innerHeight / 2) < 1
      );
    }),
  ).toBe(true);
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
  await click('Compare activities');
  const sheet = page.getByRole('dialog', { name: 'Compare activities' });
  await sheet.getByText('Change activities').click();
  const checked = sheet.getByRole('checkbox', { checked: true });
  await expect(checked).toHaveCount(3);
  await checked.first().uncheck();
  await checked.first().uncheck();
  await sheet.getByRole('checkbox', { name: /Paint a pottery keepsake/ }).check();
  await sheet.getByText('Compare selected (2)').click();
  await expect(sheet).toContainText('Specify Adults attending');
  await expect(sheet).not.toContainText('Specify Budget');
});
