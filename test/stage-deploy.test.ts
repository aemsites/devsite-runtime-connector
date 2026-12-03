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

import { readFileSync } from 'node:fs';
import { prepareStageManifest } from '../.github/scripts/prepare-stage-manifest.js';
import { exportStageToken, requestStageToken } from '../.github/scripts/stage-oauth.js';
import { verifyStageDeployment } from '../.github/scripts/verify-stage-deploy.js';

describe('Stage deployment manifest', () => {
  const template = readFileSync(new URL('../.github/stage-app.config.yaml', import.meta.url), 'utf8');
  const revision = 'a'.repeat(40);

  it('embeds the deployed commit in the Stage manifest', () => {
    const manifest = prepareStageManifest(template, revision);
    expect(manifest).to.include(`devsite-git-sha: ${revision}`);
    expect(manifest).not.to.include('__DEVSITE_GIT_SHA__');
  });

  it('rejects invalid commits and missing or repeated placeholders', () => {
    expect(() => {
      prepareStageManifest(template, 'invalid');
    }).to.throw('Invalid Git commit');
    expect(() => {
      prepareStageManifest('', revision);
    }).to.throw('exactly one commit placeholder');
    expect(() => {
      prepareStageManifest(`${template}\n__DEVSITE_GIT_SHA__`, revision);
    }).to.throw('exactly one commit placeholder');
  });
});

describe('Stage deployment authentication', () => {
  it('exchanges the Stage credential for an access token', async () => {
    const request = (url: string, options: { body: URLSearchParams }) => {
      expect(url).to.equal('https://ims-na1.adobelogin.com/ims/token/v2');
      expect(options.body.get('grant_type')).to.equal('client_credentials');
      expect(options.body.get('client_id')).to.equal('stage-client');
      expect(options.body.get('client_secret')).to.equal('stage-secret');
      expect(options.body.get('org_id')).to.equal('stage-org');
      return Promise.resolve(new Response(JSON.stringify({ access_token: 'safe.token', expires_in: 3600 })));
    };
    const result = await requestStageToken('stage-client', 'stage-secret', 'stage-org', request);
    expect(result.token).to.equal('safe.token');
    expect(result.expiry).to.be.greaterThan(Date.now());
  });

  it('rejects failed exchanges and unsafe token responses', async () => {
    const denied = () => Promise.resolve(new Response('', { status: 401 }));
    const unsafe = () => Promise.resolve(new Response(JSON.stringify({ access_token: 'bad\ntoken', expires_in: 3600 })));
    const shortLived = () => Promise.resolve(new Response(JSON.stringify({ access_token: 'token', expires_in: 600 })));
    await expect(requestStageToken('client', 'secret', 'org', denied))
      .to.be.rejectedWith('Stage OAuth request failed (HTTP 401)');
    await expect(requestStageToken('client', 'secret', 'org', unsafe))
      .to.be.rejectedWith('Invalid Stage OAuth token');
    await expect(requestStageToken('client', 'secret', 'org', shortLived))
      .to.be.rejectedWith('Invalid Stage OAuth token lifetime');
  });

  it('masks the token before exporting it to the runner environment', async () => {
    const events: string[] = [];
    await exportStageToken(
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

describe('Stage deployment verification', () => {
  const revision = 'a'.repeat(40);
  const bundle = Buffer.from('built action ZIP');
  const deployment = () => ({
    namespace: '53444-devsiteapp-stage',
    name: 'devsiteruntimeconnector',
    exec: { kind: 'nodejs:24', binary: true, code: bundle.toString('base64') },
    annotations: [
      { key: 'devsite-git-sha', value: revision },
      { key: 'web-export', value: true },
      { key: 'require-adobe-auth', value: false },
      { key: 'final', value: true },
    ],
  });

  it('accepts the uploaded Stage ZIP and commit', () => {
    expect(() => verifyStageDeployment(deployment(), bundle, revision)).not.to.throw();
  });

  it('rejects stale code even when the commit annotation matches', () => {
    expect(() => verifyStageDeployment(deployment(), Buffer.from('new ZIP'), revision))
      .to.throw('Deployed code does not match the built ZIP');
  });

  it('rejects the wrong deployed commit', () => {
    expect(() => verifyStageDeployment(deployment(), bundle, 'b'.repeat(40)))
      .to.throw('Deployed commit does not match');
  });

  it('rejects a different namespace or action', () => {
    expect(() => verifyStageDeployment({ ...deployment(), namespace: '53444-devsiteapp' }, bundle, revision)).to.throw('Wrong Runtime namespace');
    expect(() => verifyStageDeployment({ ...deployment(), name: 'main' }, bundle, revision)).to.throw('Wrong Runtime action');
  });
});
