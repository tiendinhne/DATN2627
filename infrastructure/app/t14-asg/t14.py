"""AWS CloudShell, Sydney: python3 ~/t14.py. Re-running only observes an existing stack."""
import argparse
import base64
import hashlib
import json
import time
from datetime import datetime, timezone

REGION = "ap-southeast-2"
STACK = "datn-t14-demo"
VPC = "vpc-03a7e64b0377c2e6b"
SUBNETS = ["subnet-0e9edb8b2f2ffdc6a", "subnet-08b29a8787174544f"]
APP = "i-0889aeb4f60154cb8"
CLIENT = "172.31.35.211/32"
LT = "lt-00327ba7494edd286"
ROLE = "datn-t14-backend-role"
TG, LB, ASG = "datn-t14-tg", "datn-t14-alb", "datn-t14-asg"
BUCKET = "russra-t14-syd-7a98dc0"
DIGEST = "0645b2f8d5dbfefe3402fd2c299497d6d7a8929a81937ea996ba9dd2d896b7df"
USER_DATA = "bc76a4543c24be1e360e0a16b6c0659fbc9ee7533283512caa5baeb19f775d16"


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def template(version, alb_sg, existing_tg=None):
    """Use a dedicated stack so deleting it leaves the original infrastructure intact."""
    resources = {}

    def add(name, kind, **properties):
        resources[name] = {"Type": "AWS::" + kind, "Properties": properties}
        return {"Ref": name}

    target = existing_tg or add(
        "Targets", "ElasticLoadBalancingV2::TargetGroup", Name=TG, TargetType="instance",
        Protocol="HTTP", ProtocolVersion="HTTP1", Port=3001, VpcId=VPC,
        HealthCheckPath="/ready", HealthCheckProtocol="HTTP", HealthCheckPort="traffic-port",
        HealthyThresholdCount=2, UnhealthyThresholdCount=2, HealthCheckTimeoutSeconds=5,
        HealthCheckIntervalSeconds=10, Matcher={"HttpCode": "200"},
        TargetGroupAttributes=[{"Key": "deregistration_delay.timeout_seconds", "Value": "30"}])
    alb = add("Balancer", "ElasticLoadBalancingV2::LoadBalancer", Name=LB,
              Type="application", Scheme="internal", IpAddressType="ipv4",
              Subnets=SUBNETS, SecurityGroups=[alb_sg])
    add("Listener", "ElasticLoadBalancingV2::Listener", LoadBalancerArn=alb,
        Port=80, Protocol="HTTP", DefaultActions=[{"Type": "forward", "TargetGroupArn": target}])
    group = add("Backends", "AutoScaling::AutoScalingGroup", AutoScalingGroupName=ASG,
                LaunchTemplate={"LaunchTemplateId": LT, "Version": str(version)},
                VPCZoneIdentifier=SUBNETS, TargetGroupARNs=[target], HealthCheckType="EC2",
                MinSize="1", MaxSize="2", DesiredCapacity="1", DefaultInstanceWarmup=120,
                Tags=[{"Key": "Name", "Value": "datn-t14-backend", "PropagateAtLaunch": True}])
    resources["Backends"]["DependsOn"] = "Listener"
    # Total requests to this isolated ALB per minute. Keep a trickle after the burst.
    for name, delta, threshold, periods in [("Out", 1, 90, 1), ("In", -1, 20, 2)]:
        bound = "MetricIntervalLowerBound" if delta > 0 else "MetricIntervalUpperBound"
        action = add("Scale" + name, "AutoScaling::ScalingPolicy",
                     AutoScalingGroupName=group, PolicyType="StepScaling",
                     AdjustmentType="ChangeInCapacity", MetricAggregationType="Average",
                     StepAdjustments=[{bound: 0, "ScalingAdjustment": delta}])
        add("Alarm" + name, "CloudWatch::Alarm", Namespace="AWS/ApplicationELB",
            MetricName="RequestCount", Statistic="Sum", Period=60,
            Dimensions=[{"Name": "LoadBalancer",
                         "Value": {"Fn::GetAtt": ["Balancer", "LoadBalancerFullName"]}}],
            Threshold=threshold, EvaluationPeriods=periods, TreatMissingData="notBreaching",
            ComparisonOperator="GreaterThanOrEqualToThreshold" if delta > 0 else "LessThanThreshold",
            AlarmActions=[action])
    return {"Resources": resources, "Outputs": {
        "DNS": {"Value": {"Fn::GetAtt": ["Balancer", "DNSName"]}},
        "TargetGroup": {"Value": target}, "Group": {"Value": group}}}


def check_ingress(group, allowed):
    actual = set()
    for rule in group["IpPermissions"]:
        require(rule["IpProtocol"] == "tcp" and rule["FromPort"] == rule["ToPort"]
                and not rule.get("Ipv6Ranges") and not rule.get("PrefixListIds"),
                "Check inbound rules: " + group["GroupName"])
        sources = [i["CidrIp"] for i in rule["IpRanges"]]
        sources += [i["GroupId"] for i in rule["UserIdGroupPairs"]]
        actual.update((rule["FromPort"], s) for s in sources)
    require(actual == allowed, "Check inbound rules: " + group["GroupName"])


