"""Run on the app instance only. Exercise the internal T14 ALB at a bounded rate."""
import http.client
import ipaddress
import json
import math
import re
import socket
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def addresses(host):
    if not re.fullmatch(r"internal-datn-t14-alb-[0-9]+\.ap-southeast-2\.elb\.amazonaws\.com", host):
        raise SystemExit("Expected the dedicated internal T14 DNS name.")
    addresses = sorted(set(socket.gethostbyname_ex(host)[2]))
    if not addresses or not all(ipaddress.ip_address(ip) in ipaddress.ip_network("172.31.0.0/19")
                                for ip in addresses):
        raise SystemExit("Expected T14 subnets in Sydney.")
    return addresses


def request(host, ip, path):
    conn = http.client.HTTPConnection(ip, 80, timeout=3)
    try:
        conn.request("GET", path, headers={"Host": host, "Connection": "close"})
        reply = conn.getresponse()
        body = reply.read(4096)
        if reply.status != 200:
            return str(reply.status)
        return "200" if json.loads(body).get("status") == "ok" else "bad-body"
    except (OSError, ValueError, http.client.HTTPException, AttributeError):
        return "error"
    finally:
        conn.close()


def run(host):
    if Path("/var/lib/cloud/data/instance-id").read_text().strip() != "i-0889aeb4f60154cb8":
        raise SystemExit("Wrong host.")
    # Wait for the first node, without counting its cold start in the load test.
    for attempt in range(60):
        ips = addresses(host)
        if all(request(host, ip, "/ready") == "200" for ip in ips):
            break
        if attempt % 6 == 0:
            print(timestamp(), "waiting for /ready", flush=True)
        time.sleep(5)
    else:
        raise SystemExit("No ready target. Load test not started.")
    for phase, minutes, interval in [("high", 5, 0.25), ("low", 6, 10)]:
        failures = 0
        for minute in range(minutes):
            ips = addresses(host)
            counts, latencies = Counter(), []
            start = time.monotonic()
            for i in range(int(60 / interval)):
                before = time.monotonic()
                code = request(host, ips[i % len(ips)], "/health")
                seconds = time.monotonic() - before
                counts[code] += 1
                if code == "200":
                    latencies.append(seconds * 1000)
                    failures = 0
                else:
                    failures += 1
                    if failures >= 5:
                        raise SystemExit("Stopped after five consecutive failures: " + code)
                time.sleep(max(0, interval - seconds))
                if time.monotonic() >= start + 60:
                    break
            p95 = sorted(latencies)[math.ceil(0.95 * len(latencies)) - 1] if latencies else None
            print(json.dumps(dict(utc=timestamp(), phase=phase, minute=minute + 1,
                                  responses=counts, p95_ms=round(p95, 2) if p95 is not None else None)),
                  flush=True)
            if not all(request(host, ip, "/ready") == "200" for ip in ips):
                raise SystemExit("ALB readiness failed. Stopped.")


if __name__ == "__main__":
    run(sys.argv[1].strip().lower())
