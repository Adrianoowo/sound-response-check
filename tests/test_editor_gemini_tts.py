import base64
import json
import math
import os
import struct
import subprocess
import time
import unittest
from playwright.sync_api import sync_playwright

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def make_test_wav_base64(duration_sec=4.5, sample_rate=24000, freq=440.0):
    num_samples = int(duration_sec * sample_rate)
    pcm = bytearray(num_samples * 2)
    for i in range(num_samples):
        val = int(math.sin(2.0 * math.pi * freq * i / sample_rate) * 16000)
        struct.pack_into('<h', pcm, i * 2, val)
    data_size = len(pcm)
    header = struct.pack(
        '<4sI4s4sIHHIIHH4sI',
        b'RIFF',
        36 + data_size,
        b'WAVE',
        b'fmt ',
        16,
        1,
        1,
        sample_rate,
        sample_rate * 2,
        2,
        16,
        b'data',
        data_size,
    )
    return base64.b64encode(header + bytes(pcm)).decode('ascii')


class TestEditorGeminiTTS(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = 3198
        cls.proc = subprocess.Popen(
            ['npx', 'vite', '--port', str(cls.port), '--strictPort'],
            cwd=PROJECT_ROOT,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        time.sleep(2.5)
        cls.url = f'https://localhost:{cls.port}/src/editor/index.html'

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.proc.kill()

    def test_placeholder_to_bake_full_size_flow(self):
        wav_b64 = make_test_wav_base64(duration_sec=4.5)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(ignore_https_errors=True)
            page = context.new_page()

            page.route(
                '**/__tts/status',
                lambda route: route.fulfill(
                    status=200,
                    content_type='application/json',
                    body=json.dumps({'serverAvailable': True, 'hasEnvKey': True}),
                ),
            )

            captured_payload = {}

            def handle_generate(route):
                body = json.loads(route.request.post_data or '{}')
                captured_payload.update(body)
                cue_id = body.get('cueId', 'tts_test')
                route.fulfill(
                    status=200,
                    content_type='application/json',
                    body=json.dumps({
                        'ok': True,
                        'file': f'assets/audio/tts/{cue_id}.wav',
                        'audioBase64': wav_b64,
                        'mimeType': 'audio/wav',
                    }),
                )

            page.route('**/__tts/generate', handle_generate)

            context.add_init_script("localStorage.setItem('hideTrackerQrOnStartup', 'true');")
            page.goto(self.url, wait_until='domcontentloaded')
            page.wait_for_function('() => window.editorApp && window.editorApp.isReady', timeout=10000)
            page.wait_for_selector('.btn-add-tts')

            # 1. Click + TTS to insert placeholder
            page.click('.btn-add-tts')
            placeholder_block = page.locator('.cue-block.type-tts.tts-placeholder')
            self.assertEqual(placeholder_block.count(), 1)
            self.assertIn('UNBAKED', placeholder_block.inner_text())

            # Initial placeholder width should be 2.0s * 60px/s = 120px
            initial_width = placeholder_block.evaluate('el => parseFloat(el.style.width)')
            self.assertAlmostEqual(initial_width, 120.0, delta=1.0)

            # Toolbar Generate TTS button should appear with count (1)
            gen_all_btn = page.locator('#btnGenerateAllTts')
            self.assertTrue(gen_all_btn.is_visible())
            self.assertIn('(1)', gen_all_btn.inner_text())

            # 2. Configure voice, tone, pace, direction note, and script
            page.fill('#ttsTextInput', 'Do not turn around. Press the button now.')
            page.select_option('#ttsVoiceSelect', 'Enceladus')
            page.select_option('#ttsToneSelect', 'whisper')
            page.select_option('#ttsPaceSelect', 'very_slow')
            page.fill('#ttsStylePromptInput', 'right behind the left ear')

            # 3. Click GENERATE TTS to bake
            page.click('#btnGenerateTts')

            # Wait until baked block appears
            baked_block = page.locator('.cue-block.type-tts.tts-baked')
            baked_block.wait_for(state='visible', timeout=5000)

            # Verify request sent to Gemini TTS had voice & inline tone/pace/direction
            self.assertEqual(captured_payload.get('voice'), 'Enceladus')
            self.assertIn('whisper', captured_payload.get('prompt', ''))
            self.assertIn('very slow', captured_payload.get('prompt', ''))
            self.assertIn('right behind the left ear', captured_payload.get('prompt', ''))
            self.assertIn('Do not turn around. Press the button now.', captured_payload.get('prompt', ''))

            # 4. Verify baked block displays FULL SIZE (4.5s * 60px/s = 270px) and waveform SVG
            baked_width = baked_block.evaluate('el => parseFloat(el.style.width)')
            self.assertAlmostEqual(baked_width, 270.0, delta=2.0)
            self.assertIn('BAKED', baked_block.inner_text())
            self.assertGreater(baked_block.locator('svg.cue-block-waveform rect').count(), 20)
            self.assertIn('4.50s', page.locator('#lblTtsStatus').inner_text())

            # Toolbar pending button should hide once all TTS cues are baked
            self.assertFalse(gen_all_btn.is_visible())

            # 5. Editing text after baking marks cue stale (needs re-bake)
            page.fill('#ttsTextInput', 'Do not turn around. Press it again.')
            stale_block = page.locator('.cue-block.type-tts.tts-stale')
            self.assertEqual(stale_block.count(), 1)
            self.assertIn('RE-BAKE', stale_block.inner_text())
            self.assertTrue(gen_all_btn.is_visible())

            # 6. Scenario schema validation passes with TTS cue
            validation = page.evaluate('() => window.editorApp.validateScenario()')
            self.assertTrue(validation['valid'])
            self.assertEqual(validation['errors'], [])

            browser.close()


if __name__ == '__main__':
    unittest.main()
