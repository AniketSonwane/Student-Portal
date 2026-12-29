import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'portal-local-api',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');
      for (const [key, value] of Object.entries(env)) process.env[key] ??= value;
      server.middlewares.use('/api/admin-proxy', async (req,res) => {
        try {
          const { handlePortal } = await server.ssrLoadModule('/netlify/functions/admin-proxy.ts');
          const parts: Buffer[] = [];
          for await (const part of req) parts.push(part);
          const result = await handlePortal({httpMethod:req.method,headers:req.headers,
            queryStringParameters:Object.fromEntries(new URL(req.url || '/', 'http://localhost').searchParams),
            body:Buffer.concat(parts).toString()});
          res.writeHead(result.statusCode,result.headers);
          res.end(result.body);
        } catch {
          res.writeHead(500);
          res.end('Unable to load portal API');
        }
      });
    }
  }, {
    name: 'portal-cache-version',
    apply: 'build',
    writeBundle({dir}) {
      const file = path.resolve(dir || 'dist', 'sw.js');
      fs.writeFileSync(file, fs.readFileSync(file,'utf8').replace('__BUILD__', Date.now().toString(36)));
    },
  }],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' },
    port: 3000,
    host: 'localhost',
    open: false,
    proxy: {
      '/api/sheets-proxy': {
        target: 'https://docs.google.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/sheets-proxy/, ''),
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
