import http from 'node:http';

import { esc, mondayOf, latestCompletedMonday } from './src/helpers.js';
import { HOT_TOPICS, topicCardData, topicFullData } from './src/topics.js';
import { layout } from './src/views/layout.js';
import { renderIndex } from './src/views/index.js';
import { renderFind } from './src/views/find.js';
import { renderTopicsList, renderTopic } from './src/views/topic.js';
import { renderConstituency, constituencyData } from './src/views/constituency.js';
import { renderProfile, renderProfileRaw, profileData } from './src/views/profile.js';
import { renderWeek, weeklyConstituencyData } from './src/views/week.js';

const PORT = Number(process.env.PORT ?? 4000);

// ───────────────────────────────────────────── server

function send(res, status, body, contentType = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': contentType });
  res.end(body);
}

function notFound(res, msg) {
  send(res, 404, layout('not found', `<h2>not found</h2><p class="muted">${esc(msg)}</p>`));
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return send(res, 200, renderIndex());
    }
    if (url.pathname === '/find' || url.pathname === '/find/') {
      return send(res, 200, renderFind());
    }
    if (url.pathname === '/topics' || url.pathname === '/topics/') {
      return send(res, 200, renderTopicsList());
    }
    const mRaw = url.pathname.match(/^\/td\/([^/]+)\/raw\/?$/);
    if (mRaw) {
      const memberCode = decodeURIComponent(mRaw[1]);
      const data = profileData(memberCode);
      if (!data) return notFound(res, `no TD with memberCode ${memberCode}`);
      return send(res, 200, renderProfileRaw(data));
    }
    const m = url.pathname.match(/^\/td\/([^/]+)\/?$/);
    if (m) {
      const memberCode = decodeURIComponent(m[1]);
      const data = profileData(memberCode);
      if (!data) return notFound(res, `no TD with memberCode ${memberCode}`);
      const q = (url.searchParams.get('q') ?? '').trim();
      return send(res, 200, renderProfile(data, q));
    }
    const c = url.pathname.match(/^\/constituency\/(.+)$/);
    if (c) {
      const name = decodeURIComponent(c[1]);
      const data = constituencyData(name);
      if (!data) return notFound(res, `no constituency named ${name}`);
      return send(res, 200, renderConstituency(data));
    }
    const wkLatest = url.pathname.match(/^\/week\/constituency\/(.+)$/);
    if (wkLatest) {
      const name = decodeURIComponent(wkLatest[1]);
      const monday = latestCompletedMonday();
      res.writeHead(302, { Location: `/week/${monday}/constituency/${encodeURIComponent(name)}` });
      return res.end();
    }
    const wk = url.pathname.match(/^\/week\/(\d{4}-\d{2}-\d{2})\/constituency\/(.+)$/);
    if (wk) {
      const monday = mondayOf(wk[1]);
      const name = decodeURIComponent(wk[2]);
      const data = weeklyConstituencyData(name, monday);
      if (!data) return notFound(res, `no constituency named ${name}`);
      return send(res, 200, renderWeek(data));
    }
    const t = url.pathname.match(/^\/topic\/([^/]+)\/?$/);
    if (t) {
      const slug = decodeURIComponent(t[1]);
      const topic = HOT_TOPICS.find(x => x.slug === slug);
      if (!topic) return notFound(res, `no topic with slug ${slug}`);
      const all = url.searchParams.get('all') === '1';
      return send(res, 200, renderTopic(topicFullData(topic, all), all));
    }
    notFound(res, url.pathname);
  } catch (err) {
    console.error(err);
    send(res, 500, layout('error', `<h2>error</h2><pre>${esc(err.stack ?? err.message)}</pre>`));
  }
});

server.listen(PORT, () => {
  console.log(`Watch Them Work dashboard → http://localhost:${PORT}/`);
  const t0 = Date.now();
  let i = 0;
  const warmOne = () => {
    if (i >= HOT_TOPICS.length) {
      console.log(`  topic caches warmed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return;
    }
    const topic = HOT_TOPICS[i++];
    process.stdout.write(`  warming ${topic.slug}... `);
    const s = Date.now();
    topicCardData(topic);
    topicFullData(topic);
    console.log(`${((Date.now() - s) / 1000).toFixed(1)}s`);
    setImmediate(warmOne);
  };
  setImmediate(warmOne);
});
