import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // GitHub Pages publica em /<repositorio>/; localmente, na raiz.
  const base = env.VITE_BASE ?? '/';
  return {
    base,
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icons/*.png', 'icons/*.svg'],
        manifest: {
          name: 'RDO Integrado',
          short_name: 'RDO',
          description: 'Relatório Diário de Obras de transmissão de energia',
          lang: 'pt-BR',
          theme_color: '#20364B',
          background_color: '#F1F5F9',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2,json}'],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          navigateFallback: 'index.html',
          // Dados do Supabase nunca são servidos do cache do service worker;
          // o armazenamento offline de dados será feito no IndexedDB (Etapa 4).
          runtimeCaching: [],
        },
      }),
    ],
    // Pacote único (~150 KB gzip): as telas precisam abrir sem internet.
    build: { sourcemap: true, target: 'es2022', chunkSizeWarningLimit: 900 },
  };
});
