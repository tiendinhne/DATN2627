"""T14.11 — chạy trong CloudShell Sydney sau khi đặt nhóm thử về 0."""
import base64
import sys
import time

ACCOUNT = "179938128879"
REGION = "ap-southeast-2"
VPC = "vpc-03a7e64b0377c2e6b"
APP = "i-0889aeb4f60154cb8"
APP_SG = "sg-09d4b4d435f8c91e9"
DATA = "sg-047450e8d6ef9356b"
BACK = "sg-012a873b11e831450"
ALB = "sg-05499af3903b659f1"
LT = "lt-00327ba7494edd286"
GROUP = "datn-t14-asg"
DNS = "internal-datn-t14-alb-1905121781.ap-southeast-2.elb.amazonaws.com"
ALARMS = ["datn-t14-in", "datn-t14-out"]
ROLE = "datn-t14-backend-role"
BUCKET = "russra-t14-syd-7a98dc0"
SHA = "0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df"


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def optional(call, missing, **args):
    try:
        return call(**args)
    except ClientError as exc:
        if exc.response["Error"]["Code"] not in missing.split():
            raise
        return {}


def groups():
    return asg.describe_auto_scaling_groups(AutoScalingGroupNames=[GROUP])["AutoScalingGroups"]


def load_balancer():
    result = optional(elb.describe_load_balancers, "LoadBalancerNotFound", Names=["datn-t14-alb"])
    return result.get("LoadBalancers", [])


def target_groups():
    result = optional(elb.describe_target_groups, "TargetGroupNotFound", Names=["datn-t14-tg"])
    return result.get("TargetGroups", [])


def compute():
    lbs, targets = load_balancer(), target_groups()
    lb = lbs[0]["LoadBalancerArn"] if lbs else None
    tg = targets[0]["TargetGroupArn"] if targets else None
    if lb:
        row = lbs[0]
        check(row["DNSName"].lower() == DNS and row["Scheme"] == "internal"
              and row["VpcId"] == VPC and row["SecurityGroups"] == [ALB], "ALB identity")
        listeners = elb.describe_listeners(LoadBalancerArn=lb)["Listeners"]
        check(len(listeners) == 1 and listeners[0]["Port"] == 80 and tg, "ALB listener")
        actions = listeners[0]["DefaultActions"]
        check(len(actions) == 1 and actions[0]["Type"] == "forward", "Unexpected ALB action")
        dests = actions[0].get("ForwardConfig", {}).get("TargetGroups", [])
        check(([d["TargetGroupArn"] for d in dests] or [actions[0].get("TargetGroupArn")]) == [tg],
              "Listener target changed")
        rules = elb.describe_rules(ListenerArn=listeners[0]["ListenerArn"])["Rules"]
        check(len(rules) == 1 and rules[0]["IsDefault"], "Extra ALB rules")
    if tg:
        t = targets[0]
        check(t["VpcId"] == VPC and t["Port"] == 3001 and t["HealthCheckPath"] == "/ready"
              and t["LoadBalancerArns"] in ([], [lb]), "Target group")
    rows = groups()
    if rows:
        g = rows[0]
        check(g["LaunchTemplate"]["LaunchTemplateId"] == LT and g["TargetGroupARNs"] == [tg]
              and g["DesiredCapacity"] == g["MinSize"] == 0 and g["MaxSize"] <= 1,
              "Check template, target and group size")
        for _ in range(48):
            if not g["Instances"]:
                break
            check(all(i["InstanceId"] in ("i-03b8b5e2fc596639e", "i-03e354ea3d37b32c3")
                      for i in g["Instances"]), "Unexpected instance")
            print("Waiting for ASG to reach zero...")
            time.sleep(10)
            g = groups()[0]
        check(not g["Instances"] and g["DesiredCapacity"] == 0, "Wait for zero instances and retry")
        policies = asg.describe_policies(AutoScalingGroupName=GROUP)["ScalingPolicies"]
        check(all(p["PolicyName"] in ALARMS for p in policies), "Extra policies")
    live = ec2.describe_instances(Filters=[
        {"Name": "instance.group-id", "Values": [BACK]},
        {"Name": "instance-state-name", "Values": ["pending", "running", "stopping", "stopped"]}])
    check(not live["Reservations"], "Backend SG still in use by EC2")
    if tg:
        check(not elb.describe_target_health(TargetGroupArn=tg)["TargetHealthDescriptions"],
              "Wait for targets to finish draining")
    alarms = cw.describe_alarms(AlarmNames=ALARMS)
    check(not alarms.get("CompositeAlarms"), "Composite alarm")
    for a in alarms["MetricAlarms"]:
        check(lb and a["Dimensions"] == [{"Name": "LoadBalancer", "Value": lb.split("loadbalancer/")[1]}]
              and a["MetricName"] == "RequestCount" and len(a["AlarmActions"]) == 1
              and (":autoScalingGroupName/" + GROUP + ":policyName/" + a["AlarmName"])
              in a["AlarmActions"][0], "Unrelated alarm")
    if alarms["MetricAlarms"]:
        cw.delete_alarms(AlarmNames=[a["AlarmName"] for a in alarms["MetricAlarms"]])
    if rows:
        asg.delete_auto_scaling_group(AutoScalingGroupName=GROUP, ForceDelete=False)
        for _ in range(36):
            if not groups():
                break
            time.sleep(5)
        check(not groups(), "ASG deletion pending")
    if lb:
        elb.delete_load_balancer(LoadBalancerArn=lb)
        elb.get_waiter("load_balancers_deleted").wait(LoadBalancerArns=[lb])
    if tg:
        # ELB có thể còn giữ rule tham chiếu target group sau khi ALB đã biến mất.
        for attempt in range(25):
            current = target_groups()
            if not current:
                break
            check(current[0]["TargetGroupArn"] == tg
                  and current[0]["LoadBalancerArns"] in ([], [lb]),
                  "Target group changed or linked to another ALB")
            try:
                elb.delete_target_group(TargetGroupArn=tg)
                break
            except ClientError as exc:
                if exc.response["Error"]["Code"] != "ResourceInUse" or attempt == 24:
                    raise
                print("Waiting for ELB to release target group...")
                time.sleep(5)
    check(not (groups() or load_balancer() or target_groups()
               or cw.describe_alarms(AlarmNames=ALARMS)["MetricAlarms"]), "Compute deletion pending")
    print("OK ASG, policies, alarms, ALB, target group")


