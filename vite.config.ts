import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Splitt — Split Any Bill',
          short_name: 'Splitt',
          description:
            'Snap a photo of any receipt, tap what you ordered, and share a crisp split breakdown in seconds.',
          theme_color: '#5E28D6',
          background_color: '#5E28D6',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/assets/aistudio/**', '**/Splitt.apk'],
          navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/Splitt\.apk$/],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets and compiled Splitt APK metadata into dist/ so
      // deployed production builds always resolve them reliably.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          const apkDist = path.resolve(__dirname, 'apk-dist', 'Splitt.apk');
          const distApk = path.resolve(distDir, 'Splitt.apk');
          let apkSizeBytes = 0;
          if (fs.existsSync(distDir) && fs.existsSync(apkDist)) {
            fs.copyFileSync(apkDist, distApk);
            apkSizeBytes = fs.statSync(distApk).size;
          }

          let versionCode = 1;
          let versionName = '1.0';
          const gradlePath = path.resolve(__dirname, 'android/app/build.gradle');
          if (fs.existsSync(gradlePath)) {
            const gradleContent = fs.readFileSync(gradlePath, 'utf8');
            const codeMatch = gradleContent.match(/versionCode\s+(\d+)/);
            const nameMatch = gradleContent.match(/versionName\s+"([^"]+)"/);
            if (codeMatch) versionCode = Number.parseInt(codeMatch[1], 10) || 1;
            if (nameMatch) versionName = nameMatch[1];
          }

          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.resolve(distDir, 'app-version.json'),
              JSON.stringify({
                versionCode,
                versionName,
                apkSizeBytes,
                apkAvailable: apkSizeBytes > 500_000,
                downloadPath: '/api/download-apk',
                releaseNotes:
                  'Built-in automatic APK updates, neon nebula receipt cards, and reliable Android download & share.',
              })
            );
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
