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

/* global globalThis */

import assert from 'node:assert/strict';
import { appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTarget } from './deploy-targets.js';

const SCOPES = [
  'AdobeID',
  'openid',
  'read_organizations',
  'additional_info.projectedProductContext',
  'additional_info.roles',
  'adobeio_api',
  'read_client_secret',
  'manage_client_secrets',
];

export async function requestDeployToken(
  label,
  clientId,
  clientSecret,
  orgId,
  request = globalThis.fetch,
) {
  for (const [name, value] of Object.entries({ clientId, clientSecret, orgId })) {
    assert.ok(typeof value === 'string' && value.trim(), `Missing ${name}`);
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    org_id: orgId,
    scope: SCOPES.join(','),
  });
  const response = await request('https://ims-na1.adobelogin.com/ims/token/v2', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, `${label} OAuth request failed (HTTP ${response.status})`);
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Invalid ${label} OAuth response`);
  }
  assert.ok(
    typeof result.access_token === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(result.access_token),
    `Invalid ${label} OAuth token`,
  );
  assert.ok(
    Number.isSafeInteger(result.expires_in) && result.expires_in > 660,
    `Invalid ${label} OAuth token lifetime`,
  );
  const expiry = Date.now() + (result.expires_in - 60) * 1000;
  assert.ok(Number.isSafeInteger(expiry), `Invalid ${label} OAuth token expiry`);
  return {
    token: result.access_token,
    expiry,
  };
}

export async function exportDeployToken({ token, expiry }, environmentFile, mask, append) {
  mask(`::add-mask::${token}\n`);
  await append(environmentFile, [
    `AIO_IMS_CONTEXTS_CLI_ACCESS__TOKEN_TOKEN=${token}`,
    `AIO_IMS_CONTEXTS_CLI_ACCESS__TOKEN_EXPIRY=${expiry}`,
    '',
  ].join('\n'));
}

async function main() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Deployment OAuth is only for GitHub Actions');
  const target = getTarget(process.env.GITHUB_REF, process.env.AIO_RUNTIME_NAMESPACE);
  assert.ok(process.env.GITHUB_ENV, 'Missing GitHub environment file');
  const token = await requestDeployToken(
    target.label,
    process.env.CLIENT_ID,
    process.env.CLIENT_SECRET,
    process.env.AIO_PROJECT_ORG_IMS__ORG__ID,
  );
  await exportDeployToken(
    token,
    process.env.GITHUB_ENV,
    (message) => process.stdout.write(message),
    appendFile,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`Deployment authentication failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
