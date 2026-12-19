// Minimal reader and writer for the kubeconfig subset `kubectl config view --flatten` prints.

/**
 * @param {string} raw
 * @returns {string | number | boolean}
 */
function parseScalar(raw) {
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    return raw.slice(1, -1);
  }
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+$/.test(raw)) return Number(raw);
  return raw;
}

/**
 * @param {string} raw
 * @returns {{ indent: number, key: string, val: string }}
 */
function splitMapLine(raw) {
  const indent = raw.search(/\S/);
  const content = raw.slice(indent);
  const colon = content.indexOf(':');
  if (colon === -1) {
    throw new Error(`Invalid kubeconfig line: ${content}`);
  }
  return {
    indent,
    key: content.slice(0, colon).trim(),
    val: content.slice(colon + 1).trim(),
  };
}

/**
 * @param {string[]} lines
 * @returns {Record<string, unknown>}
 */
function parseIndentedMap(lines) {
  /** @type {Record<string, unknown>} */
  const root = {};
  /** @type {{ indent: number, obj: Record<string, unknown> }[]} */
  const stack = [{ indent: -1, obj: root }];

  for (const raw of lines.filter((line) => line.trim())) {
    const { indent, key, val } = splitMapLine(raw);
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].obj;
    if (val) {
      parent[key] = parseScalar(val);
    } else {
      /** @type {Record<string, unknown>} */
      const child = {};
      parent[key] = child;
      stack.push({ indent, obj: child });
    }
  }
  return root;
}

/**
 * @param {string} blockText
 * @returns {Record<string, unknown>}
 */
function parseItemBlock(blockText) {
  const rawLines = blockText.split('\n');
  const first = rawLines[0].replace(/^\s*-\s*/, '');
  const firstIndent =
    rawLines[0].length - rawLines[0].replace(/^\s*/, '').length;
  const rest = rawLines
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const indent = line.length - line.replace(/^\s*/, '').length;
      const rel = Math.max(0, indent - firstIndent - 2);
      return `${' '.repeat(rel)}${line.trim()}`;
    });
  return parseIndentedMap([first, ...rest]);
}

const isTopLevel = (/** @type {string} */ line) =>
  line.trim() !== '' && line.search(/\S/) === 0;

/**
 * @param {string[]} lines
 * @param {number} from the line after an item's first line
 */
function findItemEnd(lines, from) {
  let i = from;
  while (
    i < lines.length &&
    !lines[i].startsWith('- ') &&
    !isTopLevel(lines[i])
  ) {
    i += 1;
  }
  return i;
}

/**
 * @param {string[]} lines
 * @param {number} start
 */
function captureListBlocks(lines, start) {
  /** @type {string[]} */
  const blocks = [];
  let i = start;
  while (
    i < lines.length &&
    (lines[i].startsWith('- ') || !isTopLevel(lines[i]))
  ) {
    if (!lines[i].startsWith('- ')) {
      i += 1;
      continue;
    }
    const end = findItemEnd(lines, i + 1);
    blocks.push(lines.slice(i, end).join('\n'));
    i = end;
  }
  return { blocks, next: i };
}

/**
 * @param {string} source
 * @returns {Record<string, unknown>}
 */
export function parseKubeConfigDocument(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  /** @type {Record<string, unknown>} */
  const doc = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    i += 1;
    if (/^(apiVersion|kind|current-context):\s*.+/.test(line)) {
      const idx = line.indexOf(':');
      doc[line.slice(0, idx).trim()] = parseScalar(line.slice(idx + 1).trim());
    } else if (/^(clusters|contexts|users):\s*$/.test(line)) {
      const { blocks, next } = captureListBlocks(lines, i);
      doc[line.slice(0, -1).trim()] = blocks.map((block) =>
        parseItemBlock(block),
      );
      i = next;
    }
  }
  return doc;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function formatScalar(value) {
  if (typeof value === 'string') {
    if (/[:#\s]/.test(value) || value === '') {
      return JSON.stringify(value);
    }
    return value;
  }
  return String(value);
}

const isMap = (/** @type {unknown} */ value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * One `key: value` entry of a list item; a nested map goes on the following lines.
 * @param {string} prefix
 * @param {string} key
 * @param {unknown} value
 * @param {number} indent
 * @returns {string[]}
 */
function stringifyEntry(prefix, key, value, indent) {
  if (isMap(value)) {
    return [`${prefix}${key}:`, ...stringifyValue(value, indent + 4)];
  }
  return [`${prefix}${key}: ${formatScalar(value)}`];
}

/**
 * @param {unknown} item
 * @param {number} indent
 * @returns {string[]}
 */
function stringifyListItem(item, indent) {
  const pad = ' '.repeat(indent);
  if (typeof item !== 'object' || item === null) {
    return [`${pad}- ${item}`];
  }
  const entries = Object.entries(/** @type {Record<string, unknown>} */ (item));
  if (entries.length === 0) {
    return [`${pad}- {}`];
  }
  const [[firstKey, firstVal], ...others] = entries;
  return [
    ...stringifyEntry(`${pad}- `, firstKey, firstVal, indent),
    ...others.flatMap(([k, v]) => stringifyEntry(`${pad}  `, k, v, indent)),
  ];
}

/**
 * @param {unknown} value
 * @param {number} indent
 * @returns {string[]}
 */
function stringifyValue(value, indent) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    return value.flatMap((item) => stringifyListItem(item, indent));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([k, v]) =>
      typeof v === 'object' && v !== null
        ? [`${pad}${k}:`, ...stringifyValue(v, indent + 2)]
        : [`${pad}${k}: ${formatScalar(v)}`],
    );
  }
  return [`${pad}${formatScalar(value)}`];
}

/**
 * @param {Record<string, unknown>} doc
 * @returns {string}
 */
export function stringifyKubeConfig(doc) {
  /** @type {string[]} */
  const lines = [
    `apiVersion: ${doc.apiVersion ?? 'v1'}`,
    `kind: ${doc.kind ?? 'Config'}`,
  ];
  for (const key of ['clusters', 'contexts', 'users']) {
    const section = doc[key];
    if (Array.isArray(section)) {
      lines.push(`${key}:`, ...stringifyValue(section, 0));
    }
  }
  if (typeof doc['current-context'] === 'string') {
    lines.push(`current-context: ${doc['current-context']}`);
  }
  return `${lines.join('\n')}\n`;
}
