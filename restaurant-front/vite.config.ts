import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // App instalable que abre sin señal. El service worker guarda la app (no
    // los datos: esos los guarda TanStack Query en `lib/persistencia.ts`) y
    // las fotos ya vistas. Se actualiza sola al publicar una versión nueva.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'pwa/apple-180.png'],
      manifest: {
        name: 'Talva',
        short_name: 'Talva',
        description: 'Mesas, pedidos y cocina de tu restaurante.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#1f3a32',
        background_color: '#f7f4ec',
        icons: [
          { src: '/pwa/icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa/icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/pwa/mask-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // Lo que no es la app: la API, las imágenes de Laravel, el WebSocket
        // de Reverb, la salud y la documentación van siempre a la red.
        navigateFallbackDenylist: [/^\/api\//, /^\/storage\//, /^\/app\//, /^\/up$/, /^\/docs/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Fotos de platos y logos: la carta abre sin señal con las que ya vio.
            urlPattern: ({ url }) => url.pathname.startsWith('/storage/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'imagenes',
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    // `PORT` lo pone quien lanza la vista previa cuando el 5173 está ocupado.
    port: Number(process.env.PORT) || 5173,
    proxy: {
      // Evita CORS en desarrollo: el front llama a /api y Vite lo reenvía.
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      // La salud de Laravel: con ella se sabe si el servidor volvió.
      '/up': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      // Imágenes de productos y logos servidas por Laravel.
      '/storage': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
