# AWS Deployment Guide

## Architecture

```
                       ┌─────────────────────────────────────────────────────────────┐
                       │                        AWS VPC                               │
                       │                                                              │
  Users (internal)     │  Public Subnets          Private Subnets                    │
       │               │  ──────────────────────   ───────────────────────────────   │
       ▼               │                                                              │
  ┌──────────┐         │  ┌──────────────────┐    ┌─────────────────────────────┐   │
  │CloudFront│─────────┼─▶│Application Load  │───▶│  ECS Fargate Service        │   │
  │  + WAF   │         │  │  Balancer (ALB)  │    │  (Next.js container)        │   │
  └──────────┘         │  └──────────────────┘    │  Auto-scaling: 1–4 tasks    │   │
                       │                           └──────────────┬──────────────┘   │
                       │                                          │                  │
                       │                           ┌─────────────▼──────────────┐   │
                       │                           │  RDS PostgreSQL 16          │   │
                       │                           │  Multi-AZ, db.t3.medium     │   │
                       │                           └────────────────────────────┘   │
                       │                                                              │
                       │  Cross-cutting: ECR, Secrets Manager, CloudWatch, IAM       │
                       └─────────────────────────────────────────────────────────────┘
```

## Cost Estimate (light usage, ~20 staff)

| Service              | Spec                  | Est. Monthly |
|----------------------|-----------------------|--------------|
| ECS Fargate          | 0.25 vCPU, 0.5GB x1  | ~$8          |
| RDS PostgreSQL       | db.t3.micro, 20GB     | ~$15         |
| Application LB       | 1 LCU                 | ~$16         |
| CloudFront           | <10GB transfer        | ~$1          |
| ECR                  | <1GB storage          | ~$0.10       |
| Secrets Manager      | 2 secrets             | ~$0.80       |
| CloudWatch           | Basic logs + metrics  | ~$3          |
| **Total**            |                       | **~$44/mo**  |

---

## Prerequisites

- AWS CLI configured (`aws configure`)
- Docker installed
- AWS account with permissions for: ECS, ECR, RDS, VPC, IAM, Secrets Manager, CloudFront

---

## Step 1: Create ECR Repository

```bash
aws ecr create-repository \
  --repository-name overtime-app \
  --region eu-west-1

# Note the repositoryUri output, e.g.:
# 123456789.dkr.ecr.eu-west-1.amazonaws.com/overtime-app
```

## Step 2: Build and Push Container

```bash
# Authenticate Docker to ECR
aws ecr get-login-password --region eu-west-1 | \
  docker login --username AWS --password-stdin \
  123456789.dkr.ecr.eu-west-1.amazonaws.com

# Build and push
docker build -t overtime-app .
docker tag overtime-app:latest 123456789.dkr.ecr.eu-west-1.amazonaws.com/overtime-app:latest
docker push 123456789.dkr.ecr.eu-west-1.amazonaws.com/overtime-app:latest
```

## Step 3: Create RDS PostgreSQL

```bash
# Create subnet group first (use your private subnet IDs)
aws rds create-db-subnet-group \
  --db-subnet-group-name overtime-db-subnets \
  --db-subnet-group-description "Overtime DB subnets" \
  --subnet-ids subnet-xxx subnet-yyy

# Create the database
aws rds create-db-instance \
  --db-instance-identifier overtime-db \
  --db-instance-class db.t3.micro \
  --engine postgres \
  --engine-version 16.3 \
  --master-username overtime_admin \
  --master-user-password "$(openssl rand -base64 24)" \
  --allocated-storage 20 \
  --vpc-security-group-ids sg-xxx \
  --db-subnet-group-name overtime-db-subnets \
  --backup-retention-period 7 \
  --multi-az \
  --no-publicly-accessible
```

## Step 4: Store Secrets in Secrets Manager

```bash
# Database URL
aws secretsmanager create-secret \
  --name /overtime/DATABASE_URL \
  --secret-string "postgresql://overtime_admin:PASSWORD@your-rds-endpoint:5432/overtime_db"

# NextAuth secret
aws secretsmanager create-secret \
  --name /overtime/NEXTAUTH_SECRET \
  --secret-string "$(openssl rand -base64 32)"
```

## Step 5: Create ECS Cluster and Task Definition

