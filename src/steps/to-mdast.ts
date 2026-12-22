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

/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */

import { Helix } from '@adobe/helix-universal';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { dereference, remarkGfmNoLink } from '@adobe/helix-markdown-support';
import remarkGridTable from '@adobe/remark-gridtables';
import { removePosition } from 'unist-util-remove-position';
import remarkMdx from 'remark-mdx';
import remarkFrontmatter from 'remark-frontmatter';

interface MarkdownNode {
  type: string;
  name?: string;
  align?: unknown[];
  attributes?: Array<{ type: string; name: string; value: unknown }>;
  position?: { start: { offset: number }; end: { offset: number } };
  children?: MarkdownNode[];
  data?: { hProperties?: Record<string, unknown> };
}

function getAttribute(node: MarkdownNode | undefined, name: string) {
  const attribute = node?.attributes?.find((item) => (
    item.type === 'mdxJsxAttribute' && item.name === name
  ));
  return typeof attribute?.value === 'string' ? attribute.value : undefined;
}

function isMergedCellsTable(node: MarkdownNode | undefined, next: MarkdownNode | undefined) {
  if (node?.type !== 'mdxJsxFlowElement' || node.name !== 'Table'
    || getAttribute(node, 'slots') !== 'table' || next?.type !== 'table') {
    return false;
  }
  return String(getAttribute(node, 'variant') || '')
    .split(',')
    .some((variant) => variant.trim() === 'merged-cells');
}

interface SpanCell {
  node: MarkdownNode;
  colSpan: number;
  rowSpan: number;
  continuesRow: boolean;
}

function setCellProperties(cell: MarkdownNode, properties: Record<string, unknown>) {
  cell.data = { ...cell.data, hProperties: { ...cell.data?.hProperties, ...properties } };
}

function addCellSpans(table: MarkdownNode, markdown: string) {
  let previousRow = new Map<number, SpanCell>();
  const width = table.align?.length;

  table.children?.forEach((row, rowIndex) => {
    const currentRow = new Map<number, SpanCell>();
    let anchor: SpanCell | undefined;

    // Source positions distinguish || from a spaced empty cell, and ^^ from escaped carets.
    row.children?.slice(0, width).forEach((cell, column) => {
      const { position } = cell;
      if (anchor && position && cell.children?.length === 0
        && markdown.startsWith('||', position.start.offset)) {
        anchor.colSpan += 1;
        setCellProperties(cell, { 'data-merged-cell': true });
      } else {
        const source = position ? markdown.slice(position.start.offset, position.end.offset) : '';
        anchor = {
          node: cell,
          colSpan: 1,
          rowSpan: 1,
          continuesRow: /^\|?[ \t]*\^\^[ \t]*\|?$/.test(source),
        };
        currentRow.set(column, anchor);
      }
    });

    currentRow.forEach((cell, column) => {
      const above = previousRow.get(column);
      if (cell.continuesRow && above && !above.continuesRow && above.colSpan === cell.colSpan) {
        above.rowSpan += 1;
        setCellProperties(above.node, { rowSpan: above.rowSpan });
        setCellProperties(cell.node, { 'data-merged-cell': true });
        currentRow.set(column, above);
      } else if (cell.colSpan > 1) {
        setCellProperties(cell.node, { colSpan: cell.colSpan });
      }
    });

    // The first row becomes the header. Row spans cannot cross into the body.
    if (rowIndex > 0) previousRow = currentRow;
  });
}

export default function toMdast(ctx: Helix.UniversalContext) {
  const { content } = ctx.attributes;

  const converted = content.md.replace(/(\r\n|\n|\r)/gm, '\n');
  const mdast = unified()
    .use(remarkParse)
    .use(remarkFrontmatter)
    .use(remarkMdx)
    .use(remarkGfmNoLink)
    .use(remarkGridTable)
    .parse(converted);

  const children = mdast.children as unknown as MarkdownNode[];
  children.forEach((node, index) => {
    const next = children[index + 1];
    if (isMergedCellsTable(node, next)) {
      addCellSpans(next, converted);
    }
  });

  content.mdast = mdast;
  removePosition(mdast, { force: true });
  dereference(mdast);
}
