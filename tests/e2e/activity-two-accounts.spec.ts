import { expect, test, type Browser, type Page } from '@playwright/test';

const accountA = {
  username: process.env.E2E_ACCOUNT_A_USERNAME || 'nini.archive',
  email: process.env.E2E_ACCOUNT_A_EMAIL,
  password: process.env.E2E_ACCOUNT_A_PASSWORD,
};
const accountB = {
  username: process.env.E2E_ACCOUNT_B_USERNAME || 'lizzy.mp3',
  email: process.env.E2E_ACCOUNT_B_EMAIL,
  password: process.env.E2E_ACCOUNT_B_PASSWORD,
};

async function signIn(browser: Browser, email: string, password: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/auth');
  await page.getByPlaceholder('you@example.com').last().fill(email);
  await page.getByPlaceholder('Enter your password', { exact: true }).last().fill(password);
  await page.getByTestId('auth-submit-button').click();
  await expect(page.getByRole('button', { name: 'For You' })).toBeVisible({ timeout: 20000 });
  return { context, page };
}

async function setFollowing(page: Page, username: string, shouldFollow: boolean) {
  await page.goto('/find-people');
  const search = page.getByLabel('Search usernames');
  await search.fill(username.replace(/^@/, ''));
  await expect(page.getByText(username.replace(/^@/, ''), { exact: true })).toBeVisible({ timeout: 15000 });

  const button = page.getByRole('button', { name: /^(Follow|Following)$/ }).last();
  const currentlyFollowing = (await button.innerText()).trim() === 'Following';
  if (currentlyFollowing !== shouldFollow) {
    await button.click();
    await expect(button).toHaveText(shouldFollow ? 'Following' : 'Follow', { timeout: 10000 });
  }
}

async function expectIncoming(page: Page, username: string) {
  await page.goto('/activity');
  await page.getByText('Incoming', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: new RegExp(`Open .*${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*'s profile`, 'i') })
  ).toBeVisible({ timeout: 20000 });
}

test.describe('Activity - two real test accounts', () => {
  test('follows appear in Incoming Activity and update live', async ({ browser }) => {
    test.skip(
      !accountA.email || !accountA.password || !accountB.email || !accountB.password,
      'Set E2E_ACCOUNT_A_EMAIL/PASSWORD and E2E_ACCOUNT_B_EMAIL/PASSWORD in .env.test.'
    );

    test.setTimeout(120000);
    const a = await signIn(browser, accountA.email!, accountA.password!);
    const b = await signIn(browser, accountB.email!, accountB.password!);

    // Save and restore the original relationships so the test is repeatable.
    await a.page.goto('/find-people');
    await a.page.getByLabel('Search usernames').fill(accountB.username.replace(/^@/, ''));
    await expect(a.page.getByText(accountB.username.replace(/^@/, ''), { exact: true })).toBeVisible();
    const aToBWasFollowing = (await a.page.getByRole('button', { name: /^(Follow|Following)$/ }).last().innerText()).trim() === 'Following';

    await b.page.goto('/find-people');
    await b.page.getByLabel('Search usernames').fill(accountA.username.replace(/^@/, ''));
    await expect(b.page.getByText(accountA.username.replace(/^@/, ''), { exact: true })).toBeVisible();
    const bToAWasFollowing = (await b.page.getByRole('button', { name: /^(Follow|Following)$/ }).last().innerText()).trim() === 'Following';

    try {
      // Start listening before the new follow is created to verify Realtime refresh.
      await b.page.goto('/activity');
      await b.page.getByText('Incoming', { exact: true }).click();

      await setFollowing(a.page, accountB.username, false);
      await setFollowing(b.page, accountA.username, false);
      await setFollowing(a.page, accountB.username, true);

      await expect(
        b.page.getByRole('button', {
          name: new RegExp(`Open .*${accountA.username.replace(/^@/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*'s profile`, 'i'),
        })
      ).toBeVisible({ timeout: 20000 });

      await setFollowing(b.page, accountA.username, true);
      await expectIncoming(a.page, accountB.username.replace(/^@/, ''));

      // Both users now follow one another; Friends and Incoming tabs must remain loadable.
      await a.page.goto('/activity');
      await a.page.getByText('Friends', { exact: true }).click();
      await expect(a.page.getByText('Could not load activity. Please try again.')).toHaveCount(0);
    } finally {
      await setFollowing(a.page, accountB.username, aToBWasFollowing).catch(() => {});
      await setFollowing(b.page, accountA.username, bToAWasFollowing).catch(() => {});
      await a.context.close();
      await b.context.close();
    }
  });
});
