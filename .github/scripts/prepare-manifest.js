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
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTarget } from './deploy-targets.js';

const PLACEHOLDER = '__DEVSITE_GIT_SHA__';

export function prepareManifest(template, revision) {
  assert.ok(typeof revision === 'string' && /^[a-f0-9]{40}$/i.test(revision), 'Invalid Git commit');
  const parts = template.split(PLACEHOLDER);
  assert.equal(parts.length, 2, 'Deployment manifest must contain exactly one commit placeholder');
  return parts.join(revision);
}

async function main() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'The deployment manifest is prepared only in GitHub Actions');
  getTarget(process.env.GITHUB_REF, process.env.AIO_RUNTIME_NAMESPACE);
  const template = await readFile('.github/deploy-app.config.yaml', 'utf8');
  const manifest = prepareManifest(template, process.env.GITHUB_SHA);
  await writeFile('app.config.yaml', manifest);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`Deployment manifest preparation failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
