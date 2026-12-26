import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// The browser itself refuses every connection except to this app's own files.
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Loopback only: other machines cannot open the app. The browser ties saved data to this exact
// address, so changing the host name or the port would hide existing data.
const LOCAL_ONLY = {host: 'localhost', port: 3000, strictPort: true};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: {'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY},
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
  worker: {format: 'es'},
  server: LOCAL_ONLY,
  preview: LOCAL_ONLY,
});
