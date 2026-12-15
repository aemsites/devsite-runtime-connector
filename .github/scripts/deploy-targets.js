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

export const ACTION = 'devsiteruntimeconnector';

// Each branch deploys only to its own Devsite Project workspace.
export const TARGETS = Object.freeze({
  'refs/heads/stage': Object.freeze({
    label: 'Stage',
    namespace: '53444-devsiteapp-stage',
    workspaceId: '4566206088345859753',
    workspaceName: 'Stage',
    // Selects the Stage paths map and the content repository's main branch.
    smokeAuthorization: 'main',
  }),
  'refs/heads/main': Object.freeze({
    label: 'Production',
    namespace: '53444-devsiteapp',
    workspaceId: '4566206088345859752',
    workspaceName: 'Production',
    // Production EDS sends no content-source authorization.
    smokeAuthorization: undefined,
  }),
});

export function getTarget(ref, namespace) {
  assert.ok(Object.hasOwn(TARGETS, ref), `No deployment target for ${ref}`);
  const target = TARGETS[ref];
  assert.equal(namespace, target.namespace, `Wrong Runtime namespace for ${target.label}`);
  return target;
}