```bash
# Create cluster
aws ecs create-cluster --cluster-name overtime-cluster

# Task definition (save as task-definition.json)
cat > task-definition.json << 'EOF'
{
  "family": "overtime-app",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "256",
  "memory": "512",
  "executionRoleArn": "arn:aws:iam::ACCOUNT:role/ecsTaskExecutionRole",
  "taskRoleArn": "arn:aws:iam::ACCOUNT:role/ecsTaskRole",
  "containerDefinitions": [
    {
      "name": "overtime-app",
      "image": "ACCOUNT.dkr.ecr.REGION.amazonaws.com/overtime-app:latest",
      "portMappings": [{ "containerPort": 3000, "protocol": "tcp" }],
      "environment": [
        { "name": "NODE_ENV", "value": "production" },
        { "name": "NEXTAUTH_URL", "value": "https://overtime.yourcompany.com" }
      ],
      "secrets": [
        {
          "name": "DATABASE_URL",
          "valueFrom": "arn:aws:secretsmanager:REGION:ACCOUNT:secret:/overtime/DATABASE_URL"
        },
        {
          "name": "NEXTAUTH_SECRET",
          "valueFrom": "arn:aws:secretsmanager:REGION:ACCOUNT:secret:/overtime/NEXTAUTH_SECRET"
        }
      ],
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/overtime-app",
          "awslogs-region": "eu-west-1",
          "awslogs-stream-prefix": "ecs"
        }
      },
      "healthCheck": {
        "command": ["CMD-SHELL", "wget -qO- http://localhost:3000/api/auth/providers || exit 1"],
        "interval": 30,
        "timeout": 5,
        "retries": 3
      }
    }
  ]
}
EOF

aws ecs register-task-definition --cli-input-json file://task-definition.json
```

## Step 6: Create ALB and ECS Service

```bash
# Create ALB (use your public subnets and security group)
aws elbv2 create-load-balancer \
  --name overtime-alb \
  --subnets subnet-public-1 subnet-public-2 \
  --security-groups sg-alb

# Create target group
aws elbv2 create-target-group \
  --name overtime-tg \
  --protocol HTTP \
  --port 3000 \
  --vpc-id vpc-xxx \
  --target-type ip \
  --health-check-path /api/auth/providers

# Create ECS service
aws ecs create-service \
  --cluster overtime-cluster \
  --service-name overtime-app \
  --task-definition overtime-app:1 \
  --desired-count 1 \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[subnet-private-1,subnet-private-2],securityGroups=[sg-ecs],assignPublicIp=DISABLED}" \
  --load-balancers "targetGroupArn=arn:aws:elasticloadbalancing:...,containerName=overtime-app,containerPort=3000"
```

## Step 7: Run Database Migrations

Run migrations as a one-off ECS task (do this before service start):

```bash
aws ecs run-task \
  --cluster overtime-cluster \
  --task-definition overtime-app:1 \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[subnet-private-1],securityGroups=[sg-ecs],assignPublicIp=DISABLED}" \
  --overrides '{"containerOverrides":[{"name":"overtime-app","command":["npx","prisma","migrate","deploy"]}]}'
```

## Step 8: CloudFront Distribution

```bash
aws cloudfront create-distribution \
  --origin-domain-name overtime-alb.eu-west-1.elb.amazonaws.com \
  --default-root-object "" \
  # (use Console or CloudFormation for full config with WAF, custom domain, HTTPS)
```

Key CloudFront settings:
- **Origin**: ALB DNS name
- **Viewer Protocol**: Redirect HTTP to HTTPS
- **Cache Policy**: `CachingDisabled` for API routes; `CachingOptimized` for `/_next/static/*`
- **WAF**: Associate AWS WAF WebACL (rate limiting, geo restriction for internal use)
- **Custom domain**: Use ACM certificate in `us-east-1`

---

## Ongoing Operations

### Deploy a new version

```bash
# Build and push new image
docker build -t overtime-app .
docker tag overtime-app:latest $ECR_URI:latest
docker push $ECR_URI:latest

# Force new deployment (pulls latest image)
aws ecs update-service \
  --cluster overtime-cluster \
  --service overtime-app \
  --force-new-deployment
```

### View logs

```bash
# Tail CloudWatch logs
aws logs tail /ecs/overtime-app --follow
```

### Database backups

RDS automated backups are enabled (7-day retention). For manual snapshots:
```bash
aws rds create-db-snapshot \
  --db-instance-identifier overtime-db \
  --db-snapshot-identifier overtime-db-$(date +%Y%m%d)
```

### Scaling

```bash
# Scale up for heavy periods
aws ecs update-service \
  --cluster overtime-cluster \
  --service overtime-app \
  --desired-count 3
```

---

## Security Checklist

- [ ] VPC with private subnets for ECS tasks and RDS
- [ ] Security groups: ALB (443 inbound), ECS (3000 from ALB only), RDS (5432 from ECS only)
- [ ] All secrets in Secrets Manager, not env vars in task definition
- [ ] CloudFront WAF: rate limiting + IP allowlist (office IP ranges)
- [ ] RDS: not publicly accessible, Multi-AZ, encrypted at rest
- [ ] ECS task IAM role: least-privilege (only Secrets Manager read)
- [ ] CloudWatch alarms: high error rate, CPU > 80%, unhealthy targets
- [ ] S3 bucket for ALB access logs
- [ ] HTTPS only (ACM certificate)

---

## Infrastructure as Code

For production, use AWS CDK or Terraform to codify all of the above. A CDK stack
can be added under `infrastructure/` using `aws-cdk-lib` constructs for:
- `aws_ecs_patterns.ApplicationLoadBalancedFargateService`
- `aws_rds.DatabaseInstance`
- `aws_cloudfront.Distribution`
- `aws_secretsmanager.Secret`
