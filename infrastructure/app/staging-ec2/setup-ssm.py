"""CloudShell Sydney. Provision only the T15 app profile and GitHub deployment role."""
import json
import sys
import time

ACCOUNT = '179938128879'
REGION = 'ap-southeast-2'
INSTANCE = 'i-0889aeb4f60154cb8'
NODE = 'datn-t15-ssm-app'
DEPLOY = 'datn-t15-github'
ISSUER = 'token.actions.githubusercontent.com'
PROVIDER = f'arn:aws:iam::{ACCOUNT}:oidc-provider/{ISSUER}'
SUBJECT = 'repo:tiendinhne@204825911/DATN2627@1344822408:environment:staging-ec2'
TARGET = f'arn:aws:ec2:{REGION}:{ACCOUNT}:instance/{INSTANCE}'


def require(ok, reason):
    if not ok:
        sys.exit(reason)


def policy(*statements):
    return dict(Version='2012-10-17', Statement=list(statements))


def allow(actions, resources, **extra):
    return dict(Effect='Allow', Action=actions, Resource=resources, **extra)


node_trust = policy(dict(Effect='Allow', Principal={'Service': 'ec2.amazonaws.com'},
                         Action='sts:AssumeRole'))
node_permissions = policy(allow([
    'ssm:UpdateInstanceInformation', 'ssmmessages:CreateControlChannel',
    'ssmmessages:CreateDataChannel', 'ssmmessages:OpenControlChannel',
    'ssmmessages:OpenDataChannel'], '*'))
trust = policy(dict(Effect='Allow', Principal={'Federated': PROVIDER},
                    Action='sts:AssumeRoleWithWebIdentity', Condition={'StringEquals': {
                        ISSUER + ':aud': 'sts.amazonaws.com', ISSUER + ':sub': SUBJECT}}))
permissions = policy(
    allow('ssm:StartSession', [TARGET, f'arn:aws:ssm:{REGION}::document/AWS-StartSSHSession']),
    allow('ssmmessages:OpenDataChannel', f'arn:aws:ssm:{REGION}:{ACCOUNT}:session/*',
          Condition={'StringEquals': {'ssm:resourceTag/aws:ssmmessages:session-id': '${aws:userid}'}}),
    allow('ec2-instance-connect:SendSSHPublicKey', TARGET,
          Condition={'StringEquals': {'ec2:osuser': 'ubuntu'}}))


def ensure_role(name, assume, access):
    try:
        role = iam.get_role(RoleName=name)['Role']
    except iam.exceptions.NoSuchEntityException:
        role = iam.create_role(RoleName=name, AssumeRolePolicyDocument=json.dumps(assume))['Role']
    require(role['AssumeRolePolicyDocument'] == assume, 'Different trust on ' + name)
    require(not iam.list_attached_role_policies(RoleName=name)['AttachedPolicies'],
            'Unexpected attached policy on ' + name)
    names = iam.list_role_policies(RoleName=name)['PolicyNames']
    args = dict(RoleName=name, PolicyName='DatnT15')
    if names:
        require(names == ['DatnT15'] and iam.get_role_policy(**args)['PolicyDocument'] == access,
                'Different policy on ' + name)
    else:
        iam.put_role_policy(**args, PolicyDocument=json.dumps(access))


def setup():
    require(session.client('sts').get_caller_identity()['Account'] == ACCOUNT, 'Wrong account')
    app = ec2.describe_instances(InstanceIds=[INSTANCE])['Reservations'][0]['Instances'][0]
    require(app['State']['Name'] == 'running' and app['PrivateIpAddress'] == '172.31.35.211'
            and app['VpcId'] == 'vpc-03a7e64b0377c2e6b', 'Check app identity')
    attached = app.get('IamInstanceProfile', {}).get('Arn')
    require(attached in (None, f'arn:aws:iam::{ACCOUNT}:instance-profile/{NODE}'),
            'App has another profile. Nothing changed.')
    try:
        provider = iam.get_open_id_connect_provider(OpenIDConnectProviderArn=PROVIDER)
        require('sts.amazonaws.com' in provider['ClientIDList'], 'Existing OIDC audience differs')
    except iam.exceptions.NoSuchEntityException:
        iam.create_open_id_connect_provider(Url='https://' + ISSUER, ClientIDList=['sts.amazonaws.com'])
    ensure_role(DEPLOY, trust, permissions)
    ensure_role(NODE, node_trust, node_permissions)
    args = dict(InstanceProfileName=NODE)
    try:
        profile = iam.get_instance_profile(**args)['InstanceProfile']
    except iam.exceptions.NoSuchEntityException:
        profile = iam.create_instance_profile(**args)['InstanceProfile']
    if not profile['Roles']:
        iam.add_role_to_instance_profile(**args, RoleName=NODE)
    else:
        require([r['RoleName'] for r in profile['Roles']] == [NODE], 'Profile mismatch')
    if not attached:
        for n in range(12):
            time.sleep(5)
            try:
                ec2.associate_iam_instance_profile(InstanceId=INSTANCE, IamInstanceProfile={'Name': NODE})
                break
            except ClientError as exc:
                if exc.response['Error']['Code'] != 'InvalidParameterValue' or n == 11:
                    raise
    print('T15_IAM_OK. Waiting for SSM agent...', flush=True)
    ssm = session.client('ssm')
    for _ in range(24):
        nodes = ssm.describe_instance_information(
            Filters=[{'Key': 'InstanceIds', 'Values': [INSTANCE]}])['InstanceInformationList']
        if nodes and nodes[0]['PingStatus'] == 'Online':
            print('T15_SSM_ONLINE', nodes[0]['AgentVersion'])
            return
        time.sleep(10)
    sys.exit('T15_SSM_PENDING')


if __name__ == '__main__':
    import boto3
    from botocore.exceptions import ClientError
    session = boto3.Session(region_name=REGION)
    iam = session.client('iam')
    ec2 = session.client('ec2')
    setup()
