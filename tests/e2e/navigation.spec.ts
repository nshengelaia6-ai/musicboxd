
import { expect, test } from '@playwright/test';

const email = process.env.E2E_TEST_EMAIL;
const password = process.env.E2E_TEST_PASSWORD;

test.describe('Main navigation', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!email || !password, 'Test credentials are missing');

    await page.goto('/auth');

    await page.getByPlaceholder('you@example.com').last().fill(email!);
    await page
      .getByPlaceholder('Enter your password', { exact: true })
      .last()
      .fill(password!);

    await page.getByTestId('auth-submit-button').click();

    await expect(
      page.getByRole('button', { name: 'For You' })
    ).toBeVisible({ timeout: 15000 });
  });

  test('opens For You', async ({ page }) => {
    await page.getByRole('button', { name: 'For You' }).click();
    await expect(page).toHaveURL(/\/(index)?$/);
  });

  test('opens Search', async ({ page }) => {
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page).toHaveURL(/\/search$/);
  });

  test('opens Shared', async ({ page }) => {
    await page.getByRole('button', { name: 'Shared' }).click();
    await expect(page).toHaveURL(/\/shared$/);
  });

  test('opens Activity', async ({ page }) => {
    await page.getByRole('button', { name: 'Activity' }).click();
    await expect(page).toHaveURL(/\/activity$/);
  });

  test('switches between all Activity tabs', async ({ page }) => {
    await page.getByRole('button', { name: 'Activity' }).click();
    await expect(page).toHaveURL(/\/activity$/);

    for (const tab of ['Friends', 'Incoming', 'You']) {
      await page.getByText(tab, { exact: true }).click();
      await expect(page.getByText(tab, { exact: true })).toBeVisible();
      await expect(page.getByText('Could not load activity. Please try again.')).toHaveCount(0);
    }
  });

  test('opens Profile', async ({ page }) => {
    await page.getByRole('button', { name: 'Profile' }).click();
    await expect(page).toHaveURL(/\/profile$/);
  });
});
