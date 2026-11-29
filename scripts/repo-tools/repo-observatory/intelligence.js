/* global document, setTimeout, clearTimeout, visible, maps, flows, meta, accept, bucket, changes, el, option, valueLabel, fmt, $, render */
// All analyses use the existing committed daily snapshots; no new Git/source scans.
(() => {
    const screens = [
        ['atlas', 'Heatmap atlas'], ['coupling', 'Co-change'], ['churn', 'Hotspots'],
        ['evolution', 'Evolution'], ['anatomy', 'Anatomy'], ['compare', 'Compare']
    ];
    const palette = ['#237f82', '#426baa', '#8b67ad', '#a47837', '#527f50', '#a35f76', '#477a99', '#64748b', '#807253'];
    const known = visible.map((s, i) => s.files === null ? -1 : i).filter(i => i >= 0);
    let screen = 'atlas', from = known[0] ?? -1, to = known.at(-1) ?? -1;
    let metric = 'bytes', normalize = false, grouping = 'folder', treePath = '';
    const group = id => bucket(meta[id], 'folder', 0, Number($('depth').value));
    const selected = id => accept(meta[id]);
    const amount = r => metric === 'bytes' ? r[1] : 1;
    const label = v => valueLabel(v, metric);
    const day = i => visible[i]?.day || 'Unavailable';
    const filtered = i => (visible[i]?.files || []).filter(r => selected(r[0]));
    const intervals = () => flows.map((f, i) => ({f, i})).filter(({f, i}) => f !== null && i > from && i <= to);
    const chart = () => $('intel-chart');
    function details(title, lines) {
        $('intel-detail').replaceChildren(el('h2', title), ...lines);
    }
    function stats(items) {
        $('intel-summary').replaceChildren(...items.map(([name, value]) => {
            const d = el('div'); d.append(el('small', name), el('strong', value)); return d;
        }));
    }
    function table(headers, rows) {
        const t = el('table', undefined, 'detail-table'), h = el('thead'), tr = el('tr');
        headers.forEach(x => tr.append(el('th', x))); h.append(tr); t.append(h);
        const body = el('tbody');
        for (const row of rows) {
            const r = el('tr');
            for (const x of row) { const td = el('td'); if (typeof x === 'object') td.append(x); else td.textContent = x; r.append(td); }
            body.append(r);
        }
        t.append(body); const wrap = el('div', undefined, 'chart-wrap'); wrap.append(t); return wrap;
    }
    function action(name, cb) { const b = el('button', name); b.addEventListener('click', cb); return b; }
    function control(name, choices, value, cb) {
        const wrap = el('label', undefined, 'control'), text = el('span', name), sel = el('select');
        sel.setAttribute('aria-label', name); choices.forEach(([v, n]) => option(sel, v, n)); sel.value = String(value);
        sel.addEventListener('change', () => { cb(sel.value); draw(); }); wrap.append(text, sel); $('intel-controls').append(wrap);
    }
    function dates() {
        const opts = known.map(i => [i, day(i) + (visible[i].partial ? ' (partial)' : '')]);
        control('From snapshot', opts, from, v => { from = Number(v); if (from > to) to = from; });
        control('To snapshot', opts, to, v => { to = Number(v); if (to < from) from = to; });
    }
    function metricControl() { control('Measure', [['bytes', 'Content bytes'], ['count', 'File count']], metric, v => { metric = v; }); }
    function setHeader(title, description) { $('intel-title').textContent = title; $('intel-description').textContent = description; }
    function svg(tag, attrs = {}, text) {
        const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        if (text !== undefined) n.textContent = text; return n;
    }
    function plot(w, h, title) { return svg('svg', {viewBox: `0 0 ${w} ${h}`, class: 'plot', role: 'group', 'aria-label': title}); }
    function interactive(n, description, cb) {
        n.append(svg('title', {}, description)); n.setAttribute('tabindex', '0'); n.setAttribute('role', 'button'); n.setAttribute('aria-label', description);
        n.addEventListener('click', cb); n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cb(); } });
    }
    function showChanges(items, title) {
        const sorted = [...items].sort((a, b) => Math.abs(b[3] - b[2]) - Math.abs(a[3] - a[2]) || meta[a[0]].p.localeCompare(meta[b[0]].p));
        details(title, [el('p', `${fmt(items.length)} paths; up to 150 largest byte differences shown.`, 'muted'), table(['Path', 'Change', 'Before', 'After', 'Net'], sorted.slice(0, 150).map(([id, type, a, b]) => [meta[id].p, type, valueLabel(a, 'bytes'), valueLabel(b, 'bytes'), valueLabel(b-a, 'netbytes')]))]);
    }
    function coupling() {
        setHeader('Co-change matrix', 'Jaccard overlap: days both folders changed / days either changed. A daily association, not a dependency or causation measure.'); dates();
        const days = intervals(), groups = new Map();
        for (const {f, i} of days) for (const [id] of f) if (selected(id)) {
            const g = group(id); if (!groups.has(g)) groups.set(g, new Set()); groups.get(g).add(i);
        }
        const all = [...groups].sort((a,b) => b[1].size-a[1].size || a[0].localeCompare(b[0]));
        const limit = Number($('limit').value) || 60, entries = all.slice(0, Math.min(limit,60));
        stats([['Known intervals', fmt(days.length)], ['Active folders', fmt(all.length)], ['Matrix folders', fmt(entries.length)], ['Range', `${day(from)} / ${day(to)}`]]);
        if (!entries.length) return chart().append(el('p', 'No matching changes in comparable intervals.', 'muted'));
        const t = el('table'), h = el('thead'), tr = el('tr'); tr.append(el('th', 'Folder / overlap')); entries.forEach(([g]) => { const th=el('th',g); th.title=g; tr.append(th); }); h.append(tr); t.append(h);
        const body = el('tbody');
        for (const [g,a] of entries) {
            const row=el('tr'); row.append(el('th',g));
            for (const [other,b] of entries) {
                const both=[...a].filter(i=>b.has(i)), union=a.size+b.size-both.length, v=both.length/union;
                const btn=action(`${Math.round(v*100)}%`,()=>details(`${g} × ${other}`, [el('p', `${both.length} shared days / ${union} either-active days · ${a.size} and ${b.size} individual active days.`, 'muted'), table(['Day','Folder A changed paths','Folder B changed paths'],both.map(i=>[day(i),fmt(flows[i].filter(([id])=>selected(id)&&group(id)===g).length),fmt(flows[i].filter(([id])=>selected(id)&&group(id)===other).length)]))]));
                btn.style.background=`rgb(${Math.round(32+45*v)},${Math.round(43+145*v)},${Math.round(57+100*v)})`; btn.style.color=v>.7?'#101820':'#e7eff8'; btn.title=`${g} × ${other}: ${both.length}/${union} days`; const td=el('td'); td.append(btn); row.append(td);
            }
            body.append(row);
        }
        t.append(body); const wrap=el('div',undefined,'chart-wrap'); wrap.append(t); chart().append(wrap);
    }
    function churn() {
        setHeader('Size × churn hotspots', 'Each surviving path at the end snapshot; churn is the number of observed daily intervals in which its path changed. Size uses a logarithmic axis.'); dates();
        const days=intervals(), counts=new Map();
        for (const {f,i} of days) for (const [id,type] of f) if (selected(id)) { if (!counts.has(id)) counts.set(id,[]); counts.get(id).push([i,type]); }
        const rows=filtered(to).map(([id,n])=>({id,n,events:counts.get(id)||[]}));
        const ranked=[...rows].sort((a,b)=>b.events.length-a.events.length||b.n-a.n||a.id-b.id);
        stats([['Surviving paths',fmt(rows.length)],['Changed survivors',fmt(rows.filter(r=>r.events.length).length)],['Known intervals',fmt(days.length)],['Maximum churn',fmt(ranked[0]?.events.length||0)]]);
        if (!rows.length) return chart().append(el('p','No matching files.','muted'));
        const w=900,h=320,l=60,r=870,t=20,b=270,maxSize=rows.reduce((m,x)=>Math.max(m,x.n),1), maxY=Math.max(1,ranked[0].events.length);
        const s=plot(w,h,'Size and daily churn scatter plot');
        for(let i=0;i<=4;i++){const y=b-(b-t)*i/4; s.append(svg('line',{x1:l,y1:y,x2:r,y2:y,stroke:'#283747'}),svg('text',{x:l-8,y:y+4,'text-anchor':'end'},String(Math.round(maxY*i/4))));}
        for(let i=0;i<=4;i++){const x=l+(r-l)*i/4; s.append(svg('text',{x,y:b+18,'text-anchor':'middle'},valueLabel(Math.round(Math.expm1(Math.log1p(maxSize)*i/4)),'bytes',true)));}
        s.append(svg('text',{x:(l+r)/2,y:310,'text-anchor':'middle'},'Blob size (log scale) →'),svg('text',{x:10,y:12},'Changed intervals'));
        const inspect = x => details(meta[x.id].p,[el('p',`${valueLabel(x.n,'bytes')} · ${x.events.length} changed intervals · ${meta[x.id].kind}`,'muted'),table(['Day','Change'],x.events.map(([i,type])=>[day(i),type]))]);
        // Stable points may overlap; the complete ranked table below remains the exact view.
        // Draw at most 3000 points, with all highest-churn paths first.
        for(const x of ranked.slice(0,3000).reverse()) {const cx=l+(r-l)*Math.log1p(x.n)/Math.log1p(maxSize),cy=b-(b-t)*x.events.length/maxY; const n=svg('circle',{cx,cy,r:x.events.length?3.8:2.2,fill:x.events.length?'#6ee7ce':'#71859a',opacity:x.events.length?.72:.35}); interactive(n,`${meta[x.id].p}: ${x.events.length} days`,()=>inspect(x));s.append(n);}
        const wrap=el('div',undefined,'chart-wrap');wrap.append(s);chart().append(wrap,el('p',`Scatter shows ${Math.min(rows.length,3000)} paths, prioritized by churn and size; overlapping points are possible. Ranked list shows top 100.`, 'muted'),table(['Path','Role','Size','Changed days'],ranked.slice(0,100).map(x=>[action(meta[x.id].p,()=>inspect(x)),meta[x.id].kind,valueLabel(x.n,'bytes'),fmt(x.events.length)])));
    }
    function evolution() {
        setHeader('Historical composition','Stacked snapshot bars show absolute size/count or proportion. Top eight categories by maximum stock, remainder grouped as Other; missing snapshots stay blank.'); dates(); metricControl();
        control('Group by',[['folder','Top-level folder'],['kind','File role'],['ext','Extension']],grouping,v=>{grouping=v;}); control('Scale',[['absolute','Absolute'],['share','Percent of snapshot']],normalize?'share':'absolute',v=>{normalize=v==='share';});
        const points=[], peaks=new Map();
        for(let i=from;i<=to;i++){if(!visible[i]||visible[i].files===null){points.push({i,values:null});continue;} const values=new Map();for(const r of filtered(i)){const g=bucket(meta[r[0]],grouping,r[1],1);values.set(g,(values.get(g)||0)+amount(r));} for(const [g,v] of values)peaks.set(g,Math.max(peaks.get(g)||0,v));points.push({i,values});}
        const names=[...peaks].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,8).map(x=>x[0]);
        const other=peaks.size>names.length;const labels=[...names,...(other?['Other categories']:[])];
        const total=p=>p.values?[...p.values.values()].reduce((a,b)=>a+b,0):null;
        const values=p=>p.values?[...names.map(n=>p.values.get(n)||0),...(other?[total(p)-names.reduce((a,n)=>a+(p.values.get(n)||0),0)]:[])]:null;
        const peak=Math.max(0,...points.map(p=>total(p)||0)), max=Math.max(1,peak);stats([['First snapshot',label(total(points[0]))],['Last snapshot',label(total(points.at(-1)))],['Peak total',label(peak)],['Known snapshots',fmt(points.filter(p=>p.values).length)]]);
        const w=900,h=330,l=60,r=880,t=14,b=275,s=plot(w,h,'Stacked historical composition'),step=(r-l)/Math.max(1,points.length);
        for(let i=0;i<=4;i++){const y=b-(b-t)*i/4;s.append(svg('line',{x1:l,y1:y,x2:r,y2:y,stroke:'#283747'}),svg('text',{x:l-8,y:y+4,'text-anchor':'end'},normalize?`${i*25}%`:valueLabel(Math.round(max*i/4),metric,true)));}
        for(const [j,p] of points.entries()){const vals=values(p);let y=b;const x=l+j*step; if(vals){for(const [k,v] of vals.entries()){const height=(b-t)*v/(normalize?(total(p)||1):max);if(height<=0)continue; y-=height;const rect=svg('rect',{x:x+step*.12,y,width:step*.76,height,fill:palette[k]});interactive(rect,`${day(p.i)} · ${labels[k]} · ${label(v)}`,()=>details(day(p.i),[table(['Category','Value','Share'],vals.map((n,k)=>[labels[k],label(n),total(p)?`${(100*n/total(p)).toFixed(1)}%`:'—']))]));s.append(rect);}}else{s.append(svg('rect',{x:x+step*.1,y:t,width:step*.8,height:b-t,fill:'#283747',opacity:.5}));}if(j===0||j===points.length-1||j%Math.ceil(points.length/8)===0)s.append(svg('text',{x:x+step/2,y:b+18,'text-anchor':'middle'},day(p.i).slice(5)));}
        const legend=el('div',undefined,'chart-legend');labels.forEach((n,i)=>{const item=el('span'),sw=el('span',undefined,'swatch');sw.style.background=palette[i];item.append(sw,document.createTextNode(n));legend.append(item);});const wrap=el('div',undefined,'chart-wrap');wrap.append(s);chart().append(legend,wrap);
    }
    function splitTiles(items, x,y,w,h,drawTile) {
        if(!items.length)return;if(items.length===1){drawTile(items[0],x,y,w,h);return;}
        const total=items.reduce((a,b)=>a+b.weight,0);let sum=0,i=0;while(i<items.length-1&&(i===0||sum<total/2)){sum+=items[i++].weight;}
        const ratio=sum/total;if(w>=h){splitTiles(items.slice(0,i),x,y,w*ratio,h,drawTile);splitTiles(items.slice(i),x+w*ratio,y,w*(1-ratio),h,drawTile);}else{splitTiles(items.slice(0,i),x,y,w,h*ratio,drawTile);splitTiles(items.slice(i),x,y+h*ratio,w,h*(1-ratio),drawTile);}
    }
    function anatomy() {
        setHeader('Repository anatomy','Drill into a folder; each rectangle represents a child folder or file, area proportional to the selected measure. Zero-byte files have no area but remain in the table.'); metricControl();
        const at=Number($('at').value), rows=filtered(at), prefix=treePath?treePath+'/':'', groups=new Map();
        for(const r of rows){const p=meta[r[0]].p;if(!p.startsWith(prefix))continue;const rest=p.slice(prefix.length),slash=rest.indexOf('/'),folder=slash>=0,name=folder?rest.slice(0,slash):rest;const key=(folder?'d:':'f:')+name;if(!groups.has(key))groups.set(key,{name,folder,path:prefix+name,weight:0,count:0,bytes:0});const g=groups.get(key);g.weight+=amount(r);g.count++;g.bytes+=r[1];}
        const entries=[...groups.values()].sort((a,b)=>b.weight-a.weight||a.name.localeCompare(b.name));const total=entries.reduce((a,b)=>a+b.weight,0);
        stats([['Snapshot',day(at)],['Location',treePath||'(root)'],['Children',fmt(entries.length)],['Total',label(total)]]);
        const nav=el('div',undefined,'viewbar');nav.append(action('Root',()=>{treePath='';draw();}),action('Up one level',()=>{treePath=treePath.split('/').slice(0,-1).join('/');draw();}));chart().append(nav);
        const tilemap=el('div',undefined,'tilemap');const inspect=g=>{if(g.folder){treePath=g.path;draw();}else details(g.path,[el('p',`${valueLabel(g.bytes,'bytes')} · ${meta.find(m=>m.p===g.path)?.kind||''}`,'muted')]);};
        splitTiles(entries.filter(e=>e.weight>0),0,0,100,100,(g,x,y,w,h)=>{const b=action('',()=>inspect(g));b.className='tile';Object.assign(b.style,{left:`${x}%`,top:`${y}%`,width:`${w}%`,height:`${h}%`,background:palette[entries.indexOf(g)%palette.length]});b.title=`${g.path}: ${label(g.weight)}`;b.setAttribute('aria-label',b.title);if(w>5&&h>5)b.append(el('strong',g.name+(g.folder?'/':'')),el('span',label(g.weight)));tilemap.append(b);});chart().append(tilemap,table(['Child','Files','Content','Share'],entries.map(g=>[action(g.name+(g.folder?'/':''),()=>inspect(g)),fmt(g.count),valueLabel(g.bytes,'bytes'),total?`${(g.weight/total*100).toFixed(1)}%`:'—'])));
    }
    function compare() {
        setHeader('Snapshot comparison','Exact endpoint differences between two committed snapshots. Intermediate changes that cancel are invisible; rename = removal + addition.');dates();
        const a=filtered(from),b=filtered(to),delta=changes(maps[from+1],maps[to+1]);if(delta===null)return chart().append(el('p','Comparison unavailable.','muted'));
        const items=delta.filter(([id])=>selected(id)), groups=new Map();const get=id=>{const key=group(id);if(!groups.has(key))groups.set(key,{key,a:0,b:0,ab:0,bb:0,added:0,deleted:0,modified:0,items:[]});return groups.get(key);};
        for(const [id,n] of a){const g=get(id);g.a++;g.ab+=n;}for(const [id,n] of b){const g=get(id);g.b++;g.bb+=n;}for(const e of items){const g=get(e[0]);g[e[1]]++;g.items.push(e);}
        const sum=rows=>rows.reduce((s,r)=>s+r[1],0);stats([['Paths',`${fmt(a.length)} → ${fmt(b.length)}`],['Net content',valueLabel(sum(b)-sum(a),'netbytes')],['Changed paths',fmt(items.length)],['Range',`${day(from)} / ${day(to)}`]]);
        const ranked=[...groups.values()].sort((a,b)=>b.items.length-a.items.length||a.key.localeCompare(b.key));chart().append(table(['Folder','Before','After','Added','Deleted','Modified','Net bytes'],ranked.map(g=>[action(g.key,()=>showChanges(g.items,g.key)),fmt(g.a),fmt(g.b),fmt(g.added),fmt(g.deleted),fmt(g.modified),valueLabel(g.bb-g.ab,'netbytes')])));showChanges(items,'All changed paths');
    }
    const views={coupling,churn,evolution,anatomy,compare};
    function draw(){if(screen==='atlas')return;$('intel-controls').replaceChildren();$('intel-summary').replaceChildren();chart().replaceChildren();$('intel-detail').replaceChildren();if(!known.length){chart().append(el('p','No available snapshots.','muted'));return;}views[screen]();}
    function switchScreen(id){screen=id;treePath='';const atlas=id==='atlas';$('atlas-picker').hidden=!atlas;$('atlas-body').hidden=!atlas;$('intelligence').hidden=atlas;$('export').hidden=!atlas;$('description').hidden=!atlas;for(const [controlId,show] of [['scale',atlas],['values',atlas],['limit',atlas||id==='coupling'],['at',atlas||id==='anatomy'],['depth',atlas||id==='coupling'||id==='compare']])$(controlId).parentElement.hidden=!show;for(const n of $('screens').children)n.setAttribute('aria-pressed',String(n.dataset.screen===id));if(atlas)render();else{$('depth').disabled=false;draw();}}
    for(const [id,name] of screens){const b=action(name,()=>switchScreen(id));b.dataset.screen=id;$('screens').append(b);}
    for(const id of ['scope','depth','at','limit'])$(id).addEventListener('change',()=>{if(screen!=='atlas'){$('depth').disabled=false;treePath='';draw();}});
    let timer; $('filter').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{if(screen!=='atlas'){treePath='';draw();}},160);});
    $('reset').addEventListener('click',()=>{from=known[0]??-1;to=known.at(-1)??-1;metric='bytes';normalize=false;grouping='folder';treePath='';if(screen!=='atlas'){$('depth').disabled=false;draw();}});
    switchScreen('atlas');
})();
