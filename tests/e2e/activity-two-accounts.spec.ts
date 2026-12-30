import { expect, test, type Browser, type Page } from '@playwright/test';

const accounts = [
  {
    username: process.env.E2E_ACCOUNT_A_USERNAME || 'nini.archive',
    email: process.env.E2E_ACCOUNT_A_EMAIL,
    password: process.env.E2E_ACCOUNT_A_PASSWORD,
  },
  {
    username: process.env.E2E_ACCOUNT_B_USERNAME || 'lizzy.mp3',
    email: process.env.E2E_ACCOUNT_B_EMAIL,
    password: process.env.E2E_ACCOUNT_B_PASSWORD,
  },
  {
    username: process.env.E2E_ACCOUNT_C_USERNAME || 'ani.wav',
    email: process.env.E2E_ACCOUNT_C_EMAIL,
    password: process.env.E2E_ACCOUNT_C_PASSWORD,
  },
];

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
  const cleanUsername = username.replace(/^@/, '');
  const search = page.getByLabel('Search usernames');
  await search.fill(cleanUsername);
  await expect(page.getByText(cleanUsername, { exact: true })).toBeVisible({ timeout: 15000 });

  const button = page.getByRole('button', { name: /^(Follow|Following)$/ }).last();
  const currentlyFollowing = (await button.innerText()).trim() === 'Following';
  if (currentlyFollowing !== shouldFollow) {
    await button.click();
    await expect(button).toHaveText(shouldFollow ? 'Following' : 'Follow', { timeout: 10000 });
  }
}

async function isFollowing(page: Page, username: string) {
  await page.goto('/find-people');
  const cleanUsername = username.replace(/^@/, '');
  await page.getByLabel('Search usernames').fill(cleanUsername);
  await expect(page.getByText(cleanUsername, { exact: true })).toBeVisible({ timeout: 15000 });
  const button = page.getByRole('button', { name: /^(Follow|Following)$/ }).last();
  return (await button.innerText()).trim() === 'Following';
}

async function expectIncoming(page: Page, username: string) {
  await page.goto('/activity');
  await page.getByText('Incoming', { exact: true }).click();
  const escapedUsername = username.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
  await expect(
    page.getByRole('button', { name: new RegExp("Open .*" + escapedUsername + ".*'s profile", 'i') })
  ).toBeVisible({ timeout: 20000 });
}

async function expectIncomingAfterFollow(page: Page, username: string) {
  const escapedUsername = username.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
  const incomingUser = page.getByRole('button', {
    name: new RegExp("Open .*" + escapedUsername + ".*'s profile", 'i'),
  });

  // Give the open Incoming tab time to receive the Realtime event first.
  try {
    await expect(incomingUser).toBeVisible({ timeout: 5000 });
    return;
  } catch {
    // If Realtime delivery is delayed, verify the persisted relationship after reload.
  }

  await expect.poll(
    async () => {
      await page.goto('/activity');
      await page.getByText('Incoming', { exact: true }).click();
      return incomingUser.isVisible();
    },
    { timeout: 25000, intervals: [1000, 2000, 3000] }
  ).toBe(true);
}

test.describe('Activity - three existing test accounts', () => {
  test('all account pairs follow each other and appear in Activity', async ({ browser }) => {
    test.skip(
      accounts.some((account) => !account.email || !account.password),
      'Set E2E_ACCOUNT_A/B/C_EMAIL and E2E_ACCOUNT_A/B/C_PASSWORD in .env.test.'
    );

    test.setTimeout(240000);
    const sessions = [];
    const originalFollows = new Map<string, boolean>();

    try {
      for (const account of accounts) {
        sessions.push(await signIn(browser, account.email!, account.password!));
      }

      // Snapshot every directed relationship so the test can restore the original state.
      for (let i = 0; i < accounts.length; i += 1) {
        for (let j = 0; j < accounts.length; j += 1) {
          if (i === j) continue;
          const key = `${i}->${j}`;
          originalFollows.set(key, await isFollowing(sessions[i].page, accounts[j].username));
        }
      }

      // Exercise each unique pair in both directions, then verify Incoming and Friends.
      for (let i = 0; i < accounts.length; i += 1) {
        for (let j = i + 1; j < accounts.length; j += 1) {
          const sender = sessions[i].page;
          const receiver = sessions[j].page;
          const senderName = accounts[i].username.replace(/^@/, '');
          const receiverName = accounts[j].username.replace(/^@/, '');

          await setFollowing(sender, receiverName, false);
          await setFollowing(receiver, senderName, false);

          // Open Incoming before creating the follow to check the live update.
          await receiver.goto('/activity');
          await receiver.getByText('Incoming', { exact: true }).click();
          await setFollowing(sender, receiverName, true);

          await expectIncomingAfterFollow(receiver, senderName);

          await setFollowing(receiver, senderName, true);
          await expectIncoming(sender, receiverName);

          await sender.goto('/activity');
          await sender.getByText('Friends', { exact: true }).click();
          await expect(sender.getByText('Could not load activity. Please try again.')).toHaveCount(0);
        }
      }
    } finally {
      // Restore every relationship even if an assertion fails.
      for (let i = 0; i < accounts.length; i += 1) {
        for (let j = 0; j < accounts.length; j += 1) {
          if (i === j) continue;
          const original = originalFollows.get(`${i}->${j}`);
          if (original === undefined || !sessions[i]) continue;
          await setFollowing(sessions[i].page, accounts[j].username, original).catch(() => {});
        }
      }
      await Promise.all(sessions.map((session) => session.context.close()));
    }
  });
});