def release():
    dest = dict(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT)
    info = optional(s3.get_bucket_location, "NoSuchBucket", **dest)
    if not info:
        print("OK S3 bucket absent")
        return
    check(info["LocationConstraint"] == REGION, "Bucket region")
    key = "t14/" + SHA + ".tar"
    versions = s3.list_object_versions(**dest)
    check(not versions["IsTruncated"] and not versions.get("DeleteMarkers")
          and not s3.list_multipart_uploads(**dest).get("Uploads"), "Other objects in bucket")
    objs = versions.get("Versions", [])
    if objs:
        check(len(objs) == 1 and objs[0]["Key"] == key, "Unexpected release")
        obj = dict(**dest, Key=key, VersionId=objs[0]["VersionId"])
        meta = s3.head_object(**dest, Key=key, ChecksumMode="ENABLED")
        check(meta.get("ChecksumSHA256") == base64.b64encode(bytes.fromhex(SHA)).decode(),
              "Release checksum mismatch")
        if obj["VersionId"] == "null" and not s3.get_bucket_versioning(**dest).get("Status"):
            del obj["VersionId"]
        s3.delete_object(**obj, IfMatch=meta["ETag"])
    s3.delete_bucket(**dest)
    check(not optional(s3.get_bucket_location, "NoSuchBucket", **dest), "Bucket still present")
    print("OK S3 release and bucket")

def template():
    args = dict(LaunchTemplateId=LT)
    templates = optional(ec2.describe_launch_templates, "InvalidLaunchTemplateId.NotFound "
                         "InvalidLaunchTemplateId.NotFoundException", LaunchTemplateIds=[LT])
    if templates:
        t = templates["LaunchTemplates"][0]
        check(t["LaunchTemplateName"] == "datn-t14-backend-lt" and t["LatestVersionNumber"] == 1,
              "Launch template changed")
        ec2.delete_launch_template(**args)
    print("OK launch template")


