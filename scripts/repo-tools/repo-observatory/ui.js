/* global document, Blob, URL, setTimeout, clearTimeout */
'use strict';
const D = JSON.parse(document.getElementById('data').textContent), $ = id => document.getElementById(id), nf = new Intl.NumberFormat('en-US'), fmt = n => nf.format(n), snapshots = D.snapshots, visible = snapshots.slice(1);
const V = [
    ['folder-count', 'Folder × day · file count', 'folder', 'time', 'count', 'stock'],
    ['folder-bytes', 'Folder × day · content size', 'folder', 'time', 'bytes', 'stock'],
    ['ext-count', 'Extension × day · file count', 'ext', 'time', 'count', 'stock'],
    ['ext-bytes', 'Extension × day · content size', 'ext', 'time', 'bytes', 'stock'],
    ['kind-count', 'Role × day · file count', 'kind', 'time', 'count', 'stock'],
    ['kind-bytes', 'Role × day · content size', 'kind', 'time', 'bytes', 'stock'],
    ['folder-activity', 'Folder × day · changed paths', 'folder', 'time', 'changed', 'flow'],
    ['ext-activity', 'Extension × day · changed paths', 'ext', 'time', 'changed', 'flow'],
    ['kind-activity', 'Role × day · changed paths', 'kind', 'time', 'changed', 'flow'],
    ['folder-added', 'Folder × day · new paths', 'folder', 'time', 'added', 'flow'],
    ['folder-deleted', 'Folder × day · removed paths', 'folder', 'time', 'deleted', 'flow'],
    ['folder-modified', 'Folder × day · modified paths', 'folder', 'time', 'modified', 'flow'],
    ['folder-net', 'Folder × day · net file growth', 'folder', 'time', 'net', 'flow'],
    ['folder-netbytes', 'Folder × day · net byte growth', 'folder', 'time', 'netbytes', 'flow'],
    ['folder-ext-count', 'Folder × extension · file count', 'folder', 'ext', 'count', 'cross'],
    ['folder-ext-bytes', 'Folder × extension · content size', 'folder', 'ext', 'bytes', 'cross'],
    ['folder-size', 'Folder × size band · file count', 'folder', 'size', 'count', 'cross'],
    ['ext-size', 'Extension × size band · file count', 'ext', 'size', 'count', 'cross'],
    ['folder-kind', 'Folder × role · file count', 'folder', 'kind', 'count', 'cross'],
    ['kind-ext', 'Role × extension · file count', 'kind', 'ext', 'count', 'cross']
];
const bins = ['Empty', '<1 KiB', '1–10 KiB', '10–50 KiB', '50–100 KiB', '100 KiB–1 MiB', '≥1 MiB'];
const archive = p => p.startsWith('work/changes/archive/') || p.startsWith('work/designs/archive/');
function extension(p) { let s = p.split('/').pop().toLowerCase(); if (s.endsWith('.d.ts'))
    return '.d.ts'; let i = s.lastIndexOf('.'); return i > 0 ? s.slice(i) : '(none)'; }
