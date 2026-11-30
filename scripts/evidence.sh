#!/usr/bin/env bash
# Snapshot the live configuration that Well-Architected findings usually touch.
# Run once BEFORE the fix and once AFTER, then diff the two files for the video/write-up.
#   ./scripts/evidence.sh before
#   ./scripts/evidence.sh after
#   diff evidence/before.md evidence/after.md
set -euo pipefail

LABEL="${1:-snapshot}"
cd "$(dirname "$0")/.."
mkdir -p evidence
OUT="evidence/${LABEL}.md"

out() { python3 -I -c "import json,sys; print(json.load(open('outputs.json'))['ResumeLensStack'][sys.argv[1]])" "$1"; }

FN="$(out FunctionName)"
TABLE="$(out TableName)"
API_ID="$(out ApiId)"
REGION="${AWS_REGION:-${CDK_DEFAULT_REGION:-us-east-1}}"
ROLE_ARN="$(aws lambda get-function-configuration --function-name "$FN" --region "$REGION" --query Role --output text)"
ROLE="${ROLE_ARN##*/}"

{
  echo "# Evidence: ${LABEL} ($(date -u +%Y-%m-%dT%H:%MZ))"
  echo
  echo "## Lambda"
  aws lambda get-function-configuration --function-name "$FN" --region "$REGION" \
    --query '{Architecture:Architectures[0],MemoryMB:MemorySize,TimeoutS:Timeout,Tracing:TracingConfig.Mode,DLQ:DeadLetterConfig.TargetArn}' --output table
  echo "Reserved concurrency: $(aws lambda get-function-concurrency --function-name "$FN" --region "$REGION" --query ReservedConcurrentExecutions --output text 2>/dev/null || echo none)"
  echo
  echo "## IAM (inline policies on the function role)"
  for P in $(aws iam list-role-policies --role-name "$ROLE" --query 'PolicyNames[]' --output text); do
    echo "### $P"
    aws iam get-role-policy --role-name "$ROLE" --policy-name "$P" --query 'PolicyDocument.Statement[].{Action:Action,Resource:Resource}' --output json
  done
  echo
  echo "## DynamoDB"
  echo "TTL: $(aws dynamodb describe-time-to-live --table-name "$TABLE" --region "$REGION" --query 'TimeToLiveDescription.TimeToLiveStatus' --output text)"
  echo "PITR: $(aws dynamodb describe-continuous-backups --table-name "$TABLE" --region "$REGION" --query 'ContinuousBackupsDescription.PointInTimeRecoveryDescription.PointInTimeRecoveryStatus' --output text)"
  echo "Items: $(aws dynamodb scan --table-name "$TABLE" --region "$REGION" --select COUNT --query Count --output text)"
  echo "Items holding full resume text: $(aws dynamodb scan --table-name "$TABLE" --region "$REGION" --select COUNT --filter-expression 'attribute_exists(resumeText)' --query Count --output text)"
  echo "Items with an expiry (expiresAt): $(aws dynamodb scan --table-name "$TABLE" --region "$REGION" --select COUNT --filter-expression 'attribute_exists(expiresAt)' --query Count --output text)"
  echo "SSE: $(aws dynamodb describe-table --table-name "$TABLE" --region "$REGION" --query 'Table.SSEDescription.SSEType' --output text)"
  echo "Deletion protection: $(aws dynamodb describe-table --table-name "$TABLE" --region "$REGION" --query 'Table.DeletionProtectionEnabled' --output text)"
  echo
  echo "## API Gateway stage throttling"
  aws apigatewayv2 get-stages --api-id "$API_ID" --region "$REGION" \
    --query 'Items[].{Stage:StageName,BurstLimit:DefaultRouteSettings.ThrottlingBurstLimit,RateLimit:DefaultRouteSettings.ThrottlingRateLimit,AccessLogs:AccessLogSettings.DestinationArn}' --output table
  echo
  echo "## CloudWatch"
  echo "Log retention (days): $(aws logs describe-log-groups --log-group-name-prefix "/aws/lambda/$FN" --region "$REGION" --query 'logGroups[0].retentionInDays' --output text)"
  echo "Alarms in stack: $(aws cloudwatch describe-alarms --alarm-name-prefix ResumeLens --region "$REGION" --query 'length(MetricAlarms)' --output text)"
} > "$OUT"

echo "Wrote $OUT"
