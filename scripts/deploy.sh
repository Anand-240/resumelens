#!/usr/bin/env bash
# Deploy the stack. Exports short-lived credentials from `aws login` so the CDK CLI can use them.
set -euo pipefail
cd "$(dirname "$0")/.."
eval "$(aws configure export-credentials --format env)"
export AWS_REGION="${AWS_REGION:-us-east-1}"
export CDK_DEFAULT_REGION="$AWS_REGION"
export CDK_DEFAULT_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
npx cdk deploy --require-approval never --outputs-file outputs.json --no-notices "$@"
