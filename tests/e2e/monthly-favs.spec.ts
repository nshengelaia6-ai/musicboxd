import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const accounts = [
  {
    label: 'A',
    email: process.env.E2E_ACCOUNT_A_EMAIL,
    password: process.env.E2E_ACCOUNT_A_PASSWORD,
  },
  {
    label: 'B',
    email: process.env.E2E_ACCOUNT_B_EMAIL,
    password: process.env.E2E_ACCOUNT_B_PASSWORD,
  },
  {
    label: 'C',
    email: process.env.E2E_ACCOUNT_C_EMAIL,
    password: process.env.E2E_ACCOUNT_C_PASSWORD,
  },
];

const originalTrack = 'Get Lucky';
const replacementTrack = 'Instant Crush';
const updatedNote = 'updated monthly fav test';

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

async function addTrack(page: Page, query: string, note: string) {
  await page.getByRole('button', { name: 'Add monthly favorite 1' }).click();
  const search = page.getByPlaceholder('Search songs...');
  await search.fill(query);
  await page.getByText(query, { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 });
  // Click the result row itself; clicking its text can hit the overlapping search input in RN Web.
  await page.getByText(query, { exact: true }).first().locator('xpath=../..').dispatchEvent('click');

  await page.getByPlaceholder('Add a note about this song...').fill(note);
  await page.getByRole('button', { name: 'Save Favorite' }).click();
  await expect(page.getByRole('button', { name: 'Open monthly favorite 1' })).toBeVisible();
  await expect(page.getByText(query, { exact: true }).first()).toBeVisible();
}

async function removeFirstFavorite(page: Page) {
  await page.goto('/');
  const favoriteButton = page.getByRole('button', { name: 'Open monthly favorite 1' });
  if (await favoriteButton.count()) {
    await favoriteButton.click();
    await page.getByText('Remove song', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add monthly favorite 1' })).toBeVisible({ timeout: 15000 });
  }
}

test.describe('Monthly Favs - account isolation and lifecycle', () => {
  test('creates, edits, replaces, archives and removes a favorite without leaking it to other accounts', async ({ browser }) => {
    test.skip(
      accounts.some((account) => !account.email || !account.password),
      'Set E2E_ACCOUNT_A/B/C_EMAIL and E2E_ACCOUNT_A/B/C_PASSWORD in .env.test.'
    );

    test.setTimeout(240000);
    const sessions: { context: BrowserContext; page: Page }[] = [];
    let accountAFavoriteCreated = false;

    try {
      const accountA = await signIn(browser, accounts[0].email!, accounts[0].password!);
      sessions.push(accountA);

      // The current-month slots were confirmed empty before this test.
      await addTrack(accountA.page, originalTrack, 'initial monthly test note');
      accountAFavoriteCreated = true;

      // Edit the note without changing the selected track.
      await accountA.page.getByRole('button', { name: 'Open monthly favorite 1' }).click();
      await accountA.page.getByText('Edit', { exact: true }).click();
      await accountA.page.getByPlaceholder('Add a note about this song...').fill(updatedNote);
      await accountA.page.getByRole('button', { name: 'Save Changes' }).click();
      await expect(accountA.page.getByText(updatedNote, { exact: true }).first()).toBeVisible();

      // Replace the song in the same slot.
      await accountA.page.getByRole('button', { name: 'Open monthly favorite 1' }).click();
      await accountA.page.getByText('Replace song', { exact: true }).click();
      await accountA.page.getByPlaceholder('Search songs...').fill(replacementTrack);
      await accountA.page.getByText(replacementTrack, { exact: true }).first().waitFor({
        state: 'visible',
        timeout: 20000,
      });
      await accountA.page.getByText(replacementTrack, { exact: true }).first().locator('xpath=../..').dispatchEvent('click');
      await accountA.page.getByPlaceholder('Add a note about this song...').fill(updatedNote);
      await accountA.page.getByRole('button', { name: 'Save Favorite' }).click();
      await expect(accountA.page.getByText(replacementTrack, { exact: true }).first()).toBeVisible();

      // The archive must contain the replacement and its note for account A.
      await accountA.page.goto('/monthly-favs-archive');
      await expect(accountA.page.getByText(replacementTrack, { exact: true })).toBeVisible({
        timeout: 20000,
      });
      await expect(accountA.page.getByText(updatedNote, { exact: true })).toBeVisible();

      // Other accounts must not see account A's private archive entry.
      for (const account of accounts.slice(1)) {
        const session = await signIn(browser, account.email!, account.password!);
        sessions.push(session);
        await session.page.goto('/monthly-favs-archive');
        await expect(session.page.getByText('Your monthly favorites will appear here as you add them.')).toBeVisible({
          timeout: 20000,
        });
        await expect(session.page.getByText(replacementTrack, { exact: true })).toHaveCount(0);
      }

      // Remove the test favorite and verify the slot is empty again.
      await removeFirstFavorite(accountA.page);
      accountAFavoriteCreated = false;
    } finally {
      // Best-effort cleanup keeps the existing test accounts unchanged.
      if (accountAFavoriteCreated && sessions[0]) {
        await removeFirstFavorite(sessions[0].page).catch(() => {});
      }
      await Promise.all(sessions.map((session) => session.context.close()));
    }
  });
});
