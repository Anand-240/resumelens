# Evidence: after (2026-11-30T15:14Z)

## Lambda
-----------------------------------------------------------------
|                   GetFunctionConfiguration                    |
+---------------+-------+-----------+-----------+---------------+
| Architecture  |  DLQ  | MemoryMB  | TimeoutS  |    Tracing    |
+---------------+-------+-----------+-----------+---------------+
|  x86_64       |  None |  512      |  30       |  PassThrough  |
+---------------+-------+-----------+-----------+---------------+
Reserved concurrency: None

## IAM (inline policies on the function role)
### ReviewFunctionServiceRoleDefaultPolicyF367A1B2
[
    {
        "Action": [
            "dynamodb:BatchGetItem",
            "dynamodb:GetRecords",
            "dynamodb:GetShardIterator",
            "dynamodb:Query",
            "dynamodb:GetItem",
            "dynamodb:Scan",
            "dynamodb:ConditionCheckItem",
            "dynamodb:BatchWriteItem",
            "dynamodb:PutItem",
            "dynamodb:UpdateItem",
            "dynamodb:DeleteItem",
            "dynamodb:DescribeTable"
        ],
        "Resource": [
            "arn:aws:dynamodb:us-east-1:<account-id>:table/ResumeLensStack-ReviewsTable1E51AE49-1GWAJYQUKDFQ"
        ]
    },
    {
        "Action": "bedrock:InvokeModel",
        "Resource": "*"
    }
]

## DynamoDB
TTL: ENABLED
PITR: DISABLED
Items: 55
Items holding full resume text: 0
Items with an expiry (expiresAt): 55
SSE: None
Deletion protection: False

## API Gateway stage throttling
-------------------------------------------------------
|                      GetStages                      |
+-------------+--------------+------------+-----------+
| AccessLogs  | BurstLimit   | RateLimit  |   Stage   |
+-------------+--------------+------------+-----------+
|  None       |  5           |  2.0       |  $default |
+-------------+--------------+------------+-----------+

## CloudWatch
Log retention (days): None
Alarms in stack: 0
