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

function addColumnSpans(table: MarkdownNode, markdown: string) {
  // GFM parses a double-pipe marker as an empty cell, so inspect its source before positions are removed.
  table.children?.forEach((row) => {
    const cells = row.children || [];
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      if (cell.children?.length === 0 && cell.position) {
        const rawCell = markdown.slice(cell.position.start.offset, cell.position.end.offset);
        if (rawCell.includes('||')) {
          let firstMarker = i;
          while (firstMarker > 0 && cells[firstMarker - 1].children?.length === 0) {
            firstMarker -= 1;
          }
          if (firstMarker > 0) {
            const span = i - firstMarker + 1;
            for (let markerIndex = firstMarker; markerIndex <= i; markerIndex += 1) {
              const markerCell = cells[markerIndex];
              markerCell.data = {
                ...markerCell.data,
                hProperties: {
                  ...markerCell.data?.hProperties,
                  'data-colspan-marker': markerIndex === firstMarker ? span : 0,
                },
              };
            }
          }
        }
      }
    }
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
      addColumnSpans(next, converted);
    }
  });

  content.mdast = mdast;
  removePosition(mdast, { force: true });
  dereference(mdast);
}
