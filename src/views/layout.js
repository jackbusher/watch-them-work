import { esc } from '../helpers.js';

const CSS = `
  :root { color-scheme: light dark; --fg:#111; --muted:#666; --border:#e5e5e5; --bg:#fafafa; --accent:#c0392b; }
  @media (prefers-color-scheme: dark) {
    :root { --fg:#eee; --muted:#aaa; --border:#333; --bg:#1a1a1a; --accent:#ff6b5c; }
    body { background: #111; }
  }
  * { box-sizing: border-box; }
  body { font: 15px/1.5 -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif;
         color: var(--fg); max-width: 960px; margin: 0 auto; padding: 2rem 1.25rem; }
  .site-header { display: flex; align-items: baseline; gap: 1.25rem; flex-wrap: wrap;
                 margin-bottom: 2rem; padding-bottom: .85rem; border-bottom: 1px solid var(--border); }
  .site-brand { font-size: 1.05rem; font-weight: 600; color: var(--fg); text-decoration: none; letter-spacing: -.01em; }
  .site-brand:hover { color: var(--accent); }
  .site-nav { display: flex; gap: 1.1rem; font-size: .88rem; margin-left: auto; flex-wrap: wrap; }
  .site-nav a { color: var(--muted); text-decoration: none; padding: .15rem 0; border-bottom: 1px dotted transparent; }
  .site-nav a:hover { color: var(--fg); border-bottom-color: var(--fg); }
  .breadcrumb { color: var(--muted); font-size: .82rem; margin: -.25rem 0 1rem; }
  .breadcrumb a { color: var(--muted); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .breadcrumb a:hover { color: var(--fg); border-bottom-color: var(--fg); }
  .breadcrumb .sep { margin: 0 .35rem; opacity: .5; }
  h2 { font-size: 1rem; font-weight: 600; margin: 1.75rem 0 .5rem; letter-spacing: .01em; }
  h2 .subtle { color: var(--muted); font-weight: 400; margin-left: .5rem; }
  .card { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
  .big { font-size: 1.5rem; font-weight: 600; }
  .muted { color: var(--muted); }
  .stats { display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
  .stat { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: .75rem 1rem; }
  .stat .label { font-size: .75rem; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
  .stat .value { font-size: 1.35rem; font-weight: 600; margin-top: .2rem; }
  table { width: 100%; border-collapse: collapse; font-size: .9rem; }
  th, td { text-align: left; padding: .4rem .5rem; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { color: var(--muted); font-weight: 500; font-size: .75rem; text-transform: uppercase; letter-spacing: .05em; }
  td.date, td.dept, td.pos, td.outcome { white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--muted); }
  td.text { word-break: break-word; }
  td.action { color: var(--muted); font-size: .85rem; }
  table.votes { table-layout: fixed; }
  table.votes td.date { width: 6.5rem; }
  table.votes td.pos  { width: 3rem; }
  table.votes td.action { width: 11rem; }
  table.votes td.outcome { width: 5rem; }
  .bill-title { font-weight: 500; }
  .vote-row a.source { color: var(--muted); text-decoration: none; font-size: .75rem; }
  .vote-row a.source:hover { color: var(--fg); }
  .pq-list { list-style: none; padding: 0; margin: 0; }
  .pq-list li { padding: .75rem 0; border-bottom: 1px solid var(--border); display: grid; grid-template-columns: auto auto 1fr; gap: .75rem; align-items: baseline; }
  .pq-list li:last-child { border-bottom: none; }
  .pq-list .date { color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; font-size: .85rem; }
  .pq-list .dept { color: var(--muted); font-size: .8rem; text-transform: uppercase; letter-spacing: .03em; white-space: nowrap; }
  .pq-list .text { word-break: break-word; }
  table.compare { table-layout: fixed; }
  table.compare td, table.compare th { padding: .55rem .5rem; }
  table.compare td.name { font-weight: 500; }
  table.compare td.num { font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
  table.compare th.num { text-align: right; }
  .bar { background: var(--border); height: .4rem; border-radius: 2px; margin-top: .2rem; overflow: hidden; }
  .bar-fill { background: #3b82c4; height: 100%; border-radius: 2px; }
  @media (prefers-color-scheme: dark) { .bar-fill { background: #5aa3e0; } }
  .chip { display:inline-block; padding:.05rem .4rem; border-radius:4px; background:var(--bg); border:1px solid var(--border); font-size:.75rem; color:var(--muted); margin-right:.3rem; }
  .index-group h3 a { text-decoration: none; color: inherit; }
  .index-group h3 a:hover { color: var(--fg); }
  .committee-list { list-style: none; padding: 0; margin: 0; }
  .committee-list li { padding: .4rem .75rem; border-left: 2px solid var(--border); margin-bottom: .35rem; background: var(--bg); border-radius: 0 4px 4px 0; }
  .committee-list .role { color: var(--muted); font-size: .85rem; }
  .interests { display: grid; gap: .75rem; }
  .interest-group { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: .75rem 1rem; }
  .interest-label { font-size: .7rem; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; font-weight: 600; margin-bottom: .4rem; }
  .interest-group ul { list-style: none; margin: 0; padding: 0; }
  .interest-group li { padding: .25rem 0; border-bottom: 1px dotted var(--border); line-height: 1.45; }
  .interest-group li:last-child { border-bottom: none; }
  .alignments { display: grid; gap: .85rem; }
  .alignment { border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 6px; padding: .75rem 1rem; background: var(--bg); }
  .alignment-label { font-weight: 600; font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); margin-bottom: .4rem; }
  .alignment-interests { list-style: none; padding: 0; margin: 0 0 .7rem; font-size: .9rem; line-height: 1.45; }
  .alignment-interests li { padding: .15rem 0; }
  .alignment-interests li::before { content: '▸ '; color: var(--muted); }
  .alignment-votes-head { font-size: .75rem; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; margin-top: .5rem; margin-bottom: .25rem; }
  .alignment-bills { list-style: none; padding: 0; margin: 0; font-size: .88rem; line-height: 1.55; }
  .alignment-bills li { padding: .2rem 0; border-bottom: 1px dotted var(--border); }
  .alignment-bills li:last-child { border-bottom: none; }
  .search { width: 100%; padding: .7rem .9rem; font-size: 1rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); margin-bottom: 1.5rem; font-family: inherit; }
  .search:focus { outline: none; border-color: var(--accent); }
  .finds { display: grid; gap: .85rem; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); margin-bottom: 2rem; }
  .find { background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: .7rem .85rem; }
  .find-title { font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; font-weight: 600; color: var(--muted); margin-bottom: .5rem; display:flex; justify-content: space-between; align-items: baseline; }
  .find-title .count { background: var(--border); color: var(--fg); padding: .05rem .45rem; border-radius: 10px; font-size: .7rem; font-weight: 500; }
  .find-list { display: flex; flex-wrap: wrap; gap: .35rem .5rem; font-size: .85rem; line-height: 1.6; }
  .td-chip { white-space: nowrap; }
  .td-chip a { color: var(--fg); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .td-chip a:hover { border-bottom-color: var(--fg); }
  .td-chip .muted { font-size: .75rem; }
  .find-note { font-size: .72rem; color: var(--muted); line-height: 1.4; margin-top: .5rem; padding-top: .5rem; border-top: 1px dotted var(--border); font-style: italic; }
  .bill-chip { display: inline-block; margin-left: .4rem; padding: .05rem .4rem; border-radius: 3px; background: var(--border); color: var(--fg); font-size: .72rem; text-decoration: none; white-space: nowrap; vertical-align: middle; }
  .bill-chip:hover { background: var(--accent); color: white; }
  .lobbying { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 1rem; }
  @media (max-width: 640px) { .lobbying { grid-template-columns: 1fr; } }

  /* Hot-topic cards on the index */
  .topic-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: .9rem; margin-bottom: 2rem; }
  .topic-card { display: block; padding: 1rem 1.1rem; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; text-decoration: none; color: inherit; transition: border-color .15s; }
  .topic-card:hover { border-color: var(--accent); }
  .topic-card-title { font-weight: 600; font-size: 1rem; margin-bottom: .2rem; }
  .topic-card-desc  { color: var(--muted); font-size: .85rem; line-height: 1.4; margin-bottom: .75rem; }
  .topic-card-stats { display: grid; gap: .3rem; font-size: .85rem; }
  .topic-card-stats > div { display: grid; grid-template-columns: 3.5rem 1fr auto; gap: .4rem; align-items: baseline; }
  .topic-stat-n { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; }
  .topic-stat-l { color: var(--muted); font-size: .85rem; }
  .topic-stat-r { color: var(--accent); font-size: .78rem; font-variant-numeric: tabular-nums; }
  .topic-card-lobbyists { margin-top: .7rem; padding-top: .7rem; border-top: 1px dotted var(--border); font-size: .78rem; color: var(--muted); line-height: 1.5; }
  .topic-card-lobbyists .topic-stat-l { display: block; font-size: .7rem; text-transform: uppercase; letter-spacing: .04em; margin-bottom: .2rem; }
  .lob-col { background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: .75rem 1rem; }
  .lob-label { font-size: .7rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); font-weight: 600; margin-bottom: .5rem; }
  .lob-list { list-style: none; padding: 0; margin: 0; font-size: .88rem; line-height: 1.6; }
  .lob-list li { display: flex; justify-content: space-between; gap: 1rem; padding: .2rem 0; border-bottom: 1px dotted var(--border); }
  .lob-list li:last-child { border-bottom: none; }
  .lob-list .muted { font-size: .8rem; font-variant-numeric: tabular-nums; }
  /* Lobbying rows in the recent list may carry merged policy-area strings
     that are too wide for a single-line nowrap cell — allow wrapping. */
  .card .pq-list .dept { white-space: normal; max-width: 14rem; }
  .pos-ta  { color: #1b7a3a; font-weight: 600; }
  .pos-nil { color: #b33131; font-weight: 600; }
  .pos-staon { color: #7a5c1b; font-weight: 600; }
  .dissent { color: var(--accent); font-weight: 600; }

  /* TD page — structured view */
  .td-name { font-size: 1.5rem; margin: .2rem 0 .15rem; font-weight: 600; }
  .td-headline { margin: 0 0 .65rem; font-size: 1rem; color: var(--fg); }
  .td-headline a { color: inherit; border-bottom: 1px dotted var(--border); text-decoration: none; }
  .td-committees { display: flex; flex-wrap: wrap; gap: .35rem; margin-bottom: 1rem; }
  .committee-chip { background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: .2rem .55rem; font-size: .82rem; line-height: 1.3; }

  .td-keystats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: .75rem; margin: 1.1rem 0 1.25rem; padding: 1rem 1.1rem; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; }
  .td-keystats > div { display: flex; flex-direction: column; gap: .15rem; }
  .keystat-n { font-size: 1.45rem; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.1; }
  .keystat-l { color: var(--muted); font-size: .78rem; text-transform: uppercase; letter-spacing: .04em; }

  .td-section { margin: 2rem 0; padding-left: .85rem; border-left: 3px solid var(--border); }
  .td-section-lobby { border-left-color: #c0392b; }
  .td-section-pq    { border-left-color: #2e6ea1; }
  .td-section-vote  { border-left-color: #1b7a3a; }
  .td-section-h { font-size: 1rem; margin: 0 0 .75rem; font-weight: 600; display: flex; flex-wrap: wrap; align-items: baseline; gap: .4rem; }
  .wk-kind-vote { background: #1b7a3a; color: white; display: inline-block; padding: .15rem .5rem; border-radius: 3px; font-size: .75rem; text-transform: uppercase; letter-spacing: .05em; font-weight: 600; }

  .td-area-rail { display: flex; flex-wrap: wrap; gap: .3rem .4rem; margin-bottom: .9rem; }
  .td-area-pill { display: inline-block; padding: .15rem .55rem; background: var(--bg); border: 1px solid var(--border); border-radius: 12px; font-size: .78rem; color: var(--fg); text-decoration: none; }
  .td-area-pill:hover { border-color: var(--accent); color: var(--accent); }

  .td-lobbyist-list { list-style: none; padding: 0; margin: 0; }
  .td-lobbyist-list > li { border-bottom: 1px dotted var(--border); }
  .td-lobbyist-list > li:last-child { border-bottom: none; }
  .td-lobbyist-list summary { cursor: pointer; padding: .55rem 0; display: flex; align-items: baseline; gap: .55rem; list-style: none; flex-wrap: wrap; }
  .td-lobbyist-list summary::-webkit-details-marker { display: none; }
  .td-lobbyist-list summary::before { content: '▸'; color: var(--muted); font-size: .75rem; display: inline-block; transition: transform .15s; }
  .td-lobbyist-list details[open] > summary::before { transform: rotate(90deg); }
  .lobbyist-name { font-weight: 500; }
  .lobbyist-count { font-size: .82rem; margin-left: auto; font-variant-numeric: tabular-nums; }
  .agency-pill { display: inline-block; padding: .05rem .4rem; background: rgba(192,57,43,.12); color: #c0392b; font-size: .65rem; font-weight: 700; letter-spacing: .05em; border-radius: 3px; }
  .lobbyist-subjects { list-style: none; padding: .15rem 0 .7rem .85rem; margin: 0; border-left: 1px dotted var(--border); }
  .lobbyist-subjects li { padding: .22rem 0; font-size: .85rem; line-height: 1.45; color: var(--muted); display: grid; grid-template-columns: 5rem 1fr; gap: .5rem; }
  .lobbyist-subjects li span:first-child { color: var(--muted); font-variant-numeric: tabular-nums; font-size: .78rem; }
  .lobbyist-subjects li span:last-child { color: var(--fg); }

  .td-dissents { margin: .6rem 0 1rem; padding: .6rem .85rem; background: rgba(192,57,43,.05); border: 1px solid rgba(192,57,43,.25); border-radius: 6px; }
  .td-dissents > summary { cursor: pointer; font-size: .9rem; }
  .td-dissent-list { list-style: none; padding: 0; margin: .5rem 0 0; }
  .td-dissent-list li { padding: .25rem 0; font-size: .88rem; line-height: 1.5; }
  .td-dissent-list .wk-date { margin-right: .4rem; }

  .td-votes { display: flex; flex-direction: column; gap: .75rem; }

  .td-summary { color: var(--muted); font-size: .9rem; margin: .1rem 0 1.5rem; line-height: 1.7; }
  .td-summary a { color: inherit; border-bottom: 1px dotted var(--border); text-decoration: none; }
  .view-switch { margin: .25rem 0 1.25rem; font-size: .85rem; }
  .view-switch a { color: var(--muted); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .view-switch-inline { color: var(--muted); text-decoration: none; border-bottom: 1px dotted var(--border); font-size: .85rem; margin-left: .75rem; }
  .topic-bar { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; margin: 0 0 1rem; padding-bottom: 1rem; border-bottom: 1px solid var(--border); }
  .topic-bar .chip { display: inline-block; padding: .3rem .7rem; border-radius: 14px; background: var(--bg); border: 1px solid var(--border); color: var(--fg); text-decoration: none; font-size: .82rem; line-height: 1.2; }
  .topic-bar .chip:hover { border-color: var(--accent); color: var(--accent); }
  .topic-bar .chip.active { background: var(--accent); color: white; border-color: var(--accent); }
  .topic-bar .chip.active .chip-n { background: rgba(255,255,255,.25); color: white; }
  .topic-bar .chip-n { display: inline-block; background: var(--border); color: var(--muted); font-size: .7rem; padding: 0 .35rem; border-radius: 8px; margin-left: .25rem; font-variant-numeric: tabular-nums; }
  .chip-form { display: inline-flex; align-items: center; margin-left: auto; }
  .chip-input { padding: .35rem .6rem; border: 1px solid var(--border); border-radius: 14px; background: var(--bg); color: var(--fg); font-size: .82rem; font-family: inherit; min-width: 10rem; }
  .chip-input:focus { outline: none; border-color: var(--accent); }
  .tl-headline-meta { color: var(--muted); font-size: .85rem; margin: 0 0 1rem; }
  .tl-headline-meta strong { color: var(--fg); }
  .timeline { list-style: none; padding: 0; margin: 0; }
  .tl { display: grid; grid-template-columns: 5.5rem 4rem 1fr; gap: .75rem; padding: .8rem 0 .9rem; border-bottom: 1px dotted var(--border); align-items: start; }
  .tl:last-child { border-bottom: none; }
  .tl-date { font-variant-numeric: tabular-nums; color: var(--muted); font-size: .8rem; text-align: right; padding-top: .15rem; white-space: nowrap; }
  .tl-kind { font-size: .62rem; font-weight: 700; letter-spacing: .08em; padding: .2rem 0; text-align: center; border-radius: 3px; color: white; background: var(--muted); align-self: start; margin-top: .1rem; }
  .tl-lobby .tl-kind { background: #c0392b; }
  .tl-pq    .tl-kind { background: #2e6ea1; }
  .tl-vote  .tl-kind { background: #1b7a3a; }
  .tl-body { min-width: 0; }
  .tl-headline { line-height: 1.35; margin-bottom: .2rem; word-break: break-word; }
  .tl-detail   { color: var(--muted); font-size: .88rem; line-height: 1.45; word-break: break-word; }
  .tl-detail.muted { color: var(--muted); }
  .tl-tag { display: inline-block; padding: .05rem .4rem; border-radius: 3px; background: var(--border); font-size: .7rem; color: var(--muted); margin-left: .3rem; vertical-align: middle; }
  .tl-subjects { list-style: none; padding: 0; margin: .3rem 0 0; font-size: .88rem; line-height: 1.5; color: var(--muted); }
  .tl-subjects li { padding: .1rem 0 .1rem .8rem; position: relative; }
  .tl-subjects li::before { content: '·'; position: absolute; left: .15rem; color: var(--muted); }

  /* Weekly digest */
  .wk-header { padding-bottom: 1rem; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem; }
  .wk-header h2 { margin: 0 0 .3rem; }
  .wk-nav { display: flex; gap: 1.5rem; margin-top: .75rem; font-size: .85rem; }
  .wk-nav a { color: var(--muted); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .wk-nav a:hover { color: var(--fg); border-bottom-color: var(--fg); }
  .wk-td { padding: 1.25rem 0; border-bottom: 1px solid var(--border); }
  .wk-td:last-child { border-bottom: none; }
  .wk-td-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: .5rem; margin-bottom: .75rem; }
  .wk-td-head a { color: var(--fg); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .wk-td-stats { margin-left: auto; color: var(--muted); font-size: .85rem; }
  .wk-quiet { font-style: italic; margin: .5rem 0; font-size: .9rem; }
  .wk-block { margin: 1rem 0 .25rem; }
  .wk-block h4 { margin: .5rem 0 .5rem; font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); font-weight: 600; }
  .wk-list { list-style: none; padding: 0; margin: 0; }
  .wk-list > li { padding: .4rem 0; border-bottom: 1px dotted var(--border); display: grid; grid-template-columns: 5rem 3.5rem 1fr; gap: .6rem; align-items: start; font-size: .9rem; line-height: 1.5; }
  .wk-list > li:last-child { border-bottom: none; }
  .wk-date { color: var(--muted); font-variant-numeric: tabular-nums; font-size: .82rem; }
  .wk-dept { color: var(--muted); font-size: .8rem; }
  .wk-text { min-width: 0; word-break: break-word; }
  .wk-sublist { list-style: none; margin: .25rem 0 0; padding: 0; color: var(--muted); font-size: .85rem; }
  .wk-sublist li { padding: .1rem 0 .1rem .8rem; position: relative; }
  .wk-sublist li::before { content: '·'; position: absolute; left: .15rem; }
  .wk-dept-chips { display: flex; flex-wrap: wrap; gap: .3rem .4rem; margin-bottom: .4rem; }
  .wk-chip { display: inline-block; background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: .1rem .55rem; font-size: .78rem; }
  .wk-details { margin-top: .5rem; }
  .wk-details summary { cursor: pointer; font-size: .82rem; }
  .wk-lob-list { list-style: none; padding: 0; margin: 0; }
  .wk-lob-list > li { padding: .5rem 0; border-bottom: 1px dotted var(--border); font-size: .9rem; line-height: 1.5; }
  .wk-lob-list > li:last-child { border-bottom: none; }
  .wk-lob-head { margin-bottom: .2rem; display: flex; flex-wrap: wrap; align-items: baseline; gap: .35rem; }
  .wk-section-h { font-size: .75rem; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); font-weight: 600; margin: 1.5rem 0 .75rem; }

  /* Vote-centric cards on the weekly page */
  .wk-votes { margin-bottom: 2rem; }
  .vote-card { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 1rem 1.1rem; margin-bottom: 1rem; }
  .vote-card-head { margin-bottom: .75rem; }
  .vote-bill-title { font-weight: 600; font-size: 1.02rem; line-height: 1.3; }
  .vote-bill-meta { font-size: .82rem; margin-top: .2rem; }
  .bill-summary { font-size: .88rem; color: var(--fg); line-height: 1.5; margin-top: .5rem; padding-top: .5rem; border-top: 1px dotted var(--border); }
  .bill-more { display: inline; }
  .bill-more > summary { cursor: pointer; color: var(--muted); font-size: .82rem; text-decoration: underline dotted; list-style: none; display: inline; margin-left: .25rem; }
  .bill-more > summary::-webkit-details-marker { display: none; }
  .bill-more[open] > summary { margin-left: 0; display: block; margin-bottom: .3rem; }
  .bill-more-body { color: var(--muted); font-size: .82rem; line-height: 1.55; padding-left: .75rem; border-left: 2px solid var(--border); margin-top: .3rem; }
  .vote-division { margin-top: .85rem; padding-top: .6rem; border-top: 1px dotted var(--border); }
  .vote-division-head { font-size: .92rem; font-weight: 500; margin-bottom: .5rem; }
  .vote-groups { display: flex; flex-direction: column; gap: .4rem; }
  .vote-group { display: grid; grid-template-columns: 7rem 2rem 1fr; gap: .5rem; align-items: baseline; padding: .35rem .6rem; border-radius: 6px; font-size: .88rem; line-height: 1.5; border-left: 3px solid var(--border); }
  .vote-group-label { font-weight: 600; letter-spacing: .01em; font-size: .85rem; }
  .vote-group-count { font-variant-numeric: tabular-nums; color: var(--muted); font-size: .82rem; text-align: right; }
  .vote-group-names a { color: var(--fg); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .vote-group-names a:hover { border-bottom-color: var(--fg); }
  .vote-group-for     { background: rgba(27,122,58,.06);  border-left-color: #1b7a3a; }
  .vote-group-for     .vote-group-label { color: #1b7a3a; }
  .vote-group-against { background: rgba(179,49,49,.06);  border-left-color: #b33131; }
  .vote-group-against .vote-group-label { color: #b33131; }
  .vote-group-abstain { background: rgba(122,92,27,.06);  border-left-color: #7a5c1b; }
  .vote-group-abstain .vote-group-label { color: #7a5c1b; }
  .vote-group-absent  { background: rgba(120,120,120,.04); border-left-color: #888; }
  .vote-group-absent  .vote-group-label { color: var(--muted); }
  .vote-group-absent  .vote-group-names a { color: var(--muted); }
  @media (max-width: 520px) {
    .vote-group { grid-template-columns: 1fr; gap: .2rem; }
    .vote-group-count { text-align: left; }
  }

  /* Distinguish Questions (collapsed accordion, blue accent) from Lobbying (expanded cards, red accent) */
  .wk-kind-badge { display: inline-block; padding: .15rem .5rem; border-radius: 3px; font-size: .75rem; text-transform: uppercase; letter-spacing: .05em; font-weight: 600; color: white; margin-right: .35rem; }
  .wk-kind-pq    { background: #2e6ea1; }
  .wk-kind-lobby { background: #c0392b; }

  .wk-questions { border-left: 3px solid #2e6ea1; padding-left: .85rem; margin-left: -1rem; padding-right: 0; }
  .pq-depts { list-style: none; padding: 0; margin: 0; }
  .pq-depts > li { border-bottom: 1px dotted var(--border); }
  .pq-depts > li:last-child { border-bottom: none; }
  .pq-depts details { }
  .pq-depts summary { cursor: pointer; padding: .55rem 0; display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; list-style: none; }
  .pq-depts summary::-webkit-details-marker { display: none; }
  .pq-depts summary::before { content: '▸'; color: var(--muted); margin-right: .35rem; transition: transform .15s; display: inline-block; font-size: .75rem; }
  .pq-depts details[open] summary::before { transform: rotate(90deg); }
  .pq-dept-name { font-weight: 500; }
  .pq-dept-count { font-size: .82rem; font-variant-numeric: tabular-nums; }
  .pq-questions { list-style: none; padding: 0 0 .6rem .85rem; margin: 0; border-left: 1px dotted var(--border); }
  .pq-question { padding: .3rem 0; font-size: .88rem; line-height: 1.5; display: grid; grid-template-columns: 5rem 1fr; gap: .55rem; }
  .pq-q-date { color: var(--muted); font-variant-numeric: tabular-nums; font-size: .82rem; }
  .pq-q-text { color: var(--fg); }

  .wk-lobbying { border-left: 3px solid #c0392b; padding-left: .85rem; margin-left: -1rem; }

  /* Pump up the TD card header size on the weekly page */
  .wk-td-head strong { font-size: 1.05rem; }

  .wk-bill { padding: .6rem 0; border-bottom: 1px dotted var(--border); }
  .wk-bill:last-child { border-bottom: none; }
  .wk-bill-head { margin-bottom: .4rem; font-size: .92rem; }
  .wk-bill-head .wk-date { margin-right: .6rem; }

  .bill-longtitle { font-size: .85rem; color: var(--muted); line-height: 1.5; margin: .2rem 0 .5rem; font-style: italic; }

  /* Index hero + headlines */
  .hero { padding: 2rem 0 1.5rem; border-bottom: 1px solid var(--border); margin-bottom: 1.75rem; }
  .hero h1 { font-size: 1.6rem; margin: 0 0 .25rem; font-weight: 600; }
  .hero .tagline { color: var(--muted); font-size: 1.05rem; margin: 0 0 1.25rem; }
  .picker { display: flex; gap: .5rem; flex-wrap: wrap; align-items: stretch; max-width: 520px; }
  .picker-select { flex: 1; min-width: 200px; padding: .65rem .75rem; font-size: .95rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); font-family: inherit; }
  .picker-select:focus { outline: none; border-color: var(--accent); }
  .picker-btn { padding: .65rem 1rem; font-size: .95rem; background: var(--accent); color: white; border: 0; border-radius: 6px; cursor: pointer; font-weight: 500; font-family: inherit; white-space: nowrap; }
  .picker-btn:hover { filter: brightness(1.1); }

  .headlines-section { margin: 1.5rem 0 2.5rem; }
  .headlines { list-style: none; padding: 0; margin: 0; }
  .headline { padding: .8rem 0 .9rem; border-bottom: 1px dotted var(--border); line-height: 1.5; padding-left: 1.25rem; position: relative; }
  .headline:last-child { border-bottom: none; }
  .headline::before { content: ''; position: absolute; left: 0; top: 1.1rem; width: .45rem; height: .45rem; border-radius: 50%; }
  .hl-vote::before  { background: #1b7a3a; }
  .hl-lobby::before { background: #c0392b; }
  .hl-pq::before    { background: #2e6ea1; }
  .headline a { color: var(--fg); text-decoration: none; border-bottom: 1px dotted var(--border); }
  .headline a:hover { border-bottom-color: var(--fg); }

  .topic-chips { display: flex; flex-wrap: wrap; gap: .4rem .5rem; margin-bottom: 2rem; }
  .topic-pill { display: inline-block; padding: .45rem .85rem; background: var(--bg); border: 1px solid var(--border); border-radius: 20px; color: var(--fg); text-decoration: none; font-size: .9rem; }
  .topic-pill:hover { border-color: var(--accent); color: var(--accent); }

  .td-results { list-style: none; padding: 0; margin: .5rem 0 0; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); max-height: 300px; overflow-y: auto; }
  .td-results li { padding: .5rem .75rem; border-bottom: 1px dotted var(--border); font-size: .9rem; }
  .td-results li:last-child { border-bottom: none; }
  .td-results a { color: var(--fg); text-decoration: none; }
  .td-results a:hover { text-decoration: underline; }

  .topic-pill-all { border-style: dashed; color: var(--muted); }

  .find-parties { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1.25rem; }
  .find-party { background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: .75rem 1rem; }
  .find-party-head { font-weight: 600; font-size: .9rem; padding-bottom: .4rem; border-bottom: 1px solid var(--border); margin-bottom: .4rem; }
  .find-party-list { list-style: none; padding: 0; margin: 0; }
  .find-party-list li { padding: .25rem 0; border-bottom: 1px dotted var(--border); font-size: .88rem; display: flex; justify-content: space-between; gap: .5rem; }
  .find-party-list li:last-child { border-bottom: none; }
  .find-party-list a { color: var(--fg); text-decoration: none; border-bottom: 1px dotted transparent; }
  .find-party-list a:hover { border-bottom-color: var(--fg); }

  /* Plain-language division lines (shared between TD timeline + weekly page) */
  .div-list { list-style: none; padding: 0; margin: .2rem 0 0; }
  .div-line { display: grid; grid-template-columns: 1.2rem auto 1fr auto; gap: .5rem; padding: .25rem 0; font-size: .9rem; line-height: 1.5; align-items: baseline; }
  .div-icon { text-align: center; font-weight: 700; font-size: 1rem; line-height: 1; }
  .div-verb { font-weight: 600; }
  .div-action { color: var(--fg); }
  .div-outcome { font-variant-numeric: tabular-nums; white-space: nowrap; font-size: .82rem; }
  @media (max-width: 640px) {
    .div-line { grid-template-columns: 1.2rem 1fr; }
    .div-line .div-action { grid-column: 2; }
    .div-line .div-outcome { grid-column: 2; }
  }
  a { color: inherit; }
  a.member { text-decoration: none; }
  a.member:hover { text-decoration: underline; }
  .index-group { margin-bottom: 1.5rem; }
  .index-group h3 { font-size: .9rem; font-weight: 600; color: var(--muted); margin: 1rem 0 .25rem; text-transform: uppercase; letter-spacing: .05em; }
  .index-row { display: grid; grid-template-columns: 1fr auto; padding: .3rem 0; border-bottom: 1px dotted var(--border); }
  .party { font-size: .8rem; color: var(--muted); }
`;

export const layout = (title, body) => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head><body>
<header class="site-header">
  <a href="/" class="site-brand">Watch Them Work</a>
  <nav class="site-nav">
    <a href="/">Home</a>
    <a href="/topics">Topics</a>
    <a href="/find">Find a TD</a>
  </nav>
</header>
${body}
</body></html>`;
