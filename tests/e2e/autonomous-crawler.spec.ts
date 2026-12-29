
import { test, expect, type Page } from '@playwright/test';

const routes = [
  '/',
  '/search',
  '/shared',
  '/activity',
  '/profile',
  '/browse',
  '/artists',
  '/songs',
  '/reviews',
  '/lists',
  '/diary',
  '/likes',
  '/wanttolisten',
  '/friends-reviews',
  '/friends-lists',
  '/friends-music',
  '/friends-monthly-favs',
  '/find-people',
  '/followers',
  '/following',
  '/notifications',
  '/monthly-favs-archive',
  '/privacy',
  '/terms',
  '/customize',
  '/privacy-settings',
];

const errors: string[] = [];

async function monitorPage(page: Page, agent: string) {
  page.on('pageerror', error => {
    errors.push(`[${agent}] JS: ${error.message}`);
  });

  page.on('console', message => {
    if (message.type() === 'error') {
      const location = message.location();
      errors.push(
        `[${agent}] URL: ${page.url()} | Console: ${message.text()} | Source: ${location.url}:${location.lineNumber}:${location.columnNumber}`
      );
    }
  });

  page.on('requestfailed', request => {
    errors.push(
      `[${agent}] Network: ${request.method()} ${request.url()} - ${request.failure()?.errorText}`
    );
  });
}

test.describe('Musicboxd Autonomous QA Crawler', () => {
  test('Agent 1 - discovers and checks public routes', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await monitorPage(page, 'Agent 1');

    for (const route of routes) {
      await test.step(`Visit ${route}`, async () => {
        const response = await page.goto(route, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        }).catch(() => null);

        console.log(
          `[Agent 1] ${route} => ${response?.status() ?? 'NO RESPONSE'}`
        );

        await expect(page.locator('body')).toBeVisible();
      });
    }

    await context.close();
  });

  test('Agent 2 - checks main navigation and interactive controls', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await monitorPage(page, 'Agent 2');

    await page.goto('/auth');

    const email = process.env.E2E_TEST_EMAIL;
    const password = process.env.E2E_TEST_PASSWORD;

    if (email && password) {
      await page.getByPlaceholder('you@example.com').last().fill(email);
      await page
        .getByPlaceholder('Enter your password', { exact: true })
        .last()
        .fill(password);

      await page.getByTestId('auth-submit-button').click();

      await expect(
        page.getByRole('button', { name: 'For You' })
      ).toBeVisible({ timeout: 20000 });

      for (const name of ['For You', 'Search', 'Shared', 'Activity', 'Profile']) {
        await test.step(`Click ${name}`, async () => {
          await page.getByRole('button', { name }).click();
          await page.waitForTimeout(1000);
          console.log(`[Agent 2] Clicked ${name}: ${page.url()}`);
        });
      }
    } else {
      console.log('[Agent 2] Skipped login: test credentials unavailable');
    }

    await context.close();
  });

  test('Agent 3 - checks page stability and reports errors', async ({ page }) => {
    await monitorPage(page, 'Agent 3');

    await page.goto('/auth');

    await expect(page.locator('body')).toBeVisible();

    const buttons = page.getByRole('button');
    const count = await buttons.count();

    console.log(`[Agent 3] Auth screen buttons found: ${count}`);

    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);

      if (await button.isVisible().catch(() => false)) {
        console.log(
          `[Agent 3] Button ${i + 1}: ${await button.innerText().catch(() => 'Unnamed')}`
        );
      }
    }
  });

  test.afterAll(() => {
    console.log('\n========== MUSICBOXD QA REPORT ==========');
    console.log(`Total captured errors: ${errors.length}`);

    errors.forEach((error, index) => {
      console.log(`${index + 1}. ${error}`);
    });

    console.log('=========================================\n');
  });
});
