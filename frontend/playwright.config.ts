
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',

  fullyParallel: false,
  workers: 1,

  timeout: 30_000,
  retries: 0,

  reporter: [
    ['list'],
    ['html', { open: 'never' }],
  ],

  use: {
    // Frontend đang chạy trong Docker ở port 3000
    baseURL: 'http://localhost:3000',

    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },

  // Không cần webServer vì Docker Compose đã chạy Frontend
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
});