def preflight(session, elb):
    ec2 = session.client("ec2")
    version = ec2.describe_launch_template_versions(
        LaunchTemplateId=LT, Versions=["$Latest"])["LaunchTemplateVersions"][0]
    data = version["LaunchTemplateData"]
    require(data.get("InstanceType") == "t3.micro", "Check LT instance type.")
    ami = ec2.describe_images(ImageIds=[data["ImageId"]], Owners=["amazon"])["Images"]
    require(ami and ami[0]["Architecture"] == "x86_64" and ami[0]["Name"].startswith("al2023-ami-")
            and "minimal" not in ami[0]["Name"], "Select Amazon Linux 2023 standard x86_64.")
    profile = data.get("IamInstanceProfile", {})
    require(profile.get("Name", profile.get("Arn", "").split("/")[-1]) == ROLE, "Check LT profile.")
    raw = base64.b64decode(data.get("UserData", "")).replace(b"\r\n", b"\n").strip()
    require(hashlib.sha256(raw).hexdigest() == USER_DATA and b"\r" not in base64.b64decode(data.get("UserData", "")),
            "LT user data differs. Use the original user-data.sh with LF line endings.")
    meta = data.get("MetadataOptions", {})
    require(meta.get("HttpTokens") == "required" and meta.get("HttpEndpoint") != "disabled"
            and meta.get("HttpPutResponseHopLimit") == 1, "Check LT IMDSv2 and hop limit 1.")
    require(not data.get("Placement", {}).get("AvailabilityZone")
            and not data.get("InstanceMarketOptions"),
            "Remove fixed AZ or market settings from LT.")
    for disk in data.get("BlockDeviceMappings", []):
        ebs = disk.get("Ebs", {})
        require(ebs.get("DeleteOnTermination", True) and ebs.get("VolumeSize", 8) <= 16
                and ebs.get("VolumeType", "gp3") == "gp3", "Check LT storage and delete on termination.")
    subnets = ec2.describe_subnets(SubnetIds=SUBNETS)["Subnets"]
    require(len({s["AvailabilityZone"] for s in subnets}) == 2 and
            all(s["VpcId"] == VPC and s["AvailableIpAddressCount"] >= 8
                and s["MapPublicIpOnLaunch"] for s in subnets), "Check subnets and outbound access.")
    names = ["datn-t14-" + k + "-sg" for k in ("alb", "backend", "data")]
    result = ec2.describe_security_groups(Filters=[
        {"Name": "vpc-id", "Values": [VPC]}, {"Name": "group-name", "Values": names}])
    groups = {g["GroupName"]: g for g in result["SecurityGroups"]}
    require(set(groups) == set(names), "Check names of T14 security groups.")
    alb, backend, db = [groups[n] for n in names]
    check_ingress(alb, {(80, CLIENT)})
    check_ingress(backend, {(3001, alb["GroupId"])})
    check_ingress(db, {(p, backend["GroupId"]) for p in (27018, 6380)})
    app = ec2.describe_instances(InstanceIds=[APP])["Reservations"][0]["Instances"][0]
    require(app["PrivateIpAddress"] + "/32" == CLIENT and app["State"]["Name"] == "running"
            and db["GroupId"] in [g["GroupId"] for g in app["SecurityGroups"]], "Check data host.")
    interfaces = data.get("NetworkInterfaces", [])
    require(len(interfaces) <= 1 and all(not nic.get("SubnetId") and not nic.get("NetworkInterfaceId")
            and nic.get("AssociatePublicIpAddress", True) for nic in interfaces), "Check LT interface.")
    sg_ids = interfaces[0].get("Groups") if interfaces else data.get("SecurityGroupIds")
    require(sg_ids == [backend["GroupId"]], "Select only datn-t14-backend-sg in the LT.")
    obj = session.client("s3").head_object(Bucket=BUCKET, Key="t14/" + DIGEST + ".tar",
        ChecksumMode="ENABLED", ExpectedBucketOwner=session.client("sts").get_caller_identity()["Account"])
    require(obj.get("ChecksumSHA256") == base64.b64encode(bytes.fromhex(DIGEST)).decode()
            and obj.get("ServerSideEncryption") == "AES256", "Check release checksum and SSE-S3.")
    try:
        tg = elb.describe_target_groups(Names=[TG])["TargetGroups"][0]
    except elb.exceptions.TargetGroupNotFoundException:
        tg = None
    arn = None
    if tg:
        arn = tg["TargetGroupArn"]
        require(tg["VpcId"] == VPC and tg["TargetType"] == "instance" and tg["Port"] == 3001
                and tg["Protocol"] == "HTTP" and tg.get("ProtocolVersion") == "HTTP1"
                and tg["HealthCheckPath"] == "/ready" and tg["Matcher"]["HttpCode"] == "200"
                and not tg["LoadBalancerArns"] and not tg.get("TargetControlPort")
                and not elb.describe_target_health(TargetGroupArn=arn)["TargetHealthDescriptions"],
                "Existing datn-t14-tg must be empty, unused, HTTP1 on 3001 with /ready.")
    print("Preflight OK. LT version", version["VersionNumber"], "existing TG:", bool(arn))
    return template(version["VersionNumber"], alb["GroupId"], arn)


