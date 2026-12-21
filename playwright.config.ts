import { defineConfig, devices } from '@playwright/test';

// Local sem download de navegadores: PW_CHROME_PATH aponta para um Chrome instalado.
const chromeLocal = process.env.PW_CHROME_PATH ? { launchOptions: { executablePath: process.env.PW_CHROME_PATH } } : {};
const PORTA = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORTA}/`, trace: 'retain-on-failure', serviceWorkers: 'block', locale: 'pt-BR' },
  webServer: {
    // Build com Supabase fictício: toda chamada de rede é interceptada nos testes.
    command: `npx vite build --mode e2e && npx vite preview --port ${PORTA} --strictPort`,
    url: `http://localhost:${PORTA}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { VITE_SUPABASE_URL: 'https://supabase.teste.local', VITE_SUPABASE_ANON_KEY: 'chave-anon-de-teste', VITE_BASE: '/' },
  },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'], ...chromeLocal } },
    { name: 'iphone-13', use: { ...devices['iPhone 13'], ...(process.env.PW_CHROME_PATH ? { browserName: 'chromium', ...chromeLocal } : {}) } },
    ...(process.env.CI ? [{ name: 'android', use: { ...devices['Pixel 7'] } }] : []),
  ],
});