function role(p) { let s = p.toLowerCase(), e = extension(s), parts = s.split('/'); if (archive(p))
    return 'Archive'; if (parts.includes('vendor') || parts.includes('vendored') || parts.includes('third_party'))
    return 'Vendored'; if (/\/migrations\/meta\//.test(s) || /\/generated\//.test(s) || s.endsWith('lock.yaml') || s.endsWith('lock.json'))
    return 'Generated / lock'; if (s.startsWith('work/'))
    return 'Work / planning'; if (s.startsWith('evidence/'))
    return 'Evidence'; if (s.startsWith('research/'))
    return 'Research'; if (/^\.(agents|claude|cursor)\//.test(s) || /^(agents|chatgpt|claude)\.md$/.test(s))
    return 'Agent guidance'; if (parts.some(x => ['fixtures', '__fixtures__', 'snapshots', '__snapshots__'].includes(x)))
    return 'Fixtures'; if (parts.some(x => ['test', 'tests', '__tests__', 'spec', 'specs'].includes(x)) || /\.(test|spec|integration)\.[^.]+$/.test(s))
    return 'Tests'; if (['.md', '.mdc', '.rst', '.adoc'].includes(e))
    return 'Documentation'; if (/^(infra|tools|scripts)\//.test(s))
    return 'Engineering support'; if (['.ts', '.tsx', '.d.ts', '.js', '.mjs', '.cjs', '.jsx', '.py', '.sql', '.css'].includes(e))
    return 'Source-like'; if (['.yaml', '.yml', '.json', '.toml', '.ini', '.conf'].includes(e))
    return 'Configuration'; return 'Other'; }
const meta = D.paths.map(p => ({ p, ext: extension(p), kind: role(p), archive: archive(p), lower: p.toLowerCase() }));
function bucket(m, k, n, depth) { if (k === 'folder') {
    const parts = m.p.split('/');
    return parts.length === 1 ? '(root)' : parts.slice(0, Math.min(depth, parts.length - 1)).join('/');
} if (k === 'size')
    return bins[n === 0 ? 0 : n < 1024 ? 1 : n < 10240 ? 2 : n < 51200 ? 3 : n < 102400 ? 4 : n < 1048576 ? 5 : 6]; return m[k]; }
function map(s) { return s.files === null ? null : new Map(s.files.map(r => [r[0], r])); }
const maps = snapshots.map(map);
function changes(a, b) { if (!a || !b)
    return null; const result = []; for (const [id, old] of a) {
    let n = b.get(id);
    if (!n)
        result.push([id, 'deleted', old[1], 0]);
    else if (n[2] !== old[2] || n[3] !== old[3])
        result.push([id, 'modified', old[1], n[1]]);
} for (const [id, n] of b)
    if (!a.has(id))
        result.push([id, 'added', 0, n[1]]); return result; }
const flows = visible.map((_, i) => changes(maps[i], maps[i + 1]));
function el(tag, text, cls) { let n = document.createElement(tag); if (text !== undefined)
    n.textContent = text; if (cls)
    n.className = cls; return n; }
function option(select, value, label) { let n = el('option', label); n.value = value; select.append(n); }
for (const [mode, label] of [['flow', 'Activity & growth'], ['stock', 'Historical composition'], ['cross', 'Snapshot cross-sections']]) {
    const group = el('optgroup');
    group.label = label;
    V.filter(v => v[5] === mode).forEach(v => option(group, v[0], v[1]));
    $('view').append(group);
}
visible.forEach((s, i) => { if (s.files !== null)
    option($('at'), i, s.day + (s.partial ? ' (partial)' : '')); });
$('at').value = String(visible.map(s => s.files !== null).lastIndexOf(true));
$('view').value = 'folder-activity';
$('identity').textContent = `${D.repo} · ${D.ref} · ${D.head.slice(0, 12)} · ${visible.length} days · ${D.tz}`;
$('method').textContent = 'Method: committed blob metadata from selected ref, first-parent daily snapshots using commit timestamps. No source contents read. Untracked files, working-tree changes, Git history bytes, submodules and ignored files excluded. Change views compare adjacent snapshots; intra-day edits that cancel are invisible; renames count as removal + addition. Roles and vendored/generated detection are path heuristics, not semantic inspection. ' + (D.shallow ? 'SHALLOW CLONE: earlier history may be absent. ' : '') + 'Missing snapshots are unknown (—), not zero. Today is partial. Dates may reflect merge timing rather than authoring. Report includes local paths and blob sizes; share only if appropriate.';
function accept(m) { let scope = $('scope').value, q = $('filter').value.trim().toLowerCase(); if (q && !m.lower.includes(q))
    return false; if (scope === 'active')
    return !m.archive; if (scope === 'archive')
    return m.archive; if (scope === 'source')
    return /^(apps|packages)\//.test(m.p); if (scope === 'eng')
    return /^(infra|tools|scripts)\//.test(m.p); if (scope === 'work')
    return m.p.startsWith('work/'); return true; }
function valueLabel(n, metric, compact = false) { if (n === null)
    return '—'; if (metric === 'bytes' || metric === 'netbytes') {
    let sign = n < 0 ? '−' : '', a = Math.abs(n);
    if (compact)
        return sign + (a >= 1048576 ? (a / 1048576).toFixed(1) + 'M' : a >= 1024 ? (a / 1024).toFixed(0) + 'K' : a ? String(a) : '0');
    return sign + (a >= 1048576 ? (a / 1048576).toFixed(2) + ' MiB' : a >= 1024 ? (a / 1024).toFixed(1) + ' KiB' : a + ' B');
} return fmt(n); }
function contribution(e, metric) { let [, type, old, n] = e; switch (metric) {
    case 'changed': return 1;
    case 'added': return type === 'added' ? 1 : 0;
    case 'deleted': return type === 'deleted' ? 1 : 0;
    case 'modified': return type === 'modified' ? 1 : 0;
    case 'net': return type === 'added' ? 1 : type === 'deleted' ? -1 : 0;
    case 'netbytes': return n - old;
    default: return 0;
} }
const kpiSpecs = [
    ['Files', f => f.length, 'count'],
    ['Content', f => f.reduce((a, r) => a + r[1], 0), 'bytes'],
    ['Markdown', f => f.filter(r => meta[r[0]].ext === '.md').length, 'count'],
    ['Archive files', f => f.filter(r => meta[r[0]].archive).length, 'count'],
    ['Mean size', f => f.length ? f.reduce((a, r) => a + r[1], 0) / f.length : null, 'bytes']
];
function sparkline(values) {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 200 30');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('preserveAspectRatio', 'none');
    const available = values.filter(v => v !== null);
    if (!available.length)
        return svg;
    const low = Math.min(...available), span = Math.max(...available) - low || 1;
    let path = '', pending = true;
    values.forEach((v, i) => { if (v === null) {
        pending = true;
        return;
    } const x = 2 + i * 196 / Math.max(1, values.length - 1), y = 27 - (v - low) * 24 / span; path += `${pending ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)} `; pending = false; });
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', path);
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', '#6ee7ce');
    line.setAttribute('stroke-width', '1.7');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(line);
    return svg;
}
function updateKpis() {
    const index = Number($('at').value), s = visible[index];
    $('snapshot-label').textContent = `${$('scope').selectedOptions[0]?.textContent || 'Everything'} · ${s?.day || 'Unavailable'}${s?.partial ? ' (partial)' : ''}${$('filter').value ? ' · path contains ' + $('filter').value : ''}`;
    const filtered = visible.map(x => x.files === null ? null : x.files.filter(r => accept(meta[r[0]])));
    $('kpis').replaceChildren(...kpiSpecs.map(([label, calc, metric]) => {
        const values = filtered.map(f => f === null ? null : calc(f)), value = values[index] ?? null;
        const first = values.slice(0, index + 1).find(v => v !== null), delta = value === null || first === undefined ? null : value - first;
        const card = el('div', undefined, 'kpi');
        const display = metric === 'bytes' && value !== null ? valueLabel(Math.round(value), metric) : valueLabel(value, metric);
        const deltaText = delta === null ? 'No comparison' : `${delta > 0 ? '+' : ''}${valueLabel(Math.round(delta), metric)} vs first known day`;
        card.append(el('small', label), el('strong', display), sparkline(values.slice(0, index + 1)), el('small', deltaText, delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'muted'), el('p', s?.day || 'No snapshot', 'muted'));
        return card;
    }));
}
let current = null;
function build() {
    let v = V.find(x => x[0] === $('view').value), [, , rowKey, colKey, metric, mode] = v, depth = Number($('depth').value), at = Number($('at').value), cols = mode === 'cross' ? [] : visible.map(s => s.day), unknown = new Set(), rows = new Map();
    let put = (r, c, n) => { if (!rows.has(r))
        rows.set(r, new Map()); let m = rows.get(r), old = m.get(c) || { v: 0, weight: 0 }; m.set(c, { v: old.v + n, weight: old.weight + Math.abs(n) }); };
    if (mode === 'cross') {
        let s = visible[at];
        for (let r of s?.files || []) {
            let m = meta[r[0]];
            if (!accept(m))
                continue;
            let c = bucket(m, colKey, r[1], depth);
            put(bucket(m, rowKey, r[1], depth), c, metric === 'bytes' ? r[1] : 1);
        }
        let all = new Set([...rows.values()].flatMap(m => [...m.keys()]));
        cols = colKey === 'size' ? bins : [...all].sort((a, b) => a.localeCompare(b));
    }
    else
        visible.forEach((s, i) => { let f = mode === 'stock' ? s.files : flows[i]; if (f === null) {
            unknown.add(s.day);
            return;
        } for (let r of f) {
            let m = meta[r[0]];
            if (!accept(m))
                continue;
            let val = mode === 'stock' ? (metric === 'bytes' ? r[1] : 1) : contribution(r, metric);
            if (mode === 'flow' && !val)
                continue;
            put(bucket(m, rowKey, r[1], depth), s.day, val);
        } });
    let ranked = [...rows.keys()].sort((a, b) => [...rows.get(b).values()].reduce((s, c) => s + c.weight, 0) - [...rows.get(a).values()].reduce((s, c) => s + c.weight, 0) || a.localeCompare(b));
    let totalRows = ranked.length, limit = Number($('limit').value);
    if (limit)
        ranked = ranked.slice(0, limit);
    let val = (r, c) => unknown.has(c) ? null : rows.get(r)?.get(c)?.v || 0;
    let max = ranked.reduce((a, r) => Math.max(a, ...cols.map(c => Math.abs(val(r, c) || 0))), 0);
    return { v, mode, metric, rowKey, colKey, depth, at, cols, ranked, totalRows, val, max, unknown };
}
function color(n, max, signed) { if (n === null)
    return '#32323b'; if (n === 0)
    return '#202b39'; let t = Math.min(1, $('scale').value === 'log' ? Math.log1p(Math.abs(n)) / Math.log1p(max || 1) : Math.abs(n) / (max || 1)); let start = [32, 43, 57], end = signed ? (n < 0 ? [241, 117, 116] : [90, 211, 178]) : [241, 206, 115], mid = [14, 130, 127]; let c = signed ? start.map((x, i) => Math.round(x + (end[i] - x) * t)) : t < .6 ? start.map((x, i) => Math.round(x + (mid[i] - x) * t / .6)) : mid.map((x, i) => Math.round(x + (end[i] - x) * (t - .6) / .4)); return `rgb(${c.join(',')})`; }
const presets = [
    ['Activity', 'folder-activity', 'all', '1', 'log'],
    ['Growth', 'folder-netbytes', 'all', '2', 'log'],
    ['Archive purge', 'folder-deleted', 'archive', '3', 'log'],
    ['Technology', 'folder-ext-bytes', 'active', '2', 'log'],
    ['File granularity', 'folder-size', 'active', '2', 'log'],
    ['Engineering roles', 'kind-activity', 'all', '2', 'row'],
    ['Composition', 'folder-count', 'all', '1', 'log']
];
function applyPreset(p) {
    $('view').value = p[1];
    $('scope').value = p[2];
    $('depth').value = p[3];
    $('scale').value = p[4];
    $('filter').value = '';
    $('limit').value = '30';
    render();
}
for (const p of presets) {
    const b = el('button', p[0]);
    b.dataset.preset = p[1];
    b.addEventListener('click', () => applyPreset(p));
    $('presets').append(b);
}
$('reset').addEventListener('click', () => {
    $('at').value = String(visible.map(s => s.files !== null).lastIndexOf(true));
    $('values').value = 'yes';
    applyPreset(presets[0]);
});
function totalForRow(m, row) {
    if (m.mode === 'stock') {
        const c = m.cols[m.cols.length - 1];
        return m.val(row, c);
    }
    const vals = m.cols.map(c => m.val(row, c)).filter(n => n !== null);
    return vals.length ? vals.reduce((a, n) => a + n, 0) : null;
}
function totalForColumn(m, col) { return m.unknown.has(col) ? null : m.ranked.reduce((a, r) => a + (m.val(r, col) || 0), 0); }
function updateSummary(m) {
    const totals = m.cols.map(c => [c, totalForColumn(m, c)]).filter(x => x[1] !== null);
    const peak = totals.reduce((best, x) => !best || Math.abs(x[1]) > Math.abs(best[1]) ? x : best, null);
    const end = totals.at(-1);
    const items = [['Visible rows', `${m.ranked.length} / ${m.totalRows}`],
        ['Peak cell magnitude', valueLabel(m.max, m.metric)],
        ['Largest shown column', peak ? `${peak[0]} · ${valueLabel(peak[1], m.metric)}` : '—'],
        [m.mode === 'stock' ? 'Last known column' : m.mode === 'flow' ? 'Net / sum of shown cells' : 'Total shown', m.mode === 'stock' ? (end ? valueLabel(end[1], m.metric) : '—') : totals.length ? valueLabel(totals.reduce((a, x) => a + x[1], 0), m.metric) : '—']];
    $('summary').replaceChildren(...items.map(([label, value]) => { const d = el('div'); d.append(el('small', label), el('strong', value)); return d; }));
}
function render() {
    updateKpis();
    current = build();
    const m = current, signed = m.metric === 'net' || m.metric === 'netbytes';
    for (const b of $('presets').children) {
        const p = presets.find(x => x[1] === b.dataset.preset);
        b.setAttribute('aria-pressed', String(p[1] === $('view').value && p[2] === $('scope').value && p[3] === $('depth').value && p[4] === $('scale').value && !$('filter').value));
    }
    $('depth').disabled = m.rowKey !== 'folder' && m.colKey !== 'folder';
    $('description').textContent = m.v[1] + '. ' + (m.mode === 'stock' ? 'End-of-day snapshot totals.' : m.mode === 'flow' ? 'Adjacent daily snapshot differences; unique changed paths, not all edits.' : 'Selected historical snapshot; each file occupies one cell.');
    $('gradient').style.background = signed ? 'linear-gradient(90deg,#f17574,#202b39,#5ad3b2)' : 'linear-gradient(90deg,#202b39,#0e827f,#f1ce73)';
    $('legendlow').textContent = signed ? valueLabel(-m.max, m.metric) : '0';
    $('legendhigh').textContent = valueLabel(m.max, m.metric);
    $('matrixmeta').textContent = `${m.ranked.length}/${m.totalRows} rows · ${m.cols.length} columns · ${$('scale').value === 'row' ? 'row-relative (each row has its own max)' : $('scale').value + ' global scale'}`;
    if ($('scale').value === 'row') {
        $('legendlow').textContent = signed ? '−row max' : '0';
        $('legendhigh').textContent = 'row max';
    }
    updateSummary(m);
    const table = $('matrix'), thead = el('thead'), header = el('tr');
    header.append(el('th', m.rowKey));
    m.cols.forEach(c => header.append(el('th', m.mode === 'cross' ? c : c.slice(5) + (visible.find(s => s.day === c)?.partial ? '*' : ''))));
    header.append(el('th', m.mode === 'stock' ? 'Latest' : 'Total shown'));
    thead.append(header);
    const tbody = el('tbody');
    for (const r of m.ranked) {
        const tr = el('tr'), th = el('th', r);
        th.title = r;
        tr.append(th);
        const rmax = Math.max(...m.cols.map(c => Math.abs(m.val(r, c) || 0)), 0);
        for (const c of m.cols) {
            const n = m.val(r, c), td = el('td'), b = el('button', $('values').value === 'yes' ? valueLabel(n, m.metric, true) : n === null ? '—' : '');
            b.style.background = color(n, $('scale').value === 'row' ? rmax : m.max, signed);
            const brightness = b.style.background.match(/\d+/g)?.map(Number) || [32, 43, 57];
            b.style.color = (brightness[0] * .299 + brightness[1] * .587 + brightness[2] * .114) > 145 ? '#12212a' : '#e4edf5';
            if (n === null)
                b.classList.add('unknown');
            b.title = `${r} × ${c}: ${valueLabel(n, m.metric)}`;
            b.setAttribute('aria-label', b.title);
            b.setAttribute('aria-pressed', 'false');
            b.addEventListener('click', () => { table.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', 'true'); detail(r, c); });
            td.append(b);
            tr.append(td);
        }
        tr.append(el('td', valueLabel(totalForRow(m, r), m.metric, true), 'total'));
        tbody.append(tr);
    }
    if (m.ranked.length) {
        const tr = el('tr');
        tr.append(el('th', 'Visible total'));
        m.cols.forEach(c => tr.append(el('td', valueLabel(totalForColumn(m, c), m.metric, true), 'total')));
        tr.append(el('td', ''));
        tbody.append(tr);
    }
    else {
        const tr = el('tr');
        tr.append(el('td', 'No matching data'));
        tbody.append(tr);
    }
    table.replaceChildren(thead, tbody);
    $('detail').replaceChildren(el('p', 'Select a cell to inspect its contributing paths.', 'muted'));
}
function detail(row, col) { let m = current, i = m.mode === 'cross' ? m.at : visible.findIndex(s => s.day === col), s = visible[i], list = []; let matches = (id, n) => accept(meta[id]) && bucket(meta[id], m.rowKey, n, m.depth) === row && (m.mode !== 'cross' || bucket(meta[id], m.colKey, n, m.depth) === col); if (m.mode === 'flow') {
    for (let e of flows[i] || []) {
        let [id, type, old, n] = e, v = contribution(e, m.metric);
        if (v && matches(id, n))
            list.push({ p: meta[id].p, desc: type, amount: v, metric: m.metric });
    }
}
else
    for (let [id, n] of s?.files || []) {
        if (matches(id, n))
            list.push({ p: meta[id].p, desc: meta[id].kind, amount: n, metric: 'bytes' });
    } list.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.p.localeCompare(b.p)); let container = $('detail'); container.replaceChildren(el('h2', `${row} × ${col}`), el('p', `${valueLabel(m.val(row, col), m.metric)} · ${list.length} contributing paths · ${s?.sha?.slice(0, 12) || 'unknown'}`, 'muted')); if (m.val(row, col) === null) {
    container.append(el('p', 'Historical data unavailable for this interval.', 'muted'));
    return;
} if (!list.length)
    return; let table = el('table'), head = el('tr'); ['Path', 'Role / change', 'Value'].forEach(v => head.append(el('th', v))); table.append(head); for (let x of list.slice(0, 150)) {
    let tr = el('tr');
    tr.append(el('td', x.p), el('td', x.desc), el('td', valueLabel(x.amount, x.metric)));
    table.append(tr);
} container.append(table); if (list.length > 150)
    container.append(el('p', 'Showing largest 150 contributors.', 'muted')); }
function csvCell(x) { let s = String(x ?? ''); if (/^[=+@\-\t\r]/.test(s) && typeof x !== 'number')
    s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; }
$('export').addEventListener('click', () => { let m = current; let csv = [[m.rowKey, ...m.cols], ...m.ranked.map(r => [r, ...m.cols.map(c => m.val(r, c))])].map(r => r.map(csvCell).join(',')).join('\r\n'); let url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); let a = el('a'); a.href = url; a.download = `repo-${m.v[0]}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
for (let id of ['view', 'depth', 'scope', 'scale', 'limit', 'at', 'values'])
    $(id).addEventListener('change', render);
let timer;
$('filter').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 150); });
applyPreset(presets[0]);
