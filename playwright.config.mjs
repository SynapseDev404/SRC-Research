import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    timeout: 180000,
    use: { launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } }
});
