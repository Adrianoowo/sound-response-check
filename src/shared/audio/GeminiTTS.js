/**
 * GeminiTTS.js — Gemini Text-to-Speech Service, WAV Encoder & Local Audio Cache
 * Part of "The Sound Response Check"
 *
 * Supports:
 * - Baking TTS placeholder cues into real 24kHz 16-bit mono WAV files
 * - Server-assisted generation via Vite dev middleware (/__tts/generate) which writes
 *   baked WAVs directly to public/assets/audio/tts/ so scenario.json stays portable
 * - Direct browser fallback to Gemini REST API + IndexedDB persistence when running statically
 * - Waveform peak extraction for full-size timeline display in the editor
 */

export const GEMINI_TTS_MODELS = [
  { id: 'gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash TTS (Fast)' },
  { id: 'gemini-2.5-pro-preview-tts', label: 'Gemini 2.5 Pro TTS (Studio)' },
  { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS (Expressive)' },
  { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash-Lite TTS (Lite)' }
];

export const DEFAULT_TTS_MODEL = 'gemini-2.5-flash-preview-tts';

export const GEMINI_TTS_VOICE_GROUPS = [
  {
    group: 'Clinical & Detached',
    voices: [
      { name: 'Kore', desc: 'Firm · Female' },
      { name: 'Orus', desc: 'Firm · Male' },
      { name: 'Charon', desc: 'Informative · Male' },
      { name: 'Iapetus', desc: 'Clear · Male' },
      { name: 'Erinome', desc: 'Clear · Female' },
      { name: 'Schedar', desc: 'Even · Male' },
      { name: 'Gacrux', desc: 'Mature · Female' },
      { name: 'Sadaltager', desc: 'Knowledgeable · Male' }
    ]
  },
  {
    group: 'Breathy & Whisper-Friendly',
    voices: [
      { name: 'Enceladus', desc: 'Breathy · Male' },
      { name: 'Achernar', desc: 'Soft · Female' },
      { name: 'Vindemiatrix', desc: 'Gentle · Female' },
      { name: 'Sulafat', desc: 'Warm · Female' },
      { name: 'Aoede', desc: 'Breezy · Female' },
      { name: 'Despina', desc: 'Smooth · Female' },
      { name: 'Callirrhoe', desc: 'Easy-going · Female' }
    ]
  },
  {
    group: 'Deep & Intense',
    voices: [
      { name: 'Algenib', desc: 'Gravelly · Male' },
      { name: 'Fenrir', desc: 'Excitable · Male' },
      { name: 'Alnilam', desc: 'Firm · Male' },
      { name: 'Rasalgethi', desc: 'Informative · Male' },
      { name: 'Umbriel', desc: 'Easy-going · Male' },
      { name: 'Algieba', desc: 'Smooth · Male' }
    ]
  },
  {
    group: 'Other Gemini Voices',
    voices: [
      { name: 'Zephyr', desc: 'Bright · Female' },
      { name: 'Puck', desc: 'Upbeat · Male' },
      { name: 'Leda', desc: 'Youthful · Female' },
      { name: 'Autonoe', desc: 'Bright · Female' },
      { name: 'Laomedeia', desc: 'Upbeat · Female' },
      { name: 'Pulcherrima', desc: 'Forward · Female' },
      { name: 'Achird', desc: 'Friendly · Male' },
      { name: 'Zubenelgenubi', desc: 'Casual · Male' },
      { name: 'Sadachbia', desc: 'Lively · Male' }
    ]
  }
];

export const GEMINI_TTS_TONES = [
  {
    id: 'clinical',
    label: 'Clinical & Detached',
    instruction: 'in a cold, sterile, clinical audiologist tone, calm and detached'
  },
  {
    id: 'whisper',
    label: 'Intimate Whisper',
    instruction: 'in an intimate, breathy, close-mic whisper, barely above a breath'
  },
  {
    id: 'uneasy',
    label: 'Uncanny & Hesitant',
    instruction: 'with subtle psychological unease, quiet dread, and slight hesitation'
  },
  {
    id: 'urgent',
    label: 'Urgent / Warning',
    instruction: 'in a tense, urgent, commanding warning tone'
  },
  {
    id: 'hollow',
    label: 'Hollow / Deadpan',
    instruction: 'in an eerie, hollow, emotionless deadpan monotone'
  },
  {
    id: 'custom',
    label: 'Custom Direction Only',
    instruction: ''
  }
];

export const GEMINI_TTS_PACES = [
  { id: 'very_slow', label: 'Very Slow', instruction: 'at a very slow, unsettlingly deliberate pace' },
  { id: 'slow', label: 'Slow', instruction: 'at a slow, measured pace' },
  { id: 'normal', label: 'Normal', instruction: 'at a steady, natural pace' },
  { id: 'urgent', label: 'Fast / Urgent', instruction: 'at a brisk, urgent pace' }
];

const LS_API_KEY = 'sound_response_gemini_api_key';
const LS_MODEL_KEY = 'sound_response_gemini_tts_model';
const IDB_NAME = 'sound_response_tts_cache';
const IDB_STORE = 'baked_wavs';

/**
 * Check whether a model ID uses the Gemini 3.8 TTS schema (verbatim text + speech_metadata.style).
 */
export function isGemini38TtsModel(model = '') {
  return String(model).toLowerCase().includes('3.8');
}

/**
 * Combine tone, pace, and custom stylePrompt into a single style direction string.
 */
export function buildTtsStyle({ tone = 'clinical', pace = 'normal', stylePrompt = '' } = {}) {
  const toneEntry = GEMINI_TTS_TONES.find(t => t.id === tone);
  const paceEntry = GEMINI_TTS_PACES.find(p => p.id === pace);

  const directives = [];
  if (toneEntry && toneEntry.instruction) {
    directives.push(toneEntry.instruction);
  }
  if (paceEntry && paceEntry.instruction && pace !== 'normal') {
    directives.push(paceEntry.instruction);
  }
  const extra = String(stylePrompt || '').trim();
  if (extra) {
    directives.push(extra);
  }

  return directives.join(', ');
}

/**
 * Build the inline style-directed prompt for legacy Gemini 2.5 TTS models.
 * (Gemini 3.8 TTS models receive verbatim text + speech_metadata.style instead.)
 */
export function buildTtsPrompt({ text = '', tone = 'clinical', pace = 'normal', stylePrompt = '' } = {}) {
  const cleanText = String(text || '').trim();
  const style = buildTtsStyle({ tone, pace, stylePrompt });

  if (!style) {
    return cleanText;
  }

  return `Say ${style}: ${cleanText}`;
}

/**
 * Build the Gemini generateContent request body for either 2.5 or 3.8 TTS models.
 */
export function buildTtsRequestBody({
  text = '',
  voice = 'Kore',
  tone = 'clinical',
  pace = 'normal',
  stylePrompt = '',
  model = DEFAULT_TTS_MODEL
} = {}) {
  const cleanText = String(text || '').trim();
  const style = buildTtsStyle({ tone, pace, stylePrompt });

  let contents;
  if (isGemini38TtsModel(model)) {
    const part = { text: cleanText };
    if (style) {
      part.speech_metadata = { style };
    }
    contents = [{ role: 'user', parts: [part] }];
  } else {
    const prompt = buildTtsPrompt({ text: cleanText, tone, pace, stylePrompt });
    contents = [{ parts: [{ text: prompt }] }];
  }

  return {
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
  };
}

/**
 * Deterministic lightweight hash of TTS parameters to detect when a baked cue becomes stale.
 */
export function computeTtsConfigHash({
  text = '',
  voice = 'Kore',
  tone = 'clinical',
  pace = 'normal',
  stylePrompt = ''
} = {}) {
  const payload = JSON.stringify([
    String(text || '').trim(),
    voice || 'Kore',
    tone || 'clinical',
    pace || 'normal',
    String(stylePrompt || '').trim()
  ]);
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Extract sample rate from mimeType like "audio/L16;codec=pcm;rate=24000".
 */
export function parseSampleRateFromMime(mimeType = '') {
  const match = String(mimeType).match(/rate=(\d+)/i);
  return match ? parseInt(match[1], 10) : 24000;
}

/**
 * Check whether raw bytes already start with a RIFF/WAVE header.
 */
export function isWavBytes(bytes) {
  return (
    bytes &&
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45    // E
  );
}

/**
 * Wrap raw 16-bit signed little-endian PCM bytes in a standard 44-byte RIFF/WAVE header.
 */
export function pcmToWav(pcmBytes, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const dataSize = pcmBytes.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(pcmBytes);
  return new Uint8Array(buffer);
}

/**
 * Convert base64 string to Uint8Array.
 */
export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Ensure returned Gemini audio bytes are a playable WAV Uint8Array.
 */
export function ensureWavBytes(rawBytes, mimeType = '') {
  if (isWavBytes(rawBytes)) {
    return rawBytes;
  }
  const lower = String(mimeType).toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3') || lower.includes('ogg') || lower.includes('mp4')) {
    return rawBytes;
  }
  const sampleRate = parseSampleRateFromMime(mimeType);
  return pcmToWav(rawBytes, sampleRate, 1, 16);
}

/**
 * Extract normalized [0..1] amplitude peaks from an AudioBuffer for timeline waveform rendering.
 */
export function extractWaveformPeaks(audioBuffer, numBars = 80) {
  if (!audioBuffer || audioBuffer.length === 0) return [];
  const channel = audioBuffer.getChannelData(0);
  const totalSamples = channel.length;
  const bars = Math.max(8, Math.min(200, numBars));
  const samplesPerBar = Math.max(1, Math.floor(totalSamples / bars));
  const peaks = new Array(bars);
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * samplesPerBar;
    const end = Math.min(totalSamples, start + samplesPerBar);
    let peak = 0;
    // Step through samples (stride for very long buffers)
    const step = Math.max(1, Math.floor((end - start) / 256));
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(channel[j]);
      if (abs > peak) peak = abs;
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  for (let i = 0; i < bars; i++) {
    peaks[i] = Math.round((peaks[i] / maxPeak) * 100) / 100;
  }
  return peaks;
}

// ===================================================================
// IndexedDB Persistence for Baked WAVs (Static / Offline Fallback)
// ===================================================================

function openTtsDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBakedTtsAudio(key, wavBytes) {
  try {
    const db = await openTtsDb();
    if (!db) return false;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(wavBytes.buffer.slice(wavBytes.byteOffset, wavBytes.byteOffset + wavBytes.byteLength), key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[GeminiTTS] Failed to cache audio in IndexedDB:', err);
    return false;
  }
}

export async function loadBakedTtsAudio(key) {
  try {
    const db = await openTtsDb();
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[GeminiTTS] Failed to load audio from IndexedDB:', err);
    return null;
  }
}

// ===================================================================
// GeminiTTSService
// ===================================================================

export class GeminiTTSService {
  constructor() {
    this.serverAvailable = false;
    this.serverHasEnvKey = false;
    this._statusChecked = false;
  }

  getApiKey() {
    try {
      return localStorage.getItem(LS_API_KEY) || '';
    } catch {
      return '';
    }
  }

  setApiKey(key) {
    try {
      const trimmed = String(key || '').trim();
      if (trimmed) {
        localStorage.setItem(LS_API_KEY, trimmed);
      } else {
        localStorage.removeItem(LS_API_KEY);
      }
    } catch {}
  }

  getModel() {
    try {
      return localStorage.getItem(LS_MODEL_KEY) || DEFAULT_TTS_MODEL;
    } catch {
      return DEFAULT_TTS_MODEL;
    }
  }

  setModel(model) {
    try {
      localStorage.setItem(LS_MODEL_KEY, model || DEFAULT_TTS_MODEL);
    } catch {}
  }

  hasConfiguredKey() {
    return Boolean(this.getApiKey() || this.serverHasEnvKey);
  }

  async checkServerStatus() {
    if (this._statusChecked) {
      return { serverAvailable: this.serverAvailable, hasEnvKey: this.serverHasEnvKey };
    }
    this._statusChecked = true;
    try {
      const resp = await fetch('/__tts/status');
      if (resp.ok) {
        const data = await resp.json();
        this.serverAvailable = Boolean(data.serverAvailable);
        this.serverHasEnvKey = Boolean(data.hasEnvKey);
      }
    } catch {
      this.serverAvailable = false;
      this.serverHasEnvKey = false;
    }
    return { serverAvailable: this.serverAvailable, hasEnvKey: this.serverHasEnvKey };
  }

  /**
   * Generate and bake a Gemini TTS audio clip.
   * Returns { file, wavBytes, mimeType, savedToDisk }.
   */
  async generate({
    cueId,
    text,
    voice = 'Kore',
    tone = 'clinical',
    pace = 'normal',
    stylePrompt = '',
    model = this.getModel(),
    apiKey = this.getApiKey()
  }) {
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      throw new Error('Enter a script / text line before generating TTS.');
    }

    await this.checkServerStatus();

    const style = buildTtsStyle({ tone, pace, stylePrompt });
    const prompt = buildTtsPrompt({ text: cleanText, tone, pace, stylePrompt });

    // Path 1: Vite dev server middleware (saves real WAV to public/assets/audio/tts/)
    if (this.serverAvailable) {
      const resp = await fetch('/__tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cueId,
          text: cleanText,
          style,
          prompt,
          voice,
          model,
          apiKey: apiKey || undefined
        })
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `TTS server error (HTTP ${resp.status})`);
      }

      const wavBytes = base64ToBytes(data.audioBase64);
      await saveBakedTtsAudio(data.file, wavBytes);
      return {
        file: data.file,
        wavBytes,
        mimeType: 'audio/wav',
        savedToDisk: true
      };
    }

    // Path 2: Direct browser call to Gemini REST API + IndexedDB cache
    if (!apiKey) {
      throw new Error('Missing Gemini API key. Click "API KEY" in the TTS inspector to set it.');
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(
        buildTtsRequestBody({ text: cleanText, voice, tone, pace, stylePrompt, model })
      )
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Gemini API error (HTTP ${resp.status})`;
      throw new Error(msg);
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find(p => p.inlineData && p.inlineData.data);
    if (!audioPart) {
      throw new Error('Gemini returned no audio data. Try adjusting the text or model.');
    }

    const rawBytes = base64ToBytes(audioPart.inlineData.data);
    const wavBytes = ensureWavBytes(rawBytes, audioPart.inlineData.mimeType || '');
    const safeId = String(cueId || 'tts').replace(/[^a-zA-Z0-9_-]/g, '_');
    const virtualFile = `idb://tts/${safeId}.wav`;
    await saveBakedTtsAudio(virtualFile, wavBytes);

    return {
      file: virtualFile,
      wavBytes,
      mimeType: 'audio/wav',
      savedToDisk: false
    };
  }
}
