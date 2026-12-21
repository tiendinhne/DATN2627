"""Run in AWS CloudShell. Only the temporary upload authorization is written."""
import base64
import os
import tempfile
from pathlib import Path

import boto3
from botocore.config import Config

REGION = "ap-southeast-2"
BUCKET = "russra-t14-syd-7a98dc0"
DIGEST = "0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df"


def authorize():
    account = boto3.client("sts", region_name=REGION).get_caller_identity()["Account"]
    s3 = boto3.client("s3", region_name=REGION, config=Config(
        signature_version="s3v4", s3={"addressing_style": "virtual"}))
    target = dict(Bucket=BUCKET, ExpectedBucketOwner=account)
    if s3.get_bucket_location(**target)["LocationConstraint"] != REGION:
        raise SystemExit("Check bucket region.")
    block = s3.get_public_access_block(**target)["PublicAccessBlockConfiguration"]
    if not all(block.get(k) for k in ("BlockPublicAcls", "IgnorePublicAcls",
                                     "BlockPublicPolicy", "RestrictPublicBuckets")):
        raise SystemExit("Enable all four Block Public Access settings.")
    ownership = s3.get_bucket_ownership_controls(**target)["OwnershipControls"]["Rules"]
    if ownership[0]["ObjectOwnership"] != "BucketOwnerEnforced":
        raise SystemExit("Check bucket ownership (ACLs disabled).")
    encryption = s3.get_bucket_encryption(**target)["ServerSideEncryptionConfiguration"]
    if encryption["Rules"][0]["ApplyServerSideEncryptionByDefault"]["SSEAlgorithm"] != "AES256":
        raise SystemExit("Check bucket encryption (SSE-S3).")

    # The signature binds the object, checksum, owner and no-overwrite condition.
    url = s3.generate_presigned_url("put_object", Params={
        **target, "Key": f"t14/{DIGEST}.tar", "IfNoneMatch": "*",
        "ChecksumSHA256": base64.b64encode(bytes.fromhex(DIGEST)).decode("ascii"),
        "ServerSideEncryption": "AES256",
    }, ExpiresIn=900, HttpMethod="PUT")
    path = Path.home() / "t14-put.url.txt"
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as tmp:
        tmp.write(url)
    os.replace(tmp.name, path)
    print("Bucket checks OK. Download within 15 min. Keep the file private.")
    print(path)


if __name__ == "__main__":
    authorize()
