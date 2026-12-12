/**
 * GEN2 Browser app shell: top bar (brand, nav, address bar, identity,
 * network status), hash-routed views, and footer.
 */

import { BridgeClient, BridgeError } from './network.ts';
import { BrowserState } from './state.ts';
import { loadSettings, saveSettings, type BrowserSettings } from './settings.ts';
import { escapeHtml, parseCidInput, parseNodeUrl, shortId } from './security.ts';
import { navigate, routeHref, startRouter, type Route } from './router.ts';
import { mountNetworkStatus } from './components/network-status.ts';
import { mountIdentityBadge } from './components/identity-badge.ts';
import { mountContentCard } from './components/content-card.ts';
import { mountSearchBox } from './components/search-box.ts';
import { integrityBadgeHtml, provenanceBadgeHtml } from './components/provenance-badge.ts';
import { creatorCardHtml } from './components/creator-card.ts';
import {
  confirmDeleteIdentity,
  confirmMirror,
  confirmPublish,
} from './components/permission-dialog.ts';
import { promptReport } from './components/report-dialog.ts';
import { toast } from './permissions.ts';
import {
  computeContentId,
  decodeText,
  encodeText,
  formatBytes,
  looksLikeText,
} from './content.ts';
import {
  buildAttestation,
  buildNameRecord,
  buildProfile,
  envelopePayload,
  parseEnvelope,
  verifyStoredBytes,
} from './provenance.ts';
import {
  ed25519Supported,
  accountIdentity,
  generateIdentity,
  listIdentities,
  removeIdentity,
  signWithIdentity,
  type StoredIdentity,
} from './identity.ts';
import { filterCids, rankCids } from './search.ts';
import { createTip, exportLedger } from './payments.ts';


/** Follows are private and local (L-24/L-25): never sent to any node. */
function loadFollows(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem('gen2.follows') ?? '[]'));
  } catch {
    return new Set();
  }
}
function saveFollows(follows: Set<string>): void {
  localStorage.setItem('gen2.follows', JSON.stringify([...follows]));
}

