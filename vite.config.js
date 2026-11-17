import os from 'os';
import { resolve } from 'path';
import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import QRCode from 'qrcode';

function getLanIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

function trackerQrPlugin() {
  return {
    name: 'tracker-qr-plugin',
    configureServer(server) {
      const getTrackerUrl = () => {
        const port = server.config.server.port || 3000;
        const protocol = server.config.server.https ? 'https' : 'http';
        const ips = getLanIPv4Addresses();
        const host = ips[0] || 'localhost';
        return {
          url: `${protocol}://${host}:${port}/src/tracker/index.html`,
          ips
        };
      };

      server.middlewares.use('/__tracker-info', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(getTrackerUrl()));
      });

      server.httpServer?.once('listening', () => {
        const { url } = getTrackerUrl();
        QRCode.toString(url, { type: 'terminal', small: true }, (err, qr) => {
          if (err) return;
          console.log(`\n[Head Tracker] Scan QR on your phone:\n${qr}  ${url}\n`);
        });
      });
    }
  };
}

export default defineConfig({
  plugins: [basicSsl(), trackerQrPlugin()],
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        editor: resolve(__dirname, 'src/editor/index.html'),
        player: resolve(__dirname, 'src/player/index.html'),
        tracker: resolve(__dirname, 'src/tracker/index.html')
      }
    }
  },
  server: {
    host: true,
    port: 3000,
    open: '/src/editor/index.html',
    proxy: {
      '/ws': {
        target: 'ws://localhost:8080',
        ws: true
      }
    }
  }
});
