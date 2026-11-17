"""
test_editor_response_zone_toggle.py — Headless Integration Tests for Expected Response Zone Enable/Disable Toggle
Tests:
1. Presence of intuitive enable/disable toggles in Stage Inspector and Response Zone Inspector (#responseZoneInspectorForm).
2. Toggling response zone off:
   - Strips removed from timeline tracks (.timeline-response-zone count === 0).
   - Stage response requirement disabled (requireResponse: false, expectedResponseWindow.enabled: false).
   - Checkboxes and badges in both inspectors synchronized to disabled state.
3. Enabling response zone:
   - Strips re-added to timeline tracks.
   - Stage response requirement enabled (requireResponse: true, expectedResponseWindow.enabled: true).
   - Checkboxes and badges synchronized to enabled state.
4. SingleButton reaction evaluator behaviour when disabled:
   - Loop step does not trigger MISSED / TIMEOUT when cue latency expires.
   - Button presses do not trigger PANIC / FALSE or FALSE ALARM penalties.
   - Button presses do not trigger ANTICIPATION / EARLY or SLUGGISH / LATE penalties.
5. Selection and inspection stability:
   - Selecting cues and switching back to response zone inspector retains correct state.
   - Scenario validation accepts disabled or omitted response zones with 0 errors.
6. Undo and redo:
   - Undo restores enabled response zone and timeline strip.
   - Redo restores disabled state and removes timeline strip.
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

class TestEditorResponseZoneToggle(unittest.TestCase):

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
        while ((!win.editorApp || !win.editorApp.isReady) && attempts < 60) {{
          await new Promise(r => setTimeout(r, 100));
          attempts++;
        }}

        if (!win.editorApp) {{
          document.body.setAttribute('data-test-result', JSON.stringify({{ error: 'TIMEOUT_WAITING_FOR_EDITOR' }}));
          return;
        }}

        if (win.editorApp.readyPromise) {{
          await win.editorApp.readyPromise;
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
        harness_path = os.path.join(PROJECT_ROOT, "tests", "_harness_resp_zone_toggle.html")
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
            f"http://127.0.0.1:{self.port}/tests/_harness_resp_zone_toggle.html"
        ]

        result = subprocess.run(cmd, capture_output=True, encoding='utf-8', errors='replace', timeout=25)
        dom = result.stdout

        marker = 'data-test-result="'
        idx = dom.find(marker)
        if idx == -1:
            self.fail(f"Could not find test result marker in browser output:\n{dom[:1000]}")

        start_quote = idx + len(marker)
        end_quote = dom.find('"', start_quote)
        raw_json = dom[start_quote:end_quote].replace('&quot;', '"')
        parsed = json.loads(raw_json)
        return parsed

    def test_01_toggle_controls_exist_and_initial_state(self):
        """Verify toggle controls exist in both Stage Inspector and Response Zone Inspector."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.selectExpectedResponseZone();

        const stageRespCheckbox = doc.getElementById('stageResponseZoneEnabledInput');
        const stageRequireCheckbox = doc.getElementById('stageRequireResponseInput');
        const btnStageToggle = doc.getElementById('btnStageToggleResponseZone');

        const respZoneCheckbox = doc.getElementById('respZoneEnabledCheckbox');
        const respRequireCheckbox = doc.getElementById('respZoneRequireCheckbox');
        const btnToggleZone = doc.getElementById('btnToggleResponseZone');
        const respNotice = doc.getElementById('respZoneDisabledNotice');
        const lblBadge = doc.getElementById('lblResponseBadge');

        const timelineZones = doc.querySelectorAll('.timeline-response-zone');

        return {
          hasStageRespCheckbox: Boolean(stageRespCheckbox),
          hasStageRequireCheckbox: Boolean(stageRequireCheckbox),
          hasBtnStageToggle: Boolean(btnStageToggle),
          hasRespZoneCheckbox: Boolean(respZoneCheckbox),
          hasRespRequireCheckbox: Boolean(respRequireCheckbox),
          hasBtnToggleZone: Boolean(btnToggleZone),
          stageRespChecked: stageRespCheckbox ? stageRespCheckbox.checked : false,
          respZoneChecked: respZoneCheckbox ? respZoneCheckbox.checked : false,
          isStageZoneEnabled: app.isResponseZoneEnabled(),
          badgeText: lblBadge ? lblBadge.textContent : '',
          noticeHidden: respNotice ? respNotice.classList.contains('hidden') : false,
          timelineZoneCount: timelineZones.length
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertTrue(d['hasStageRespCheckbox'], "Stage Inspector should have response zone checkbox")
        self.assertTrue(d['hasBtnStageToggle'], "Stage Inspector should have toggle button")
        self.assertTrue(d['hasRespZoneCheckbox'], "Response Zone Inspector should have enabled checkbox")
        self.assertTrue(d['hasBtnToggleZone'], "Response Zone Inspector should have toggle button")
        self.assertTrue(d['stageRespChecked'], "Stage checkbox should be checked initially")
        self.assertTrue(d['respZoneChecked'], "Response zone checkbox should be checked initially")
        self.assertTrue(d['isStageZoneEnabled'], "isResponseZoneEnabled should return true initially")
        self.assertEqual(d['badgeText'], 'WINDOW')
        self.assertTrue(d['noticeHidden'], "Disabled notice should be hidden initially")
        self.assertGreater(d['timelineZoneCount'], 0, "Timeline should have response zone strips")

    def test_02_disable_response_zone_removes_strip_and_updates_state(self):
        """Verify unchecking response zone checkbox disables stage requirements and removes timeline strip."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.selectExpectedResponseZone();

        const respCheckbox = doc.getElementById('respZoneEnabledCheckbox');
        respCheckbox.checked = false;
        respCheckbox.dispatchEvent(new win.Event('change', { bubbles: true }));

        const stage = app.getCurrentStage();
        const timelineZones = doc.querySelectorAll('.timeline-response-zone');
        const stageCheckbox = doc.getElementById('stageResponseZoneEnabledInput');
        const stageRequire = doc.getElementById('stageRequireResponseInput');
        const lblBadge = doc.getElementById('lblResponseBadge');
        const respNotice = doc.getElementById('respZoneDisabledNotice');
        const btnToggleZone = doc.getElementById('btnToggleResponseZone');
        const btnStageToggle = doc.getElementById('btnStageToggleResponseZone');

        const minLatInput = doc.getElementById('stageMinLatencyInput');
        const maxLatInput = doc.getElementById('stageMaxLatencyInput');

        return {
          isZoneEnabled: app.isResponseZoneEnabled(),
          stageRequireResponse: stage.requireResponse,
          windowEnabled: stage.expectedResponseWindow ? stage.expectedResponseWindow.enabled : null,
          timelineZoneCount: timelineZones.length,
          stageCheckboxChecked: stageCheckbox.checked,
          stageRequireChecked: stageRequire.checked,
          badgeText: lblBadge.textContent,
          noticeVisible: !respNotice.classList.contains('hidden'),
          btnToggleZoneText: btnToggleZone ? btnToggleZone.textContent : '',
          btnStageToggleText: btnStageToggle ? btnStageToggle.textContent : '',
          minLatDisabled: minLatInput ? minLatInput.disabled : false,
          maxLatDisabled: maxLatInput ? maxLatInput.disabled : false
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertFalse(d['isZoneEnabled'], "Response zone should be disabled")
        self.assertFalse(d['stageRequireResponse'], "stage.requireResponse should be false")
        self.assertFalse(d['windowEnabled'], "stage.expectedResponseWindow.enabled should be false")
        self.assertEqual(d['timelineZoneCount'], 0, "Timeline response zone strips must be removed (count 0)")
        self.assertFalse(d['stageCheckboxChecked'], "Stage response checkbox should be unchecked")
        self.assertFalse(d['stageRequireChecked'], "Stage require response checkbox should be unchecked")
        self.assertTrue(d['minLatDisabled'], "Stage min latency input should be disabled when zone is disabled")
        self.assertTrue(d['maxLatDisabled'], "Stage max latency input should be disabled when zone is disabled")
        self.assertEqual(d['badgeText'], 'DISABLED', "Badge should display DISABLED")
        self.assertTrue(d['noticeVisible'], "Disabled warning notice should be visible")
        self.assertIn("ENABLE", d['btnToggleZoneText'].upper())
        self.assertIn("ENABLE", d['btnStageToggleText'].upper())

    def test_03_enable_response_zone_via_button_restores_strip(self):
        """Verify clicking Enable button in Stage Inspector restores response zone and timeline strip."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        // First disable it
        app.setResponseZoneEnabled(false, false);

        const initialZoneCount = doc.querySelectorAll('.timeline-response-zone').length;

        // Click enable button in Stage Inspector
        const btnStageToggle = doc.getElementById('btnStageToggleResponseZone');
        btnStageToggle.click();

        const stage = app.getCurrentStage();
        const afterZoneCount = doc.querySelectorAll('.timeline-response-zone').length;
        const stageCheckbox = doc.getElementById('stageResponseZoneEnabledInput');
        const respCheckbox = doc.getElementById('respZoneEnabledCheckbox');
        const isZoneEnabled = app.isResponseZoneEnabled();

        return {
          initialZoneCount,
          afterZoneCount,
          stageRequireResponse: stage.requireResponse,
          windowEnabled: stage.expectedResponseWindow.enabled,
          isZoneEnabled,
          stageCheckboxChecked: stageCheckbox.checked,
          respCheckboxChecked: respCheckbox.checked
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertEqual(d['initialZoneCount'], 0, "Initial disabled count should be 0")
        self.assertGreater(d['afterZoneCount'], 0, "Timeline strip should be re-rendered (count > 0)")
        self.assertTrue(d['stageRequireResponse'], "stage.requireResponse should be true")
        self.assertTrue(d['windowEnabled'], "stage.expectedResponseWindow.enabled should be true")
        self.assertTrue(d['isZoneEnabled'], "isResponseZoneEnabled should be true")
        self.assertTrue(d['stageCheckboxChecked'])
        self.assertTrue(d['respCheckboxChecked'])

    def test_04_single_button_reaction_evaluator_no_penalty_when_disabled(self):
        """Verify SingleButton reaction evaluator does not penalize or timeout when disabled."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.setResponseZoneEnabled(false, false);

        // 1. Simulate expired cue latency past maxLatencyMs (3500ms ago)
        const targetCue = app.getCurrentStage().cues[0];
        app.button.setActiveCue(targetCue, win.performance.now() - 3500);

        app.isPlaying = true;
        app.playbackLoopStep(win.performance.now());
        app.isPlaying = false;

        const statusAfterTimeoutCheck = doc.getElementById('lblResponseStatus').textContent;
        const hasActiveAfterTimeout = app.button.hasActiveExpectedCue();

        // 2. Simulate unprompted press (no active cue)
        app.button.triggerPress();
        app.button.triggerRelease();

        const unpromptedStatus = doc.getElementById('lblResponseStatus').textContent;
        const unpromptedMetric = doc.getElementById('reactionMetricVal').textContent;

        // 3. Simulate timed press with latency
        app.button.setActiveCue(targetCue, win.performance.now() - 50); // fast (50ms < 150ms)
        app.button.triggerPress();
        app.button.triggerRelease();

        const earlyStatus = doc.getElementById('lblResponseStatus').textContent;

        return {
          statusAfterTimeoutCheck,
          hasActiveAfterTimeout,
          unpromptedStatus,
          unpromptedMetric,
          earlyStatus
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertNotIn("MISSED", d['statusAfterTimeoutCheck'], "Should not penalize with MISSED / TIMEOUT when disabled")
        self.assertNotIn("TIMEOUT", d['statusAfterTimeoutCheck'], "Should not penalize with MISSED / TIMEOUT when disabled")
        self.assertFalse(d['hasActiveAfterTimeout'], "Active cue should be cleared or inactive")
        self.assertNotIn("PANIC", d['unpromptedMetric'], "Metric should not show PANIC / FALSE when disabled")
        self.assertNotIn("FALSE ALARM", d['unpromptedStatus'], "Status should not show FALSE ALARM when disabled")
        self.assertNotIn("ANTICIPATION", d['earlyStatus'], "Status should not penalize ANTICIPATION when disabled")

    def test_05_scenario_validation_accepts_disabled_and_omitted_response_zones(self):
        """Verify scenario validation accepts disabled and omitted response zones without errors."""
        js = """
        const app = win.editorApp;
        
        // Construct scenario with disabled zone and omitted zone
        const testScenario = {
          version: '1.0',
          title: 'Validation Test',
          stages: [
            {
              id: 'stage_disabled',
              name: 'Disabled Zone Stage',
              timeoutSeconds: 10,
              requireResponse: false,
              expectedResponseWindow: {
                minLatencyMs: 200,
                maxLatencyMs: 2000,
                enabled: false
              },
              cues: [
                { id: 'cue_1', name: 'Cue 1', time: 1.0, duration: 1.0, type: 'sine', frequency: 1000, azimuth: 0 }
              ]
            },
            {
              id: 'stage_omitted',
              name: 'Omitted Zone Stage',
              timeoutSeconds: 10,
              requireResponse: false,
              cues: [
                { id: 'cue_2', name: 'Cue 2', time: 2.0, duration: 1.0, type: 'sine', frequency: 500, azimuth: 90 }
              ]
            }
          ]
        };

        const result = app.validateScenarioData(testScenario);
        return {
          valid: result.valid,
          errors: result.errors,
          warnings: result.warnings
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertTrue(d['valid'], f"Scenario with disabled/omitted response zones should be valid. Errors: {d['errors']}")
        self.assertEqual(len(d['errors']), 0)

    def test_06_undo_redo_response_zone_toggle(self):
        """Verify undo and redo cleanly restores toggling the response zone on and off."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.clearHistory();

        const initialZoneEnabled = app.isResponseZoneEnabled();
        const initialTimelineCount = doc.querySelectorAll('.timeline-response-zone').length;

        // Toggle response zone off via button
        const btnToggle = doc.getElementById('btnToggleResponseZone');
        btnToggle.click();

        const afterToggleEnabled = app.isResponseZoneEnabled();
        const afterToggleCount = doc.querySelectorAll('.timeline-response-zone').length;
        const canUndoAfterToggle = app.canUndo();

        // Undo toggle
        app.undo();

        const afterUndoEnabled = app.isResponseZoneEnabled();
        const afterUndoCount = doc.querySelectorAll('.timeline-response-zone').length;
        const canRedoAfterUndo = app.canRedo();

        // Redo toggle
        app.redo();

        const afterRedoEnabled = app.isResponseZoneEnabled();
        const afterRedoCount = doc.querySelectorAll('.timeline-response-zone').length;

        return {
          initialZoneEnabled,
          initialTimelineCount,
          afterToggleEnabled,
          afterToggleCount,
          canUndoAfterToggle,
          afterUndoEnabled,
          afterUndoCount,
          canRedoAfterUndo,
          afterRedoEnabled,
          afterRedoCount
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertTrue(d['initialZoneEnabled'])
        self.assertGreater(d['initialTimelineCount'], 0)
        self.assertFalse(d['afterToggleEnabled'])
        self.assertEqual(d['afterToggleCount'], 0)
        self.assertTrue(d['canUndoAfterToggle'])
        self.assertTrue(d['afterUndoEnabled'], "Undo should restore enabled response zone")
        self.assertGreater(d['afterUndoCount'], 0, "Undo should restore timeline response zone strips")
        self.assertTrue(d['canRedoAfterUndo'])
        self.assertFalse(d['afterRedoEnabled'], "Redo should re-disable response zone")
        self.assertEqual(d['afterRedoCount'], 0, "Redo should remove timeline strips")

    def test_07_delete_zone_via_button_and_keyboard(self):
        """Verify deleting a response zone via the inspector button and via the Delete key."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.clearHistory();

        const stage = app.getCurrentStage();
        const firstCue = stage.cues[0];

        // Select the response zone anchored to firstCue
        app.selectExpectedResponseZone(firstCue);

        // Click btnDeleteResponseZone
        const btnDelete = doc.getElementById('btnDeleteResponseZone');
        btnDelete.click();

        const cueExpectAfterDeleteBtn = app.getCurrentStage().cues[0].expectResponse;
        const isFormHiddenAfterDelete = doc.getElementById('responseZoneInspectorForm').classList.contains('hidden');
        const canUndoAfterDelete = app.canUndo();

        // Undo to restore
        app.undo();
        const cueExpectAfterUndo = app.getCurrentStage().cues[0].expectResponse;

        // Select zone again and trigger Delete key
        app.selectExpectedResponseZone(app.getCurrentStage().cues[0]);
        const delEvent = new win.KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true });
        win.dispatchEvent(delEvent);

        const cueExpectAfterKeyDelete = app.getCurrentStage().cues[0].expectResponse;
        const isFormHiddenAfterKeyDelete = doc.getElementById('responseZoneInspectorForm').classList.contains('hidden');

        return {
          cueExpectAfterDeleteBtn,
          isFormHiddenAfterDelete,
          canUndoAfterDelete,
          cueExpectAfterUndo,
          cueExpectAfterKeyDelete,
          isFormHiddenAfterKeyDelete
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertFalse(d['cueExpectAfterDeleteBtn'], "Cue expectResponse should be false after delete button click")
        self.assertTrue(d['isFormHiddenAfterDelete'], "Response zone inspector should be hidden after delete")
        self.assertTrue(d['canUndoAfterDelete'], "Undo should be available after delete")
        self.assertTrue(d['cueExpectAfterUndo'], "Cue expectResponse should be true after undo")
        self.assertFalse(d['cueExpectAfterKeyDelete'], "Cue expectResponse should be false after Delete key")
        self.assertTrue(d['isFormHiddenAfterKeyDelete'], "Response zone inspector should be hidden after Delete key")

    def test_08_add_response_zone_button_and_undo(self):
        """Verify + RESP ZONE button adds/enables response zone and undo restores disabled state."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');

        // Disable zone on current stage
        app.setResponseZoneEnabled(false, false);
        app.getCurrentStage().cues.forEach(c => { c.expectResponse = false; });
        app.renderTimeline();
        app.updateStageInspector();
        app.saveDraft();
        app.clearHistory();

        const initialZoneEnabled = app.isResponseZoneEnabled();
        const initialCount = doc.querySelectorAll('.timeline-response-zone').length;

        // Click + RESP ZONE button in cue add strip
        const btnAdd = doc.getElementById('btnAddResponseZone');
        btnAdd.click();

        const afterAddEnabled = app.isResponseZoneEnabled();
        const afterAddCount = doc.querySelectorAll('.timeline-response-zone').length;
        const canUndo = app.canUndo();

        // Undo
        app.undo();
        const afterUndoEnabled = app.isResponseZoneEnabled();
        const afterUndoCount = doc.querySelectorAll('.timeline-response-zone').length;

        return {
          initialZoneEnabled,
          initialCount,
          afterAddEnabled,
          afterAddCount,
          canUndo,
          afterUndoEnabled,
          afterUndoCount
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertFalse(d['initialZoneEnabled'])
        self.assertEqual(d['initialCount'], 0)
        self.assertTrue(d['afterAddEnabled'], "+ RESP ZONE button should enable response zone")
        self.assertGreater(d['afterAddCount'], 0, "+ RESP ZONE should render timeline zone strip")
        self.assertTrue(d['canUndo'], "Undo should be available after adding zone")
        self.assertFalse(d['afterUndoEnabled'], "Undo should restore disabled state")
        self.assertEqual(d['afterUndoCount'], 0, "Undo should remove timeline strip")

    def test_09_resp_zone_require_checkbox_undo(self):
        """Verify unchecking Require Response checkbox records undo snapshot and undo restores it."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.selectExpectedResponseZone();
        app.clearHistory();

        const checkbox = doc.getElementById('respZoneRequireCheckbox');
        checkbox.checked = false;
        checkbox.dispatchEvent(new win.Event('change', { bubbles: true }));

        const stageAfterToggle = app.getCurrentStage().requireResponse;
        const canUndo = app.canUndo();

        app.undo();
        const stageAfterUndo = app.getCurrentStage().requireResponse;
        const isZoneEnabledAfterUndo = app.isResponseZoneEnabled();

        return {
          stageAfterToggle,
          canUndo,
          stageAfterUndo,
          isZoneEnabledAfterUndo
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertFalse(d['stageAfterToggle'])
        self.assertTrue(d['canUndo'])
        self.assertTrue(d['stageAfterUndo'])
        self.assertTrue(d['isZoneEnabledAfterUndo'])

    def test_10_btn_stage_inspect_response_zone_when_disabled(self):
        """Verify #btnStageInspectResponseZone in Stage Inspector opens Expected Response Zone inspector when disabled."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        // Disable response zone
        app.setResponseZoneEnabled(false, false);
        // Deselect all
        app.deselectAll();

        const formHiddenInitially = doc.getElementById('responseZoneInspectorForm').classList.contains('hidden');

        // Click INSPECT button in Stage Inspector
        const btnInspect = doc.getElementById('btnStageInspectResponseZone');
        btnInspect.click();

        const formHiddenAfterClick = doc.getElementById('responseZoneInspectorForm').classList.contains('hidden');
        const badgeText = doc.getElementById('lblResponseBadge').textContent;
        const noticeVisible = !doc.getElementById('respZoneDisabledNotice').classList.contains('hidden');
        const isSelectedZone = app.selectedZoneType === 'expected';

        return {
          hasBtnInspect: Boolean(btnInspect),
          formHiddenInitially,
          formHiddenAfterClick,
          badgeText,
          noticeVisible,
          isSelectedZone
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertTrue(d['hasBtnInspect'], "#btnStageInspectResponseZone should exist in Stage Inspector")
        self.assertTrue(d['formHiddenInitially'], "Response zone inspector should be hidden initially")
        self.assertFalse(d['formHiddenAfterClick'], "Response zone inspector should be visible after clicking INSPECT")
        self.assertEqual(d['badgeText'], 'DISABLED')
        self.assertTrue(d['noticeVisible'], "Disabled warning notice should be shown")
        self.assertTrue(d['isSelectedZone'], "selectedZoneType should be 'expected'")

    def test_11_btn_delete_response_zone_enables_when_disabled(self):
        """Verify clicking #btnDeleteResponseZone (labeled ADD / ENABLE ZONE) when disabled successfully enables zone."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        app.selectExpectedResponseZone();
        app.setResponseZoneEnabled(false, false);

        const initialZoneEnabled = app.isResponseZoneEnabled();
        const btnDelete = doc.getElementById('btnDeleteResponseZone');
        const btnDeleteText = btnDelete.textContent;

        // Click the button that now says ADD / ENABLE ZONE
        btnDelete.click();

        const afterClickEnabled = app.isResponseZoneEnabled();
        const afterClickZoneCount = doc.querySelectorAll('.timeline-response-zone').length;
        const stage = app.getCurrentStage();

        return {
          initialZoneEnabled,
          btnDeleteText,
          afterClickEnabled,
          afterClickZoneCount,
          requireResponse: stage.requireResponse,
          windowEnabled: stage.expectedResponseWindow ? stage.expectedResponseWindow.enabled : null
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertFalse(d['initialZoneEnabled'])
        self.assertIn("ENABLE", d['btnDeleteText'].upper())
        self.assertTrue(d['afterClickEnabled'], "Clicking button when disabled should enable response zone")
        self.assertGreater(d['afterClickZoneCount'], 0, "Timeline strip should be restored")
        self.assertTrue(d['requireResponse'])
        self.assertTrue(d['windowEnabled'])

    def test_12_stage_switching_updates_response_zone_inspector(self):
        """Verify switching stages while response zone inspector is open updates to reflect the newly active stage."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        // Add a second stage and disable response zone on it
        app.addNewStage();
        const stage2 = app.getCurrentStage();
        stage2.id = 'stage_02_disabled';
        stage2.name = 'Stage 2 Disabled';
        app.setResponseZoneEnabled(false, false);

        // Select Stage 1 (enabled) and open response zone inspector
        app.selectStage(0);
        app.selectExpectedResponseZone();

        const stage1Name = doc.getElementById('respZoneStageName').value;
        const stage1Badge = doc.getElementById('lblResponseBadge').textContent;

        // Switch to Stage 2 (disabled)
        app.selectStage(1);

        const stage2Name = doc.getElementById('respZoneStageName').value;
        const stage2Badge = doc.getElementById('lblResponseBadge').textContent;
        const isStage2NoticeVisible = !doc.getElementById('respZoneDisabledNotice').classList.contains('hidden');

        return {
          stage1Name,
          stage1Badge,
          stage2Name,
          stage2Badge,
          isStage2NoticeVisible
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertIn('stage_01', d['stage1Name'])
        self.assertEqual(d['stage1Badge'], 'WINDOW')
        self.assertIn('Stage 2 Disabled', d['stage2Name'])
        self.assertEqual(d['stage2Badge'], 'DISABLED')
        self.assertTrue(d['isStage2NoticeVisible'])

    def test_13_cue_expect_response_checkbox_syncs_inspectors(self):
        """Verify toggling expectResponse on a cue synchronizes Stage Inspector and Response Zone inspector."""
        js = """
        const app = win.editorApp;
        app.loadPreset('stage_1_calib');
        // Disable response zone on stage
        app.setResponseZoneEnabled(false, false);

        // Select first cue
        const stage = app.getCurrentStage();
        app.selectCue(stage.cues[0].id);

        // Check Expect Response in Cue Inspector
        const cueCheckbox = doc.getElementById('cueExpectResponseCheckbox');
        cueCheckbox.checked = true;
        cueCheckbox.dispatchEvent(new win.Event('change', { bubbles: true }));

        const isZoneEnabledAfterCueCheck = app.isResponseZoneEnabled();
        const stageCheckboxChecked = doc.getElementById('stageResponseZoneEnabledInput').checked;
        const btnStageToggleText = doc.getElementById('btnStageToggleResponseZone').textContent;
        const timelineCount = doc.querySelectorAll('.timeline-response-zone').length;

        return {
          isZoneEnabledAfterCueCheck,
          stageCheckboxChecked,
          btnStageToggleText,
          timelineCount
        };
        """
        res = self.run_browser_script(js)
        self.assertNotIn('error', res, f"Browser test error: {res.get('error')}")
        d = res['data']
        self.assertTrue(d['isZoneEnabledAfterCueCheck'], "Zone should be enabled after checking Expect Response on cue")
        self.assertTrue(d['stageCheckboxChecked'], "Stage response checkbox should be checked")
        self.assertIn("DISABLE", d['btnStageToggleText'].upper())
        self.assertGreater(d['timelineCount'], 0, "Timeline strip should be rendered")

if __name__ == '__main__':
    unittest.main()
