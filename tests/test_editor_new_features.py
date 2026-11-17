"""
test_editor_new_features.py — Verification of New Features:
1. Editable expected response zone (timeline visual drag handles, resizing min/max latency).
2. Simple and Advanced cockpit view modes (mode switcher, persistent state, simplified spatial controls, collapsible dock).
3. Stage triggers ("jump to stage" cue with immediate and on_response conditions).
4. Custom trigger zones (creation, inspector configuration, resizing handles, and interactive single-button triggers).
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

class TestEditorNewFeatures(unittest.TestCase):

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
        harness_path = os.path.join(PROJECT_ROOT, "tests", "_harness_new_features.html")
        with open(harness_path, "w", encoding="utf-8") as f:
            f.write(html_harness)

        cmd = [
            self.chrome_path,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--virtual-time-budget=12000",
            "--dump-dom",
            f"http://127.0.0.1:{self.port}/tests/_harness_new_features.html"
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

    def test_01_editable_expected_response_zone(self):
        """Verify the expected response zone renders handles, is selectable, and can be edited/resized."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.stopPlayback();
          app.loadPreset('stage_1_calib');
          
          const stage = app.getCurrentStage();
          const zoneEl = doc.querySelector('.timeline-response-zone');
          if (!zoneEl) return { error: 'No response zone element found' };
          
          const leftHandle = zoneEl.querySelector('.zone-handle-left');
          const rightHandle = zoneEl.querySelector('.zone-handle-right');
          const hasHandles = Boolean(leftHandle && rightHandle);
          
          // Select response zone
          zoneEl.click();
          const isSelected = zoneEl.classList.contains('selected');
          
          // Test left handle resize simulation (changing minLatency)
          const anchorCue = stage.cues.find(c => c.expectResponse);
          const anchorTime = anchorCue ? anchorCue.time : 0;
          
          // Simulate drag left handle: move 50px to right -> +500ms
          const fakeEvent = { clientX: 100 };
          let simulatedMove = null;
          const origAddEvent = win.addEventListener;
          win.addEventListener = (type, handler) => {
            if (type === 'mousemove') simulatedMove = handler;
          };
          app.handleResponseZoneLeftResize(fakeEvent, stage, anchorTime);
          win.addEventListener = origAddEvent;
          
          if (simulatedMove) {
            simulatedMove({ clientX: 150 }); // deltaX = +50px
          }
          const updatedMin = stage.expectedResponseWindow.minLatencyMs;
          
          // Test right handle resize simulation (changing maxLatency)
          const fakeRightEvent = { clientX: 200 };
          let simulatedRightMove = null;
          win.addEventListener = (type, handler) => {
            if (type === 'mousemove') simulatedRightMove = handler;
          };
          app.handleResponseZoneRightResize(fakeRightEvent, stage, anchorTime);
          win.addEventListener = origAddEvent;
          
          if (simulatedRightMove) {
            simulatedRightMove({ clientX: 250 }); // deltaX = +50px
          }
          const updatedMax = stage.expectedResponseWindow.maxLatencyMs;
          
          return {
            hasHandles,
            isSelected,
            initialMin: 150,
            updatedMin,
            updatedMax,
            domMinInput: doc.getElementById('stageMinLatencyInput').value
          };
        """)

        self.assertTrue(res["hasHandles"], "Expected left and right resize handles on response zone")
        self.assertTrue(res["isSelected"], "Expected response zone to receive .selected class on click")
        self.assertGreater(res["updatedMin"], 150, "Expected min latency to increase after rightward left-handle drag")
        self.assertGreater(res["updatedMax"], 2000, "Expected max latency to be valid after handle interaction")

    def test_02_cockpit_view_mode_toggle(self):
        """Verify switching between Cockpit Advanced and Simple mode updates styles and persists."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          
          // Switch to simple mode
          app.setViewMode('simple', false);
          const isBodySimple = doc.body.classList.contains('view-simple');
          const isBodyNotAdvanced = !doc.body.classList.contains('view-advanced');
          const isSimpleBtnActive = doc.getElementById('btnModeSimple').classList.contains('active');
          const savedSimple = win.localStorage.getItem('sound_response_editor_view_mode');
          
          // Switch to advanced mode
          app.setViewMode('advanced', false);
          const isBodyAdvanced = doc.body.classList.contains('view-advanced');
          const isAdvancedBtnActive = doc.getElementById('btnModeAdvanced').classList.contains('active');
          const savedAdvanced = win.localStorage.getItem('sound_response_editor_view_mode');
          
          // Test bottom dock expand toggle button
          const dock = doc.getElementById('bottomDock');
          const toggleDockBtn = doc.getElementById('btnToggleCockpitDock');
          const initExpanded = dock.classList.contains('dock-expanded');
          toggleDockBtn.click();
          const toggledExpanded = dock.classList.contains('dock-expanded');
          toggleDockBtn.click();
          const restoredExpanded = dock.classList.contains('dock-expanded');
          
          return {
            isBodySimple,
            isBodyNotAdvanced,
            isSimpleBtnActive,
            savedSimple,
            isBodyAdvanced,
            isAdvancedBtnActive,
            savedAdvanced,
            initExpanded,
            toggledExpanded,
            restoredExpanded
          };
        """)

        self.assertTrue(res["isBodySimple"], "Body should have .view-simple class in simple mode")
        self.assertTrue(res["isBodyNotAdvanced"], "Body should not have .view-advanced class in simple mode")
        self.assertTrue(res["isSimpleBtnActive"], "Simple mode button should have .active class")
        self.assertEqual(res["savedSimple"], "simple", "localStorage should persist simple mode")
        self.assertTrue(res["isBodyAdvanced"], "Body should have .view-advanced class in advanced mode")
        self.assertTrue(res["isAdvancedBtnActive"], "Advanced mode button should have .active class")
        self.assertEqual(res["savedAdvanced"], "advanced", "localStorage should persist advanced mode")
        self.assertFalse(res["initExpanded"])
        self.assertTrue(res["toggledExpanded"], "Dock should expand on toggle click")
        self.assertFalse(res["restoredExpanded"], "Dock should return to compact state on second toggle click")

    def test_03_simple_spatial_controls(self):
        """Verify simple directional quick-buttons (Front, Right, Left, Behind) orient the selected cue."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          const cue = stage.cues[0];
          app.selectCue(cue.id);
          
          // Click 'Behind' direction button
          doc.getElementById('btnDirBehind').click();
          const azBehind = cue.azimuth;
          const isBehindActive = doc.getElementById('btnDirBehind').classList.contains('active');
          
          // Click 'Left' direction button
          doc.getElementById('btnDirLeft').click();
          const azLeft = cue.azimuth;
          const isLeftActive = doc.getElementById('btnDirLeft').classList.contains('active');
          
          // Click 'Right' direction button
          doc.getElementById('btnDirRight').click();
          const azRight = cue.azimuth;
          
          // Click 'Front' direction button
          doc.getElementById('btnDirFront').click();
          const azFront = cue.azimuth;
          
          return { azBehind, isBehindActive, azLeft, isLeftActive, azRight, azFront };
        """)

        self.assertEqual(res["azBehind"], 180, "Direction 'Behind' should set azimuth to 180°")
        self.assertEqual(res["azLeft"], -90, "Direction 'Left' should set azimuth to -90°")
        self.assertTrue(res["isLeftActive"], "Left button should be highlighted active when azimuth is -90°")
        self.assertEqual(res["azRight"], 90, "Direction 'Right' should set azimuth to 90°")
        self.assertEqual(res["azFront"], 0, "Direction 'Front' should set azimuth to 0°")

    def test_04_stage_triggers_jump_cue(self):
        """Verify adding and configuring a 'trigger' cue that jumps to another stage."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('full_5_stages');
          
          // Add trigger cue to stage 0
          app.currentStageIndex = 0;
          app.addCueToCurrentStage('trigger');
          
          const stage = app.getCurrentStage();
          const triggerCue = stage.cues.find(c => c.type === 'trigger');
          if (!triggerCue) return { error: 'Trigger cue not created' };
          
          app.selectCue(triggerCue.id);
          const isTriggerGroupVisible = !doc.getElementById('triggerParamsGroup').classList.contains('hidden');
          const targetStageVal = doc.getElementById('triggerTargetStageSelect').value;
          
          // Change condition to immediate and target to stage 2
          triggerCue.triggerCondition = 'immediate';
          triggerCue.targetStageId = 'stage_03_infrasound_dread';
          
          // Simulate playback encountering this cue
          app.jumpToStage(triggerCue.targetStageId);
          const newStage = app.getCurrentStage();
          const isJumped = newStage.id === 'stage_03_infrasound_dread';
          
          return {
            triggerCueType: triggerCue.type,
            isTriggerGroupVisible,
            targetStageVal,
            isJumped,
            newStageId: newStage.id
          };
        """)

        self.assertEqual(res["triggerCueType"], "trigger")
        self.assertTrue(res["isTriggerGroupVisible"], "Expected #triggerParamsGroup to be visible for trigger cue")
        self.assertTrue(res["isJumped"], "jumpToStage should navigate to target stage")
        self.assertEqual(res["newStageId"], "stage_03_infrasound_dread")

    def test_05_custom_trigger_zones(self):
        """Verify custom trigger zone creation, selection, inspector editing, and button press interaction."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          
          // Add custom trigger zone
          app.addTriggerZoneToCurrentStage();
          if (!stage.triggerZones || stage.triggerZones.length === 0) {
            return { error: 'No triggerZones array created on stage' };
          }
          
          const zone = stage.triggerZones[0];
          const hasId = Boolean(zone.id);
          
          // Select custom trigger zone
          app.selectTriggerZone(zone.id);
          const isZoneSelected = app.selectedTriggerZoneId === zone.id;
          const isInspectorVisible = !doc.getElementById('triggerZoneInspectorForm').classList.contains('hidden');
          
          // Update zone properties via inspector inputs
          const nameInput = doc.getElementById('zoneNameInput');
          nameInput.value = 'Custom Panic Zone';
          nameInput.dispatchEvent(new Event('input'));
          
          const actionSelect = doc.getElementById('zoneActionSelect');
          actionSelect.value = 'jump_stage';
          actionSelect.dispatchEvent(new Event('change'));
          
          const durInput = doc.getElementById('zoneDurationInput');
          durInput.value = '3.5';
          durInput.dispatchEvent(new Event('change'));
          
          // Test button press simulation while playback inside zone
          app.isPlaying = true;
          app.playheadTime = zone.startTime + 0.5; // Inside zone
          zone.targetStageId = 'stage_01_calibration';
          
          let jumpedTo = null;
          const origJump = app.jumpToStage.bind(app);
          app.jumpToStage = (target) => {
            jumpedTo = target;
          };
          
          // Simulate single button press
          app.button.triggerPress();
          app.button.triggerRelease();
          
          app.jumpToStage = origJump;
          app.isPlaying = false;
          
          return {
            hasId,
            isZoneSelected,
            isInspectorVisible,
            updatedName: zone.name,
            updatedAction: zone.action,
            updatedDuration: zone.duration,
            jumpedTo
          };
        """)

        self.assertTrue(res["hasId"])
        self.assertTrue(res["isZoneSelected"])
        self.assertTrue(res["isInspectorVisible"], "Trigger zone inspector form should be visible when zone is selected")
        self.assertEqual(res["updatedName"], "Custom Panic Zone")
        self.assertEqual(res["updatedAction"], "jump_stage")
        self.assertEqual(res["updatedDuration"], 3.5)
        self.assertEqual(res["jumpedTo"], "stage_01_calibration", "Button press in custom trigger zone should execute jump")

    def test_06_expected_response_zone_inspector_and_sync(self):
        """Verify selecting the expected response zone opens its inspector and syncs with the stage panel."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          
          const zoneEl = doc.querySelector('.timeline-response-zone');
          if (!zoneEl) return { error: 'No response zone element found' };
          
          // Click response zone to inspect
          zoneEl.click();
          
          const respForm = doc.getElementById('responseZoneInspectorForm');
          const isRespFormVisible = !respForm.classList.contains('hidden');
          const cueForm = doc.getElementById('cueInspectorForm');
          const isCueFormHidden = cueForm.classList.contains('hidden');
          
          // Verify inspector values
          const initialMinVal = doc.getElementById('respZoneMinLatencyInput').value;
          const initialMaxVal = doc.getElementById('respZoneMaxLatencyInput').value;
          
          // Edit in response zone inspector
          const minInput = doc.getElementById('respZoneMinLatencyInput');
          minInput.value = '220';
          minInput.dispatchEvent(new Event('input'));
          
          const stageMinVal = doc.getElementById('stageMinLatencyInput').value;
          const stageMinLatency = stage.expectedResponseWindow.minLatencyMs;
          
          // Edit in stage left-panel accordion and verify response inspector sync
          const stageMaxInput = doc.getElementById('stageMaxLatencyInput');
          stageMaxInput.value = '2400';
          stageMaxInput.dispatchEvent(new Event('input'));
          
          const respMaxVal = doc.getElementById('respZoneMaxLatencyInput').value;
          const stageMaxLatency = stage.expectedResponseWindow.maxLatencyMs;
          
          return {
            isRespFormVisible,
            isCueFormHidden,
            initialMinVal,
            initialMaxVal,
            stageMinVal,
            stageMinLatency,
            respMaxVal,
            stageMaxLatency
          };
        """)

        self.assertTrue(res["isRespFormVisible"], "Response zone inspector should be visible")
        self.assertTrue(res["isCueFormHidden"], "Cue inspector should be hidden")
        self.assertEqual(res["stageMinVal"], "220", "Editing response inspector min latency should sync to stage panel")
        self.assertEqual(res["stageMinLatency"], 220, "Stage data min latency should update")
        self.assertEqual(res["respMaxVal"], "2400", "Editing stage panel max latency should sync to response inspector")
        self.assertEqual(res["stageMaxLatency"], 2400, "Stage data max latency should update")

    def test_07_multiple_expected_response_zones(self):
        """Verify multiple cues with expectResponse: true each get their own visual response zone."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          
          // Add a second cue with expectResponse = true
          app.addCueToCurrentStage('sine');
          const secondCue = stage.cues[stage.cues.length - 1];
          secondCue.time = 5.0;
          secondCue.expectResponse = true;
          
          app.renderTimeline();
          
          const zones = doc.querySelectorAll('.timeline-response-zone');
          const count = zones.length;
          
          // Click second response zone
          zones[count - 1].click();
          const selectedAnchorId = app.selectedAnchorCue ? app.selectedAnchorCue.id : null;
          const anchorDisplayVal = doc.getElementById('respZoneAnchorCueInput').value;
          
          return {
            count,
            secondCueId: secondCue.id,
            selectedAnchorId,
            anchorDisplayVal
          };
        """)

        self.assertGreaterEqual(res["count"], 2, "Expected at least 2 response zones for 2 response cues")
        self.assertEqual(res["selectedAnchorId"], res["secondCueId"], "Selected response zone should anchor to second cue")
        self.assertIn(res["secondCueId"], res["anchorDisplayVal"], "Inspector anchor field should reference the cue ID")

    def test_08_single_raf_loop_on_stage_jump(self):
        """Verify jumpToStage during playback does not spawn duplicate concurrent animation frame loops."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('full_5_stages');
          
          // Track requestAnimationFrame calls
          let rafCalls = 0;
          const origRaf = win.requestAnimationFrame;
          win.requestAnimationFrame = (cb) => {
            rafCalls++;
            return origRaf(cb);
          };
          
          app.startPlayback();
          const hasRaf1 = Boolean(app.rafId);
          
          // Wait briefly in playback
          await new Promise(r => setTimeout(r, 150));
          const callsBeforeJump = rafCalls;
          
          // Trigger stage jump during playback
          app.jumpToStage(app.scenario.stages[1].id);
          const isPlayingAfterJump = app.isPlaying;
          const hasRaf2 = Boolean(app.rafId);
          
          // Wait briefly after jump
          await new Promise(r => setTimeout(r, 150));
          const callsAfterJump = rafCalls - callsBeforeJump;
          
          app.stopPlayback();
          win.requestAnimationFrame = origRaf;
          
          return {
            hasRaf1,
            isPlayingAfterJump,
            hasRaf2,
            callsBeforeJump,
            callsAfterJump,
            rafStopped: app.rafId === null
          };
        """)

        self.assertTrue(res["hasRaf1"])
        self.assertTrue(res["isPlayingAfterJump"])
        self.assertTrue(res["hasRaf2"])
        self.assertTrue(res["rafStopped"])
        # In ~150ms at 60fps, raf is called ~9 times. If loop doubled, callsAfterJump would be ~2x larger.
        ratio = res["callsAfterJump"] / max(res["callsBeforeJump"], 1)
        self.assertLess(ratio, 1.8, f"RAF call rate ratio {ratio} suggests duplicate concurrent loops")

    def test_09_custom_trigger_zone_shortcuts_and_deselect(self):
        """Verify custom trigger zones can be duplicated with Ctrl+D, deleted with Delete key, and deselected on empty track click."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          const stage = app.getCurrentStage();
          
          // Add custom trigger zone
          app.addTriggerZoneToCurrentStage();
          const zone1 = stage.triggerZones[0];
          app.selectTriggerZone(zone1.id);
          
          // Duplicate via keyboard shortcut Ctrl+D
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true }));
          const countAfterDup = stage.triggerZones.length;
          const zone2 = stage.triggerZones[1];
          
          // Select duplicated zone and delete it via Delete key
          if (zone2) app.selectTriggerZone(zone2.id);
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
          const countAfterDelete = stage.triggerZones.length;
          
          // Deselect by clicking empty track background
          app.selectTriggerZone(zone1.id);
          const beforeDeselectZone = app.selectedTriggerZoneId;
          
          doc.getElementById('timelineTracks').click();
          const afterDeselectZone = app.selectedTriggerZoneId;
          const afterDeselectType = app.selectedZoneType;
          const isTriggerInspectorHidden = doc.getElementById('triggerZoneInspectorForm').classList.contains('hidden');
          
          return {
            countAfterDup,
            countAfterDelete,
            beforeDeselectZone,
            afterDeselectZone,
            afterDeselectType,
            isTriggerInspectorHidden
          };
        """)

        self.assertEqual(res["countAfterDup"], 2, "Ctrl+D should duplicate the selected trigger zone")
        self.assertEqual(res["countAfterDelete"], 1, "Delete key should delete the selected trigger zone")
        self.assertIsNotNone(res["beforeDeselectZone"])
        self.assertIsNone(res["afterDeselectZone"], "Clicking timeline tracks background should deselect trigger zone")
        self.assertIsNone(res["afterDeselectType"])
        self.assertTrue(res["isTriggerInspectorHidden"], "Trigger zone inspector should hide when deselected")

if __name__ == "__main__":
    unittest.main()
