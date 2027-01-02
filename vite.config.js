import fs from 'fs';
import os from 'os';
import { spawn } from 'child_process';
import { resolve, join } from 'path';
import { defineConfig, loadEnv } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import QRCode from 'qrcode';
import { bin as cloudflaredBin, install as installCloudflared } from 'cloudflared';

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

function pcmBufferToWavBuffer(pcmBuf, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const dataSize = pcmBuf.length;
  const header = Buffer.alloc(44);
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuf]);
}

function ensureWavBuffer(rawBuf, mimeType = '') {
  if (
    rawBuf.length >= 12 &&
    rawBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return rawBuf;
  }
  const match = String(mimeType).match(/rate=(\d+)/i);
  const sampleRate = match ? parseInt(match[1], 10) : 24000;
  return pcmBufferToWavBuffer(rawBuf, sampleRate, 1, 16);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        rejectBody(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch (err) {
        rejectBody(err);
      }
    });
    req.on('error', rejectBody);
  });
}

function geminiTtsPlugin(env) {
  const getEnvApiKey = () => env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';

  return {
    name: 'gemini-tts-plugin',
    configureServer(server) {
      server.middlewares.use('/__tts/status', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          serverAvailable: true,
          hasEnvKey: Boolean(getEnvApiKey())
        }));
      });

      server.middlewares.use('/__tts/generate', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }

        try {
          const body = await readJsonBody(req);
          const apiKey = String(body.apiKey || getEnvApiKey() || '').trim();
          if (!apiKey) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: false,
              error: 'Missing Gemini API key. Set GEMINI_API_KEY in .env or enter it in the TTS API Key field.'
            }));
            return;
          }

          const cleanText = String(body.text || '').trim();
          const cleanStyle = String(body.style || '').trim();
          const prompt = String(body.prompt || cleanText).trim();
          if (!prompt) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'TTS prompt text is empty.' }));
            return;
          }

          const voice = String(body.voice || 'Kore');
          const model = String(body.model || 'gemini-2.5-flash-preview-tts');
          const safeId = String(body.cueId || `tts_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');

          const isGemini38 = model.toLowerCase().includes('3.8') && cleanText;
          const contents = isGemini38
            ? [{
                role: 'user',
                parts: [{
                  text: cleanText,
                  ...(cleanStyle ? { speech_metadata: { style: cleanStyle } } : {})
                }]
              }]
            : [{ parts: [{ text: prompt }] }];

          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const geminiResp = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey
            },
            body: JSON.stringify({
              contents,
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: voice
                    }
                  }
                }
              }
            })
          });

          const geminiData = await geminiResp.json().catch(() => ({}));
          if (!geminiResp.ok) {
            const msg = geminiData?.error?.message || `Gemini API returned HTTP ${geminiResp.status}`;
            res.statusCode = geminiResp.status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: msg }));
            return;
          }

          const parts = geminiData?.candidates?.[0]?.content?.parts || [];
          const audioPart = parts.find(p => p.inlineData && p.inlineData.data);
          if (!audioPart) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: false,
              error: 'Gemini returned no audio data. Try adjusting the script or model.'
            }));
            return;
          }

          const rawBuf = Buffer.from(audioPart.inlineData.data, 'base64');
          const wavBuf = ensureWavBuffer(rawBuf, audioPart.inlineData.mimeType || '');

          const ttsDir = resolve(__dirname, 'public/assets/audio/tts');
          fs.mkdirSync(ttsDir, { recursive: true });
          const fileName = `${safeId}.wav`;
          const fullPath = join(ttsDir, fileName);
          fs.writeFileSync(fullPath, wavBuf);

          const relativeFile = `assets/audio/tts/${fileName}`;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            file: relativeFile,
            audioBase64: wavBuf.toString('base64'),
            mimeType: 'audio/wav'
          }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err.message || 'TTS generation failed' }));
        }
      });
    }
  };
}

function trackerQrPlugin() {
  let tunnelProc = null;
  let tunnelState = { status: 'idle', url: null, error: null };
  let tunnelStartPromise = null;

  const stopTunnel = () => {
    const proc = tunnelProc;
    tunnelProc = null;
    tunnelStartPromise = null;
    tunnelState = { status: 'idle', url: null, error: null };
    if (!proc || proc.killed) return;
    try {
      proc.kill('SIGTERM');
    } catch {
      // Ignore cleanup errors
    }
  };

  return {
    name: 'tracker-qr-plugin',
    configureServer(server) {
      const getTrackerUrl = () => {
        const port = server.config.server.port || 3000;
        const protocol = server.config.server.https ? 'https' : 'http';
        const ips = getLanIPv4Addresses();
        const host = ips[0] || 'localhost';
        const localUrl = `${protocol}://${host}:${port}/src/tracker/index.html`;
        return {
          url: localUrl,
          localUrl,
          ips,
          tunnel: { ...tunnelState }
        };
      };

      const startTunnel = () => {
        if (tunnelState.status === 'ready' && tunnelState.url) {
          return Promise.resolve({ ok: true, ...tunnelState });
        }
        if (tunnelStartPromise) {
          return tunnelStartPromise;
        }

        const port = server.config.server.port || 3000;
        const protocol = server.config.server.https ? 'https' : 'http';
        const targetUrl = `${protocol}://localhost:${port}`;

        tunnelState = { status: 'starting', url: null, error: null };

        tunnelStartPromise = (async () => {
          const fallbackBin = join(
            os.tmpdir(),
            `sound-response-check-cloudflared${process.platform === 'win32' ? '.exe' : ''}`
          );
          let binPath = fs.existsSync(cloudflaredBin) ? cloudflaredBin : fallbackBin;

          if (!fs.existsSync(binPath)) {
            try {
              await installCloudflared(binPath);
            } catch (err) {
              const errState = {
                status: 'error',
                url: null,
                error: `Failed to download cloudflared: ${err.message}`
              };
              tunnelState = errState;
              tunnelStartPromise = null;
              return { ok: false, ...errState };
            }
          }

          return await new Promise((resolveStart) => {
            let settled = false;
            let capturedOrigin = null;

            const finish = (ok, nextState) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeoutId);
              tunnelState = nextState;
              tunnelStartPromise = null;
              resolveStart({ ok, ...nextState });
            };

            const args = ['tunnel', '--protocol', 'http2', '--no-tls-verify', '--url', targetUrl];
            const child = spawn(binPath, args, {
              stdio: ['ignore', 'pipe', 'pipe']
            });
            tunnelProc = child;

            const timeoutId = setTimeout(() => {
              if (!settled) {
                if (capturedOrigin) {
                  finish(true, {
                    status: 'ready',
                    url: `${capturedOrigin}/src/tracker/index.html`,
                    error: null
                  });
                } else {
                  stopTunnel();
                  finish(false, {
                    status: 'error',
                    url: null,
                    error: 'Timed out starting Cloudflare tunnel.'
                  });
                }
              }
            }, 30000);

            const handleChunk = (chunk) => {
              const text = chunk.toString('utf8');

              if (!capturedOrigin) {
                const match = text.match(/https:\/\/(?!api\.)[a-z0-9]+-[a-z0-9-]+\.trycloudflare\.com/i);
                if (match) {
                  capturedOrigin = match[0];
                }
              }

              if (capturedOrigin && /Registered tunnel connection/i.test(text)) {
                const tunnelUrl = `${capturedOrigin}/src/tracker/index.html`;
                console.log(`\n[Head Tracker] Public Wi-Fi Tunnel ready: ${tunnelUrl}\n`);
                finish(true, { status: 'ready', url: tunnelUrl, error: null });
              }
            };

            child.stdout?.on('data', handleChunk);
            child.stderr?.on('data', handleChunk);

            child.on('error', (err) => {
              tunnelProc = null;
              finish(false, {
                status: 'error',
                url: null,
                error: `Failed to launch cloudflared: ${err.message}`
              });
            });

            child.on('exit', (code) => {
              if (tunnelProc === child) tunnelProc = null;
              if (!settled) {
                finish(false, {
                  status: 'error',
                  url: null,
                  error: `cloudflared exited with code ${code ?? 'unknown'}.`
                });
              } else if (tunnelState.status === 'ready') {
                tunnelState = { status: 'idle', url: null, error: null };
              }
            });
          });
        })();

        return tunnelStartPromise;
      };

      server.httpServer?.once('close', stopTunnel);
      process.once('exit', stopTunnel);

      server.middlewares.use('/__tracker-info', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(getTrackerUrl()));
      });

      server.middlewares.use('/__tracker-tunnel/start', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        const result = await startTunnel();
        res.statusCode = result.ok ? 200 : 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      });

      server.middlewares.use('/__scenario/save', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        try {
          const reqUrl = new URL(req.url || '/', 'http://localhost');
          const requestedFile = reqUrl.searchParams.get('file') || 'scenario.json';
          const safeFile = /^[a-zA-Z0-9_-]+\.json$/.test(requestedFile) ? requestedFile : 'scenario.json';
          const scenario = await readJsonBody(req, 10 * 1024 * 1024);
          if (!scenario || !Array.isArray(scenario.stages)) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Invalid scenario JSON: missing stages array.' }));
            return;
          }
          const targetPath = resolve(__dirname, 'public', safeFile);
          fs.mkdirSync(resolve(__dirname, 'public'), { recursive: true });
          fs.writeFileSync(targetPath, JSON.stringify(scenario, null, 2) + '\n', 'utf8');
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, path: `public/${safeFile}` }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to save scenario JSON' }));
        }
      });

      server.middlewares.use('/src/tracker/index.html', (_req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(fs.readFileSync(resolve(__dirname, 'src/tracker/index.html'), 'utf-8'));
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');
  return {
    plugins: [basicSsl(), trackerQrPlugin(), geminiTtsPlugin(env)],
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
          target: 'ws://localhost:8765',
          ws: true
        }
      }
    }
  };
});
