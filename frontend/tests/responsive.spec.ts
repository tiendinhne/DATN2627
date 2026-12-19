import { expect, test, type Page } from '@playwright/test';
import { mockAuthenticatedRoomApi } from './helpers/room-api.js';

const routes = [
  { path: '/', heading: 'Learn together.' },
  { path: '/login', heading: 'Đăng nhập vào tài khoản' },
  { path: '/register', heading: 'Tạo tài khoản mới' },
  { path: '/forgot-password', heading: 'Quên mật khẩu?' },
] as const;

const viewports = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

function captureRuntimeErrors(page: Page) {
  const errors: string[] = [];

  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    const text = message.text();
    const isExpectedAuthRefresh =
      message.type() === 'error' &&
      message.location().url.includes('/auth/refresh');
    const isExpectedSocketFailure =
      message.type() === 'error' && text.includes('WebSocket connection');

    if (
      message.type() === 'error' &&
      !isExpectedAuthRefresh &&
      !isExpectedSocketFailure
    ) {
      errors.push(text);
    }
  });

  return errors;
}

async function assertResponsive(page: Page, runtimeErrors: string[]) {
  await assertNoUnexpectedScroll(page);
  expect(runtimeErrors).toEqual([]);
}

async function assertNoUnexpectedScroll(page: Page) {
  const scroll = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
    body: document.body.scrollWidth > document.body.clientWidth,
  }));

  expect(scroll).toEqual({ document: false, body: false });
}

for (const viewport of viewports) {
  test.describe(`${viewport.name} responsive`, () => {
    test.use({ viewport });

    for (const route of routes) {
      test(`${route.path} không tràn ngang và không có lỗi runtime`, async ({
        page,
      }) => {
        const runtimeErrors = captureRuntimeErrors(page);

        await page.goto(route.path);
        await expect(
          page.getByRole('heading', { level: 1 }),
        ).toContainText(route.heading);

        await assertResponsive(page, runtimeErrors);
      });
    }

    test('Không xuất hiện scroll ngoài ý muốn', async ({ page }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { level: 1 }),
      ).toContainText('Learn together.');

      await assertNoUnexpectedScroll(page);
    });

    if (viewport.name === 'mobile') {
      test('Thành viên rời phòng - nút không bị cắt', async ({ page }) => {
        const runtimeErrors = captureRuntimeErrors(page);
        await mockAuthenticatedRoomApi(page, 'MEMBER');

        await page.goto('/rooms/room-1');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(
          'Phòng kiểm thử',
        );
        await page.getByRole('button', { name: 'Thao tác phòng' }).click();

        const leaveButton = page
          .locator('.room-actions-menu')
          .getByRole('button', { name: 'Rời khỏi phòng' });
        await expect(leaveButton).toBeVisible();

        const box = await leaveButton.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);

        const isNotClipped = await leaveButton.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return hit === element || element.contains(hit);
        });
        expect(isNotClipped).toBe(true);
        await assertResponsive(page, runtimeErrors);
      });
    }
  });
}
