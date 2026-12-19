import { expect, test } from '@playwright/test';
import { mockAuthenticatedRoomApi } from './helpers/room-api.js';

test.describe('Chức năng phòng', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Tạo phòng mới', async ({ page }) => {
    await mockAuthenticatedRoomApi(page);

    await page.goto('/rooms');
    await page.getByRole('button', { name: 'Tạo phòng mới' }).click();
    await page.getByLabel('Tên phòng').fill('Phòng functional');
    await page.getByLabel('Mô tả').fill('Mô tả kiểm thử chức năng.');
    await page.getByRole('button', { name: 'Tạo phòng', exact: true }).click();

    await expect(page).toHaveURL(/\/rooms\/room-1$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Phòng functional',
    );
  });

  test('Thêm thành viên vào phòng', async ({ page }) => {
    await mockAuthenticatedRoomApi(page);

    await page.goto('/rooms/room-1');
    await page.getByRole('button', { name: 'Thao tác phòng' }).click();
    await page
      .locator('.room-actions-menu')
      .getByRole('button', { name: 'Mời thành viên' })
      .click();
    await page
      .getByPlaceholder('Nhập email hoặc username...')
      .fill('member');
    await page.getByRole('button', { name: /Thành viên Test/ }).click();
    await page.getByRole('button', { name: 'Gửi lời mời' }).click();

    await expect(page.locator('.room-toast')).toContainText(
      'Đã thêm member@example.com vào phòng.',
    );
  });

  test('Xóa phòng', async ({ page }) => {
    await mockAuthenticatedRoomApi(page);

    await page.goto('/rooms/room-1');
    await page.getByRole('button', { name: 'Thao tác phòng' }).click();
    await page.getByRole('button', { name: 'Xóa phòng', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Xóa phòng vĩnh viễn?' }),
    ).toBeVisible();
    await page
      .locator('.common-modal-panel')
      .getByRole('button', { name: 'Xóa phòng', exact: true })
      .click();

    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('Tham gia phòng', async ({ page }) => {
    await mockAuthenticatedRoomApi(page);

    await page.goto('/rooms');
    await page.getByRole('button', { name: 'Tham gia phòng' }).click();
    await page.getByLabel('Mã phòng').fill('JOIN0002');
    await page.getByRole('button', { name: 'Tham gia', exact: true }).click();

    await expect(page).toHaveURL(/\/rooms\/room-2$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Phòng đã tham gia',
    );
  });

  test('Thành viên rời phòng', async ({ page }) => {
    await mockAuthenticatedRoomApi(page, 'MEMBER');

    await page.goto('/rooms/room-1');
    await page.getByRole('button', { name: 'Thao tác phòng' }).click();
    await page
      .locator('.room-actions-menu')
      .getByRole('button', { name: 'Rời khỏi phòng' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Rời khỏi phòng?' }),
    ).toBeVisible();

    const leaveRequest = page.waitForRequest(
      (request) =>
        request.method() === 'DELETE' &&
        new URL(request.url()).pathname === '/rooms/room-1/members/me',
    );
    await page
      .locator('.common-modal-panel')
      .getByRole('button', { name: 'Rời khỏi phòng', exact: true })
      .click();
    await leaveRequest;

    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
