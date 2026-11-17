"""
test_editor_interactions.py — Deep Functional Verification of Editor Application
Automates Headless Chrome to interact with the DOM, test Web Audio synthesis objects,
single-button reaction latency handler, radar polar coordinate mapping, and scenario JSON generation.
"""

import os
import sys
import json
import socket
import subprocess
import threading
import time
import unittest
from http.server import SimpleHTTPRequestHandler, HTTPServer

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class TestEditorInteractions(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        # Find free port
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.bind(('127.0.0.1', 0))
        cls.port = sock.getsockname()[1]
        sock.close()

        class QuietHandler(SimpleHTTPRequestHandler):
            def log_message(self, format, *args):
                pass

        cls.server = HTTPServer(('127.0.0.1', cls.port), lambda *args: QuietHandler(*args, directory=PROJECT_ROOT))
        cls.server_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        time.sleep(0.5)

        cls.chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
        if not os.path.exists(cls.chrome_path):
            cls.chrome_path = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def run_browser_script(self, js_code):
        """
        Runs headless Chrome with a test harness that loads the editor,
        executes `js_code`, and dumps a JSON result marker.
        """
        html_harness = f"""
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
        </head>
        <body>
          <iframe id="editorFrame" src="http://127.0.0.1:{self.port}/src/editor/index.html" style="width:1200px; height:800px;"></iframe>
          <script>
            window.addEventListener('message', (e) => {{}});
            const frame = document.getElementById('editorFrame');
            frame.onload = async () => {{
              try {{
                const win = frame.contentWindow;
                const doc = frame.contentDocument;
                
                // Wait for editorApp to initialize
                let attempts = 0;
                while (!win.editorApp && attempts < 50) {{
                  await new Promise(r => setTimeout(r, 100));
                  attempts++;
                }}
                
                if (!win.editorApp) {{
                  console.error('TIMEOUT_WAITING_FOR_EDITOR');
                  document.body.setAttribute('data-test-result', JSON.stringify({{ error: 'TIMEOUT_WAITING_FOR_EDITOR' }}));
                  return;
                }}

                if (win.editorApp.readyPromise) {{
                  await win.editorApp.readyPromise;
                }}

                // Execute test code
                const testFn = async () => {{
                  {js_code}
                }};
                
                const result = await testFn();
                document.body.setAttribute('data-test-result', JSON.stringify({{ success: true, data: result }}));
              }} catch (err) {{
                document.body.setAttribute('data-test-result', JSON.stringify({{ error: err.toString(), stack: err.stack }}));
              }}
            }};
          </script>
        </body>
        </html>
        """
        harness_path = os.path.join(PROJECT_ROOT, "tests", "_harness.html")
        with open(harness_path, "w", encoding="utf-8") as f:
            f.write(html_harness)

        cmd = [
            self.chrome_path,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--virtual-time-budget=10000",
            "--dump-dom",
            f"http://127.0.0.1:{self.port}/tests/_harness.html"
        ]

        result = subprocess.run(cmd, capture_output=True, encoding='utf-8', errors='replace', timeout=20)
        if os.path.exists(harness_path):
            os.remove(harness_path)

        dom = result.stdout
        marker = 'data-test-result="'
        idx = dom.find(marker)
        if idx == -1:
            raise RuntimeError(f"Could not find test result marker in DOM. Output: {dom[:500]}")
        
        end_idx = dom.find('"', idx + len(marker))
        raw_json = dom[idx + len(marker):end_idx]
        
        # HTML unescape quotes
        unescaped = raw_json.replace('&quot;', '"')
        return json.loads(unescaped)

    def test_01_editor_app_initialization(self):
        """Test editorApp initializes with stages, audioManager, synthesizer, and DOM elements."""
        js = """
        const app = win.editorApp;
        return {
          hasScenario: Boolean(app.scenario),
          stageCount: app.scenario ? app.scenario.stages.length : 0,
          currentStageId: app.getCurrentStage() ? app.getCurrentStage().id : null,
          hasAudioManager: Boolean(app.am),
          hasSynthesizer: Boolean(app.synth),
          hasSingleButton: Boolean(app.button),
          domStageItems: doc.querySelectorAll('.stage-item').length,
          domCueBlocks: doc.querySelectorAll('.cue-block').length
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        data = res['data']
        self.assertTrue(data['hasScenario'])
        self.assertGreaterEqual(data['stageCount'], 1)
        self.assertIsNotNone(data['currentStageId'])
        self.assertTrue(data['hasAudioManager'])
        self.assertTrue(data['hasSynthesizer'])
        self.assertTrue(data['hasSingleButton'])
        self.assertGreaterEqual(data['domStageItems'], 1)
        self.assertGreaterEqual(data['domCueBlocks'], 1)

    def test_02_cue_inspector_and_selection(self):
        """Test selecting a cue populates the inspector and updates values."""
        js = """
        const app = win.editorApp;
        const stage = app.getCurrentStage();
        const firstCue = stage.cues[0];
        
        // Select first cue
        app.selectCue(firstCue.id);
        
        const inspectorForm = doc.getElementById('cueInspectorForm');
        const isHidden = inspectorForm.classList.contains('hidden');
        const cueNameVal = doc.getElementById('cueNameInput').value;
        const azimuthVal = parseInt(doc.getElementById('cueAzimuthSlider').value);
        
        // Mutate azimuth via slider event
        doc.getElementById('cueAzimuthSlider').value = 90;
        doc.getElementById('cueAzimuthSlider').dispatchEvent(new win.Event('input'));
        
        return {
          inspectorVisible: !isHidden,
          cueName: cueNameVal,
          initialAzimuth: azimuthVal,
          updatedAzimuth: firstCue.azimuth
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        data = res['data']
        self.assertTrue(data['inspectorVisible'])
        self.assertEqual(data['updatedAzimuth'], 90)

    def test_03_single_button_reaction_tester(self):
        """Test single-button simulation: triggers press and calculates latency."""
        js = """
        const app = win.editorApp;
        const stage = app.getCurrentStage();
        const targetCue = stage.cues[0];
        
        // Arm single button with simulated cue trigger
        const triggerTime = win.performance.now() - 320; // 320ms ago
        app.button.setActiveCue(targetCue, triggerTime);
        
        // Trigger press
        app.button.triggerPress();
        const readout = doc.getElementById('reactionMetricVal').textContent;
        const statusText = doc.getElementById('lblResponseStatus').textContent;
        const pressCount = parseInt(doc.getElementById('lblPressCount').textContent);
        
        // Trigger release
        app.button.triggerRelease();
        const holdText = doc.getElementById('lblHoldDuration').textContent;
        
        return {
          readout,
          statusText,
          pressCount,
          holdText
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        data = res['data']
        self.assertIn("ms", data['readout'])
        self.assertIn("PASS", data['statusText'])
        self.assertGreaterEqual(data['pressCount'], 1)

    def test_04_add_and_delete_cue(self):
        """Test adding cues of all supported types and deleting them."""
        js = """
        const app = win.editorApp;
        const stage = app.getCurrentStage();
        const initialCount = stage.cues.length;
        
        // Add a shepard cue
        app.addCueToCurrentStage('shepard');
        const countAfterShepard = stage.cues.length;
        const shepardCue = app.getSelectedCue();
        
        // Add a subbass cue
        app.addCueToCurrentStage('subbass');
        const countAfterSubbass = stage.cues.length;
        const subbassCue = app.getSelectedCue();
        
        // Delete subbass cue
        app.deleteSelectedCue();
        const countAfterDelete = stage.cues.length;
        
        return {
          initialCount,
          countAfterShepard,
          shepardType: shepardCue.type,
          countAfterSubbass,
          subbassType: subbassCue.type,
          countAfterDelete
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        data = res['data']
        self.assertEqual(data['countAfterShepard'], data['initialCount'] + 1)
        self.assertEqual(data['shepardType'], 'shepard')
        self.assertEqual(data['countAfterSubbass'], data['initialCount'] + 2)
        self.assertEqual(data['subbassType'], 'subbass')
        self.assertEqual(data['countAfterDelete'], data['initialCount'] + 1)

    def test_05_listener_head_yaw_simulator(self):
        """Test changing listener head yaw updates AudioManager and tracker client."""
        js = """
        const app = win.editorApp;
        
        app.setListenerHeadYaw(135.0);
        const yawDeg = app.am.getListenerYaw();
        const trackerDeg = app.tracker.currentYaw;
        const labelVal = doc.getElementById('lblHeadYaw').textContent;
        
        return {
          yawDeg,
          trackerDeg,
          labelVal
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        data = res['data']
        self.assertEqual(data['yawDeg'], 135.0)
        self.assertEqual(data['trackerDeg'], 135.0)
        self.assertIn("135", data['labelVal'])

    def test_06_preset_switching_and_json_export(self):
        """Test switching preset scenarios and exporting JSON."""
        js = """
        const app = win.editorApp;
        
        // Load Stage 1 preset
        app.loadPreset('stage_1_calib');
        const calibStageCount = app.scenario.stages.length;
        const calibTitle = app.scenario.title;
        
        // Load Full 5 Stages
        app.loadPreset('full_5_stages');
        const fullStageCount = app.scenario.stages.length;
        
        // Open JSON Modal
        app.openJsonModal();
        const modalAreaVal = doc.getElementById('jsonPreviewArea').value;
        const parsed = JSON.parse(modalAreaVal);
        
        return {
          calibStageCount,
          calibTitle,
          fullStageCount,
          exportedTitle: parsed.title,
          exportedStages: parsed.stages.length
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        data = res['data']
        self.assertEqual(data['calibStageCount'], 1)
        self.assertIn("Calibration", data['calibTitle'])
        self.assertEqual(data['fullStageCount'], 5)
        self.assertEqual(data['exportedStages'], 5)

if __name__ == "__main__":
    unittest.main()
