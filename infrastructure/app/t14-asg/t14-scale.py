"""CloudShell: attach only the two demo policies to the manually created T14 ASG."""
import time
from datetime import datetime, timezone

GROUP = "datn-t14-asg"
DNS = "internal-datn-t14-alb-1905121781.ap-southeast-2.elb.amazonaws.com"
RULES = [("datn-t14-out", 1, 90, 1), ("datn-t14-in", -1, 20, 2)]


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def group_info(asg):
    groups = asg.describe_auto_scaling_groups(AutoScalingGroupNames=[GROUP])["AutoScalingGroups"]
    require(len(groups) == 1, "Check ASG name: " + GROUP)
    return groups[0]


def snapshot(asg, elb, tg):
    group = group_info(asg)
    ids = sorted(i["InstanceId"] for i in group["Instances"] if i["LifecycleState"] == "InService")
    targets = elb.describe_target_health(TargetGroupArn=tg)["TargetHealthDescriptions"]
    healthy = sorted(t["Target"]["Id"] for t in targets if t["TargetHealth"]["State"] == "healthy")
    desired = group["DesiredCapacity"]
    print(datetime.now(timezone.utc).isoformat(timespec="seconds"),
          f"Desired={desired} InService={len(ids)} Healthy={len(healthy)}", *healthy, flush=True)
    return desired if ids == healthy and len(ids) == desired else None


def configure(asg, elb, cw):
    group = group_info(asg)
    require((group["MinSize"], group["MaxSize"]) == (1, 2), "Check Min 1, Max 2.")
    require(group.get("LaunchTemplate", {}).get("LaunchTemplateId") == "lt-00327ba7494edd286",
            "Check T14 launch template.")
    lb = elb.describe_load_balancers(Names=["datn-t14-alb"])["LoadBalancers"][0]
    require(lb["DNSName"].lower() == DNS and lb["Scheme"] == "internal"
            and lb["VpcId"] == "vpc-03a7e64b0377c2e6b", "Check T14 internal ALB.")
    target = elb.describe_target_groups(Names=["datn-t14-tg"])["TargetGroups"][0]
    tg = target["TargetGroupArn"]
    require(group["TargetGroupARNs"] == [tg] and target["LoadBalancerArns"] == [lb["LoadBalancerArn"]]
            and target["Port"] == 3001 and target["HealthCheckPath"] == "/ready",
            "Check ASG, target group and /ready.")
    dimension = [{"Name": "LoadBalancer", "Value": lb["LoadBalancerArn"].split("loadbalancer/")[1]}]
    names = [name for name, *_ in RULES]
    policies = asg.describe_policies(AutoScalingGroupName=GROUP)["ScalingPolicies"]
    alarms = cw.describe_alarms(AlarmNames=names)["MetricAlarms"]
    require(all(p["PolicyName"] in names and p["PolicyType"] == "StepScaling" for p in policies),
            "Another scaling policy already exists. No changes.")
    for alarm in alarms:
        require(alarm["Dimensions"] == dimension and alarm["MetricName"] == "RequestCount"
                and any(p["PolicyName"] == alarm["AlarmName"] and [p["PolicyARN"]] == alarm["AlarmActions"]
                        for p in policies), "Unrelated alarm found. No changes.")
    if len(alarms) == len(policies) == 2:
        print("Policies already present. Monitoring only.")
        return tg, dimension
    require(snapshot(asg, elb, tg) == 1, "Wait for one healthy target before starting.")
    for name, delta, threshold, periods in RULES:
        bound = "MetricIntervalLowerBound" if delta > 0 else "MetricIntervalUpperBound"
        policy = asg.put_scaling_policy(
            AutoScalingGroupName=GROUP, PolicyName=name, PolicyType="StepScaling",
            AdjustmentType="ChangeInCapacity", MetricAggregationType="Average",
            EstimatedInstanceWarmup=120, StepAdjustments=[{bound: 0.0, "ScalingAdjustment": delta}])
        cw.put_metric_alarm(
            AlarmName=name, Namespace="AWS/ApplicationELB", MetricName="RequestCount",
            Dimensions=dimension, Statistic="Sum", Period=60, EvaluationPeriods=periods,
            Threshold=threshold, TreatMissingData="notBreaching", ActionsEnabled=True,
            ComparisonOperator="GreaterThanOrEqualToThreshold" if delta > 0 else "LessThanThreshold",
            AlarmActions=[policy["PolicyARN"]])
        print(name, "OK", flush=True)
    return tg, dimension


def monitor(asg, elb, cw, tg, dimension):
    start = datetime.now(timezone.utc)
    seen = []
    print("T14_READY: start load on app EC2. Keep this window open.", flush=True)
    for _ in range(100):
        n = snapshot(asg, elb, tg)
        if n and seen[-1:] != [n]:
            seen.append(n)
        if seen[-3:] == [1, 2, 1]:
            break
        time.sleep(12)
    print("Healthy capacity observed:", seen)
    for activity in asg.describe_scaling_activities(AutoScalingGroupName=GROUP, MaxRecords=6)["Activities"]:
        print(activity["StartTime"].isoformat(), activity["StatusCode"], activity["Cause"])
    data = cw.get_metric_statistics(Namespace="AWS/ApplicationELB", MetricName="RequestCount",
                                    Dimensions=dimension, StartTime=start, EndTime=datetime.now(timezone.utc),
                                    Period=60, Statistics=["Sum"])
    for row in sorted(data["Datapoints"], key=lambda item: item["Timestamp"]):
        print(row["Timestamp"].isoformat(), "RequestCount", row["Sum"])
    print("Save t14-scale.log. ALB, ASG, policies and alarms remain active.")


if __name__ == "__main__":
    import boto3
    from botocore.exceptions import ClientError
    session = boto3.Session(region_name="ap-southeast-2")
    clients = [session.client(s) for s in ("autoscaling", "elbv2", "cloudwatch")]
    try:
        monitor(*clients, *configure(*clients))
    except ClientError as exc:
        error = exc.response["Error"]
        raise SystemExit(f"{exc.operation_name}: {error['Code']} {error['Message'][:300]}") from None
