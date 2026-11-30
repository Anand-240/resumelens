import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';

/**
 * ResumeLens v1 - the version that gets reviewed by the
 * Agent Toolkit Well-Architected Review skill.
 *
 *   Browser -> CloudFront -> S3 (static site, pdf.js parses the PDF client-side)
 *   Browser -> API Gateway (HTTP API) -> Lambda (Python) -> Bedrock (Nova Lite)
 *                                                       -> DynamoDB (saved reviews, share links)
 */
export class ResumeLensStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const modelId: string = this.node.tryGetContext('modelId') ?? 'amazon.nova-lite-v1:0';

    // ---------- Data ----------
    const reviewsTable = new dynamodb.Table(this, 'ReviewsTable', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      // SEC07-BP04: saved reviews expire; the handler writes expiresAt = createdAt + RETENTION_DAYS.
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ---------- Compute ----------
    const reviewFn = new lambda.Function(this, 'ReviewFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'handler.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', 'lambda', 'review')),
      memorySize: 512,
      timeout: cdk.Duration.seconds(30),
      environment: {
        TABLE_NAME: reviewsTable.tableName,
        MODEL_ID: modelId,
        RETENTION_DAYS: '30',
      },
    });

    reviewsTable.grantReadWriteData(reviewFn);
    reviewFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock:InvokeModel'],
        resources: ['*'],
      }),
    );

    // ---------- API ----------
    const api = new apigw.HttpApi(this, 'ResumeLensApi', {
      corsPreflight: {
        allowOrigins: ['*'],
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST],
        allowHeaders: ['content-type'],
      },
    });

    // REL05-BP02 / COST09-BP02: every POST fans out to three paid Bedrock calls, so cap the
    // request rate at the edge. Excess requests get HTTP 429 before Lambda or Bedrock run.
    const defaultStage = api.defaultStage!.node.defaultChild as apigw.CfnStage;
    defaultStage.defaultRouteSettings = {
      throttlingRateLimit: 2, // steady requests per second
      throttlingBurstLimit: 5, // short burst allowance
    };

    const integration = new HttpLambdaIntegration('ReviewIntegration', reviewFn);
    api.addRoutes({ path: '/reviews', methods: [apigw.HttpMethod.POST], integration });
    api.addRoutes({ path: '/reviews/{id}', methods: [apigw.HttpMethod.GET], integration });

    // ---------- Frontend ----------
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
    });

    new s3deploy.BucketDeployment(this, 'DeploySite', {
      destinationBucket: siteBucket,
      sources: [
        s3deploy.Source.asset(path.join(__dirname, '..', 'web')),
        s3deploy.Source.jsonData('config.json', { apiUrl: api.apiEndpoint }),
      ],
      distribution,
      distributionPaths: ['/*'],
    });

    // ---------- Outputs ----------
    new cdk.CfnOutput(this, 'SiteUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
    new cdk.CfnOutput(this, 'FunctionName', { value: reviewFn.functionName });
    new cdk.CfnOutput(this, 'TableName', { value: reviewsTable.tableName });
    new cdk.CfnOutput(this, 'ApiId', { value: api.apiId });
  }
}
