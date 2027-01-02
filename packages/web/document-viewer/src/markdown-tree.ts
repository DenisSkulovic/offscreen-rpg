/*
 * What is done to a parsed Markdown body before it is drawn: its depth is measured, and two changes
 * are made. Each visits every node once. The changes recurse, so the measure comes first and does not.
 */
import { MAX_TREE_DEPTH } from './markdown-limits';

/** A node of the Markdown tree or of the HTML tree made from it, as far as these changes read it. */
interface TreeNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: object;
  data?: object;
  children?: TreeNode[];
}

/** The parsed body nests deeper than it can be drawn (DV-26). */
export class TooDeep extends Error {}

export function remarkDepthLimit() {
  return (tree: TreeNode): void => {
    const nodes = [{ node: tree, depth: 0 }];
    // The loop goes on into what it adds.
    for (const { node, depth } of nodes) {
      if (depth > MAX_TREE_DEPTH) {
        throw new TooDeep();
      }
      for (const child of node.children ?? []) {
        nodes.push({ node: child, depth: depth + 1 });
      }
    }
  };
}

/** The Markdown nodes whose raw HTML is a block of its own; anywhere else it is part of a line. */
const HOLDS_BLOCKS = new Set(['root', 'blockquote', 'listItem']);

/** Raw HTML becomes the text it is, so that nothing is left that could be read as markup (DV-18). */
export function remarkHtmlAsText() {
  return function asText(node: TreeNode): void {
    node.children?.forEach((child, index, children) => {
      if (child.type !== 'html') {
        asText(child);
        return;
      }
      const text = { type: 'text', value: child.value ?? '' };
      children[index] = HOLDS_BLOCKS.has(node.type)
        ? // A `div`, not a `p`: a tight list drops its paragraphs, and the lines of the block with it.
          { type: 'paragraph', data: { hName: 'div' }, children: [text] }
        : text;
    });
  };
}

/** The elements that take the direction of their own text. A list takes none: each item has its own. */
const DIRECTED = /^(p|div|li|h[1-6]|blockquote)$/;
/** The elements whose own direction places a mark: the first text inside follows them. */
const MARKED = new Set(['li', 'blockquote']);

/**
 * Gives each block, and each line of a code block, the direction of its own text (DV-19, DV-24).
 * `dir="auto"` passes over every descendant that has a `dir`, so what a list item or a quote begins
 * with is left without one: otherwise the item or the quote would find no text and run left to right,
 * with its bullet or bar on the wrong side.
 */
export function rehypeDirection() {
  return (tree: TreeNode): void => {
    direct(tree, false, new WeakMap());
  };
}

function direct(
  node: TreeNode,
  leadInherits: boolean,
  lettered: WeakMap<TreeNode, boolean>,
): void {
  // The first text that has a direction: code and rules give their block none.
  const lead = node.children?.find((child) => holdsLetter(child, lettered));
  for (const child of node.children ?? []) {
    const tag = child.tagName ?? '';
    const inherits = leadInherits && child === lead;
    if (node.tagName === 'pre') {
      cutIntoLines(child);
      continue;
    }
    if (!inherits && DIRECTED.test(tag)) {
      child.properties = { ...child.properties, dir: 'auto' };
    }
    direct(child, inherits || MARKED.has(tag), lettered);
  }
}

/** Whether there is a letter outside code blocks; each node is looked through once. */
function holdsLetter(
  node: TreeNode,
  lettered: WeakMap<TreeNode, boolean>,
): boolean {
  let found = lettered.get(node);
  if (found === undefined) {
    found =
      node.tagName !== 'pre' &&
      (/\p{L}/u.test(node.value ?? '') ||
        (node.children?.some((child) => holdsLetter(child, lettered)) ??
          false));
    lettered.set(node, found);
  }
  return found;
}

/** Each line of a code block becomes an element of its own, its line break included. */
function cutIntoLines(code: TreeNode): void {
  const source =
    code.children?.map((child) => child.value ?? '').join('') ?? '';
  code.children = (source.match(/[^\n]*\n|[^\n]+/g) ?? []).map((line) => ({
    type: 'element',
    tagName: 'span',
    properties: { dir: 'auto' },
    children: [{ type: 'text', value: line }],
  }));
}
