"""Offline checks with fake settings only. No network or deployed files."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("upload-env.py").resolve()
upload = runpy.run_path(str(SCRIPT))
HOST = "staging-test.livekit.cloud"
CLOUD = f"LIVEKIT_URL=wss://{HOST}/\nLIVEKIT_API_KEY=test\nLIVEKIT_API_SECRET={'x' * 40}\n"


class MediaSettingsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "test.env"
        self.path.write_text(CLOUD, encoding="utf-8-sig")

    def test_check_no_ssh_or_secret_output(self):
        result = subprocess.run(
            [sys.executable, str(SCRIPT), str(self.path), "--livekit-only", "--check", "--cloud-host", HOST],
            capture_output=True, check=True,
        )
        self.assertIn(b"offline", result.stdout)
        self.assertNotIn(b"x" * 40, result.stdout + result.stderr)

    def test_default_self_host_and_full_settings(self):
        host = upload["SELF_HOST"]
        app = ("MONGO_URI=mongodb://mongo/db\nJWT_SECRET=" + "j" * 40 +
               "\nJWT_EXPIRES_IN=15m\nLIVEKIT_TOKEN_TTL_HOURS=6\nMEETING_AUTO_END_AFTER_MIN=1\n"
               "AWS_REGION=ap-southeast-2\nS3_BUCKET=test\nGEMINI_API_KEY=test\nAI_TIMEOUT_MS=1000\n")
        media = CLOUD.replace(HOST, host).replace("wss://", "https://")
        self.path.write_text(app + media + f"LIVEKIT_PUBLIC_URL=wss://{host}\n")
        self.assertIn(f"LIVEKIT_URL=https://{host}\n".encode(), upload["read_settings"](self.path))
        self.path.write_text(app + CLOUD)
        self.assertIn(b"MONGO_URI=", upload["read_settings"](self.path, cloud_host=HOST))
        with self.assertRaises(SystemExit):
            upload["read_settings"](self.path, livekit_only=True)

    def test_reject_wrong_project_and_invalid_settings(self):
        for host, text in [
            (None, CLOUD),
            ("render.livekit.cloud", CLOUD),
            (HOST + ".example.org", CLOUD.replace(HOST, HOST + ".example.org")),
            (HOST, CLOUD + "LIVEKIT_PUBLIC_URL=wss://other.livekit.cloud\n"),
            (HOST, CLOUD.replace("wss://", "ws://")),
            (HOST, CLOUD.replace("x" * 40, "short")),
            (HOST, CLOUD + "LIVEKIT_API_KEY=duplicate\n"),
        ]:
            with self.subTest(host=host), self.assertRaises(SystemExit):
                self.path.write_text(text)
                upload["read_settings"](self.path, cloud_host=host, livekit_only=True)

    def test_prepare_only_four_keys_without_overwrite(self):
        shell = "sh" if os.name != "nt" else r"C:\Program Files\Git\bin\bash.exe"
        self.path.write_text(CLOUD + "MONGO_URI=wrong\nJWT_SECRET=wrong\nLIVEKIT_TOKEN_TTL_HOURS=24\n")
        media = upload["read_settings"](self.path, cloud_host=HOST, livekit_only=True)
        current = self.path.with_name(".env.backend")
        keep = b"MONGO_URI=original\nJWT_SECRET=original\nLIVEKIT_TOKEN_TTL_HOURS=6\n"
        original = keep + b"LIVEKIT_URL=old\nLIVEKIT_PUBLIC_URL=old\nLIVEKIT_API_KEY=old\nLIVEKIT_API_SECRET=old\n"
        current.write_bytes(original)
        candidate = self.path.with_name(".env.backend.livekit-next")
        args = [shell, "-ec", upload["PREPARE_MEDIA"]]
        subprocess.run(args, cwd=current.parent, input=media, check=True)
        expected = keep + f"\nLIVEKIT_URL=https://{HOST}\nLIVEKIT_API_KEY=test\nLIVEKIT_API_SECRET={'x' * 40}\nLIVEKIT_PUBLIC_URL=wss://{HOST}\n".encode()
        self.assertEqual(candidate.read_bytes(), expected)
        retry = subprocess.run(args, cwd=current.parent, input=media.replace(b"test", b"changed"), capture_output=True)
        self.assertNotEqual(retry.returncode, 0)
        self.assertEqual(candidate.read_bytes(), expected)
        self.assertEqual(current.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
