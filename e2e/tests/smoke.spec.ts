import { test, expect } from '@playwright/test';

test('login, view SIMULATED FUNDS badge, and load dashboard', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText('SIMULATED FUNDS')).toBeVisible();
  await page.getByLabel('Email').fill('alice@fincore.test');
  await page.getByLabel('Password').fill('DemoPass123!');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Wallets' })).toBeVisible();
  await expect(page.getByText('USD')).toBeVisible();
});
