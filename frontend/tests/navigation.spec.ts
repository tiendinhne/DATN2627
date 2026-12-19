import { expect, test } from '@playwright/test';

test('Điều hướng từ landing đến trang đăng nhập', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Learn together.',
  );

  await page
    .locator('.landing-nav')
    .getByRole('button', { name: 'Đăng nhập', exact: true })
    .click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào tài khoản' }),
  ).toBeVisible();
});

test('Điều hướng giữa đăng nhập, đăng ký và khôi phục mật khẩu', async ({
  page,
}) => {
  await page.goto('/login');

  await page.getByRole('button', { name: 'Đăng ký ngay' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(
    page.getByRole('heading', { name: 'Tạo tài khoản mới' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole('button', { name: 'Quên mật khẩu?' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(
    page.getByRole('heading', { name: 'Quên mật khẩu?' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('Route protected chuyển về login và giữ returnUrl', async ({ page }) => {
  await page.goto('/dashboard');

  await expect(page).toHaveURL(/\/login\?returnUrl=/);
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào tài khoản' }),
  ).toBeVisible();

  const returnUrl = new URL(page.url()).searchParams.get('returnUrl');
  expect(returnUrl).toBe('/dashboard');
});
