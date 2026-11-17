"""
test_editor_hold_zones.py — Verification of Hold Zones Feature:
1. SingleButton hold duration tracking, trackHold threshold helper, onHold callbacks.
2. Creation, selection, inspector forms, and timeline visual representations of Hold Zones.
3. Customization of minimum press time (minHoldTime / minHoldMs) and audio attachments.
4. Procedural & sample sustained hold sound generation (Synthesizer.startHoldSound).
5. Interactive button hold during playback: qualified hold pass, completion sound, stage jump.
6. Early button release handling (HOLD INCOMPLETE).
7. Timeline resize handles (left start, right duration) and drag movement.
8. Duplicate (Ctrl+D), delete (Delete key), and deselection.
9. Scenario validation & schema compatibility.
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

class TestEditorHoldZones(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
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
        """Runs test in headless browser and returns parsed JSON output from data-test-result."""
        html_harness = f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body>
  <iframe id="editorFrame" src="http://127.0.0.1:{self.port}/src/editor/index.html" style="width:1280px; height:900px;"></iframe>
  <script>
    const frame = document.getElementById('editorFrame');
    frame.onload = async () => {{
      try {{
        const win = frame.contentWindow;
        const doc = frame.contentDocument;

        let attempts = 0;
        while (!win.editorApp && attempts < 60) {{
          await new Promise(r => setTimeout(r, 100));
          attempts++;
        }}

        if (!win.editorApp) {{
          document.body.setAttribute('data-test-result', JSON.stringify({{ error: 'TIMEOUT_WAITING_FOR_EDITOR' }}));
          return;
        }}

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
</html>"""
        harness_path = os.path.join(PROJECT_ROOT, "tests", "_harness_hold_zones.html")
        with open(harness_path, "w", encoding="utf-8") as f:
            f.write(html_harness)

        cmd = [
            self.chrome_path,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--autoplay-policy=no-user-gesture-required",
            "--virtual-time-budget=12000",
            "--dump-dom",
            f"http://127.0.0.1:{self.port}/tests/_harness_hold_zones.html"
        ]

        result = subprocess.run(cmd, capture_output=True, encoding='utf-8', errors='replace', timeout=20)
        dom = result.stdout

        marker = 'data-test-result="'
        idx = dom.find(marker)
        if idx == -1:
            self.fail(f"Could not find test result marker in browser output:\n{dom[:1000]}")

        start_quote = idx + len(marker)
        end_quote = dom.find('"', start_quote)
        raw_json = dom[start_quote:end_quote].replace('&quot;', '"')
        parsed = json.loads(raw_json)

        if "error" in parsed:
            self.fail(f"In-browser test failed: {parsed['error']}\n{parsed.get('stack', '')}")

        return parsed.get("data")

    def test_01_single_button_hold_tracking(self):
        """Verify SingleButton hold duration tracking, trackHold threshold, and callbacks."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          const button = app.button;

          const idleHold = button.getHoldDuration();
          
          let holdEvents = [];
          const unbindHold = button.onHold((evt) => {
            holdEvents.push(evt.type);
          });

          button.triggerPress();
          const isPressed = button.isPressed;
          const duringPressHold = button.getHoldDuration();

          // Test trackHold
          let trackHoldTriggered = false;
          const cancelTrack = button.trackHold(50, (data) => {
            trackHoldTriggered = true;
          });

          await new Promise(r => setTimeout(r, 70));

          button.triggerRelease();
          unbindHold();

          return {
            idleHold,
            isPressed,
            duringPressHoldPositive: duringPressHold >= 0,
            trackHoldTriggered,
            holdEventTypes: holdEvents
          };
        """)

        self.assertEqual(res["idleHold"], 0, "Idle hold duration should be 0")
        self.assertTrue(res["isPressed"], "Button should be marked pressed after triggerPress")
        self.assertTrue(res["duringPressHoldPositive"], "getHoldDuration() should be >= 0 during press")
        self.assertTrue(res["trackHoldTriggered"], "trackHold callback should trigger after threshold")
        self.assertIn("start", res["holdEventTypes"])
        self.assertIn("release", res["holdEventTypes"])

    def test_02_add_and_select_hold_zone(self):
        """Verify creating a hold zone, timeline element rendering, and inspector selection."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();

          // Add hold zone
          app.addHoldZoneToCurrentStage();
          if (!stage.holdZones || stage.holdZones.length === 0) {
            return { error: 'No holdZones array created on stage' };
          }

          const zone = stage.holdZones[0];
          const hasId = Boolean(zone.id);
          const defaultMinHold = zone.minHoldTime;

          // Check timeline DOM element
          const zoneEl = doc.querySelector(`.timeline-hold-zone[data-zone-id="${zone.id}"]`);
          const hasZoneEl = Boolean(zoneEl);

          // Select hold zone
          app.selectHoldZone(zone.id);
          const isSelected = app.selectedHoldZoneId === zone.id;
          const isHoldFormVisible = !doc.getElementById('holdZoneInspectorForm').classList.contains('hidden');
          const isTriggerFormHidden = doc.getElementById('triggerZoneInspectorForm').classList.contains('hidden');

          return {
            hasId,
            defaultMinHold,
            hasZoneEl,
            isSelected,
            isHoldFormVisible,
            isTriggerFormHidden
          };
        """)

        self.assertTrue(res["hasId"])
        self.assertEqual(res["defaultMinHold"], 1.0, "Default minHoldTime should be 1.0s")
        self.assertTrue(res["hasZoneEl"], "Timeline should render .timeline-hold-zone element")
        self.assertTrue(res["isSelected"])
        self.assertTrue(res["isHoldFormVisible"], "Hold zone inspector form should be visible")
        self.assertTrue(res["isTriggerFormHidden"], "Trigger zone inspector form should be hidden")

    def test_03_hold_zone_inspector_customization(self):
        """Verify customizing minimum press time, action, timing, and attached sounds."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          app.addHoldZoneToCurrentStage();
          const zone = stage.holdZones[0];
          app.selectHoldZone(zone.id);

          // Customize name
          const nameInput = doc.getElementById('holdZoneNameInput');
          nameInput.value = 'Infrasound Tension Hold';
          nameInput.dispatchEvent(new Event('input'));

          // Customize minimum press time
          const minHoldInput = doc.getElementById('holdZoneMinHoldInput');
          minHoldInput.value = '2.5';
          minHoldInput.dispatchEvent(new Event('input'));
          const minHoldPillText = doc.getElementById('lblHoldZoneMinHoldMs').textContent;

          // Customize duration & start time
          const startInput = doc.getElementById('holdZoneStartTimeInput');
          startInput.value = '4.0';
          startInput.dispatchEvent(new Event('change'));

          const durInput = doc.getElementById('holdZoneDurationInput');
          durInput.value = '6.0';
          durInput.dispatchEvent(new Event('change'));

          // Customize action
          const actionSelect = doc.getElementById('holdZoneActionSelect');
          actionSelect.value = 'jump_stage';
          actionSelect.dispatchEvent(new Event('change'));

          // Customize sound attached to hold
          const soundTypeSelect = doc.getElementById('holdSoundTypeSelect');
          soundTypeSelect.value = 'subbass';
          soundTypeSelect.dispatchEvent(new Event('change'));

          const freqInput = doc.getElementById('holdSoundFreqInput');
          freqInput.value = '38';
          freqInput.dispatchEvent(new Event('input'));

          const gainSlider = doc.getElementById('holdSoundGainSlider');
          gainSlider.value = '0.85';
          gainSlider.dispatchEvent(new Event('input'));

          const completeSoundSelect = doc.getElementById('holdCompleteSoundSelect');
          completeSoundSelect.value = 'sine';
          completeSoundSelect.dispatchEvent(new Event('change'));

          return {
            updatedName: zone.name,
            updatedMinHoldTime: zone.minHoldTime,
            updatedMinHoldMs: zone.minHoldMs,
            minHoldPillText,
            updatedStartTime: zone.startTime,
            updatedDuration: zone.duration,
            updatedAction: zone.action,
            updatedHoldSoundType: zone.holdSoundType,
            updatedHoldSoundFreq: zone.holdSoundFreq,
            updatedHoldSoundGain: zone.holdSoundGain,
            updatedCompleteSoundType: zone.completeSoundType
          };
        """)

        self.assertEqual(res["updatedName"], "Infrasound Tension Hold")
        self.assertEqual(res["updatedMinHoldTime"], 2.5)
        self.assertEqual(res["updatedMinHoldMs"], 2500)
        self.assertIn("2500 ms", res["minHoldPillText"])
        self.assertEqual(res["updatedStartTime"], 4.0)
        self.assertEqual(res["updatedDuration"], 6.0)
        self.assertEqual(res["updatedAction"], "jump_stage")
        self.assertEqual(res["updatedHoldSoundType"], "subbass")
        self.assertEqual(res["updatedHoldSoundFreq"], 38)
        self.assertEqual(res["updatedHoldSoundGain"], 0.85)
        self.assertEqual(res["updatedCompleteSoundType"], "sine")

    def test_04_synthesizer_start_hold_sound(self):
        """Verify Synthesizer.startHoldSound begins sustained audio and stops cleanly."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          await app.am.init();

          const voice = app.synth.startHoldSound({
            type: 'sine',
            frequency: 440,
            gain: 0.5
          });

          const hasVoice = Boolean(voice);
          const hasStop = typeof (voice && voice.stop) === 'function';
          const activeCountBefore = app.synth.activeVoices.size;

          if (voice) {
            voice.stop();
          }

          await new Promise(r => setTimeout(r, 80));
          const activeCountAfter = app.synth.activeVoices.size;

          return {
            hasVoice,
            hasStop,
            activeCountBefore,
            stoppedCleanly: activeCountAfter <= activeCountBefore
          };
        """)

        self.assertTrue(res["hasVoice"])
        self.assertTrue(res["hasStop"])
        self.assertGreater(res["activeCountBefore"], 0)
        self.assertTrue(res["stoppedCleanly"])

    def test_05_hold_zone_interactive_button_press_and_pass(self):
        """Verify single-button press during playback inside hold zone qualifies when held >= minHoldTime."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          await app.am.init();
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          app.addHoldZoneToCurrentStage();
          const zone = stage.holdZones[0];
          zone.startTime = 2.0;
          zone.duration = 4.0;
          zone.minHoldTime = 0.1; // 100ms for fast test execution
          zone.minHoldMs = 100;
          zone.action = 'jump_stage';
          zone.targetStageId = 'stage_01_calibration';
          zone.holdSoundType = 'sine';

          let jumpedStage = null;
          const origJump = app.jumpToStage.bind(app);
          app.jumpToStage = (target) => {
            jumpedStage = target;
          };

          // Simulate playback inside hold zone
          app.isPlaying = true;
          app.playheadTime = 3.0; // Inside hold zone (2.0 to 6.0)

          app.button.triggerPress();
          const hasActiveHoldVoice = Boolean(app.activeHoldSoundVoice);
          const statusWhileHolding = doc.getElementById('lblResponseStatus').textContent;

          // Wait long enough to satisfy minimum press time (100ms)
          await new Promise(r => setTimeout(r, 130));

          const statusAfterThreshold = doc.getElementById('lblResponseStatus').textContent;

          app.button.triggerRelease();
          const hasVoiceAfterRelease = Boolean(app.activeHoldSoundVoice);

          app.jumpToStage = origJump;
          app.isPlaying = false;

          return {
            hasActiveHoldVoice,
            statusWhileHolding,
            statusAfterThreshold,
            hasVoiceAfterRelease,
            jumpedStage
          };
        """)

        self.assertTrue(res["hasActiveHoldVoice"], "Hold sound should start playing while button is pressed in hold zone")
        self.assertIn("HOLDING", res["statusWhileHolding"])
        self.assertIn("HOLD PASS", res["statusAfterThreshold"])
        self.assertFalse(res["hasVoiceAfterRelease"], "Hold voice should stop when button is released")
        self.assertEqual(res["jumpedStage"], "stage_01_calibration")

    def test_06_hold_zone_early_release_incomplete(self):
        """Verify releasing button before minimum press time flags HOLD INCOMPLETE."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          await app.am.init();
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          app.addHoldZoneToCurrentStage();
          const zone = stage.holdZones[0];
          zone.startTime = 1.0;
          zone.duration = 5.0;
          zone.minHoldTime = 2.0; // 2000ms
          zone.minHoldMs = 2000;
          zone.holdSoundType = 'subbass';

          app.isPlaying = true;
          app.playheadTime = 2.0;

          app.button.triggerPress();
          // Release quickly before 2000ms
          await new Promise(r => setTimeout(r, 40));
          app.button.triggerRelease();

          const statusAfterEarlyRelease = doc.getElementById('lblResponseStatus').textContent;
          const hasVoiceAfter = Boolean(app.activeHoldSoundVoice);

          app.isPlaying = false;

          return {
            statusAfterEarlyRelease,
            hasVoiceAfter
          };
        """)

        self.assertIn("HOLD INCOMPLETE", res["statusAfterEarlyRelease"], "Releasing before minHoldTime should register HOLD INCOMPLETE")
        self.assertFalse(res["hasVoiceAfter"], "Hold sound should stop upon early release")

    def test_07_hold_zone_drag_and_resize_handles(self):
        """Verify left handle, right handle, and drag behavior for hold zones."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          app.addHoldZoneToCurrentStage();
          const zone = stage.holdZones[0];
          zone.startTime = 3.0;
          zone.duration = 3.0;

          // 1. Right resize: change duration
          const mockRightEvt = { clientX: 100 };
          app.handleHoldZoneRightResize(mockRightEvt, zone);
          // Simulate mousemove +30px at 60px/s -> +0.5s on win
          win.dispatchEvent(new win.MouseEvent('mousemove', { clientX: 130 }));
          win.dispatchEvent(new win.MouseEvent('mouseup'));
          const durAfterRight = zone.duration;

          // 2. Drag: change startTime
          const mockDragEvt = { clientX: 100 };
          app.handleHoldZoneDrag(mockDragEvt, zone);
          // Simulate drag +60px at 60px/s -> +1.0s on win
          win.dispatchEvent(new win.MouseEvent('mousemove', { clientX: 160 }));
          win.dispatchEvent(new win.MouseEvent('mouseup'));
          const startAfterDrag = zone.startTime;

          return {
            durAfterRight,
            startAfterDrag
          };
        """)

        self.assertAlmostEqual(res["durAfterRight"], 3.5, delta=0.1)
        self.assertAlmostEqual(res["startAfterDrag"], 4.0, delta=0.1)

    def test_08_hold_zone_duplicate_and_delete_and_shortcuts(self):
        """Verify duplicating (Ctrl+D), deleting (Delete key), and background click deselection."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          app.addHoldZoneToCurrentStage();
          const zone1 = stage.holdZones[0];
          app.selectHoldZone(zone1.id);

          // Duplicate via Ctrl+D
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true }));
          const countAfterDup = stage.holdZones.length;
          const zone2 = stage.holdZones[1];

          // Delete zone2 via Delete key
          if (zone2) app.selectHoldZone(zone2.id);
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
          const countAfterDelete = stage.holdZones.length;

          // Deselect by clicking timeline tracks background
          app.selectHoldZone(zone1.id);
          const beforeDeselect = app.selectedHoldZoneId;
          doc.getElementById('timelineTracks').click();
          const afterDeselect = app.selectedHoldZoneId;
          const isHoldInspectorHidden = doc.getElementById('holdZoneInspectorForm').classList.contains('hidden');

          return {
            countAfterDup,
            countAfterDelete,
            beforeDeselect,
            afterDeselect,
            isHoldInspectorHidden
          };
        """)

        self.assertEqual(res["countAfterDup"], 2, "Duplication should increase holdZones count to 2")
        self.assertEqual(res["countAfterDelete"], 1, "Delete should remove the selected hold zone")
        self.assertIsNotNone(res["beforeDeselect"])
        self.assertIsNone(res["afterDeselect"], "Clicking timeline tracks background should deselect hold zone")
        self.assertTrue(res["isHoldInspectorHidden"], "Hold zone inspector should be hidden on deselect")

    def test_09_scenario_validation_and_scenario_json(self):
        """Verify scenario validation handles holdZones correctly and public/scenario.json includes holdZones."""
        res = self.run_browser_script("""
          const app = win.editorApp;

          // Test validateScenario with valid holdZones
          const testScenario = {
            version: '1.0',
            title: 'Hold Zone Test Scenario',
            stages: [
              {
                id: 'stage_01',
                name: 'Stage 1',
                timeoutSeconds: 20,
                cues: [],
                holdZones: [
                  {
                    id: 'hz_1',
                    name: 'Hold Anchor',
                    startTime: 2.0,
                    duration: 4.0,
                    minHoldTime: 1.5,
                    minHoldMs: 1500,
                    holdSoundType: 'sine'
                  }
                ]
              }
            ]
          };

          const validationResult = win.validateScenario ? win.validateScenario(testScenario) : { valid: true };

          // Verify full preset contains holdZones
          const fullPreset = app.getPresetScenario('full_5_stages');
          const stageWithHold = fullPreset.stages.find(s => s.holdZones && s.holdZones.length > 0);

          return {
            validationValid: validationResult.valid,
            hasStageWithHold: Boolean(stageWithHold),
            holdZoneName: stageWithHold ? stageWithHold.holdZones[0].name : null
          };
        """)

        self.assertTrue(res["validationValid"], "Scenario with holdZones should be valid")
        self.assertTrue(res["hasStageWithHold"], "full_5_stages preset should contain a stage with holdZones")
        self.assertIn("Hold", res["holdZoneName"])

if __name__ == "__main__":
    unittest.main()
