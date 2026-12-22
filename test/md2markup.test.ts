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

import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { Helix } from '@adobe/helix-universal';
import { DEFAULT_CONTEXT, minifyHtml } from './util.js';
import md2markup from '../src/md2markup.js';
import { MAX_PAGE_HTML_BYTES } from '../src/steps/prerender-redocly.js';

// eslint-disable-next-line no-underscore-dangle
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Counts <pre> code blocks inside Redocly blocks: one data-src row plus one row per embedded spec.
function countCodeRows(html: string): number {
  return (html.match(/<pre><code>/g) ?? []).length;
}

describe('md2markup', () => {
  const mergedCellsWarning = 'Ignoring merged-cells on Table: use variant="merged-cells" and one slots="table" slot followed by a pipe table.';
  let ctx: Helix.UniversalContext;
  let loggedWarnings: string[];
  beforeEach(() => {
    loggedWarnings = [];
    ctx = DEFAULT_CONTEXT({
      log: {
        debug: () => {},
        info: () => {},
        warn: (message: string) => {
          loggedWarnings.push(message);
        },
        error: () => {},
      },
      attributes: {
        content: {
          owner: 'example',
          repo: 'docs',
          branch: 'main',
          pathprefix: '/docs',
          localMode: false,
          origin: 'https://raw.githubusercontent.com',
        },
      },
    });
  });

  async function runTest(name: string, root: string = '/src/pages/rest', suffix: string = '/test.md') {
    ctx.pathInfo.suffix = suffix;
    ctx.attributes.content.root = root;
    ctx.attributes.content.path = root + suffix;
    ctx.attributes.content.md = await fs.readFile(path.resolve(__dirname, 'fixtures', `${name}.md`), 'utf-8');
    const expected = await fs.readFile(path.resolve(__dirname, 'fixtures', `${name}.html`), 'utf-8');
    const html = await md2markup(ctx);
    const mainOnly = !expected.includes('<!DOCTYPE html>');
    expect(minifyHtml(html, mainOnly)).to.equal(minifyHtml(expected, mainOnly));
  }

  it('should convert markdown to markup (simple)', async () => {
    await runTest('simple');
  });

  it('should convert markdown to markup (gridtable)', async () => {
    await runTest('gridtable');
  });

  it('should convert markdown to markup (simple-block)', async () => {
    await runTest('simple-block');
  });

  it('should convert markdown to markup (repeat-block)', async () => {
    await runTest('repeat-block');
  });

  it('should convert markdown to markup (table)', async () => {
    await runTest('table');
  });

  it('should merge header cells when merged-cells is set', async () => {
    ctx.attributes.content.md = [
      '<Table slots=" table " variant="block-example, merged-cells" />',
      '',
      '| section-metadata ||',
      '| --- | --- |',
      '| style | dark |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.equal(minifyHtml(`
      <div><div class="table block-example merged-cells">
        <div><div><pre><code>data-slots= table </code></pre></div></div>
        <div><div><pre><code>data-variant=block-example, merged-cells</code></pre></div></div>
        <div><div><table>
          <thead><tr><th colspan="2">section-metadata</th></tr></thead>
          <tbody><tr><td>style</td><td>dark</td></tr></tbody>
        </table></div></div>
      </div></div>
    `, true));
    expect(loggedWarnings).to.deep.equal([]);
  });

  it('should merge cells when the variant normalizes to merged-cells', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="Merged Cells" />',
      '',
      '| Header ||',
      '| --- | --- |',
      '| First | Second |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.include('class="table merged-cells"');
    expect(html).to.include('<th colspan="2">Header</th>');
    expect(loggedWarnings).to.deep.equal([]);
  });

  it('should leave cells unmerged when merged-cells is not set', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="block-example" />',
      '',
      '| section-metadata ||',
      '| --- | --- |',
      '| Style | ^^ |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.equal(minifyHtml(`
      <div><div class="table block-example">
        <div><div><pre><code>data-slots=table</code></pre></div></div>
        <div><div><pre><code>data-variant=block-example</code></pre></div></div>
        <div><div><table>
          <thead><tr><th>Table</th><th></th></tr></thead>
          <tbody><tr><td>section-metadata</td><td></td></tr><tr><td>Style</td><td>^^</td></tr></tbody>
        </table></div></div>
      </div></div>
    `, true));
  });

  it('should leave cells unmerged when the Table tag is nested', async () => {
    ctx.attributes.content.md = [
      '> <Table slots="table" variant="merged-cells" />',
      '>',
      '> | Header | Value |',
      '> | --- | --- |',
      '> | Row ||',
      '> | ^^ | Next |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.equal(minifyHtml(`
      <blockquote><div></div><table>
        <thead><tr><th>Table</th><th></th></tr></thead>
        <tbody>
          <tr><td>Header</td><td>Value</td></tr>
          <tr><td>Row</td><td></td></tr>
          <tr><td>^^</td><td>Next</td></tr>
        </tbody>
      </table></blockquote>
    `, true));
  });

  it('should omit merged-cells when text separates the Table tag and pipe table', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      'Intro text',
      '',
      '| A ||',
      '| --- | --- |',
      '| 1 | 2 |',
      '| ^^ | 3 |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.equal(minifyHtml(`
      <div>
        <div class="table">
          <div><div><pre><code>data-slots=table</code></pre></div></div>
          <div><div><pre><code>data-variant=merged-cells</code></pre></div></div>
          <div><div>Intro text</div></div>
        </div>
        <div class="table">
          <div><div>A</div><div></div></div>
          <div><div>1</div><div>2</div></div>
          <div><div>^^</div><div>3</div></div>
        </div>
      </div>
    `, true));
    expect(loggedWarnings).to.deep.equal([mergedCellsWarning]);
  });

  async function expectUnmergedMarkup(tag: string, blockClass: string, expectedWarnings: string[]) {
    loggedWarnings.length = 0;
    ctx.attributes.content.md = [
      tag,
      '',
      '| Header ||',
      '| --- | --- |',
      '| Row | Value |',
      '',
      'Caption',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html, tag).to.match(new RegExp(`^<div><div class="${blockClass}">`));
    expect(html, tag).to.include('>Header</');
    expect(html, tag).not.to.include('colspan=');
    expect(html, tag).to.include('Caption');
    expect(loggedWarnings, tag).to.deep.equal(expectedWarnings);
  }

  it('should warn and omit merged-cells when Table does not have a single table slot', async () => {
    const warnings = [mergedCellsWarning];
    await expectUnmergedMarkup('<Table variant="merged-cells" />', 'table', warnings);
    await expectUnmergedMarkup('<Table slots="table, caption" variant="merged-cells" />', 'table', warnings);
    await expectUnmergedMarkup('<Table slots="caption" variant="block-example, Merged Cells" />', 'table block-example', warnings);
    await expectUnmergedMarkup('<Table slots="table" repeat="2" variant="merged-cells" />', 'table', warnings);
  });

  it('should not warn about slots unless merged-cells is set on Table', async () => {
    await expectUnmergedMarkup('<Table slots="table, caption" variant="block-example" />', 'table block-example', []);
    await expectUnmergedMarkup('<Text slots="table, caption" variant="merged-cells" />', 'text merged-cells', []);
  });

  it('should not merge when variant punctuation changes the emitted block name', async () => {
    await expectUnmergedMarkup('<Table slots="table" variant="Merged Cells, (compact)" />', 'table-merged-cells compact', []);
    await expectUnmergedMarkup('<Table slots="table" variant="compact (Merged Cells)" />', 'table-compact', [mergedCellsWarning]);
  });

  it('should combine body row and column spans without shifting adjacent cells', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| Department | Q1 | Q2 | Q3 |',
      '| --- | --- | --- | --- |',
      '| **Engineering** | `Budget` || $10 |',
      '| ^^ | ^^ || ^^ |',
      '| ^^ | ^^ || $20 |',
      '| ^^ | $30 | $40 | $50 |',
      '| Total ||| $150 |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.contain(minifyHtml(`
      <tbody>
        <tr><td rowspan="4"><strong>Engineering</strong></td><td colspan="2" rowspan="3"><code>Budget</code></td><td rowspan="2">$10</td></tr>
        <tr></tr>
        <tr><td>$20</td></tr>
        <tr><td>$30</td><td>$40</td><td>$50</td></tr>
        <tr><td colspan="3">Total</td><td>$150</td></tr>
      </tbody>
    `));
  });

  it('should keep row spans within the body and preserve literal markers and spaced empty cells', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| Department | Q1 | Q2 | Q3 |',
      '| --- | --- | --- | --- |',
      '| ^^ | | Budget ||',
      '| ^^ | | ^^ | 10 |',
      '| Sales | | Results | \\^\\^ |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.contain(minifyHtml(`
      <tbody>
        <tr><td>^^</td><td></td><td colspan="2">Budget</td></tr>
        <tr><td>^^</td><td></td><td>^^</td><td>10</td></tr>
        <tr><td>Sales</td><td></td><td>Results</td><td>^^</td></tr>
      </tbody>
    `));
    expect(html).not.to.contain('rowspan');
  });

  it('should extend a body cell across rows when the marker has trailing whitespace', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '| 3 | ^^ | \t',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.contain('<tr><td>1</td><td rowspan="2">2</td></tr><tr><td>3</td></tr>');
  });

  it('should leave a cell empty when a row starts with a column marker', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| A | B |',
      '| --- | --- |',
      '|| 1 |',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.contain('<tbody><tr><td></td><td>1</td></tr></tbody>');
  });

  it('should preserve column alignment when cells span columns', async () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| A | B | C |',
      '| --- | :---: | ---: |',
      '| 1 | 2 ||',
    ].join('\n');

    const html = minifyHtml(await md2markup(ctx), true);

    expect(html).to.contain(minifyHtml(`
      <thead><tr><th>A</th><th align="center">B</th><th align="right">C</th></tr></thead>
      <tbody><tr><td>1</td><td colspan="2" align="center">2</td></tr></tbody>
    `));
  });

  it('should fit body rows to the header width', async () => {
    async function expectBodyRows(label: string, table: string[], expected: string) {
      ctx.attributes.content.md = [
        '<Table slots="table" variant="merged-cells" />',
        '',
        ...table,
      ].join('\n');

      const html = minifyHtml(await md2markup(ctx), true);
      expect(html, label).to.contain(minifyHtml(expected));
    }

    await expectBodyRows('short rows are padded', [
      '| A | B | C |',
      '| --- | --- | --- |',
      '| One ||',
      '| ^^ ||',
    ], `
      <tbody>
        <tr><td colspan="2" rowspan="2">One</td><td></td></tr>
        <tr><td></td></tr>
      </tbody>
    `);

    await expectBodyRows('extra cells are dropped', [
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 | 3 |',
      '| 4 | 5 ||',
    ], '<tbody><tr><td>1</td><td>2</td></tr><tr><td>4</td><td>5</td></tr></tbody>');
  });

  it('should convert markdown to markup (partial)', async () => {
    await runTest('partial', undefined, '/b2b/company-users.md');
  });

  it('should convert markdown to markup (page)', async () => {
    await runTest('page', undefined, '/b2b/company-users.md');
  });

  it('embeds the full YAML spec without resolving or dropping its content', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../../assets/openapi.yaml" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const source = `
openapi: 3.0.0
info:
  title: Example API
  description: 'Example <script>alert(1)</script> API'
paths:
  /pets/{petId}:
    put:
      summary: Update a pet
      description: Updates a pet and returns the complete representation.
      parameters:
        - $ref: ./parameters.yaml#/components/parameters/limit
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/Pet'
      responses:
        '200':
          description: Updated pet
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
components:
  schemas:
    Pet:
      type: object
      required:
        - name
      properties:
        name:
          type: string
          example: Fluffy
`;
    const specUrl = 'https://raw.githubusercontent.com/AdobeDocs/dev-docs-reference/main/src/pages/assets/openapi.yaml';
    const responses = new Map([[specUrl, source]]);
    const fetchedUrls: string[] = [];
    const fetcher = (input: string | URL | Request) => {
      fetchedUrls.push(String(input));
      const body = responses.get(String(input));
      return Promise.resolve(new Response(body, {
        status: body ? 200 : 404,
        headers: { 'content-type': 'application/yaml' },
      }));
    };

    const html = await md2markup(ctx, fetcher);
    expect(html).not.to.contain('<noscript>');
    expect(html).not.to.contain('redocly-spec');
    expect(html).to.match(/<div class="redoclyapiblock">\s*<div>\s*<div>\s*<pre><code>data-src=\.\.\/\.\.\/assets\/openapi\.yaml\s*<\/code><\/pre>\s*<\/div>\s*<\/div>\s*<div>\s*<div>\s*<pre><code>\s*openapi: 3\.0\.0/);
    expect(countCodeRows(html)).to.equal(2);
    expect(html).to.contain('&#x3C;script>alert(1)&#x3C;/script>');
    expect(html).not.to.contain('<script>alert(1)</script>');
    expect(html).to.contain('requestBody:');
    expect(html).to.contain('example: Fluffy');
    expect(html).to.contain('$ref: ./parameters.yaml#/components/parameters/limit');
    expect(html).not.to.contain('<h2>Update a pet</h2>');
    expect(html).to.contain('data-src=../../assets/openapi.yaml');
    expect(fetchedUrls).to.deep.equal([specUrl]);
  });

  it('embeds JSON specs, including schemas and examples', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../../assets/openapi.json" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';
    const source = JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'JSON API' },
      paths: {},
      components: {
        schemas: {
          Result: {
            type: 'object',
            properties: { message: { type: 'string', example: '<hello>' } },
          },
        },
      },
    }, null, 2);

    const html = await md2markup(
      ctx,
      () => Promise.resolve(new Response(source)),
    );

    expect(countCodeRows(html)).to.equal(2);
    expect(html).to.contain('"Result"');
    expect(html).to.contain('"example": "&#x3C;hello>"');
    expect(html).not.to.contain('<hello>');
  });

  it('resolves and embeds path-prefixed static specs such as the Firefly API spec', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="/firefly-services/docs/firefly-api/firefly-api.json" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/api.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'ffs-firefly-api';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/firefly-services/docs/firefly-api';

    let fetchedUrl = '';
    const source = JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Firefly API' },
      paths: {},
      components: { schemas: { FullSpec: { type: 'object' } } },
    });
    const html = await md2markup(ctx, (input: string | URL | Request) => {
      fetchedUrl = String(input);
      return Promise.resolve(new Response(source));
    });

    expect(fetchedUrl).to.equal(
      'https://raw.githubusercontent.com/AdobeDocs/ffs-firefly-api/main/static/firefly-api.json',
    );
    expect(html).to.contain('"FullSpec"');
    expect(html).to.contain('data-src=/firefly-services/docs/firefly-api/firefly-api.json');
  });

  it('embeds specs from the HTTPS Redocly registry and preserves the query string', async () => {
    const specUrl = 'https://api.redocly.com/registry/bundle/adobe-developers/AEM-sites/stable/openapi.yaml?branch=prod';
    const source = 'openapi: 3.0.3\ninfo:\n  title: AEM Sites API\npaths: {}\n';
    ctx.attributes.content.md = `<RedoclyAPIBlock src="${specUrl}" />`;

    let fetchedUrl = '';
    const html = await md2markup(ctx, (input: string | URL | Request) => {
      fetchedUrl = String(input);
      return Promise.resolve(new Response(source));
    });

    expect(fetchedUrl).to.equal(specUrl);
    expect(html).to.contain('title: AEM Sites API');
    expect(html).to.contain(`data-src=${specUrl}`);
  });

  it('rejects insecure, lookalike, non-default port, and credentialed Redocly URLs', async () => {
    const urls = [
      'http://api.redocly.com/registry/openapi.yaml',
      'https://api.redocly.com.attacker.example/registry/openapi.yaml',
      'https://api.redocly.com:8443/registry/openapi.yaml',
      'https://user:password@api.redocly.com/registry/openapi.yaml',
    ];
    ctx.attributes.content.md = urls
      .map((url) => `<RedoclyAPIBlock src="${url}" />`)
      .join('\n\n');

    const fetchedUrls: string[] = [];
    const html = await md2markup(ctx, (input: string | URL | Request) => {
      fetchedUrls.push(String(input));
      return Promise.resolve(new Response('openapi: 3.0.0\npaths: {}\n'));
    });

    expect(fetchedUrls).to.have.length(0);
    expect(countCodeRows(html)).to.equal(urls.length);
    urls.forEach((url) => expect(html).to.contain(`data-src=${url}`));
  });

  it('leaves the Redocly block unchanged when spec fetching fails', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../../assets/missing.yaml" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const html = await md2markup(
      ctx,
      () => Promise.resolve(new Response('', { status: 404 })),
    );
    expect(countCodeRows(html)).to.equal(1);
    expect(html).to.contain('data-src=../../assets/missing.yaml');
  });

  it('leaves the Redocly block unchanged when the fetched document is not a spec object', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../../assets/not-a-spec.yaml" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const html = await md2markup(
      ctx,
      () => Promise.resolve(new Response('This is not an OpenAPI document')),
    );

    expect(countCodeRows(html)).to.equal(1);
    expect(html).to.contain('data-src=../../assets/not-a-spec.yaml');
  });

  it('does not embed a document larger than the per-spec limit', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../../assets/large.yaml" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const oversizedSpec = 'x'.repeat(MAX_PAGE_HTML_BYTES + 1);
    const html = await md2markup(
      ctx,
      () => Promise.resolve(new Response(oversizedSpec)),
    );

    expect(countCodeRows(html)).to.equal(1);
    expect(html).to.contain('data-src=../../assets/large.yaml');
  });

  it('drops the largest embedded specs until the page fits the EDS source size limit', async () => {
    ctx.attributes.content.md = ['small', 'large', 'medium']
      .map((name) => `<RedoclyAPIBlock src="../../assets/${name}.yaml" />`)
      .join('\n\n');
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const specs: Record<string, string> = {
      small: 'openapi: 3.0.0\ninfo:\n  title: Small\npaths: {}\n',
      large: `openapi: 3.0.0\ninfo:\n  title: Large\n  description: ${'l'.repeat(500_000)}\npaths: {}\n`,
      medium: `openapi: 3.0.0\ninfo:\n  title: Medium\n  description: ${'m'.repeat(450_000)}\npaths: {}\n`,
    };
    const warnings: string[] = [];
    ctx.log.warn = (message: string) => {
      warnings.push(message);
    };
    const html = await md2markup(ctx, (input: string | URL | Request) => {
      const name = String(input).match(/assets\/(\w+)\.yaml$/)[1];
      return Promise.resolve(new Response(specs[name]));
    });

    expect(Buffer.byteLength(html)).to.be.at.most(MAX_PAGE_HTML_BYTES);
    expect(html).to.contain('title: Small');
    expect(html).to.contain('title: Medium');
    expect(html).not.to.contain('title: Large');
    expect(html).to.contain('data-src=../../assets/large.yaml');
    expect(countCodeRows(html)).to.equal(5);
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.contain('assets/large.yaml');
  });

  it('embeds OpenAPI assets fetched through the local content server', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../assets/local.yaml" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/api/reference.md';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';
    ctx.attributes.content.localMode = true;
    ctx.attributes.content.origin = 'http://127.0.0.1:3003';

    let fetchedUrl = '';
    const html = await md2markup(ctx, (input: string | URL | Request) => {
      fetchedUrl = String(input);
      return Promise.resolve(new Response(`
openapi: 3.0.0
info:
  title: Local API
paths:
  /health:
    get:
      summary: Get health
      responses:
        '200':
          description: ok
`));
    });

    expect(fetchedUrl).to.equal('http://127.0.0.1:3003/assets/local.yaml');
    expect(html).to.contain('title: Local API');
    expect(html).to.contain('summary: Get health');
  });

  it('limits the number of OpenAPI documents fetched for a page', async () => {
    ctx.attributes.content.md = Array.from({ length: 21 }, (_, index) => (
      `<RedoclyAPIBlock src="../../assets/openapi-${index}.yaml" />`
    )).join('\n\n');
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const fetchedUrls: string[] = [];
    const html = await md2markup(ctx, (input: string | URL | Request) => {
      const url = String(input);
      fetchedUrls.push(url);
      return Promise.resolve(new Response('openapi: 3.0.0\npaths: {}\n'));
    });

    expect(fetchedUrls).to.have.length(20);
    expect(countCodeRows(html)).to.equal(21 + 20);
  });

  it('stops fetching when the page-wide time budget expires', async () => {
    ctx.attributes.content.md = '<RedoclyAPIBlock src="../../assets/openapi.yaml" />';
    ctx.attributes.content.root = '/src/pages';
    ctx.attributes.content.path = '/src/pages/blocks/redoclyapiblock/example.md';
    ctx.attributes.content.owner = 'AdobeDocs';
    ctx.attributes.content.repo = 'dev-docs-reference';
    ctx.attributes.content.branch = 'main';
    ctx.attributes.content.pathprefix = '/dev-docs-reference';

    const originalNow = Date.now;
    let now = 0;
    Date.now = () => now;
    const fetchedUrls: string[] = [];
    try {
      const html = await md2markup(ctx, (input: string | URL | Request) => {
        const url = String(input);
        fetchedUrls.push(url);
        now = 20_000;
        return Promise.resolve(new Response('openapi: 3.0.0\npaths: {}\n'));
      });

      expect(fetchedUrls).to.have.length(1);
      expect(countCodeRows(html)).to.equal(1);
    } finally {
      Date.now = originalNow;
    }
  });
});
