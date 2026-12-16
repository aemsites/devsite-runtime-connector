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

import { rejects } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkConfig } from '../.github/scripts/check-config.js';
import { prepareManifest } from '../.github/scripts/prepare-manifest.js';
import { exportDeployToken, requestDeployToken } from '../.github/scripts/deploy-oauth.js';
import { getTarget } from '../.github/scripts/deploy-targets.js';
import { verifyDeployment } from '../.github/scripts/verify-deploy.js';

describe('Deployment targets', () => {
  it('maps stage to Stage and main to Production', () => {
    expect(getTarget('refs/heads/stage', '53444-devsiteapp-stage')).to.include({
      label: 'Stage',
      smokeAuthorization: 'main',
    });
    expect(getTarget('refs/heads/main', '53444-devsiteapp')).to.include({
      label: 'Production',
      smokeAuthorization: undefined,
    });
  });

  it('rejects other branches and mismatched namespaces', () => {
    expect(() => {
      getTarget('refs/heads/feature', '53444-devsiteapp');
    }).to.throw('No deployment target for refs/heads/feature');
    expect(() => {
      getTarget('toString', undefined);
    }).to.throw('No deployment target for toString');
    expect(() => {
      getTarget('refs/heads/main', '53444-devsiteapp-stage');
    }).to.throw('Wrong Runtime namespace for Production');
    expect(() => {
      getTarget('refs/heads/stage', '53444-devsiteapp');
    }).to.throw('Wrong Runtime namespace for Stage');
  });
});

describe('Deployment configuration', () => {
  const config = (overrides = {}) => ({
    GITHUB_REF: 'refs/heads/main',
    AIO_RUNTIME_NAMESPACE: '53444-devsiteapp',
    AIO_PROJECT_ID: '111',
    AIO_PROJECT_NAME: 'DevsiteApp',
    AIO_PROJECT_ORG_ID: '222',
    AIO_PROJECT_ORG_IMS__ORG__ID: 'org@AdobeOrg',
    AIO_PROJECT_WORKSPACE_ID: '333',
    AIO_PROJECT_WORKSPACE_NAME: 'Production',
    AIO_RUNTIME_AUTH: 'auth',
    CLIENT_ID: 'client',
    CLIENT_SECRET: 'secret',
    ...overrides,
  });

  it('accepts complete variables and secrets for the branch target', () => {
    expect(checkConfig(config())).to.include({ label: 'Production' });
  });

  it('rejects variables for the wrong target or missing values', () => {
    expect(() => {
      checkConfig(config({ AIO_RUNTIME_NAMESPACE: '53444-devsiteapp-stage' }));
    }).to.throw('Wrong Runtime namespace for Production');
    expect(() => {
      checkConfig(config({ AIO_PROJECT_WORKSPACE_NAME: 'Stage' }));
    }).to.throw('Wrong workspace for Production');
    expect(() => {
      checkConfig(config({ AIO_PROJECT_WORKSPACE_ID: '' }));
    }).to.throw('Missing Production variable for AIO_PROJECT_WORKSPACE_ID');
    expect(() => {
      checkConfig(config({ AIO_PROJECT_ID: 'abc' }));
    }).to.throw('Invalid Production AIO_PROJECT_ID');
    expect(() => {
      checkConfig(config({ CLIENT_SECRET: ' ' }));
    }).to.throw('Missing Production secret for CLIENT_SECRET');
  });
});

describe('Deployment manifest', () => {
  const template = readFileSync(new URL('../.github/deploy-app.config.yaml', import.meta.url), 'utf8');
  const revision = 'a'.repeat(40);

  it('embeds the deployed commit in the manifest', () => {
    const manifest = prepareManifest(template, revision);
    expect(manifest).to.include(`devsite-git-sha: ${revision}`);
    expect(manifest).not.to.include('__DEVSITE_GIT_SHA__');
  });

  it('rejects invalid commits and missing or repeated placeholders', () => {
    expect(() => {
      prepareManifest(template, 'invalid');
    }).to.throw('Invalid Git commit');
    expect(() => {
      prepareManifest('', revision);
    }).to.throw('exactly one commit placeholder');
    expect(() => {
      prepareManifest(`${template}\n__DEVSITE_GIT_SHA__`, revision);
    }).to.throw('exactly one commit placeholder');
  });
});

