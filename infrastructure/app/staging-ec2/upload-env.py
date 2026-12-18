"""Copy only runtime settings to a verified app host. Do not log or persist a local copy."""
import argparse
import ipaddress
from pathlib import Path
import re
import subprocess


def read_settings(file):
    required = {
        "MONGO_URI", "JWT_SECRET", "JWT_EXPIRES_IN", "LIVEKIT_URL", "LIVEKIT_PUBLIC_URL",
        "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "LIVEKIT_TOKEN_TTL_HOURS",
        "MEETING_AUTO_END_AFTER_MIN", "AWS_REGION", "S3_BUCKET", "GEMINI_API_KEY", "AI_TIMEOUT_MS",
    }
    optional = {
        "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "BREVO_API_KEY", "BREVO_SENDER_EMAIL",
        "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AI_PROVIDER",
    }
    values = {}
    for line in file.read_text(encoding="utf-8-sig").splitlines():
        key, _, value = line.partition("=")
        key = key.strip()
        if key not in required | optional:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] in ("'", '"') and value[0] == value[-1]:
            value = value[1:-1]
        if value:
            values[key] = value
    missing = required - values.keys()
    if missing:
        raise SystemExit("Missing keys: " + ", ".join(sorted(missing)))
    if (values["LIVEKIT_URL"] != "https://datn2627-rtc.duckdns.org"
            or values["LIVEKIT_PUBLIC_URL"] != "wss://datn2627-rtc.duckdns.org"
            or not values["MONGO_URI"].startswith(("mongodb+srv://", "mongodb://"))
            or len(values["JWT_SECRET"]) < 32):
        raise SystemExit("Check staging LiveKit, MongoDB and JWT settings")
    return "".join(f"{k}={v}\n" for k, v in values.items()).encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("ip", type=ipaddress.IPv4Address)
    parser.add_argument("instance")
    parser.add_argument("key", type=Path)
    args = parser.parse_args()
    if not re.fullmatch("i-[0-9a-f]{17}", args.instance) or args.instance == "i-098048297071c5ea8":
        parser.error("Expected the application instance ID")
    ssh = ["ssh", "-o", "StrictHostKeyChecking=yes", "-o", "IdentitiesOnly=yes",
           "-o", "BatchMode=yes", "-i", str(args.key), f"ubuntu@{args.ip}"]
    settings = read_settings(args.source)
    subprocess.run(ssh + [f'test "$(cat /var/lib/cloud/data/instance-id)" = {args.instance}'], check=True)
    # Never overwrite an existing deployment's secrets.
    subprocess.run(ssh + [f"""sudo -n sh -ec '
        test "$(cat /var/lib/cloud/data/instance-id)" = {args.instance}
        cd /opt/datn-app
        umask 077
        set -C
        cat > .env.backend
    '"""], input=settings, check=True)
