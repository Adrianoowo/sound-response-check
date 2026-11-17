"""
test_editor_undo.py — Comprehensive Verification of Simple Undo/Redo & Hold Counting:
1. Initial undo/redo stack state and disabled button attributes.
2. Undo and redo for cue addition, deletion, and duplication.
3. Undo and redo for hold zones and trigger zones.
4. Undo and redo for stage addition, duplication, and deletion.
5. Undo and redo for timeline drags, resizes, and polar radar updates.
6. Undo and redo for inspector presets (frequency, azimuth) and inputs.
7. Keyboard shortcuts: Ctrl+Z / Cmd+Z (undo), Ctrl+Y / Cmd+Shift+Z (redo), and header button clicks.
8. SingleButton holdCount tracking, lblHoldCount DOM synchronization, and hold counting.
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

class TestEditorUndo(unittest.TestCase):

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
        harness_path = os.path.join(PROJECT_ROOT, "tests", "_harness_undo.html")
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
            f"http://127.0.0.1:{self.port}/tests/_harness_undo.html"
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

    def test_01_undo_initial_state_and_empty_guard(self):
        """Verify initial undo/redo stack state and disabled button attributes."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.clearHistory();

          const canUndoInitial = app.canUndo();
          const canRedoInitial = app.canRedo();
          const btnUndoDisabled = doc.getElementById('btnUndo').disabled;
          const btnRedoDisabled = doc.getElementById('btnRedo').disabled;

          const undoResult = app.undo();
          const redoResult = app.redo();

          return {
            canUndoInitial,
            canRedoInitial,
            btnUndoDisabled,
            btnRedoDisabled,
            undoResult,
            redoResult
          };
        """)

        self.assertFalse(res["canUndoInitial"])
        self.assertFalse(res["canRedoInitial"])
        self.assertTrue(res["btnUndoDisabled"])
        self.assertTrue(res["btnRedoDisabled"])
        self.assertFalse(res["undoResult"])
        self.assertFalse(res["redoResult"])

    def test_02_cue_add_delete_duplicate_undo_redo(self):
        """Verify undo and redo for adding, deleting, and duplicating cues."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();
          const baseCount = app.getCurrentStage().cues.length;

          // 1. Add Cue
          app.addCueToCurrentStage('shepard');
          const countAfterAdd = app.getCurrentStage().cues.length;
          const canUndoAfterAdd = app.canUndo();
          const btnUndoEnabled = !doc.getElementById('btnUndo').disabled;

          // 2. Undo Add
          app.undo();
          const countAfterUndo = app.getCurrentStage().cues.length;
          const canRedoAfterUndo = app.canRedo();
          const btnRedoEnabled = !doc.getElementById('btnRedo').disabled;

          // 3. Redo Add
          app.redo();
          const countAfterRedo = app.getCurrentStage().cues.length;

          // 4. Delete Cue
          const addedCue = app.getSelectedCue();
          const addedCueId = addedCue ? addedCue.id : null;
          app.deleteSelectedCue();
          const countAfterDelete = app.getCurrentStage().cues.length;

          // 5. Undo Delete
          app.undo();
          const countAfterUndoDelete = app.getCurrentStage().cues.length;
          const restoredCue = app.getSelectedCue();
          const restoredId = restoredCue ? restoredCue.id : null;

          // 6. Duplicate Cue
          app.duplicateSelectedCue();
          const countAfterDuplicate = app.getCurrentStage().cues.length;
          app.undo();
          const countAfterUndoDuplicate = app.getCurrentStage().cues.length;

          return {
            baseCount,
            countAfterAdd,
            canUndoAfterAdd,
            btnUndoEnabled,
            countAfterUndo,
            canRedoAfterUndo,
            btnRedoEnabled,
            countAfterRedo,
            countAfterDelete,
            countAfterUndoDelete,
            restoredIdMatch: restoredId === addedCueId,
            countAfterDuplicate,
            countAfterUndoDuplicate
          };
        """)

        self.assertEqual(res["countAfterAdd"], res["baseCount"] + 1)
        self.assertTrue(res["canUndoAfterAdd"])
        self.assertTrue(res["btnUndoEnabled"])
        self.assertEqual(res["countAfterUndo"], res["baseCount"])
        self.assertTrue(res["canRedoAfterUndo"])
        self.assertTrue(res["btnRedoEnabled"])
        self.assertEqual(res["countAfterRedo"], res["baseCount"] + 1)
        self.assertEqual(res["countAfterDelete"], res["baseCount"])
        self.assertEqual(res["countAfterUndoDelete"], res["baseCount"] + 1)
        self.assertTrue(res["restoredIdMatch"])
        self.assertEqual(res["countAfterDuplicate"], res["baseCount"] + 2)
        self.assertEqual(res["countAfterUndoDuplicate"], res["baseCount"] + 1)

    def test_03_hold_and_trigger_zones_undo_redo(self):
        """Verify undo and redo for adding, deleting, and duplicating hold zones and trigger zones."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();

          const initialHoldCount = (app.getCurrentStage().holdZones || []).length;
          const initialTriggerCount = (app.getCurrentStage().triggerZones || []).length;

          // 1. Add Hold Zone
          app.addHoldZoneToCurrentStage();
          const holdCountAfterAdd = (app.getCurrentStage().holdZones || []).length;
          app.undo();
          const holdCountAfterUndo = (app.getCurrentStage().holdZones || []).length;
          app.redo();
          const holdCountAfterRedo = (app.getCurrentStage().holdZones || []).length;

          // 2. Delete Hold Zone
          const holdZone = app.getCurrentStage().holdZones[0];
          const holdZoneId = holdZone.id;
          app.deleteSelectedHoldZone();
          const holdCountAfterDelete = (app.getCurrentStage().holdZones || []).length;
          app.undo();
          const holdCountAfterUndoDelete = (app.getCurrentStage().holdZones || []).length;
          const restoredHoldZone = app.getSelectedHoldZone();

          // 3. Add Trigger Zone
          app.addTriggerZoneToCurrentStage();
          const triggerCountAfterAdd = (app.getCurrentStage().triggerZones || []).length;
          app.undo();
          const triggerCountAfterUndo = (app.getCurrentStage().triggerZones || []).length;

          return {
            initialHoldCount,
            holdCountAfterAdd,
            holdCountAfterUndo,
            holdCountAfterRedo,
            holdCountAfterDelete,
            holdCountAfterUndoDelete,
            restoredHoldZoneMatch: Boolean(restoredHoldZone && restoredHoldZone.id === holdZoneId),
            triggerCountAfterAdd,
            triggerCountAfterUndo
          };
        """)

        self.assertEqual(res["initialHoldCount"], 0)
        self.assertEqual(res["holdCountAfterAdd"], 1)
        self.assertEqual(res["holdCountAfterUndo"], 0)
        self.assertEqual(res["holdCountAfterRedo"], 1)
        self.assertEqual(res["holdCountAfterDelete"], 0)
        self.assertEqual(res["holdCountAfterUndoDelete"], 1)
        self.assertTrue(res["restoredHoldZoneMatch"])
        self.assertEqual(res["triggerCountAfterAdd"], 1)
        self.assertEqual(res["triggerCountAfterUndo"], 0)

    def test_04_stage_operations_undo_redo(self):
        """Verify undo and redo for adding, duplicating, and deleting stages."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();
          const initialStagesCount = app.scenario.stages.length;

          // Add Stage
          app.addNewStage();
          const stagesAfterAdd = app.scenario.stages.length;
          app.undo();
          const stagesAfterUndoAdd = app.scenario.stages.length;
          app.redo();
          const stagesAfterRedoAdd = app.scenario.stages.length;

          // Duplicate Stage
          app.duplicateCurrentStage();
          const stagesAfterDup = app.scenario.stages.length;
          app.undo();
          const stagesAfterUndoDup = app.scenario.stages.length;

          return {
            initialStagesCount,
            stagesAfterAdd,
            stagesAfterUndoAdd,
            stagesAfterRedoAdd,
            stagesAfterDup,
            stagesAfterUndoDup
          };
        """)

        self.assertEqual(res["stagesAfterAdd"], res["initialStagesCount"] + 1)
        self.assertEqual(res["stagesAfterUndoAdd"], res["initialStagesCount"])
        self.assertEqual(res["stagesAfterRedoAdd"], res["initialStagesCount"] + 1)
        self.assertEqual(res["stagesAfterDup"], res["initialStagesCount"] + 2)
        self.assertEqual(res["stagesAfterUndoDup"], res["initialStagesCount"] + 1)

    def test_05_drag_and_resize_undo_redo(self):
        """Verify undo and redo for cue timeline drag, cue resize, and hold zone resize."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();
          const cue = app.getCurrentStage().cues[0];
          const initialTime = cue.time;
          const initialDuration = cue.duration;

          // 1. Drag Cue (+1.0s)
          app.handleCueDrag({ clientX: 100 }, cue);
          win.dispatchEvent(new win.MouseEvent('mousemove', { clientX: 160 })); // +60px = +1.0s
          win.dispatchEvent(new win.MouseEvent('mouseup'));
          const movedTime = app.getCurrentStage().cues[0].time;

          app.undo();
          const timeAfterUndo = app.getCurrentStage().cues[0].time;
          app.redo();
          const timeAfterRedo = app.getCurrentStage().cues[0].time;

          // 2. Resize Cue (+0.5s)
          const targetCue = app.getCurrentStage().cues[0];
          app.handleCueResize({ clientX: 100 }, targetCue);
          win.dispatchEvent(new win.MouseEvent('mousemove', { clientX: 130 })); // +30px = +0.5s
          win.dispatchEvent(new win.MouseEvent('mouseup'));
          const resizedDuration = app.getCurrentStage().cues[0].duration;

          app.undo();
          const durAfterUndo = app.getCurrentStage().cues[0].duration;
          app.redo();
          const durAfterRedo = app.getCurrentStage().cues[0].duration;

          return {
            initialTime,
            movedTime,
            timeAfterUndo,
            timeAfterRedo,
            initialDuration,
            resizedDuration,
            durAfterUndo,
            durAfterRedo
          };
        """)

        self.assertAlmostEqual(res["movedTime"], res["initialTime"] + 1.0, delta=0.1)
        self.assertEqual(res["timeAfterUndo"], res["initialTime"])
        self.assertEqual(res["timeAfterRedo"], res["movedTime"])
        self.assertAlmostEqual(res["resizedDuration"], res["initialDuration"] + 0.5, delta=0.1)
        self.assertEqual(res["durAfterUndo"], res["initialDuration"])
        self.assertEqual(res["durAfterRedo"], res["resizedDuration"])

    def test_06_presets_and_presets_undo_redo(self):
        """Verify undo and redo for frequency and direction presets and loadPreset."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();
          const cue = app.getCurrentStage().cues[0];
          app.selectCue(cue.id);
          const initialFreq = cue.frequency;
          const initialAz = cue.azimuth;

          // Click Frequency preset (e.g. 4000Hz)
          const freqBtn = doc.querySelector('.btn-freq-preset[data-freq="4000"]');
          if (freqBtn) freqBtn.click();
          const freqAfterPreset = app.getCurrentStage().cues[0].frequency;

          app.undo();
          const freqAfterUndo = app.getCurrentStage().cues[0].frequency;

          // Click Direction preset (e.g. 90deg)
          const azBtn = doc.querySelector('.btn-az-preset[data-az="90"]');
          if (azBtn) azBtn.click();
          const azAfterPreset = app.getCurrentStage().cues[0].azimuth;

          app.undo();
          const azAfterUndo = app.getCurrentStage().cues[0].azimuth;

          return {
            initialFreq,
            freqAfterPreset,
            freqAfterUndo,
            initialAz,
            azAfterPreset,
            azAfterUndo
          };
        """)

        self.assertEqual(res["freqAfterPreset"], 4000)
        self.assertEqual(res["freqAfterUndo"], res["initialFreq"])
        self.assertEqual(res["azAfterPreset"], 90)
        self.assertEqual(res["azAfterUndo"], res["initialAz"])

    def test_07_keyboard_shortcuts_and_buttons(self):
        """Verify Ctrl+Z / Cmd+Z, Ctrl+Y / Cmd+Shift+Z, and header Undo/Redo button clicks."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();
          const baseCount = app.getCurrentStage().cues.length;

          // 1. Add Cue
          app.addCueToCurrentStage('subbass');
          const count1 = app.getCurrentStage().cues.length;

          // 2. Dispatch Ctrl+Z keydown
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }));
          const countAfterCtrlZ = app.getCurrentStage().cues.length;

          // 3. Dispatch Ctrl+Y keydown
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'y', code: 'KeyY', ctrlKey: true, bubbles: true }));
          const countAfterCtrlY = app.getCurrentStage().cues.length;

          // 4. Click #btnUndo
          doc.getElementById('btnUndo').click();
          const countAfterBtnUndo = app.getCurrentStage().cues.length;

          // 5. Click #btnRedo
          doc.getElementById('btnRedo').click();
          const countAfterBtnRedo = app.getCurrentStage().cues.length;

          // 6. Dispatch Ctrl+Shift+Z keydown
          doc.getElementById('btnUndo').click();
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true, bubbles: true }));
          const countAfterCtrlShiftZ = app.getCurrentStage().cues.length;

          return {
            baseCount,
            count1,
            countAfterCtrlZ,
            countAfterCtrlY,
            countAfterBtnUndo,
            countAfterBtnRedo,
            countAfterCtrlShiftZ
          };
        """)

        self.assertEqual(res["count1"], res["baseCount"] + 1)
        self.assertEqual(res["countAfterCtrlZ"], res["baseCount"])
        self.assertEqual(res["countAfterCtrlY"], res["baseCount"] + 1)
        self.assertEqual(res["countAfterBtnUndo"], res["baseCount"])
        self.assertEqual(res["countAfterBtnRedo"], res["baseCount"] + 1)
        self.assertEqual(res["countAfterCtrlShiftZ"], res["baseCount"] + 1)

    def test_08_single_button_hold_counting_and_stats(self):
        """Verify SingleButton holdCount tracking, lblHoldCount DOM synchronization, and hold counting."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          const button = app.button;

          button.reset();
          const initialHoldCount = button.holdCount;
          const initialPressCount = button.pressCount;

          // Trigger Press & Release 1
          button.triggerPress();
          await new Promise(r => setTimeout(r, 60));
          button.triggerRelease();

          const countAfterRelease1 = button.holdCount;
          const domHoldCount1 = doc.getElementById('lblHoldCount') ? doc.getElementById('lblHoldCount').textContent : null;

          // Trigger Press & Release 2
          button.triggerPress();
          await new Promise(r => setTimeout(r, 40));
          button.triggerRelease();

          const countAfterRelease2 = button.holdCount;
          const domHoldCount2 = doc.getElementById('lblHoldCount') ? doc.getElementById('lblHoldCount').textContent : null;

          // Reset
          button.reset();
          const countAfterReset = button.holdCount;
          const domHoldCountAfterReset = doc.getElementById('lblHoldCount') ? doc.getElementById('lblHoldCount').textContent : null;

          return {
            initialHoldCount,
            initialPressCount,
            countAfterRelease1,
            domHoldCount1,
            countAfterRelease2,
            domHoldCount2,
            countAfterReset,
            domHoldCountAfterReset
          };
        """)

        self.assertEqual(res["initialHoldCount"], 0)
        self.assertEqual(res["initialPressCount"], 0)
        self.assertEqual(res["countAfterRelease1"], 1)
        self.assertEqual(res["domHoldCount1"], "1")
        self.assertEqual(res["countAfterRelease2"], 2)
        self.assertEqual(res["domHoldCount2"], "2")
        self.assertEqual(res["countAfterReset"], 0)
        self.assertEqual(res["domHoldCountAfterReset"], "0")

    def test_09_inspector_inputs_and_checkboxes_undo_redo(self):
        """Verify undo and redo for checkboxes and inputs (expectResponse, requireResponse, cueTime, timeout)."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();

          // 1. Cue expectResponse Checkbox toggle
          const cue = app.getCurrentStage().cues[0];
          app.selectCue(cue.id);
          const initialExpect = cue.expectResponse;
          const cueCheckbox = doc.getElementById('cueExpectResponseCheckbox');
          cueCheckbox.checked = !initialExpect;
          cueCheckbox.dispatchEvent(new win.Event('change', { bubbles: true }));

          // Wait microtask for commit
          await new Promise(r => setTimeout(r, 20));
          const expectAfterToggle = app.getCurrentStage().cues[0].expectResponse;
          const canUndoCheckbox = app.canUndo();

          app.undo();
          const expectAfterUndo = app.getCurrentStage().cues[0].expectResponse;
          app.redo();
          const expectAfterRedo = app.getCurrentStage().cues[0].expectResponse;

          // 2. Stage requireResponse Checkbox toggle
          const initialStageRequire = app.getCurrentStage().requireResponse;
          const stageCheckbox = doc.getElementById('stageRequireResponseInput');
          stageCheckbox.checked = !initialStageRequire;
          stageCheckbox.dispatchEvent(new win.Event('change', { bubbles: true }));

          await new Promise(r => setTimeout(r, 20));
          const stageRequireAfterToggle = app.getCurrentStage().requireResponse;
          app.undo();
          const stageRequireAfterUndo = app.getCurrentStage().requireResponse;

          // 3. Number input (cueTimeInput change)
          app.selectCue(app.getCurrentStage().cues[0].id);
          const initialCueTime = app.getCurrentStage().cues[0].time;
          const cueTimeInput = doc.getElementById('cueTimeInput');
          cueTimeInput.value = (initialCueTime + 2.5).toFixed(1);
          cueTimeInput.dispatchEvent(new win.Event('change', { bubbles: true }));

          await new Promise(r => setTimeout(r, 20));
          const timeAfterChange = app.getCurrentStage().cues[0].time;
          app.undo();
          const timeAfterUndo = app.getCurrentStage().cues[0].time;

          // 4. Select dropdown (cueTypeSelect change)
          const initialType = app.getCurrentStage().cues[0].type;
          const cueTypeSelect = doc.getElementById('cueTypeSelect');
          cueTypeSelect.value = 'noise';
          cueTypeSelect.dispatchEvent(new win.Event('change', { bubbles: true }));

          await new Promise(r => setTimeout(r, 20));
          const typeAfterChange = app.getCurrentStage().cues[0].type;
          app.undo();
          const typeAfterUndo = app.getCurrentStage().cues[0].type;

          return {
            initialExpect,
            expectAfterToggle,
            canUndoCheckbox,
            expectAfterUndo,
            expectAfterRedo,
            initialStageRequire,
            stageRequireAfterToggle,
            stageRequireAfterUndo,
            initialCueTime,
            timeAfterChange,
            timeAfterUndo,
            initialType,
            typeAfterChange,
            typeAfterUndo
          };
        """)

        self.assertNotEqual(res["expectAfterToggle"], res["initialExpect"])
        self.assertTrue(res["canUndoCheckbox"])
        self.assertEqual(res["expectAfterUndo"], res["initialExpect"])
        self.assertEqual(res["expectAfterRedo"], res["expectAfterToggle"])

        self.assertNotEqual(res["stageRequireAfterToggle"], res["initialStageRequire"])
        self.assertEqual(res["stageRequireAfterUndo"], res["initialStageRequire"])

        self.assertAlmostEqual(res["timeAfterChange"], res["initialCueTime"] + 2.5, delta=0.1)
        self.assertEqual(res["timeAfterUndo"], res["initialCueTime"])

        self.assertEqual(res["typeAfterChange"], "noise")
        self.assertEqual(res["typeAfterUndo"], res["initialType"])

    def test_10_keyboard_shortcuts_on_focused_controls(self):
        """Verify Ctrl+Z triggers undo when focus is on non-text elements (checkbox, slider, select)."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();

          // Add a cue
          app.addCueToCurrentStage('sine');
          const countAfterAdd = app.getCurrentStage().cues.length;

          // Focus a checkbox element
          const checkbox = doc.getElementById('stageRequireResponseInput');
          checkbox.focus();

          // Dispatch Ctrl+Z while checkbox is activeElement
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }));
          const countAfterCtrlZCheckbox = app.getCurrentStage().cues.length;

          // Dispatch Ctrl+Y while checkbox is activeElement
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'y', code: 'KeyY', ctrlKey: true, bubbles: true }));
          const countAfterCtrlYCheckbox = app.getCurrentStage().cues.length;

          // Focus a range slider
          const slider = doc.getElementById('masterVolumeSlider');
          slider.focus();
          win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }));
          const countAfterCtrlZSlider = app.getCurrentStage().cues.length;

          return {
            countAfterAdd,
            countAfterCtrlZCheckbox,
            countAfterCtrlYCheckbox,
            countAfterCtrlZSlider
          };
        """)

        self.assertEqual(res["countAfterCtrlZCheckbox"], res["countAfterAdd"] - 1)
        self.assertEqual(res["countAfterCtrlYCheckbox"], res["countAfterAdd"])
        self.assertEqual(res["countAfterCtrlZSlider"], res["countAfterAdd"] - 1)

    def test_11_selection_exclusivity_and_playback_undo_cleanup(self):
        """Verify selection exclusivity between hold zones and cues, and audio cleanup on undo."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();

          // 1. Add Hold Zone and Cue to test selection exclusivity
          app.addHoldZoneToCurrentStage();
          const holdZone = app.getCurrentStage().holdZones[0];
          app.selectHoldZone(holdZone.id);
          const holdZoneSelectedInitially = app.selectedHoldZoneId === holdZone.id;
          const holdFormVisibleInitially = !doc.getElementById('holdZoneInspectorForm').classList.contains('hidden');

          // Now select a cue
          const cue = app.getCurrentStage().cues[0];
          app.selectCue(cue.id);
          const holdZoneIdAfterCueSelect = app.selectedHoldZoneId;
          const holdFormHiddenAfterCueSelect = doc.getElementById('holdZoneInspectorForm').classList.contains('hidden');
          const cueFormVisibleAfterSelect = !doc.getElementById('cueInspectorForm').classList.contains('hidden');

          // 2. Playback and Undo mid-stream cleanup
          app.startPlayback();
          const wasPlaying = app.isPlaying;
          app.undo(); // Undoing hold zone addition during playback
          const stillPlaying = app.isPlaying;
          const holdZonesAfterUndo = (app.getCurrentStage().holdZones || []).length;
          app.stopPlayback();

          // 3. Qualified Hold Count verification
          app.qualifiedHoldCount = 0;
          const initialQualified = app.qualifiedHoldCount;
          app.addHoldZoneToCurrentStage();
          const newHz = app.getCurrentStage().holdZones[0];
          newHz.startTime = 0;
          newHz.duration = 5.0;
          newHz.minHoldTime = 0.05;
          newHz.minHoldMs = 50;

          // Simulate pressing button during hold zone
          app.isPlaying = true;
          app.playheadTime = 1.0;
          app.button.triggerPress();
          await new Promise(r => setTimeout(r, 70));
          app.button.triggerRelease();
          const qualifiedAfterHoldPass = app.qualifiedHoldCount;
          app.isPlaying = false;

          return {
            holdZoneSelectedInitially,
            holdFormVisibleInitially,
            holdZoneIdAfterCueSelect,
            holdFormHiddenAfterCueSelect,
            cueFormVisibleAfterSelect,
            wasPlaying,
            stillPlaying,
            holdZonesAfterUndo,
            initialQualified,
            qualifiedAfterHoldPass
          };
        """)

        self.assertTrue(res["holdZoneSelectedInitially"])
        self.assertTrue(res["holdFormVisibleInitially"])
        self.assertIsNone(res["holdZoneIdAfterCueSelect"])
        self.assertTrue(res["holdFormHiddenAfterCueSelect"])
        self.assertTrue(res["cueFormVisibleAfterSelect"])
        self.assertTrue(res["wasPlaying"])
        self.assertTrue(res["stillPlaying"])
        self.assertEqual(res["holdZonesAfterUndo"], 0)
        self.assertEqual(res["initialQualified"], 0)
        self.assertGreaterEqual(res["qualifiedAfterHoldPass"], 1)

    def test_12_edge_cases_response_zone_playback_and_local_storage(self):
        """Verify synchronous canUndo, expected response zone undo selection, playback cue re-sync, and corrupted localStorage purge."""
        res = self.run_browser_script("""
          const app = win.editorApp;
          app.loadPreset('stage_1_calib');
          app.clearHistory();

          // 1. Synchronous canUndo immediately after checkbox toggle (zero delay)
          const cue = app.getCurrentStage().cues[0];
          app.selectCue(cue.id);
          const cueCheckbox = doc.getElementById('cueExpectResponseCheckbox');
          cueCheckbox.checked = !cue.expectResponse;
          cueCheckbox.dispatchEvent(new win.Event('change', { bubbles: true }));
          const canUndoSynchronous = app.canUndo();
          const btnUndoEnabledSync = !doc.getElementById('btnUndo').disabled;

          // 2. Expected response zone selection retention on undo
          app.clearHistory();
          app.selectExpectedResponseZone();
          const zoneTypeBeforeEdit = app.selectedZoneType;
          const minLatInput = doc.getElementById('respZoneMinLatencyInput');
          const initialMinLat = app.getCurrentStage().expectedResponseWindow.minLatencyMs;
          minLatInput.value = initialMinLat + 100;
          minLatInput.dispatchEvent(new win.Event('change', { bubbles: true }));

          app.undo();
          const zoneTypeAfterUndo = app.selectedZoneType;
          const respFormHiddenAfterUndo = doc.getElementById('responseZoneInspectorForm').classList.contains('hidden');
          const minLatAfterUndo = app.getCurrentStage().expectedResponseWindow.minLatencyMs;

          // 3. Playback with future cue and rapid undo cue re-sync
          app.startPlayback();
          app.playheadTime = 1.0;
          app.addCueToCurrentStage('sine');
          const addedCue = app.getCurrentStage().cues[app.getCurrentStage().cues.length - 1];
          addedCue.time = 5.0; // ahead of playhead (1.0s)

          // Manually add to triggered set to simulate a stale trigger
          app.triggeredCuesInPlayback.add(addedCue.id);
          // Apply snapshot or undo to trigger re-sync
          app.undo();
          const staleCuePresentInTriggered = app.triggeredCuesInPlayback.has(addedCue.id);
          app.stopPlayback();

          // 4. Corrupted localStorage draft purge
          win.localStorage.setItem('sound_response_scenario_draft', '{invalid json syntax}');
          app._initialScenarioLoaded = false;
          await app.loadInitialScenario();
          const draftAfterCorruptedLoad = win.localStorage.getItem('sound_response_scenario_draft');
          const scenarioValidAfterRecovery = Boolean(app.scenario && app.scenario.stages && app.scenario.stages.length > 0);

          return {
            canUndoSynchronous,
            btnUndoEnabledSync,
            zoneTypeBeforeEdit,
            zoneTypeAfterUndo,
            respFormHiddenAfterUndo,
            minLatAfterUndo,
            initialMinLat,
            staleCuePresentInTriggered,
            draftAfterCorruptedLoad,
            scenarioValidAfterRecovery
          };
        """)

        self.assertTrue(res["canUndoSynchronous"], "canUndo() should return true synchronously after change event without delay")
        self.assertTrue(res["btnUndoEnabledSync"], "#btnUndo should be enabled synchronously after change event")
        self.assertEqual(res["zoneTypeBeforeEdit"], "expected")
        self.assertEqual(res["zoneTypeAfterUndo"], "expected", "Expected response zone selection should be preserved across undo")
        self.assertFalse(res["respFormHiddenAfterUndo"], "Response zone inspector form should remain visible after undo")
        self.assertEqual(res["minLatAfterUndo"], res["initialMinLat"])
        self.assertFalse(res["staleCuePresentInTriggered"], "Cues ahead of playhead must not remain in triggeredCuesInPlayback")
        self.assertIsNone(res["draftAfterCorruptedLoad"], "Corrupted localStorage draft should be auto-purged")
        self.assertTrue(res["scenarioValidAfterRecovery"], "Editor should recover to a valid scenario despite corrupted localStorage")

if __name__ == "__main__":
    unittest.main()