describe('Deployment authentication', () => {
  it('exchanges the credential for an access token', async () => {
    const request = (url: string, options: { body: URLSearchParams }) => {
      expect(url).to.equal('https://ims-na1.adobelogin.com/ims/token/v2');
      expect(options.body.get('grant_type')).to.equal('client_credentials');
      expect(options.body.get('client_id')).to.equal('stage-client');
      expect(options.body.get('client_secret')).to.equal('stage-secret');
      expect(options.body.get('org_id')).to.equal('stage-org');
      return Promise.resolve(new Response(JSON.stringify({ access_token: 'safe.token', expires_in: 3600 })));
    };
    const result = await requestDeployToken('Stage', 'stage-client', 'stage-secret', 'stage-org', request);
    expect(result.token).to.equal('safe.token');
    expect(result.expiry).to.be.greaterThan(Date.now());
  });

  it('rejects failed exchanges and unsafe token responses', async () => {
    const denied = () => Promise.resolve(new Response('', { status: 401 }));
    const unsafe = () => Promise.resolve(new Response(JSON.stringify({ access_token: 'bad\ntoken', expires_in: 3600 })));
    const shortLived = () => Promise.resolve(new Response(JSON.stringify({ access_token: 'token', expires_in: 600 })));
    await rejects(requestDeployToken('Production', 'client', 'secret', 'org', denied), /Production OAuth request failed \(HTTP 401\)/);
    await rejects(requestDeployToken('Stage', 'client', 'secret', 'org', unsafe), /Invalid Stage OAuth token/);
    await rejects(requestDeployToken('Stage', 'client', 'secret', 'org', shortLived), /Invalid Stage OAuth token lifetime/);
  });

  it('masks the token before exporting it to the runner environment', async () => {
    const events: string[] = [];
    await exportDeployToken(
      { token: 'safe.token', expiry: 123 },
      'runner-env',
      (message: string) => events.push(`mask:${message}`),
      (path: string, content: string) => {
        events.push(`append:${path}:${content}`);
        return Promise.resolve();
      },
    );
    expect(events).to.deep.equal([
      'mask:::add-mask::safe.token\n',
      'append:runner-env:AIO_IMS_CONTEXTS_CLI_ACCESS__TOKEN_TOKEN=safe.token\nAIO_IMS_CONTEXTS_CLI_ACCESS__TOKEN_EXPIRY=123\n',
    ]);
  });
});

describe('Deployment verification', () => {
  const namespace = '53444-devsiteapp-stage';
  const revision = 'a'.repeat(40);
  const bundle = Buffer.from('built action ZIP');
  const deployment = () => ({
    namespace,
    name: 'devsiteruntimeconnector',
    exec: { kind: 'nodejs:24', binary: true, code: bundle.toString('base64') },
    annotations: [
      { key: 'devsite-git-sha', value: revision },
      { key: 'web-export', value: true },
      { key: 'require-adobe-auth', value: false },
      { key: 'final', value: true },
    ],
  });

  it('accepts the uploaded ZIP and commit', () => {
    expect(() => verifyDeployment(deployment(), bundle, revision, namespace)).not.to.throw();
    const productionNamespace = '53444-devsiteapp';
    expect(() => verifyDeployment(
      { ...deployment(), namespace: productionNamespace },
      bundle,
      revision,
      productionNamespace,
    )).not.to.throw();
  });

  it('rejects stale code even when the commit annotation matches', () => {
    expect(() => verifyDeployment(deployment(), Buffer.from('new ZIP'), revision, namespace))
      .to.throw('Deployed code does not match the built ZIP');
  });

  it('rejects the wrong deployed commit', () => {
    expect(() => verifyDeployment(deployment(), bundle, 'b'.repeat(40), namespace))
      .to.throw('Deployed commit does not match');
  });

  it('rejects a different namespace or action', () => {
    expect(() => verifyDeployment({ ...deployment(), namespace: '53444-devsiteapp' }, bundle, revision, namespace)).to.throw('Wrong Runtime namespace');
    expect(() => verifyDeployment({ ...deployment(), name: 'main' }, bundle, revision, namespace)).to.throw('Wrong Runtime action');
  });
});
