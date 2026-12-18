import { test, expect } from '@playwright/test';

let unexpected: string[];
test.beforeEach(async ({page,baseURL}) => {
  unexpected = [];
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === baseURL) return route.continue();
    unexpected.push(route.request().resourceType());
    return route.abort();
  });
});
test.afterEach(() => { expect(unexpected).toEqual([]); });

test('shell reaches real test database through proxy', async ({page}) => {
  const calls: string[] = [];
  page.on('request', r => { if (r.url().endsWith('/health/ready')) calls.push(r.method()); });
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'HappyKid'})).toBeVisible();
  await expect(page.getByText('Internal fixture demo')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('System ready');
  expect(calls).toEqual(['GET']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('loading, failed responses and explicit retry', async ({page}) => {
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/health/ready', async route => {
    count++;
    if (count === 1) {
      await gate;
      return route.fulfill({status:503, json:{status:'unavailable',providerMode:'fixture'}});
    }
    if (count === 2) return route.fulfill({json:{status:'bad'}});
    if (count === 3) return route.abort();
    return route.continue();
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('status')).toContainText('Checking connection');
  await expect(page.getByRole('button')).toBeDisabled();
  release();
  for (let i=1;i<=3;i++) {
    await expect(page.getByRole('status')).toContainText('Connection unavailable');
    expect(count).toBe(i);
    await page.getByRole('button',{name:'Retry'}).click();
    await expect.poll(() => count).toBe(i+1);
  }
  await expect(page.getByRole('status')).toContainText('System ready');
});
