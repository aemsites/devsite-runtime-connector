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

import { Helix } from '@adobe/helix-universal';
import type { MdxJsxFlowElement, MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';
import type {
  AlignType, RootContent, Table, TableCell,
} from 'mdast';
import { toBlockCSSClassNames } from './create-page-blocks.js';
import { resolve } from './rewrite-links.js';

function makeGridTableRow(cells: RootContent[]): RootContent {
  return {
    type: 'gtRow',
    children: cells.map((cell) => (
      {
        type: 'gtCell',
        children: [cell],
      }
    )),
  } as unknown as RootContent;
}

function getAttribute(node: MdxJsxFlowElement, name: string) {
  return node.attributes.find((attr) => (attr as { name: string }).name === name);
}

function getAttributeValue(attr: MdxJsxAttribute | MdxJsxExpressionAttribute, fallback?: string) {
  if (attr && attr.value) {
    return typeof attr.value === 'string' ? attr.value : attr.value.value;
  }
  return fallback;
}

// Type guard to filter only MdxJsxAttribute objects
function isMdxJsxAttribute(attribute: MdxJsxAttribute| MdxJsxExpressionAttribute)
: attribute is MdxJsxAttribute {
  return attribute != null;
}

function listToMatrix<T>(list: T[], width: number): T[][] {
  const matrix: T[][] = [];

  for (let i = 0, k = -1; i < list.length; i += 1) {
      if (i % width === 0) {
          k += 1;
          matrix[k] = [];
      }
      matrix[k].push(list[i]);
  }

  return matrix;
}

interface GridTableCell {
  type: 'gtCell';
  children: TableCell['children'];
  align?: AlignType;
  colSpan?: number;
  rowSpan?: number;
}

interface RowCellEntry {
  cell: GridTableCell;
  hasRowSpanMarker: boolean;
}

function toMergedCellsTable(table: Table) {
  let previousRow = new Map<number, RowCellEntry>();

  // Skip the block name row added by wrapTableBlocks.
  const rows = table.children.slice(1).map((row, rowIndex) => {
    const currentRow = new Map<number, RowCellEntry>();
    let colSpanAnchor: RowCellEntry | undefined;
    const width = table.align?.length ?? row.children.length;
    const rowCells = Array.from({ length: width }, (_, column) => row.children[column]);

    rowCells.forEach((cell, column) => {
      const source = cell?.data?.source ?? '';
      // Only a row's last cell includes its right pipe, so `||` is just `|` in the other cells.
      if (colSpanAnchor && (source === '|' || source.startsWith('||'))) {
        colSpanAnchor.cell.colSpan = (colSpanAnchor.cell.colSpan ?? 1) + 1;
      } else {
        const align = table.align?.[column];
        colSpanAnchor = {
          cell: { type: 'gtCell', children: cell?.children ?? [], ...(align && { align }) },
          hasRowSpanMarker: /^\|?[ \t]*\^\^[ \t]*\|?[ \t]*$/.test(source),
        };
        currentRow.set(column, colSpanAnchor);
      }
    });

    const cells: GridTableCell[] = [];
    currentRow.forEach((current, column) => {
      const above = previousRow.get(column);
      if (current.hasRowSpanMarker && above && !above.hasRowSpanMarker
        && (above.cell.colSpan ?? 1) === (current.cell.colSpan ?? 1)) {
        above.cell.rowSpan = (above.cell.rowSpan ?? 1) + 1;
        // Keep the original cell in the map so the next row can extend the same span.
        currentRow.set(column, above);
      } else {
        cells.push(current.cell);
      }
    });

    if (rowIndex > 0) previousRow = currentRow;
    return { type: 'gtRow', children: cells };
  });

  return {
    type: 'gridTable',
    children: [
      { type: 'gtHeader', children: rows.slice(0, 1) },
      { type: 'gtBody', children: rows.slice(1) },
    ],
  } as unknown as RootContent;
}

export default function mdxToBlocks(ctx: Helix.UniversalContext) {
  const { content: { mdast } } = ctx.attributes;
  const { log } = ctx;
  const ATTRIBUTE_PREFIX = 'data-';

  // for loop since we mutate in the loop
  for (let i = 0; i < mdast.children.length; i += 1) {
    const node = mdast.children[i];

    if (node.type !== 'mdxJsxFlowElement') {
      // eslint-disable-next-line no-continue
      continue;
    }

    // get slots
    const slotsAttr = getAttribute(node, 'slots');
    const slotsValue = getAttributeValue(slotsAttr, '');
    // if (!slotsValue) {
    //   // TODO: throw error for invalid document
    //   break;
    // }
    const slots = slotsValue
        .split(',')
        .map((slot) => slot.trim())
        .filter((slot) => slot.length > 0);

    // repeat the block N times if repeat="N" is set
    const repeatAttr = getAttribute(node, 'repeat');
    const repeat = parseInt(getAttributeValue(repeatAttr, '1'), 10);

    // get variants as string
    const variantAttr = getAttribute(node, 'variant');
    const variants = getAttributeValue(variantAttr, '');

    // block name is the JSX nodename
    const blockName = node.name;
    let blockHeader = `${blockName} (${variants})`;

    // Process attributes into individual rows
    const attributeRows = (node.attributes || [])
    .filter(isMdxJsxAttribute)
    .map((attribute) => ({
      type: 'gtRow',
      children: [
        {
          type: 'gtCell',
          children: [
            {
              type: 'code',
              value: `${ATTRIBUTE_PREFIX}${attribute.name}=${getAttributeValue(attribute, '')}`,
            },
          ],
        },
      ],
    }));

    const totalSlots = repeat * slots.length;
    let slotsToInsert = mdast.children.slice(i + 1, i + 1 + totalSlots);
    if (blockName === 'Table') {
      const [blockClass, ...variantClasses] = toBlockCSSClassNames(blockHeader);
      if (variantClasses.includes('merged-cells')) {
        const [tableSlot] = slotsToInsert;
        if (blockClass === 'table' && totalSlots === 1
          && slots[0] === 'table' && tableSlot?.type === 'table') {
          slotsToInsert = [toMergedCellsTable(tableSlot)];
        } else {
          const remainingVariants = variantClasses.filter((variant) => variant !== 'merged-cells');
          blockHeader = `${blockClass} (${remainingVariants.join(', ')})`;
          log.warn('Ignoring merged-cells on Table: use variant="merged-cells" and one slots="table" slot followed by a pipe table.');
        }
      }
    }

    // Helper function to recursively resolve image URLs in nodes
    const resolveImagesInNode = (nodeItem: any): any => {
      if (!nodeItem) return nodeItem;

      // Handle image nodes (type: 'image' with url property)
      if (nodeItem.type === 'image' && nodeItem.url) {
        return {
          ...nodeItem,
          url: resolve(ctx, nodeItem.url, 'img'),
        };
      }

      // Handle nodes with children
      if (nodeItem.children && Array.isArray(nodeItem.children)) {
        return {
          ...nodeItem,
          children: nodeItem.children.map(resolveImagesInNode),
        };
      }

      // For Embed component - handle legacy structure with value property
      if (node.name === 'Embed' && nodeItem.value) {
        return {
          ...nodeItem,
          value: resolve(ctx, nodeItem.value, 'img'),
        };
      }

      return nodeItem;
    };

    // Resolve image URLs in all slots for all components
    slotsToInsert = slotsToInsert.map(resolveImagesInNode);


    const rowsToInsert = listToMatrix(slotsToInsert, slots.length);

    mdast.children.splice(i, 1 + totalSlots, {
      type: 'gridTable',
      children: [
        {
          type: 'gtBody',
          children: [
            // Add block name as a header row
            makeGridTableRow([{
              type: 'paragraph',
              children: [
                {
                  type: 'strong',
                  children: [
                    {
                      type: 'text',
                      value: blockHeader,
                    },
                  ],
                },
              ],
            }]),
            // Add attribute rows
            ...(attributeRows.length > 0 ? attributeRows : []),
            // Add content from the slots
            ...rowsToInsert.map(makeGridTableRow),
          ],
        },
      ],
    } as unknown as RootContent);
  }
}