export class App {
  private readonly root: HTMLElement;
  private settings: BrowserSettings;
  private readonly client: BridgeClient;
  private readonly state = new BrowserState();
  private main: HTMLElement | null = null;
  private viewToken = 0;
  private identityHost: HTMLElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    this.client = new BridgeClient(this.settings.nodeUrl);
  }

  start(): void {
    this.root.classList.add('g2-shell');
    this.root.innerHTML = '';
    this.root.appendChild(this.renderSidebar());
    const column = document.createElement('div');
    column.className = 'g2-column';
    column.appendChild(this.renderTopbar());
    this.main = document.createElement('main');
    this.main.className = 'g2-main';
    this.main.id = 'g2-main';
    column.appendChild(this.main);
    column.appendChild(this.renderFooter());
    this.root.appendChild(column);
    startRouter(route => this.renderRoute(route));
  }

  private renderSidebar(): HTMLElement {
    const aside = document.createElement('aside');
    aside.className = 'g2-sidebar';
    aside.innerHTML = `
      <a class="g2-brand" href="#/" aria-label="GEN2 home">
        <span class="g2-brand-mark">G2</span>
        <span class="g2-brand-name">GEN2</span>
      </a>
      <nav class="g2-nav" aria-label="Primary">
        <a href="#/" data-nav="home"><span class="g2-nav-icon">⌂</span>Home</a>
        <a href="#/explore" data-nav="explore"><span class="g2-nav-icon">⌕</span>Explore</a>
        <a href="#/publish" data-nav="publish"><span class="g2-nav-icon">✎</span>Publish</a>
        <a href="#/peers" data-nav="peers"><span class="g2-nav-icon">⬡</span>Network</a>
        <a href="#/identity" data-nav="identity"><span class="g2-nav-icon">◉</span>Account</a>
      </nav>
      <div class="g2-sidebar-foot">
        <span data-slot="identity"></span>
        <span data-slot="net"></span>
      </div>`;
    this.identityHost = aside.querySelector('[data-slot="identity"]') as HTMLElement;
    mountIdentityBadge(this.identityHost, () => this.state.snapshot.activeIdentityDid);
    mountNetworkStatus(aside.querySelector('[data-slot="net"]') as HTMLElement, () => this.client);
    return aside;
  }

  // ----- shell -----

  private renderTopbar(): HTMLElement {
    const header = document.createElement('header');
    header.className = 'g2-topbar';
    header.innerHTML = `
      <form class="g2-searchbar" data-slot="search">
        <span class="g2-search-icon">⌕</span>
        <input type="search" placeholder="Search, or type an address: did:gen2:…/mysite" aria-label="Search GEN2" />
      </form>
      <a class="g2-btn primary" href="#/publish">Publish</a>`;
    const form = header.querySelector('[data-slot="search"]') as HTMLFormElement;
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const q = (form.querySelector('input') as HTMLInputElement).value.trim();
      if (!q) return;
      const cid = parseCidInput(q);
      const siteMatch = q.match(/^(did:gen2:[a-z2-7]+)\/([a-z0-9][a-z0-9-_]*)$/);
      if (cid) navigate({ name: 'view', cid });
      else if (siteMatch) {
        navigate({ name: 'site', did: siteMatch[1], siteName: siteMatch[2] });
      } else if (/^did:gen2:[a-z2-7]+$/.test(q)) {
        navigate({ name: 'person', did: q });
      } else navigate({ name: 'explore', query: q });
    });
    return header;
  }

  private renderFooter(): HTMLElement {
    const footer = document.createElement('footer');
    footer.className = 'g2-footer';
    footer.innerHTML = `
      <span>GEN2 Browser prototype · your account, your content, no tracking</span>
      <span class="mono" data-slot="node"></span>`;
    const slot = footer.querySelector('[data-slot="node"]') as HTMLElement;
    const sync = (): void => {
      slot.textContent = `node: ${this.settings.nodeUrl}`;
    };
    sync();
    (footer as HTMLElement & { syncNode?: () => void }).syncNode = sync;
    return footer;
  }

  private refreshIdentityBadge(): void {
    const host = this.identityHost as (HTMLElement & { refreshIdentity?: () => void }) | null;
    host?.refreshIdentity?.();
  }

  private syncFooterNode(): void {
    const footer = this.root.querySelector('.g2-footer') as
      | (HTMLElement & { syncNode?: () => void })
      | null;
    footer?.syncNode?.();
  }

  // ----- routing -----

  private renderRoute(route: Route): void {
    if (!this.main) return;
    const token = ++this.viewToken;
    this.main.innerHTML = '';
    this.markNav(route);
    const alive = (): boolean => token === this.viewToken;
    switch (route.name) {
      case 'home':
        this.renderHome(this.main, alive);
        break;
      case 'publish':
        this.renderPublish(this.main, alive);
        break;
      case 'view':
        this.renderView(this.main, route.cid ?? '', alive);
        break;
      case 'explore':
        this.renderExplore(this.main, route.query ?? '', alive);
        break;
      case 'peers':
        this.renderPeers(this.main, alive);
        break;
      case 'identity':
        this.renderIdentity(this.main, alive);
        break;
      case 'site':
        this.renderSite(this.main, route.did ?? '', route.siteName ?? '');
        break;
      case 'person':
        this.renderPerson(this.main, route.did ?? '', alive);
        break;
      case 'watch':
        this.renderWatch(this.main, route.cid ?? '');
        break;
    }
  }

  private markNav(route: Route): void {
    const links = this.root.querySelectorAll('.g2-nav a');
    links.forEach(link => {
      const nav = (link as HTMLAnchorElement).dataset.nav ?? '';
      const current =
        (route.name === 'home' && nav === 'home') ||
        (route.name === 'publish' && nav === 'publish') ||
        (route.name === 'explore' && nav === 'explore') ||
        (route.name === 'view' && nav === 'explore') ||
        (route.name === 'peers' && nav === 'peers') ||
        (route.name === 'identity' && nav === 'identity');
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  private viewHead(host: HTMLElement, title: string, lede: string): void {
    const head = document.createElement('div');
    head.className = 'g2-view-head';
    head.innerHTML = `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(lede)}</p>`;
    host.appendChild(head);
  }

  // ----- home -----

  private renderHome(host: HTMLElement, alive: () => boolean): void {
    const hero = document.createElement('section');
    hero.className = 'g2-hero';
    hero.innerHTML = `
      <h1>The web, addressed by content.</h1>
      <p>Pages live at the hash of their bytes, signed by their authors,
      copied across nodes — your account, no tracking, no feed deciding
      what you see.</p>
      <div class="g2-stats" data-slot="stats">
        <div class="g2-stat"><strong>–</strong><span>peers known</span></div>
        <div class="g2-stat"><strong>–</strong><span>items stored</span></div>
        <div class="g2-stat"><strong>–</strong><span>signed posts</span></div>
        <div class="g2-stat"><strong>–</strong><span>names</span></div>
      </div>`;
    host.appendChild(hero);

    const feedHead = document.createElement('div');
    feedHead.className = 'g2-section-head';
    feedHead.innerHTML = `<h2>Your feed</h2>
      <span class="g2-tabs">
        <button type="button" data-tab="following">Following</button>
        <button type="button" data-tab="latest">Latest</button>
      </span>`;
    host.appendChild(feedHead);
    const feed = document.createElement('div');
    feed.className = 'g2-feed';
    feed.innerHTML = `<p class="g2-muted">Loading from your node…</p>`;
    host.appendChild(feed);

    void (async () => {
      try {
        const data = await this.client.feed(30);
        if (!alive()) return;
        const stats = hero.querySelector('[data-slot="stats"]') as HTMLElement;
        const values = [
          data.peers.length,
          data.contentCount,
          data.posts.length,
          data.names.length,
        ];
        stats.querySelectorAll('strong').forEach((el, i) => {
          el.textContent = String(values[i] ?? 0);
        });
        if (data.names.length > 0) {
          const sites = document.createElement('div');
          sites.className = 'g2-sites';
          sites.innerHTML =
            '<h2>Sites</h2>' +
            data.names
              .map(
                n =>
                  `<a class="g2-site" href="#/site/${encodeURIComponent(n.did)}/${escapeHtml(n.name)}"><strong>${escapeHtml(n.name)}</strong><span class="mono">${escapeHtml(shortId(n.did))}</span></a>`,
              )
              .join('');
          feed.before(sites);
        }
        const render = (tab: string) => {
          feedHead.querySelectorAll('[data-tab]').forEach(btn => {
            btn.classList.toggle(
              'active',
              (btn as HTMLElement).dataset.tab === tab,
            );
          });
          const follows = loadFollows();
          const posts =
            tab === 'following'
              ? data.posts.filter(post => follows.has(post.did))
              : data.posts;
          if (posts.length === 0) {
            feed.innerHTML =
              tab === 'following'
                ? `<div class="g2-empty"><p>You follow nobody yet — or they
                   haven't posted. Find people in Latest and tap Follow.
                   Your follows stay on this device, private.</p></div>`
                : `<div class="g2-empty"><p>Nothing signed on this node yet.</p>
                   <a class="g2-btn primary" href="#/publish">Publish the first post</a></div>`;
            return;
          }
          feed.innerHTML = '';
          for (const post of posts) feed.appendChild(this.postCard(post, data.profiles));
          const end = document.createElement('p');
          end.className = 'g2-caught-up';
          end.textContent =
            "You're caught up. That's everything — go make something, or go outside.";
          feed.appendChild(end);
        };
        feedHead.querySelectorAll('[data-tab]').forEach(btn => {
          btn.addEventListener('click', () =>
            render((btn as HTMLElement).dataset.tab ?? 'latest'),
          );
        });
        render(loadFollows().size > 0 ? 'following' : 'latest');
      } catch {
        if (!alive()) return;
        feed.innerHTML = `<div class="g2-alert error">Your node is not reachable.
          Start it, or point Settings at another node under Network.</div>`;
      }
    })();
  }

  /** One signed post as a feed card. */
  private postCard(
    post: {
    cid: string;
    did: string;
    title?: string;
    tags?: string[];
    aiAssisted: boolean;
    createdAt: number;
    holders?: number;
    name?: string;
      replies?: number;
    },
    profiles?: Record<string, { username: string }>,
  ): HTMLElement {
    const card = document.createElement('article');
    card.className = 'g2-post';
    const when = new Date(post.createdAt).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
    const tags = (post.tags ?? [])
      .map(
        t =>
          `<a class="g2-tag" href="#/explore?q=${encodeURIComponent(t)}">${escapeHtml(t)}</a>`,
      )
      .join('');
    card.innerHTML = `
      <a class="g2-post-title" href="${(post.tags ?? []).includes('video') ? `#/watch/${post.cid}` : routeHref({ name: 'view', cid: post.cid })}">
        ${escapeHtml(post.title ?? 'Untitled post')}</a>
      <div class="g2-post-meta">
        <a href="#/person/${encodeURIComponent(post.did)}">${escapeHtml(profiles?.[post.did]?.username ?? shortId(post.did))}</a>
        <span>${when}</span>
        ${typeof post.holders === 'number' ? `<span>${post.holders} cop${post.holders === 1 ? 'y' : 'ies'}</span>` : ''}
        ${post.name ? `<span class="mono">${escapeHtml(post.name.split('/').pop() ?? '')}</span>` : ''}
        ${post.replies ? `<span>${post.replies} comment${post.replies === 1 ? '' : 's'}</span>` : ''}
      </div>
      ${tags ? `<div class="g2-tags">${tags}</div>` : ''}`;
    const follows = loadFollows();
    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = 'g2-follow';
    const paint = () => {
      followBtn.textContent = loadFollows().has(post.did)
        ? 'Following'
        : 'Follow';
      followBtn.classList.toggle('on', loadFollows().has(post.did));
    };
    paint();
    followBtn.addEventListener('click', () => {
      const current = loadFollows();
      if (current.has(post.did)) current.delete(post.did);
      else current.add(post.did);
      saveFollows(current);
      paint();
    });
    card.querySelector('.g2-post-meta')?.appendChild(followBtn);
    return card;
  }


  /** A GEN2 website inside the browser, like a real web page (L-22). */
  private renderSite(host: HTMLElement, did: string, name: string): void {
    const head = document.createElement('div');
    head.className = 'g2-section-head';
    head.innerHTML = `<h2>${escapeHtml(name)}</h2>
      <span class="g2-muted g2-small mono">${escapeHtml(shortId(did))}/${escapeHtml(name)}
      · signed by its owner · served by the network</span>`;
    host.appendChild(head);
    const frame = document.createElement('iframe');
    frame.className = 'g2-site-frame';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = `/s/${encodeURIComponent(did)}/${encodeURIComponent(name)}/`;
    host.appendChild(frame);
  }

  /** A person's page: their sites + posts, follow button. */
  private renderPerson(host: HTMLElement, did: string, alive: () => boolean): void {
    const head = document.createElement('div');
    head.className = 'g2-section-head';
    head.innerHTML = `<h2 class="mono">${escapeHtml(shortId(did))}</h2>`;
    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = 'g2-follow';
    const paint = () => {
      followBtn.textContent = loadFollows().has(did) ? 'Following' : 'Follow';
    };
    paint();
    followBtn.addEventListener('click', () => {
      const follows = loadFollows();
      if (follows.has(did)) follows.delete(did);
      else follows.add(did);
      saveFollows(follows);
      paint();
    });
    head.appendChild(followBtn);
    host.appendChild(head);
    const body = document.createElement('div');
    body.innerHTML = '<p class="g2-muted">Loading…</p>';
    host.appendChild(body);
    void (async () => {
      try {
        const data = await this.client.feed(50);
        if (!alive()) return;
        body.innerHTML = '';
        const sites = data.names.filter(n => n.did === did);
        for (const site of sites) {
          const a = document.createElement('a');
          a.className = 'g2-site';
          a.href = `#/site/${encodeURIComponent(did)}/${site.name}`;
          a.innerHTML = `<strong>${escapeHtml(site.name)}</strong><span>website</span>`;
          body.appendChild(a);
        }
        const posts = data.posts.filter(p => p.did === did);
        for (const post of posts) body.appendChild(this.postCard(post));
        if (sites.length === 0 && posts.length === 0) {
          body.innerHTML = '<div class="g2-empty"><p>Nothing from this person on your node yet.</p></div>';
        }
      } catch {
        if (alive()) body.innerHTML = '<div class="g2-alert error">Node not reachable.</div>';
      }
    })();
  }


  /** Watch a GEN2 video: free, no ads, no tracking, no autoplay-next. */
  private renderWatch(host: HTMLElement, cid: string): void {
    const wrap = document.createElement('section');
    wrap.innerHTML = `
      <video class="g2-video" controls playsinline preload="metadata"
        src="/stream/${encodeURIComponent(cid)}"></video>
      <p class="g2-muted g2-small">Served chunk by chunk from the network,
      every chunk hash-verified. No ads. No tracking. When it ends, it ends —
      nothing autoplays next.</p>`;
    host.appendChild(wrap);
    host.appendChild(this.commentsSection(cid));
  }


  /** Signed comments under a post/video (L-29). Chronological, no ranking. */
  private commentsSection(parentCid: string): HTMLElement {
    const section = document.createElement('section');
    section.className = 'g2-comments';
    section.innerHTML = '<h2>Comments</h2><div data-slot="list"><p class="g2-muted">Loading…</p></div>';
    const list = section.querySelector('[data-slot="list"]') as HTMLElement;
    const load = async () => {
      try {
        const { replies } = await this.client.replies(parentCid);
        list.innerHTML = replies.length
          ? replies
              .map(
                r => `<article class="g2-comment">
                  <div class="g2-post-meta"><a class="mono" href="#/person/${encodeURIComponent(r.did)}">${escapeHtml(shortId(r.did))}</a>
                  <span>${new Date(r.createdAt).toLocaleDateString()}</span></div>
                  <p>${escapeHtml(r.text ?? '(content not on this node)')}</p></article>`,
              )
              .join('')
          : '<p class="g2-muted">No comments yet. Be the first — signed by you, owned by you.</p>';
      } catch {
        list.innerHTML = '<p class="g2-muted">Comments unavailable.</p>';
      }
    };
    void load();
    const form = document.createElement('div');
    form.className = 'g2-comment-form';
    form.innerHTML = `
      <input type="text" maxlength="500" placeholder="Write a comment…" aria-label="Write a comment" />
      <button type="button" class="g2-btn primary">Comment</button>
      <span data-slot="err"></span>`;
    const input = form.querySelector('input') as HTMLInputElement;
    const btn = form.querySelector('button') as HTMLButtonElement;
    btn.addEventListener('click', () => {
      void (async () => {
        const err = form.querySelector('[data-slot="err"]') as HTMLElement;
        const identity = listIdentities().find(
          i => i.did === this.state.snapshot.activeIdentityDid,
        );
        if (!identity) {
          err.textContent = 'Create an identity first (Identity tab).';
          return;
        }
        const text = input.value.trim();
        if (!text) return;
        btn.disabled = true;
        try {
          const { cid } = await this.client.publish(encodeText(text));
          const record = await buildAttestation(
            { cid, did: identity.did, aiAssisted: false, derivedFrom: parentCid },
            b => signWithIdentity(identity, b),
          );
          await this.client.postAttestation(record);
          input.value = '';
          await load();
        } catch (e) {
          err.textContent = e instanceof Error ? e.message : String(e);
        } finally {
          btn.disabled = false;
        }
      })();
    });
    section.appendChild(form);
    return section;
  }

  // ----- publish -----

  private renderPublish(host: HTMLElement, alive: () => boolean): void {
    this.viewHead(
      host,
      'Publish',
      'Write bytes, preview their address live, optionally sign with your identity, then store them on the node.',
    );
    const card = document.createElement('section');
    card.className = 'g2-card';
    card.innerHTML = `
      <div class="g2-field"><label for="g2-pub-title">Title</label>
        <input id="g2-pub-title" type="text" maxlength="120" placeholder="What is this?" /></div>
      <div class="g2-field"><label for="g2-pub-text">Content</label>
        <textarea id="g2-pub-text" class="code" placeholder="Write something worth keeping…"></textarea></div>
      <div class="g2-field"><label for="g2-pub-tags">Tags</label>
        <input id="g2-pub-tags" type="text" placeholder="music, lofi, notes" /></div>
      <div class="g2-kv"><dt>Live address</dt><dd data-slot="cid">—</dd></div>
      <div class="g2-field"><label style="display:flex;gap:8px;align-items:center;text-transform:none;font-size:13.5px">
        <input type="checkbox" data-slot="sign" /> Sign with my identity (title + tags included)</label></div>
      <div class="g2-actions">
        <button type="button" class="g2-btn primary" data-act="publish">Publish to node</button>
      </div>
      <div data-slot="result"></div>`;
    host.appendChild(card);


    const siteCard = document.createElement('section');
    siteCard.className = 'g2-card';
    siteCard.style.marginTop = '14px';
    siteCard.innerHTML = `
      <h2>Publish a website</h2>
      <p class="g2-muted g2-small">Pick a folder with an index.html. Every file is
      stored by hash, the manifest is signed under your name, and any node can serve it.</p>
      <div class="g2-field"><label for="g2-site-name">Site name</label>
        <input id="g2-site-name" type="text" placeholder="mysite" /></div>
      <div class="g2-field"><label for="g2-site-files">Site folder</label>
        <input id="g2-site-files" type="file" webkitdirectory multiple /></div>
      <div class="g2-actions">
        <button type="button" class="g2-btn primary" data-act="site">Publish site</button>
      </div>
      <div data-slot="site-result"></div>`;
    host.appendChild(siteCard);
    const siteBtn = siteCard.querySelector('[data-act="site"]') as HTMLButtonElement;
    siteBtn.addEventListener('click', () => {
      void (async () => {
        const result = siteCard.querySelector('[data-slot="site-result"]') as HTMLElement;
        const name = (siteCard.querySelector('#g2-site-name') as HTMLInputElement)
          .value.trim().toLowerCase();
        const fileInput = siteCard.querySelector('#g2-site-files') as HTMLInputElement;
        const identity = listIdentities().find(
          i => i.did === this.state.snapshot.activeIdentityDid,
        );
        if (!identity) {
          result.innerHTML = '<div class="g2-alert error">Create an identity first (Identity tab).</div>';
          return;
        }
        if (!/^[a-z0-9][a-z0-9-_]{0,63}$/.test(name) || !fileInput.files?.length) {
          result.innerHTML = '<div class="g2-alert error">Give the site a name and pick its folder.</div>';
          return;
        }
        siteBtn.disabled = true;
        try {
          const types: Record<string, string> = {
            html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
            js: 'text/javascript; charset=utf-8', json: 'application/json',
            png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml',
          };
          const files: Record<string, { cid: string; type: string; size: number }> = {};
          for (const file of [...fileInput.files]) {
            const rel = file.webkitRelativePath.split('/').slice(1).join('/') || file.name;
            const bytes = new Uint8Array(await file.arrayBuffer());
            const res = await this.client.publish(bytes);
            const ext = rel.split('.').pop()?.toLowerCase() ?? '';
            files[rel] = { cid: res.cid, type: types[ext] ?? 'application/octet-stream', size: bytes.byteLength };
          }
          if (!files['index.html']) throw new Error('folder has no index.html');
          const manifest = encodeText(JSON.stringify({ gen2site: 1, index: 'index.html', files }));
          const { cid: manifestCid } = await this.client.publish(manifest);
          const seq = Number(localStorage.getItem(`gen2.site.seq.${name}`) ?? 0) + 1;
          const record = await buildNameRecord(
            { name, did: identity.did, cid: manifestCid, seq },
            b => signWithIdentity(identity, b),
          );
          await this.client.postName(record);
          localStorage.setItem(`gen2.site.seq.${name}`, String(seq));
          const url = `/s/${encodeURIComponent(identity.did)}/${name}/`;
          result.innerHTML = `<div class="g2-alert ok">Site live: <a href="${url}" target="_blank" rel="noopener">${escapeHtml(name)}</a> (v${seq})</div>`;
        } catch (err) {
          result.innerHTML = `<div class="g2-alert error">Site publish failed: ${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
        } finally {
          siteBtn.disabled = false;
        }
      })();
    });


    const videoCard = document.createElement('section');
    videoCard.className = 'g2-card';
    videoCard.style.marginTop = '14px';
    videoCard.innerHTML = `
      <h2>Publish a video</h2>
      <p class="g2-muted g2-small">Your channel is you. The video is chunked,
      replicated across nodes, and anyone can watch free — no ads, no tracking.</p>
      <div class="g2-field"><label for="g2-video-title">Title</label>
        <input id="g2-video-title" type="text" maxlength="120" placeholder="Video title" /></div>
      <div class="g2-field"><label for="g2-video-file">Video file</label>
        <input id="g2-video-file" type="file" accept="video/*" /></div>
      <div class="g2-actions">
        <button type="button" class="g2-btn primary" data-act="video">Publish video</button>
      </div>
      <div data-slot="video-result"></div>`;
    host.appendChild(videoCard);
    const videoBtn = videoCard.querySelector('[data-act="video"]') as HTMLButtonElement;
    videoBtn.addEventListener('click', () => {
      void (async () => {
        const result = videoCard.querySelector('[data-slot="video-result"]') as HTMLElement;
        const title = (videoCard.querySelector('#g2-video-title') as HTMLInputElement).value.trim();
        const file = (videoCard.querySelector('#g2-video-file') as HTMLInputElement).files?.[0];
        const identity = listIdentities().find(
          i => i.did === this.state.snapshot.activeIdentityDid,
        );
        if (!identity) {
          result.innerHTML = '<div class="g2-alert error">Create an identity first (Identity tab).</div>';
          return;
        }
        if (!title || !file) {
          result.innerHTML = '<div class="g2-alert error">Give it a title and pick the video.</div>';
          return;
        }
        videoBtn.disabled = true;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const chunkBytes = 256 * 1024;
          const chunks: string[] = [];
          for (let offset = 0; offset < bytes.byteLength; offset += chunkBytes) {
            result.innerHTML = `<p class="g2-muted">Uploading chunk ${chunks.length + 1}…</p>`;
            const res = await this.client.publish(bytes.subarray(offset, offset + chunkBytes));
            chunks.push(res.cid);
          }
          const manifest = encodeText(JSON.stringify({
            gen2video: 1, type: file.type || 'video/mp4',
            size: bytes.byteLength, chunkBytes, chunks,
          }));
          const { cid: manifestCid } = await this.client.publish(manifest);
          const record = await buildAttestation(
            { cid: manifestCid, did: identity.did, aiAssisted: false, title, tags: ['video'] },
            b => signWithIdentity(identity, b),
          );
          await this.client.postAttestation(record);
          result.innerHTML = `<div class="g2-alert ok">Video live: <a href="#/watch/${manifestCid}">${escapeHtml(title)}</a></div>`;
        } catch (err) {
          result.innerHTML = `<div class="g2-alert error">Video publish failed: ${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
        } finally {
          videoBtn.disabled = false;
        }
      })();
    });

    const textarea = card.querySelector('textarea') as HTMLTextAreaElement;
    const cidSlot = card.querySelector('[data-slot="cid"]') as HTMLElement;
    const signBox = card.querySelector('[data-slot="sign"]') as HTMLInputElement;
    const publishBtn = card.querySelector('[data-act="publish"]') as HTMLButtonElement;
    const resultSlot = card.querySelector('[data-slot="result"]') as HTMLElement;

    const activeDid = this.state.snapshot.activeIdentityDid;
    signBox.checked = activeDid !== null;
    if (!activeDid) {
      signBox.disabled = true;
      signBox.closest('label')?.append(' (no active identity — see Identity)');
    }

    let previewTimer = 0;
    const preview = async (): Promise<void> => {
      const bytes = encodeText(textarea.value);
      try {
        cidSlot.textContent = await computeContentId(bytes);
      } catch {
        cidSlot.textContent = '—';
      }
    };
    textarea.addEventListener('input', () => {
      window.clearTimeout(previewTimer);
      previewTimer = window.setTimeout(() => void preview(), 200);
    });
    void preview();

    publishBtn.addEventListener('click', () => {
      void (async () => {
        const raw = textarea.value;
        if (!raw.trim()) {
          toast('Write something first', 'error');
          return;
        }
        const bytes = encodeText(raw);
        const wantSign = signBox.checked && !signBox.disabled;
        const payload = bytes;
        let signerDid: string | null = null;
        const identity = wantSign
          ? (listIdentities().find(i => i.did === activeDid) ?? null)
          : null;
        if (wantSign && !identity) {
          toast('Active identity is gone — publishing unsigned', 'error');
        } else if (identity) {
          signerDid = identity.did;
        }
        const ok = await confirmPublish(payload.byteLength, signerDid !== null);
        if (!ok || !alive()) return;
        publishBtn.disabled = true;
        try {
          const res = await this.client.publish(payload);
          if (identity) {
            const title =
              (card.querySelector('#g2-pub-title') as HTMLInputElement).value.trim() ||
              undefined;
            const tags = (card.querySelector('#g2-pub-tags') as HTMLInputElement).value
              .split(',')
              .map(t => t.trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 8);
            const record = await buildAttestation(
              {
                cid: res.cid,
                did: identity.did,
                aiAssisted: false,
                title,
                tags: tags.length ? tags : undefined,
              },
              b => signWithIdentity(identity, b),
            );
            await this.client.postAttestation(record);
          }
          this.state.rememberCid(res.cid);
          resultSlot.innerHTML = `
            <div class="g2-alert ok">Published ${formatBytes(res.size)} as
              <a href="${routeHref({ name: 'view', cid: res.cid })}" class="mono">${escapeHtml(
                res.cid,
              )}</a>
              ${signerDid ? `signed by <span class="mono">${escapeHtml(shortId(signerDid))}</span>` : '(unsigned)'}
            </div>`;
        } catch (err) {
          resultSlot.innerHTML = `<div class="g2-alert error">Publish failed: ${escapeHtml(
            err instanceof Error ? err.message : String(err),
          )}</div>`;
        } finally {
          publishBtn.disabled = false;
        }
      })();
    });
  }

  // ----- viewer -----

  private renderView(host: HTMLElement, rawCid: string, alive: () => boolean): void {
    const cid = parseCidInput(rawCid);
    if (!cid) {
      this.viewHead(host, 'Not an address', 'That does not look like a GEN2 content id.');
      const card = document.createElement('section');
      card.className = 'g2-card';
      card.innerHTML = `<div class="g2-alert error">Expected <span class="mono">g2…</span>
        (52 lowercase base32 chars). Check the address bar and try again.</div>`;
      host.appendChild(card);
      return;
    }
    this.viewHead(host, 'Content', 'Fetched from your node and re-hashed locally before display.');
    const wrap = document.createElement('section');
    wrap.className = 'g2-grid';
    host.appendChild(wrap);

    const meta = document.createElement('div');
    meta.className = 'g2-card';
    meta.innerHTML = `
      <h2>Address</h2>
      <p><span class="g2-cid">${escapeHtml(cid)}
        <button type="button" class="g2-copy" data-act="copy">copy</button></span></p>
      <div data-slot="badges"><span class="g2-badge"><span class="g2-dot"></span>fetching…</span></div>
      <dl class="g2-kv" data-slot="kv"></dl>
      <pre class="g2-preview" data-slot="preview">loading…</pre>
      <div class="g2-actions">
        <button type="button" class="g2-btn ghost" data-act="download">Download</button>
        <button type="button" class="g2-btn ghost" data-act="link">Copy link</button>
        <button type="button" class="g2-btn ghost" data-act="flag">Flag locally</button>
      </div>
      <div data-slot="tip"></div>`;
    wrap.appendChild(meta);
    const side = document.createElement('div');
    side.innerHTML = creatorCardHtml(null);
    wrap.appendChild(side);

    const badges = meta.querySelector('[data-slot="badges"]') as HTMLElement;
    const kv = meta.querySelector('[data-slot="kv"]') as HTMLElement;
    const preview = meta.querySelector('[data-slot="preview"]') as HTMLElement;
    const tipSlot = meta.querySelector('[data-slot="tip"]') as HTMLElement;

    (meta.querySelector('[data-act="copy"]') as HTMLButtonElement).addEventListener('click', () => {
      void navigator.clipboard.writeText(cid).then(
        () => toast('Address copied', 'ok'),
        () => toast('Copy failed', 'error'),
      );
    });
    (meta.querySelector('[data-act="link"]') as HTMLButtonElement).addEventListener('click', () => {
      const url = `${location.origin}${location.pathname}#/c/${cid}`;
      void navigator.clipboard.writeText(url).then(
        () => toast('Link copied', 'ok'),
        () => toast('Copy failed', 'error'),
      );
    });
    (meta.querySelector('[data-act="download"]') as HTMLButtonElement).addEventListener('click', () => {
      window.open(`${this.client.base}/c/${cid}`, '_blank', 'noopener');
    });
    (meta.querySelector('[data-act="flag"]') as HTMLButtonElement).addEventListener('click', () => {
      void promptReport(cid).then(reason => {
        if (reason) {
          this.state.flagCid(cid, reason);
          toast('Flagged in this browser', 'ok');
        }
      });
    });

    void (async () => {
      let bytes: Uint8Array;
      try {
        bytes = await this.client.fetchBytes(cid);
      } catch (err) {
        if (!alive()) return;
        badges.innerHTML = `<span class="g2-badge failed"><span class="g2-dot"></span>fetch failed</span>`;
        preview.textContent =
          err instanceof BridgeError && err.status === 404
            ? 'This node does not have that content (404). Try Peers → mirror from another node.'
            : `Fetch failed: ${err instanceof Error ? err.message : String(err)}`;
        return;
      }
      if (!alive()) return;
      this.state.rememberCid(cid);
      const { integrityOk, provenance } = await verifyStoredBytes(bytes, cid);
      if (!alive()) return;
      badges.innerHTML =
        integrityBadgeHtml(integrityOk) + ' ' + provenanceBadgeHtml(integrityOk, provenance);
      side.innerHTML = creatorCardHtml(provenance);
      kv.innerHTML = `<dt>size</dt><dd>${escapeHtml(formatBytes(bytes.byteLength))}</dd>
        <dt>cache</dt><dd>immutable · max-age=31536000</dd>`;

      const env = parseEnvelope(bytes);
      const display = env ? envelopePayload(env) : bytes;
      if (looksLikeText(display)) {
        preview.textContent = decodeText(display).slice(0, 200_000);
      } else {
        preview.textContent = `(binary, ${formatBytes(display.byteLength)} — use Download)`;
      }
      this.renderTipForm(tipSlot, cid, provenance);
    })();
  }

  private renderTipForm(
    host: HTMLElement,
    cid: string,
    provenance: { kind: string; did?: string },
  ): void {
    const toDid = provenance.kind === 'signed-verified' ? (provenance as { did: string }).did : undefined;
    host.innerHTML = `
      <div class="g2-field" style="margin-top:12px"><label>Tip the author (off-chain note)</label>
        <div style="display:flex;gap:8px">
          <input type="text" data-slot="amount" placeholder="5 GEN" style="max-width:140px" />
          <input type="text" data-slot="note" placeholder="optional note" style="flex:1" />
          <button type="button" class="g2-btn ghost" data-act="tip">Record</button>
        </div>
        <p class="g2-small g2-muted" style="margin:4px 0 0">No money moves — this only records an
        off-chain intention in this browser${toDid ? ` for <span class="mono">${escapeHtml(shortId(toDid))}</span>` : ''}.</p>
      </div>`;
    const amount = host.querySelector('[data-slot="amount"]') as HTMLInputElement;
    const note = host.querySelector('[data-slot="note"]') as HTMLInputElement;
    (host.querySelector('[data-act="tip"]') as HTMLButtonElement).addEventListener('click', () => {
      try {
        this.state.recordTip(
          createTip({ cid, amount: amount.value, toDid, note: note.value }),
        );
        toast('Tip intention recorded locally', 'ok');
        amount.value = '';
        note.value = '';
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error');
      }
    });
  }

  // ----- explore -----

  private renderExplore(host: HTMLElement, initialQuery: string, alive: () => boolean): void {
    this.viewHead(
      host,
      initialQuery ? `Results for “${initialQuery}”` : 'Explore',
      initialQuery
        ? 'Signed titles and tags across your node and its peers. Ranking: exact tag, then title — no engagement algorithm.'
        : 'Everything stored on this node. Click an address to verify and read it.',
    );
    if (initialQuery) {
      const feed = document.createElement('div');
      feed.className = 'g2-feed';
      feed.innerHTML = `<p class="g2-muted">Searching…</p>`;
      host.appendChild(feed);
      void (async () => {
        try {
          const { results } = await this.client.search(initialQuery);
          if (!alive()) return;
          feed.innerHTML = results.length
            ? ''
            : `<div class="g2-empty"><p>No signed post matches “${escapeHtml(initialQuery)}” yet.</p></div>`;
          for (const hit of results) {
            feed.appendChild(
              this.postCard({ ...hit, holders: hit.holders.length, createdAt: Date.now() }),
            );
          }
        } catch {
          if (alive()) feed.innerHTML = `<div class="g2-alert error">Search failed — node unreachable.</div>`;
        }
      })();
      return;
    }
    const card = document.createElement('section');
    card.className = 'g2-card';
    card.innerHTML = `<div data-slot="search"></div><div class="g2-list" data-slot="list"></div>
      <p class="g2-small g2-muted" data-slot="count"></p>`;
    host.appendChild(card);
    const list = card.querySelector('[data-slot="list"]') as HTMLElement;
    const count = card.querySelector('[data-slot="count"]') as HTMLElement;
    let all: string[] = [];
    let query = initialQuery;

    const draw = (): void => {
      if (!alive()) return;
      list.innerHTML = '';
      const flagged = this.state.snapshot.flagged;
      const visible = rankCids(
        filterCids(
          all.map(c => ({ cid: c })),
          query,
        ),
        query,
      );
      const shown = visible.filter(v => !(v.cid in flagged));
      const hidden = visible.filter(v => v.cid in flagged);
      count.textContent =
        `${shown.length} shown · ${hidden.length} flagged-hidden · ${all.length} stored on node`;
      if (shown.length === 0) {
        list.innerHTML = `<p class="g2-muted g2-small">Nothing matches. Publish something, or mirror from a peer.</p>`;
      }
      for (const item of shown.slice(0, 200)) {
        const row = document.createElement('div');
        list.appendChild(row);
        void mountContentCard(row, {
          cid: item.cid,
          client: this.client,
          compact: this.settings.compactCids,
        });
      }
      for (const item of hidden) {
        const row = document.createElement('div');
        list.appendChild(row);
        void mountContentCard(row, {
          cid: item.cid,
          client: this.client,
          compact: this.settings.compactCids,
          flagged: flagged[item.cid] ?? 'flagged',
          onUnflag: c => this.state.unflagCid(c),
        });
      }
    };

    mountSearchBox(card.querySelector('[data-slot="search"]') as HTMLElement, {
      placeholder: 'Filter by content id…',
      initial: query,
      onSearch: q => {
        query = q;
        draw();
      },
    });

    list.innerHTML = `<p class="g2-muted g2-small">Loading node index…</p>`;
    void this.client
      .listCids()
      .then(res => {
        all = res.cids;
        draw();
      })
      .catch(err => {
        if (!alive()) return;
        list.innerHTML = `<div class="g2-alert error">Could not list node content: ${escapeHtml(
          err instanceof Error ? err.message : String(err),
        )}</div>`;
      });
    this.state.subscribe(() => draw());
  }

  // ----- peers -----

  private renderPeers(host: HTMLElement, alive: () => boolean): void {
    this.viewHead(
      host,
      'Peers',
      'Point the browser at any GEN2 node, check its health, and pull content across with verified mirroring.',
    );
    const grid = document.createElement('div');
    grid.className = 'g2-grid cols-2';
    host.appendChild(grid);

    const nodeCard = document.createElement('section');
    nodeCard.className = 'g2-card';
    nodeCard.innerHTML = `
      <h2>This browser's node</h2>
      <div class="g2-field"><label for="g2-node-url">Node URL</label>
        <input id="g2-node-url" type="url" value="${escapeHtml(this.settings.nodeUrl)}" /></div>
      <div class="g2-actions"><button type="button" class="g2-btn primary" data-act="save">Use this node</button></div>
      <div data-slot="health" style="margin-top:10px"></div>`;
    grid.appendChild(nodeCard);
    const urlInput = nodeCard.querySelector('input') as HTMLInputElement;
    const healthSlot = nodeCard.querySelector('[data-slot="health"]') as HTMLElement;
    const checkHealth = async (): Promise<void> => {
      healthSlot.innerHTML = `<p class="g2-small g2-muted">Checking…</p>`;
      try {
        const { latencyMs } = await this.client.health();
        if (!alive()) return;
        healthSlot.innerHTML = `<div class="g2-alert ok">Node answered /health in ${latencyMs} ms.</div>`;
      } catch {
        if (!alive()) return;
        healthSlot.innerHTML = `<div class="g2-alert error">Node unreachable. Check the URL.</div>`;
      }
    };
    void checkHealth();
    (nodeCard.querySelector('[data-act="save"]') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        const next = parseNodeUrl(urlInput.value, this.settings.nodeUrl);
        this.settings = { ...this.settings, nodeUrl: next };
        saveSettings(this.settings);
        this.client.setBaseUrl(next);
        this.syncFooterNode();
        urlInput.value = next;
        toast('Node URL saved', 'ok');
        void checkHealth();
      },
    );

    const mirrorCard = document.createElement('section');
    mirrorCard.className = 'g2-card';
    mirrorCard.innerHTML = `
      <h2>Mirror from a peer</h2>
      <div class="g2-field"><label for="g2-m-origin">Peer origin</label>
        <input id="g2-m-origin" type="url" placeholder="http://127.0.0.1:4546" /></div>
      <div class="g2-field"><label for="g2-m-cid">Content id</label>
        <input id="g2-m-cid" type="text" class="mono" placeholder="g2…" /></div>
      <div class="g2-actions"><button type="button" class="g2-btn primary" data-act="mirror">Mirror</button></div>
      <div data-slot="out"></div>`;
    grid.appendChild(mirrorCard);
    const originInput = mirrorCard.querySelector('#g2-m-origin') as HTMLInputElement;
    const cidInput = mirrorCard.querySelector('#g2-m-cid') as HTMLInputElement;
    const out = mirrorCard.querySelector('[data-slot="out"]') as HTMLElement;
    (mirrorCard.querySelector('[data-act="mirror"]') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        void (async () => {
          const origin = parseNodeUrl(originInput.value, '');
          const cid = parseCidInput(cidInput.value);
          if (!origin || !cid) {
            out.innerHTML = `<div class="g2-alert error">Need a valid http(s) origin and a valid cid.</div>`;
            return;
          }
          if (!(await confirmMirror(cid, origin)) || !alive()) return;
          try {
            const res = await this.client.mirror(origin, cid);
            this.state.rememberCid(res.cid);
            out.innerHTML = `<div class="g2-alert ok">Mirrored
              <a class="mono" href="${routeHref({ name: 'view', cid: res.cid })}">${escapeHtml(
                res.cid,
              )}</a> (${formatBytes(res.size)}).</div>`;
          } catch (err) {
            out.innerHTML = `<div class="g2-alert error">Mirror failed: ${escapeHtml(
              err instanceof Error ? err.message : String(err),
            )}</div>`;
          }
        })();
      },
    );
  }

  // ----- identity -----

  private renderIdentity(host: HTMLElement, alive: () => boolean): void {
    void alive;
    this.viewHead(
      host,
      'Account',
      'Your account is yours: username + password, same on any device, no company holds it.',
    );
    const grid = document.createElement('div');
    grid.className = 'g2-grid cols-2';
    host.appendChild(grid);

    const listCard = document.createElement('section');
    listCard.className = 'g2-card';
    listCard.innerHTML = `<h2>Accounts on this device</h2><div data-slot="list"></div>`;
    grid.appendChild(listCard);

    const newCard = document.createElement('section');
    newCard.className = 'g2-card';
    newCard.innerHTML = `
      <h2>Your GEN2 account</h2>
      <p class="g2-small g2-muted">Username + password is your account — same on any
      device, no company holds it, nobody can reset it. Use a strong password.</p>
      <div class="g2-field"><label for="g2-id-label">Username</label>
        <input id="g2-id-label" type="text" placeholder="e.g. adnan" maxlength="32" autocomplete="username" /></div>
      <div class="g2-field"><label for="g2-id-pass">Password</label>
        <input id="g2-id-pass" type="password" placeholder="8+ characters, longer is safer" autocomplete="current-password" /></div>
      <div class="g2-actions"><button type="button" class="g2-btn primary" data-act="create">Create account / Log in</button></div>
      <p class="g2-small g2-muted" data-slot="support"></p>`;
    grid.appendChild(newCard);
    const labelInput = newCard.querySelector('input') as HTMLInputElement;
    const support = newCard.querySelector('[data-slot="support"]') as HTMLElement;
    void ed25519Supported().then(ok => {
      if (!alive()) return;
      support.textContent = ok
        ? 'This browser supports Ed25519 signing.'
        : 'This browser cannot do Ed25519 — identities are view-only here, publishing stays unsigned.';
    });

    const draw = (): void => {
      const list = listCard.querySelector('[data-slot="list"]') as HTMLElement;
      const identities = listIdentities();
      const active = this.state.snapshot.activeIdentityDid;
      if (identities.length === 0) {
        list.innerHTML = `<p class="g2-muted g2-small">No account on this device yet. Create one below — or log in with your username and password.</p>`;
        return;
      }
      list.innerHTML = '';
      for (const identity of identities) {
        const row = document.createElement('div');
        row.className = 'g2-list-item';
        row.innerHTML = `
          <span class="grow"><strong>${escapeHtml(identity.label)}</strong><br />
          <span class="mono g2-small" style="word-break:break-all">${escapeHtml(identity.did)}</span></span>
          ${identity.did === active ? '<span class="tag live">active</span>' : ''}`;
        const actions = document.createElement('span');
        actions.style.display = 'flex';
        actions.style.gap = '6px';
        if (identity.did !== active) {
          const use = document.createElement('button');
          use.type = 'button';
          use.className = 'g2-copy';
          use.textContent = 'use';
          use.addEventListener('click', () => {
            this.state.setActiveIdentity(identity.did);
            this.refreshIdentityBadge();
            draw();
          });
          actions.appendChild(use);
        }
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'g2-copy';
        del.textContent = 'delete';
        del.addEventListener('click', () => {
          void confirmDeleteIdentity(identity.did).then(ok => {
            if (!ok) return;
            removeIdentity(identity.did);
            if (this.state.snapshot.activeIdentityDid === identity.did) {
              this.state.setActiveIdentity(null);
            }
            this.refreshIdentityBadge();
            draw();
          });
        });
        actions.appendChild(del);
        row.appendChild(actions);
        list.appendChild(row);
      }
    };
    draw();

    (newCard.querySelector('[data-act="create"]') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        void (async () => {
          try {
            const pass = (newCard.querySelector('#g2-id-pass') as HTMLInputElement).value;
            const identity = await accountIdentity(labelInput.value, pass);
            this.state.setActiveIdentity(identity.did);
            this.refreshIdentityBadge();
            // Publish signed profile so people see the username, not a code.
            try {
              const profile = await buildProfile(
                { did: identity.did, username: identity.label },
                b => signWithIdentity(identity, b),
              );
              await this.client.postProfile(profile);
            } catch { /* node offline: profile publishes next login */ }
            labelInput.value = '';
            (newCard.querySelector('#g2-id-pass') as HTMLInputElement).value = '';
            toast(`Logged in as ${identity.label}`, 'ok');
            draw();
          } catch (err) {
            toast(err instanceof Error ? err.message : 'Account failed', 'error');
          }
        })();
      },
    );

    const tipsCard = document.createElement('section');
    tipsCard.className = 'g2-card';
    tipsCard.style.gridColumn = '1 / -1';
    const tips = this.state.snapshot.tips;
    tipsCard.innerHTML = `<h2>Off-chain tip ledger <span class="tag">local only</span></h2>
      <p class="g2-small g2-muted">Intentions you recorded. Nothing here settles or moves money.</p>
      ${
        tips.length === 0
          ? `<p class="g2-small g2-muted">No tips recorded yet — tip from any content page.</p>`
          : `<ul class="g2-list">${tips
              .slice(0, 20)
              .map(
                t => `<li class="g2-list-item"><span class="grow mono g2-small">${escapeHtml(
                  t.amount,
                )} → ${escapeHtml(shortId(t.cid))}${
                  t.toDid ? ` · ${escapeHtml(shortId(t.toDid))}` : ''
                }${t.note ? ` · ${escapeHtml(t.note)}` : ''}</span></li>`,
              )
              .join('')}</ul>`
      }
      <div class="g2-actions"><button type="button" class="g2-btn ghost" data-act="export">Export JSON</button></div>`;
    host.appendChild(tipsCard);
    (tipsCard.querySelector('[data-act="export"]') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        const blob = new Blob([exportLedger(this.state.snapshot.tips)], {
          type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'gen2-tips.json';
        a.click();
        URL.revokeObjectURL(url);
      },
    );
  }
}
