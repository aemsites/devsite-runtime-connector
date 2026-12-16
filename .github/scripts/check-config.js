/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTarget } from './deploy-targets.js';

const SETTINGS = [
  'AIO_PROJECT_ID',
  'AIO_PROJECT_NAME',
  'AIO_PROJECT_ORG_ID',
  'AIO_PROJECT_ORG_IMS__ORG__ID',
  'AIO_PROJECT_WORKSPACE_ID',
  'AIO_PROJECT_WORKSPACE_NAME',
];
const SECRETS = ['AIO_RUNTIME_AUTH', 'CLIENT_ID', 'CLIENT_SECRET'];

export function checkConfig(env) {
  const target = getTarget(env.GITHUB_REF, env.AIO_RUNTIME_NAMESPACE);
  for (const name of SETTINGS) {
    assert.ok(env[name]?.trim(), `Missing ${target.label} variable for ${name}`);
  }
  for (const name of ['AIO_PROJECT_ID', 'AIO_PROJECT_ORG_ID', 'AIO_PROJECT_WORKSPACE_ID']) {
    assert.match(env[name], /^\d+$/, `Invalid ${target.label} ${name}`);
  }
  assert.equal(env.AIO_PROJECT_WORKSPACE_NAME, target.label, `Wrong workspace for ${target.label}`);
  for (const name of SECRETS) {
    assert.ok(env[name]?.trim(), `Missing ${target.label} secret for ${name}`);
  }
  return target;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    checkConfig(process.env);
  } catch (error) {
    process.stderr.write(`Deployment configuration check failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
