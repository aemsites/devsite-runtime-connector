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
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAMESPACE = '53444-devsiteapp-stage';
const ACTION = 'devsiteruntimeconnector';
const WEB_URL = `https://${NAMESPACE}.adobeioruntime.net/api/v1/web/default/${ACTION}`;

export function verifyStageDeployment(action, bundle, revision) {
  assert.match(revision, /^[a-f0-9]{40}$/i, 'Missing Git commit');
  assert.equal(action.namespace, NAMESPACE, 'Wrong Runtime namespace');
  assert.equal(action.name, ACTION, 'Wrong Runtime action');
  assert.equal(action.exec?.kind, 'nodejs:24', 'Wrong Runtime kind');
  assert.ok(action.exec?.binary && typeof action.exec.code === 'string', 'Missing deployed ZIP');

  const annotations = new Map(action.annotations.map(({ key, value }) => [key, value]));
  assert.equal(annotations.get('devsite-git-sha'), revision, 'Deployed commit does not match');
  assert.equal(annotations.get('web-export'), true, 'Action is not web-enabled');
  assert.equal(annotations.get('require-adobe-auth'), false, 'Action requires Adobe authentication');
  assert.equal(annotations.get('final'), true, 'Action allows parameter overrides');
  const deployedHash = createHash('sha256').update(Buffer.from(action.exec.code, 'base64')).digest('hex');
  const builtHash = createHash('sha256').update(bundle).digest('hex');
  assert.equal(deployedHash, builtHash, 'Deployed code does not match the built ZIP');
}

async function main() {
  assert.equal(process.env.GITHUB_REF, 'refs/heads/stage', 'Only Stage can be verified here');
  assert.equal(process.env.AIO_RUNTIME_NAMESPACE, NAMESPACE, 'Wrong target namespace');
  assert.ok(process.env.AIO_RUNTIME_AUTH, 'Missing Stage Runtime authentication');
  const bundle = await readFile('dist/application/actions/default/devsiteruntimeconnector.zip');
  const response = await globalThis.fetch(
    `https://adobeioruntime.net/api/v1/namespaces/${NAMESPACE}/actions/${ACTION}`,
    {
      headers: { Authorization: `Basic ${Buffer.from(process.env.AIO_RUNTIME_AUTH).toString('base64')}` },
      signal: AbortSignal.timeout(30000),
    },
  );
  assert.equal(response.status, 200, `Cannot read Stage action (HTTP ${response.status})`);
  verifyStageDeployment(await response.json(), bundle, process.env.GITHUB_SHA);

  const smoke = await globalThis.fetch(`${WEB_URL}/dev-docs-reference/faq/`, {
    headers: { Authorization: 'main' },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(smoke.status, 200, `Stage FAQ returned HTTP ${smoke.status}`);
  const html = await smoke.text();
  assert.ok(html.includes('<main>'), 'Stage FAQ is missing rendered content');
  assert.ok(
    html.includes('https://github.com/AdobeDocs/dev-docs-reference/blob/main/'),
    'Stage FAQ is not using the expected content repository and branch',
  );
  process.stdout.write(`Verified Stage commit ${process.env.GITHUB_SHA}, uploaded ZIP and FAQ response.\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`Stage deployment verification failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
