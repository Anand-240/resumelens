#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { ResumeLensStack } from '../lib/resumelens-stack';

const app = new cdk.App();

new ResumeLensStack(app, 'ResumeLensStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  description: 'ResumeLens - AI resume reviewer (Let the Agent Review You hackathon)',
});