def stamp():
    return datetime.now(timezone.utc).strftime("%H:%M:%SZ")


def wait_stack(cf):
    for _ in range(90):
        stack = cf.describe_stacks(StackName=STACK)["Stacks"][0]
        require({"Key": "Project", "Value": "DATN-T14"} in stack.get("Tags", []),
                "Unexpected existing stack. No changes.")
        state = stack["StackStatus"]
        if state == "CREATE_COMPLETE":
            return {o["OutputKey"]: o["OutputValue"] for o in stack["Outputs"]}
        if state != "CREATE_IN_PROGRESS":
            for event in cf.describe_stack_events(StackName=STACK)["StackEvents"]:
                if event["ResourceStatus"] == "CREATE_FAILED":
                    print(event["LogicalResourceId"], event.get("ResourceStatusReason", "")[:350])
            raise SystemExit("Stack " + state + ". Check CloudFormation Events.")
        resources = cf.list_stack_resources(StackName=STACK)["StackResourceSummaries"]
        print(stamp(), "Creating:", ", ".join(r["LogicalResourceId"] for r in resources
                                              if r["ResourceStatus"] == "CREATE_IN_PROGRESS"), flush=True)
        time.sleep(12)
    raise SystemExit("Stack still pending. Check CloudFormation before retry.")


def watch(asg, elb, outputs):
    require(outputs["Group"] == ASG and outputs["DNS"].startswith("internal-" + LB + "-"),
            "Unexpected stack outputs.")
    print("T14_DNS=" + outputs["DNS"], flush=True)
    print("Send this internal DNS to the operator when Healthy=1. Leave this terminal open.")
    seen = []
    for _ in range(125):
        group = asg.describe_auto_scaling_groups(AutoScalingGroupNames=[ASG])["AutoScalingGroups"][0]
        ids = sorted(i["InstanceId"] for i in group["Instances"] if i["LifecycleState"] == "InService")
        targets = elb.describe_target_health(TargetGroupArn=outputs["TargetGroup"])["TargetHealthDescriptions"]
        healthy = sorted(t["Target"]["Id"] for t in targets if t["TargetHealth"]["State"] == "healthy")
        desired = group["DesiredCapacity"]
        reasons = [t["TargetHealth"].get("Reason", "") for t in targets if t["TargetHealth"]["State"] != "healthy"]
        print(stamp(), f"Desired={desired} InService={len(ids)} Healthy={len(healthy)}",
              " ".join(healthy + reasons), flush=True)
        if ids == healthy and len(ids) == desired and desired > 0 and seen[-1:] != [desired]:
            seen.append(desired)
            if seen[-3:] == [1, 2, 1]:
                print("Observed 1 -> 2 -> 1. Check alarm causes below.")
                break
        time.sleep(12)
    for activity in asg.describe_scaling_activities(AutoScalingGroupName=ASG, MaxRecords=8)["Activities"]:
        print(activity["StartTime"].isoformat(), activity["StatusCode"], activity.get("Cause", ""))
    print("Observed:", seen, "| Stack remains online. Save t14.log and remove the demo stack after testing.")


def main():
    import boto3
    from botocore.exceptions import ClientError
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="Only preflight/validate. Do not create.")
    args = parser.parse_args()
    session = boto3.Session(region_name=REGION)
    cf, elb, asg = [session.client(n) for n in ("cloudformation", "elbv2", "autoscaling")]
    try:
        cf.describe_stacks(StackName=STACK)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ValidationError" or "does not exist" not in str(exc):
            raise
        require(not asg.describe_auto_scaling_groups(AutoScalingGroupNames=[ASG])["AutoScalingGroups"],
                "ASG already exists outside the stack.")
        try:
            elb.describe_load_balancers(Names=[LB])
        except elb.exceptions.LoadBalancerNotFoundException:
            pass
        else:
            raise SystemExit("ALB already exists outside the stack.")
        body = json.dumps(preflight(session, elb))
        cf.validate_template(TemplateBody=body)
        if args.check:
            print("Template validated. No resources created.")
            return
        cf.create_stack(StackName=STACK, TemplateBody=body, OnFailure="ROLLBACK",
                        TimeoutInMinutes=15, Tags=[{"Key": "Project", "Value": "DATN-T14"}])
        print(stamp(), "Creating stack", STACK, flush=True)
    else:
        print("Stack already exists. No changes.")
        if args.check:
            return
    watch(asg, elb, wait_stack(cf))


if __name__ == "__main__":
    from botocore.exceptions import ClientError
    try:
        main()
    except ClientError as exc:
        err = exc.response["Error"]
        raise SystemExit(f"{exc.operation_name}: {err['Code']} {err['Message'][:380]}") from None
