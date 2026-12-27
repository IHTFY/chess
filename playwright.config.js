import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  use: { baseURL: 'http://127.0.0.1:7522' },
  webServer: {
    command: 'python3 -m http.server 7522 --bind 127.0.0.1 --directory site',
    url: 'http://127.0.0.1:7522',
    stderr: 'ignore',
    reuseExistingServer: !process.env.CI,
  },
});
