"""Copy only runtime settings to a verified app host. Do not log or persist a local copy."""
import argparse
import ipaddress
from pathlib import Path
import re
import shlex
import subprocess


SELF_HOST = "datn2627-rtc.duckdns.org"
MEDIA_KEYS = {"LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"}


def read_settings(file, *, cloud_host=None, livekit_only=False):
    required = MEDIA_KEYS if livekit_only else MEDIA_KEYS | {
        "MONGO_URI", "JWT_SECRET", "JWT_EXPIRES_IN", "LIVEKIT_TOKEN_TTL_HOURS",
        "MEETING_AUTO_END_AFTER_MIN", "AWS_REGION", "S3_BUCKET", "GEMINI_API_KEY", "AI_TIMEOUT_MS",
    }
    optional = set() if livekit_only else {
        "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "BREVO_API_KEY", "BREVO_SENDER_EMAIL",
        "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AI_PROVIDER",
    }
    values = {}
    for line in file.read_text(encoding="utf-8-sig").splitlines():
        key, _, value = line.partition("=")
        key = key.strip()
        if key not in required | optional | {"LIVEKIT_PUBLIC_URL"}:
            continue
        if key in values:
            raise SystemExit("Duplicate key: " + key)
        value = value.strip()
        if len(value) >= 2 and value[0] in ("'", '"') and value[0] == value[-1]:
            value = value[1:-1]
        if value:
            values[key] = value
    missing = required - values.keys()
    if missing:
        raise SystemExit("Missing keys: " + ", ".join(sorted(missing)))
    # Cloud requires the exact project hostname, supplied separately from the env file.
    if cloud_host is not None and not re.fullmatch(
        r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.livekit\.cloud", cloud_host
    ):
        raise SystemExit("Expected a LiveKit Cloud project hostname")
    host = cloud_host or SELF_HOST
    api, public = "https://" + host, "wss://" + host
    if (values["LIVEKIT_URL"].removesuffix("/") not in (api, public)
            or values.get("LIVEKIT_PUBLIC_URL", public).removesuffix("/") != public
            or len(values["LIVEKIT_API_SECRET"]) < 32):
        raise SystemExit("Check LiveKit project, URLs and secret")
    values["LIVEKIT_URL"], values["LIVEKIT_PUBLIC_URL"] = api, public
    if not livekit_only and (not values["MONGO_URI"].startswith(("mongodb+srv://", "mongodb://"))
                             or len(values["JWT_SECRET"]) < 32):
        raise SystemExit("Check staging MongoDB and JWT settings")
    return "".join(f"{k}={v}\n" for k, v in values.items()).encode()


# Only compose a candidate on the app host. Do not switch the running service.
PREPARE_MEDIA = r"""
    test -s .env.backend
    tmp=$(mktemp .env.backend.tmp.XXXXXX)
    trap 'rm -f -- "$tmp"' EXIT
    sed -E '/^LIVEKIT_(URL|PUBLIC_URL|API_KEY|API_SECRET)=/d' .env.backend > "$tmp"
    printf '\n' >> "$tmp"
    cat >> "$tmp"
    test "$(grep -Ec '^LIVEKIT_(URL|PUBLIC_URL|API_KEY|API_SECRET)=.+' "$tmp")" -eq 4
    ln -T "$tmp" .env.backend.livekit-next
"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("ip", type=ipaddress.IPv4Address, nargs="?")
    parser.add_argument("instance", nargs="?")
    parser.add_argument("key", type=Path, nargs="?")
    parser.add_argument("--cloud-host", help="Exact AWS staging LiveKit Cloud project hostname")
    parser.add_argument("--livekit-only", action="store_true", help="Prepare .env.backend.livekit-next only")
    parser.add_argument("--check", action="store_true", help="Validate offline without SSH")
    args = parser.parse_args()
    settings = read_settings(args.source, cloud_host=args.cloud_host, livekit_only=args.livekit_only)
    if args.check:
        print("Configuration valid (offline). No files uploaded.")
        raise SystemExit(0)
    if not all((args.ip, args.instance, args.key)):
        parser.error("Expected ip, instance and key for SSH")
    if not re.fullmatch("i-[0-9a-f]{17}", args.instance) or args.instance == "i-098048297071c5ea8":
        parser.error("Expected the application instance ID")
    ssh = ["ssh", "-o", "StrictHostKeyChecking=yes", "-o", "IdentitiesOnly=yes",
           "-o", "BatchMode=yes", "-i", str(args.key), f"ubuntu@{args.ip}"]
    subprocess.run(ssh + [f'test "$(cat /var/lib/cloud/data/instance-id)" = {args.instance}'], check=True)
    # Never overwrite an existing deployment's secrets.
    script = f"""
        test "$(cat /var/lib/cloud/data/instance-id)" = {args.instance}
        cd /opt/datn-app
        umask 077
    """
    script += PREPARE_MEDIA if args.livekit_only else "set -C; cat > .env.backend"
    subprocess.run(ssh + ["sudo -n sh -ec " + shlex.quote(script)], input=settings, check=True)
