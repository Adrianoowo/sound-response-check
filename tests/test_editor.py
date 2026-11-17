"""
test_editor.py — Verification Suite for The Sound Response Check DAW Editor
Tests file integrity, scenario.json schema, module imports, HTTP delivery, and headless Chrome rendering.
"""

import os
import sys
import json
import re
import socket
import subprocess
import threading
import time
import unittest
from http.server import SimpleHTTPRequestHandler, HTTPServer

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class TestEditorProject(unittest.TestCase):
    
    def test_01_required_files_exist(self):
        """Verify all mandatory files and folders exist with non-zero size."""
        required_files = [
            os.path.join(PROJECT_ROOT, "package.json"),
            os.path.join(PROJECT_ROOT, "vite.config.js"),
            os.path.join(PROJECT_ROOT, "index.html"),
            os.path.join(PROJECT_ROOT, "public", "scenario.json"),
            os.path.join(PROJECT_ROOT, "src", "editor", "index.html"),
            os.path.join(PROJECT_ROOT, "src", "editor", "editor.css"),
            os.path.join(PROJECT_ROOT, "src", "editor", "editor.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "audio", "AudioManager.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "audio", "SpatialPanner.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "audio", "Synthesizer.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "tracking", "TrackerClient.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "input", "SingleButton.js")
        ]

        for path in required_files:
            self.assertTrue(os.path.exists(path), f"Missing required file: {path}")
            size = os.path.getsize(path)
            self.assertGreater(size, 50, f"File appears too small or empty: {path} ({size} bytes)")

    def test_02_scenario_json_schema(self):
        """Validate public/scenario.json schema and clinical horror stages."""
        scenario_path = os.path.join(PROJECT_ROOT, "public", "scenario.json")
        with open(scenario_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        self.assertIn("version", data)
        self.assertIn("title", data)
        self.assertIn("stages", data)
        self.assertIsInstance(data["stages"], list)
        self.assertGreaterEqual(len(data["stages"]), 5, "Expected at least 5 stages for full horror arc")

        cue_types = set()
        for idx, stage in enumerate(data["stages"]):
            self.assertIn("id", stage, f"Stage {idx} missing id")
            self.assertIn("name", stage, f"Stage {idx} missing name")
            self.assertIn("timeoutSeconds", stage, f"Stage {idx} missing timeoutSeconds")
            self.assertGreater(stage["timeoutSeconds"], 0)
            self.assertIn("cues", stage, f"Stage {idx} missing cues")
            self.assertIsInstance(stage["cues"], list)

            for cue in stage["cues"]:
                self.assertIn("id", cue)
                self.assertIn("time", cue)
                self.assertIn("type", cue)
                self.assertIn("azimuth", cue)
                self.assertIn("duration", cue)

                # Validate azimuth is in polar range [-180, 180]
                self.assertGreaterEqual(cue["azimuth"], -180)
                self.assertLessEqual(cue["azimuth"], 180)
                self.assertGreater(cue["duration"], 0)
                cue_types.add(cue["type"])

        # Check required procedural sound types exist in cues
        self.assertIn("sine", cue_types)
        self.assertIn("shepard", cue_types)
        self.assertIn("subbass", cue_types)
        self.assertIn("noise", cue_types)

    def test_03_es_module_import_paths(self):
        """Verify all relative ES module import paths point to valid existing files."""
        js_files = [
            os.path.join(PROJECT_ROOT, "src", "editor", "editor.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "audio", "Synthesizer.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "audio", "SpatialPanner.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "audio", "AudioManager.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "tracking", "TrackerClient.js"),
            os.path.join(PROJECT_ROOT, "src", "shared", "input", "SingleButton.js")
        ]

        import_pattern = re.compile(r"""(?:import|from)\s+['"](\.[^'"]+)['"]""")

        for file_path in js_files:
            dir_name = os.path.dirname(file_path)
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()

            matches = import_pattern.findall(content)
            for rel_import in matches:
                resolved_target = os.path.normpath(os.path.join(dir_name, rel_import))
                self.assertTrue(
                    os.path.exists(resolved_target),
                    f"Invalid import '{rel_import}' in {file_path}. Target does not exist: {resolved_target}"
                )

    def test_04_editor_html_structure(self):
        """Verify HTML semantic layout, canvas elements, and button simulator."""
        html_path = os.path.join(PROJECT_ROOT, "src", "editor", "index.html")
        with open(html_path, "r", encoding="utf-8") as f:
            html = f.read()

        required_elements = [
            'id="stagesList"',
            'id="btnAddStage"',
            'id="btnPlayPause"',
            'id="btnStop"',
            'id="timelineRuler"',
            'id="timelineTracks"',
            'id="timelinePlayhead"',
            'id="radarCanvas"',
            'id="headYawSlider"',
            'id="cueInspectorForm"',
            'id="btnAuditionCue"',
            'id="btnHardwareSimulator"',
            'id="spectatorCanvas"',
            'id="jsonModal"',
            'type="module" src="editor.js"'
        ]

        for elem in required_elements:
            self.assertIn(elem, html, f"index.html missing element: {elem}")

    def test_05_headless_chrome_render(self):
        """Spin up HTTP server and load Editor in Headless Chrome to verify DOM instantiation."""
        chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
        if not os.path.exists(chrome_path):
            chrome_path = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
        
        self.assertTrue(os.path.exists(chrome_path), "Neither Chrome nor Edge was found for browser verification.")

        # Find free port
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
        sock.close()

        # Start HTTP server
        class QuietHandler(SimpleHTTPRequestHandler):
            def log_message(self, format, *args):
                pass # Suppress server access logs

        server = HTTPServer(('127.0.0.1', port), lambda *args: QuietHandler(*args, directory=PROJECT_ROOT))
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        time.sleep(0.5)

        target_url = f"http://127.0.0.1:{port}/src/editor/index.html"

        try:
            cmd = [
                chrome_path,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--dump-dom",
                target_url
            ]
            result = subprocess.run(cmd, capture_output=True, encoding='utf-8', errors='replace', timeout=15)
            self.assertEqual(result.returncode, 0, f"Browser exited with code {result.returncode}: {result.stderr}")
            dom_output = result.stdout

            self.assertIn("THE SOUND RESPONSE CHECK", dom_output)
            self.assertIn("SPATIAL TIMELINE EDITOR", dom_output)
            self.assertIn("stage-item", dom_output, "Expected stages list to be rendered in DOM")
            self.assertIn("cue-block", dom_output, "Expected cue blocks to be rendered on timeline in DOM")
        finally:
            server.shutdown()
            server.server_close()

if __name__ == "__main__":
    unittest.main()
