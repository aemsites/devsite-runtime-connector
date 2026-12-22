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

// eslint-disable-next-line no-underscore-dangle
const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('md2markup', () => {
  let ctx: Helix.UniversalContext;
  beforeEach(() => {
    ctx = DEFAULT_CONTEXT({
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
    const html = md2markup(ctx);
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

  it('should preserve a column span in an explicitly opted-in Table slot', () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="block-example, merged-cells" />',
      '',
      '| section-metadata ||',
      '| --- | --- |',
      '| style | dark |',
    ].join('\n');

    const html = md2markup(ctx);

    expect(html).to.contain('class="table block-example merged-cells"');
    expect(html).to.contain('<th colspan="2">section-metadata</th>');
    expect(html).to.contain('<td>style</td>');
    expect(html).not.to.contain('data-slots');
    expect(html).not.to.contain('data-variant');
  });

  it('should render a Table slot without merged-cells as it does today', () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="block-example" />',
      '',
      '| section-metadata | |',
      '| --- | --- |',
      '| Style | ^^ |',
    ].join('\n');

    const html = minifyHtml(md2markup(ctx), true);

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

  it('should combine body row and column spans without shifting adjacent cells', () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| Department | Q1 | Q2 | Q3 |',
      '| --- | --- | --- | --- |',
      '| Engineering | Budget || $10 |',
      '| ^^ | ^^ || $20 |',
      '| ^^ | $30 | $40 | $50 |',
      '| Total ||| $150 |',
    ].join('\n');

    const html = minifyHtml(md2markup(ctx), true);

    expect(html).to.contain(minifyHtml(`
      <tbody>
        <tr><td rowspan="3">Engineering</td><td colspan="2" rowspan="2">Budget</td><td>$10</td></tr>
        <tr><td>$20</td></tr>
        <tr><td>$30</td><td>$40</td><td>$50</td></tr>
        <tr><td colspan="3">Total</td><td>$150</td></tr>
      </tbody>
    `));
  });

  it('should keep row markers from crossing the header and preserve spaced empty cells', () => {
    ctx.attributes.content.md = [
      '<Table slots="table" variant="merged-cells" />',
      '',
      '| Department | Q1 | Q2 | Q3 |',
      '| --- | --- | --- | --- |',
      '| ^^ | | Budget ||',
      '| Sales | | ^^ | 10 |',
      '| \\^\\^ | | Results ||',
    ].join('\n');

    const html = minifyHtml(md2markup(ctx), true);

    expect(html).to.contain(minifyHtml(`
      <tbody>
        <tr><td>^^</td><td></td><td colspan="2">Budget</td></tr>
        <tr><td>Sales</td><td></td><td>^^</td><td>10</td></tr>
        <tr><td>^^</td><td></td><td colspan="2">Results</td></tr>
      </tbody>
    `));
    expect(html).not.to.contain('rowspan');
  });

  it('should leave untagged double-pipe cells empty and row markers as text', () => {
    ctx.attributes.content.md = [
      '| Column 1 | Column 2 |',
      '| --- | --- |',
      '| value ||',
      '| ^^ | data |',
    ].join('\n');

    const html = md2markup(ctx);

    expect(html).not.to.contain('colspan');
    expect(html).not.to.contain('rowspan');
    expect(html).to.contain('<div></div>');
    expect(html).to.contain('<div>^^</div>');
  });

  it('should convert markdown to markup (partial)', async () => {
    await runTest('partial', undefined, '/b2b/company-users.md');
  });

  it('should convert markdown to markup (page)', async () => {
    await runTest('page', undefined, '/b2b/company-users.md');
  });
});
