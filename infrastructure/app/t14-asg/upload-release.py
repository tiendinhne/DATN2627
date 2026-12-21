"""Run as root on the T14 app host. Receive the temporary URL only via stdin."""
import base64
import hashlib
import http.client
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

HOST = "russra-t14-syd-7a98dc0.s3.ap-southeast-2.amazonaws.com"
DIGEST = "0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df"
OBJECT = f"/t14/{DIGEST}.tar"
CHECKSUM = base64.b64encode(bytes.fromhex(DIGEST)).decode("ascii")


def request_path(url):
    parsed = urlsplit(url)
    if (parsed.scheme, parsed.netloc, parsed.path, parsed.fragment) != ("https", HOST, OBJECT, ""):
        raise SystemExit("Unexpected S3 destination.")
    args = parse_qs(parsed.query)
    required = {
        "host", "if-none-match", "x-amz-checksum-sha256",
        "x-amz-expected-bucket-owner", "x-amz-server-side-encryption",
    }
    if (args.get("X-Amz-Algorithm") != ["AWS4-HMAC-SHA256"]
            or args.get("X-Amz-Expires") != ["900"]
            or args.get("X-Amz-SignedHeaders") != [";".join(sorted(required))]
            or not args.get("X-Amz-Signature")):
        raise SystemExit("Unexpected signing parameters. Regenerate with t14-authorize.py.")
    return f"{OBJECT}?{parsed.query}"


def upload(url, owner):
    if Path("/var/lib/cloud/data/instance-id").read_text().strip() != "i-0889aeb4f60154cb8":
        raise SystemExit("Wrong EC2 instance.")
    if not (owner.isdigit() and len(owner) == 12):
        raise SystemExit("Missing expected owner.")
    target = request_path(url)
    with Path("/opt/datn-t14/release.tar").open("rb") as archive:
        digest = hashlib.sha256()
        for chunk in iter(lambda: archive.read(1024 * 1024), b""):
            digest.update(chunk)
        if digest.hexdigest() != DIGEST:
            raise SystemExit("Release digest mismatch.")
        length = archive.tell()
        archive.seek(0)
        conn = http.client.HTTPSConnection(HOST, timeout=90)
        try:
            conn.request("PUT", target, body=archive, headers={
                "Content-Length": str(length), "If-None-Match": "*",
                "x-amz-expected-bucket-owner": owner, "x-amz-checksum-sha256": CHECKSUM,
                "x-amz-server-side-encryption": "AES256",
            })
            result = conn.getresponse()
            if result.status == 412:
                raise SystemExit("Object already exists. Nothing overwritten.")
            if result.status != 200:
                raise SystemExit(f"S3 PUT HTTP {result.status}. Check permissions and expiry.")
            if result.getheader("x-amz-checksum-sha256") != CHECKSUM:
                raise SystemExit("S3 PUT HTTP 200. Check remote checksum before use.")
            if result.getheader("x-amz-server-side-encryption") != "AES256":
                raise SystemExit("S3 PUT HTTP 200. Check encryption before use.")
            print(f"Uploaded {length} bytes. SHA-256 and SSE-S3 verified.")
        finally:
            conn.close()


if __name__ == "__main__":
    try:
        upload(sys.stdin.read(16384).strip(), sys.argv[1])
    except Exception as error:
        # Never print the signed request, token, headers or S3 error body.
        sys.exit("Upload failed: " + type(error).__name__)
