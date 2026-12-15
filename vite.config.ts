import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const targetOrigin = 'http://127.0.0.1:4387';
const devHost = '127.0.0.1:5173';

export default defineConfig({
  root: fileURLToPath(new URL('./web', import.meta.url)),
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: targetOrigin,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (proxyReq, request) => {
            // Only translate the dev UI's own origin. Other origins must still fail the API check.
            const { host, origin } = request.headers;
            if (host !== devHost || (origin !== undefined && origin !== 'http://' + devHost)) {
              proxyReq.setHeader('origin', 'null');
            } else if (origin) {
              proxyReq.setHeader('origin', targetOrigin);
            }
          });
        },
      },
    },
  },
});