def network():
    # Giữ nguyên nhóm staging. Không thay đổi nếu có nhóm lạ trên card mạng.
    app = ec2.describe_instances(InstanceIds=[APP])["Reservations"][0]["Instances"][0]
    check(app["VpcId"] == VPC and app["PrivateIpAddress"] == "172.31.35.211"
          and len(app["NetworkInterfaces"]) == 1, "App identity")
    nic = app["NetworkInterfaces"][0]
    current = {s["GroupId"] for s in nic["Groups"]}
    check(current in ({APP_SG}, {APP_SG, DATA}), "Unexpected app security groups")
    sg = ec2.describe_security_groups(Filters=[{"Name": "group-id", "Values": [DATA, ALB, BACK]}])
    names = {DATA: "datn-t14-data-sg", BACK: "datn-t14-backend-sg", ALB: "datn-t14-alb-sg"}
    for row in sg["SecurityGroups"]:
        check(row["VpcId"] == VPC and row["GroupName"] == names[row["GroupId"]], "SG identity")
    if DATA in current:
        check(any(r["GroupId"] == DATA for r in sg["SecurityGroups"]), "Missing data group")
        ec2.modify_network_interface_attribute(NetworkInterfaceId=nic["NetworkInterfaceId"], Groups=[APP_SG])
    for _ in range(36):
        interfaces = ec2.describe_network_interfaces(Filters=[{"Name": "group-id", "Values": list(names)}])
        if not interfaces["NetworkInterfaces"]:
            break
        time.sleep(5)
    check(not interfaces["NetworkInterfaces"], "SG still in use")
    # Phá vòng tham chiếu ALB → backend → ALB bằng đúng rule TCP 3001.
    for row in sg["SecurityGroups"]:
        if row["GroupId"] == ALB:
            for perm in row["IpPermissionsEgress"]:
                if (perm["IpProtocol"] == "tcp" and perm["FromPort"] == perm["ToPort"] == 3001
                        and any(p["GroupId"] == BACK for p in perm["UserIdGroupPairs"])):
                    ec2.revoke_security_group_egress(GroupId=ALB, IpPermissions=[dict(
                        IpProtocol="tcp", FromPort=3001, ToPort=3001, UserIdGroupPairs=[dict(GroupId=BACK)])])
    for group in (DATA, BACK, ALB):
        if any(row["GroupId"] == group for row in sg["SecurityGroups"]):
            ec2.delete_security_group(GroupId=group)
    after = ec2.describe_network_interfaces(NetworkInterfaceIds=[nic["NetworkInterfaceId"]])
    check([s["GroupId"] for s in after["NetworkInterfaces"][0]["Groups"]] == [APP_SG], "Check app SG")
    print("OK T14 security groups, staging SG preserved")


def identity():
    policy = "arn:aws:iam::" + ACCOUNT + ":policy/DatnT14ReadRelease"
    profile = optional(iam.get_instance_profile, "NoSuchEntity", InstanceProfileName=ROLE)
    role = optional(iam.get_role, "NoSuchEntity", RoleName=ROLE)
    if profile:
        p = profile["InstanceProfile"]
        check(all(r["RoleName"] == ROLE for r in p["Roles"]), "Profile changed")
        pages = ec2.get_paginator("describe_iam_instance_profile_associations").paginate()
        for page in pages:
            check(not any(r["IamInstanceProfile"]["Arn"] == p["Arn"]
                          for r in page["IamInstanceProfileAssociations"]
                          if r["State"] != "disassociated"), "Profile in use")
    if role:
        linked = iam.list_attached_role_policies(RoleName=ROLE)["AttachedPolicies"]
        check(all(r["PolicyArn"] == policy for r in linked)
              and not iam.list_role_policies(RoleName=ROLE)["PolicyNames"]
              and all(r["InstanceProfileName"] == ROLE for r in
                      iam.list_instance_profiles_for_role(RoleName=ROLE)["InstanceProfiles"]), "Role changed")
    if profile:
        if p["Roles"]:
            iam.remove_role_from_instance_profile(InstanceProfileName=ROLE, RoleName=ROLE)
        iam.delete_instance_profile(InstanceProfileName=ROLE)
    if role:
        if linked:
            iam.detach_role_policy(RoleName=ROLE, PolicyArn=policy)
        iam.delete_role(RoleName=ROLE)
    result = optional(iam.get_policy, "NoSuchEntity", PolicyArn=policy)
    if result:
        check(result["Policy"]["AttachmentCount"] == 0 and result["Policy"]["DefaultVersionId"] == "v1",
              "Shared or edited IAM policy")
        iam.delete_policy(PolicyArn=policy)
    print("OK IAM profile, role, policy")


if __name__ == "__main__":
    import boto3
    from botocore.exceptions import ClientError, BotoCoreError
    if sys.argv[1:] != ["--delete-t14"]:
        sys.exit("No changes. Use --delete-t14 to remove the Sydney T14 demo.")
    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
        sys.exit("Wrong account. No changes.")
    asg, elb, cw, ec2, s3, iam = [session.client(name) for name in
                                 ("autoscaling", "elbv2", "cloudwatch", "ec2", "s3", "iam")]
    failed = []
    for step in (compute, release, template, network, identity):
        try:
            step()
        except (ClientError, BotoCoreError, ValueError, KeyError, IndexError) as exc:
            failed.append(step.__name__)
            print("CHECK", step.__name__, exc.operation_name + " " + exc.response["Error"]["Code"]
                  if isinstance(exc, ClientError) else str(exc)[:180])
            if step is compute:
                break
    if failed:
        sys.exit("T14_INCOMPLETE " + " ".join(failed))
    print("T14_CLEANUP_OK")
