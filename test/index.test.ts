/*
 * Copyright 2024 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import { main } from '../src/index.js';
import { OWParams, OWResponse, OW_PARAMS } from './util.js';

const mainFn = main as (params: OWParams) => Promise<OWResponse>;

describe('index', () => {
  it('passes through a missing source page response as 404', async () => {
    const pending = new Map([
      ['https://main--adp-devsite--adobedocs.aem.live/franklin_assets/devsitepaths.json',
        new Response(JSON.stringify({
          data: [{
            pathPrefix: '/docs', owner: 'example', repo: 'docs', root: '/src/pages/',
          }],
        }))],
      ['https://raw.githubusercontent.com/example/docs/main/src/pages/missing.md',
        new Response(null, { status: 404 })],
      ['https://raw.githubusercontent.com/example/docs/main/src/pages/missing/index.md',
        new Response(null, { status: 404 })],
    ]);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (input) => {
      const url = String(input);
      const response = pending.get(url);
      if (!response) {
        throw new Error(`Unexpected fetch: ${url}`);
      }
      pending.delete(url);
      return Promise.resolve(response);
    };
    try {
      const resp = await mainFn(OW_PARAMS({ suffix: '/docs/missing' }));
      expect(resp.statusCode).to.equal(404);
      expect(resp.headers['x-error']).to.equal('failed to fetch from github (404)');
      expect(pending.size).to.equal(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
