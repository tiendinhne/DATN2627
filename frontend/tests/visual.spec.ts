import { expect, test } from '@playwright/test';

test.describe('Visual regression desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Landing page', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1 }),
    ).toContainText('Learn together.');

    await expect(page).toHaveScreenshot('landing-desktop.png', {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.005,
    });
  });

  test('Trang đăng nhập', async ({ page }) => {
    await page.goto('/login');
    await expect(
      page.getByRole('heading', { name: 'Đăng nhập vào tài khoản' }),
    ).toBeVisible();

    await expect(page).toHaveScreenshot('login-desktop.png', {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.005,
    });
  });
});

test.describe('Visual regression mobile', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('Landing page', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1 }),
    ).toContainText('Learn together.');

    await expect(page).toHaveScreenshot('landing-mobile.png', {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.005,
    });
  });

  test('Trang đăng nhập', async ({ page }) => {
    await page.goto('/login');
    await expect(
      page.getByRole('heading', { name: 'Đăng nhập vào tài khoản' }),
    ).toBeVisible();

    await expect(page).toHaveScreenshot('login-mobile.png', {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.005,
    });
  });
});
