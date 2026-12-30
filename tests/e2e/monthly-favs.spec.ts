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
const initialNote = 'initial monthly test note';
const updatedNote = 'updated monthly fav test';
const testNotes = [initialNote, updatedNote];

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

/**
 * Remove only a Monthly Fav created by this E2E test.
 * Never delete an arbitrary favorite or any historical archive entry.
 */
async function removeTestFavoriteIfPresent(page: Page) {
  await page.goto('/');
  const hasTestNote = await Promise.all(
    testNotes.map((note) => page.getByText(note, { exact: true }).count())
  );

  if (hasTestNote.every((count) => count === 0)) {
    return;
  }

  await page.getByRole('button', { name: 'Open monthly favorite 1' }).click();
  await page.getByText('Remove song', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add monthly favorite 1' })).toBeVisible({
    timeout: 15000,
  });
}

async function addTrack(page: Page, query: string, note: string) {
  await page.getByRole('button', { name: 'Add monthly favorite 1' }).click();
  const search = page.getByPlaceholder('Search songs...');
  await search.fill(query);
  const result = page.getByTestId('monthly-fav-search-result').filter({ hasText: query }).first();
  await expect(result).toBeVisible({ timeout: 20000 });
  await result.click();

  await page.getByPlaceholder('Add a note about this song...').fill(note);
  await page.getByRole('button', { name: 'Save Favorite' }).click();
  await expect(page.getByRole('button', { name: 'Open monthly favorite 1' })).toBeVisible();
  await expect(page.getByText(query, { exact: false }).first()).toBeVisible();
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

      // Recover safely from a leftover created by this same E2E test.
      await removeTestFavoriteIfPresent(accountA.page);
      await expect(accountA.page.getByRole('button', { name: 'Add monthly favorite 1' })).toBeVisible({
        timeout: 15000,
      });

      accountAFavoriteCreated = true;
      await addTrack(accountA.page, originalTrack, initialNote);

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
      const replacementResult = accountA.page
        .getByTestId('monthly-fav-search-result')
        .filter({ hasText: replacementTrack })
        .first();
      await expect(replacementResult).toBeVisible({ timeout: 20000 });
      await replacementResult.click();
      await accountA.page.getByPlaceholder('Add a note about this song...').fill(updatedNote);
      await accountA.page.getByRole('button', { name: 'Save Favorite' }).click();
      await expect(accountA.page.getByText(replacementTrack, { exact: false }).first()).toBeVisible();

      // The archive must contain the replacement and its note for account A.
      await accountA.page.goto('/monthly-favs-archive');
      await expect(accountA.page.getByText(replacementTrack, { exact: false }).first()).toBeVisible({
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

      await removeTestFavoriteIfPresent(accountA.page);
      accountAFavoriteCreated = false;
    } finally {
      try {
        if (accountAFavoriteCreated && sessions[0]) {
          // Do not hide cleanup failures; they must be visible in the test report.
          await removeTestFavoriteIfPresent(sessions[0].page);
        }
      } finally {
        await Promise.all(
          sessions.map((session) => session.context.close().catch(() => {}))
        );
      }
    }
  });
});
