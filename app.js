'use strict';

const DATA_FILES = {
  title: 'data/title.json',
  brand: 'data/brand.json',
  info: 'data/info.json',
  caseStudies: 'data/case_studies.json',
  urlItems: 'data/url_items.json',
  iframeItems: 'data/iframe_items.json',
  legacyPortfolio: 'data/portfolio.json'
};
const THUMB_WIDTH = 808;
const THUMB_HEIGHT = 632;

const DEFAULT_IFRAME_ALLOW =
  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';

const IFRAME_ALLOW_LIST = new Set([
  'accelerometer',
  'autoplay',
  'clipboard-write',
  'encrypted-media',
  'fullscreen',
  'gyroscope',
  'picture-in-picture',
  'web-share'
]);

const IFRAME_SANDBOX_LIST = new Set([
  'allow-forms',
  'allow-pointer-lock',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-presentation',
  'allow-same-origin',
  'allow-scripts'
]);

let titleData = {};
let brandData = {};
let infoData = {};
let portfolio = [];
let activeFilter = 'All';

const $ = id => document.getElementById(id);

function safeUrl(v, relative = false) {
  if (typeof v !== 'string' || !v.trim()) return '';
  try {
    const u = new URL(v, location.href);
    if (!['https:', 'http:'].includes(u.protocol)) return '';
    if (!relative && !/^https?:\/\//i.test(v)) return '';
    return u.href;
  } catch {
    return '';
  }
}

function asset(v) {
  if (typeof v !== 'string' || !v.trim()) return '';
  // Pages CMS stores media paths with a leading slash (e.g. /assets/projects/...).
  // Resolve them relative to the site base so GitHub Pages project subpaths keep working.
  const path = v.trim().replace(/^\/+/, '');
  return safeUrl(path, true);
}

function esc(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function inlineMd(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

function md(s) {
  return String(s || '')
    .split(/\n\s*\n/)
    .map(p => {
      const h = p.match(/^(#{1,3})\s+(.+)$/);
      if (h) return `<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`;
      if (/^[-*+]\s/m.test(p)) {
        return '<ul>' + p.split('\n').filter(x => /^[-*+]\s/.test(x)).map(x => `<li>${inlineMd(x.replace(/^[-*+]\s/, ''))}</li>`).join('') + '</ul>';
      }
      return `<p>${inlineMd(p.replace(/\n/g, ' '))}</p>`;
    })
    .join('');
}

function yt(v) {
  try {
    const u = new URL(v);
    const h = u.hostname.replace(/^www\./, '').toLowerCase();

    // Only parse YouTube hosts. Wistia URLs also use the path /embed/iframe/ID;
    // without this host check, "iframe" was incorrectly treated as a YouTube ID.
    const isYouTubeHost =
      h === 'youtu.be' ||
      h === 'youtube.com' || h.endsWith('.youtube.com') ||
      h === 'youtube-nocookie.com' || h.endsWith('.youtube-nocookie.com');
    if (!isYouTubeHost) return '';

    let id = h === 'youtu.be'
      ? u.pathname.split('/').filter(Boolean)[0]
      : u.searchParams.get('v');
    if (!id) {
      const a = u.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live'].includes(a[0])) id = a[1];
    }
    return /^[\w-]{6,20}$/.test(id || '') ? `https://www.youtube-nocookie.com/embed/${id}` : '';
  } catch {
    return '';
  }
}

function vimeo(v) {
  try {
    const u = new URL(v);
    if (!/(^|\.)vimeo\.com$/i.test(u.hostname)) return '';
    const id = u.pathname.split('/').filter(Boolean).find(part => /^\d+$/.test(part));
    return id ? `https://player.vimeo.com/video/${id}` : '';
  } catch {
    return '';
  }
}

function decodeBasicEntities(v = '') {
  return String(v)
    .replace(/&amp;/gi, '&')
    .replace(/&#0*38;/g, '&')
    .replace(/&#x0*26;/gi, '&');
}

function parsePxNumber(v) {
  const s = String(v || '').trim();
  if (!s || s.includes('%')) return 0;
  const m = s.match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
  return m ? Number(m[1]) : 0;
}

function isVideoEmbedHost(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return (
      host.includes('wistia.net') ||
      host.includes('wistia.com') ||
      host.includes('youtube.com') ||
      host.includes('youtube-nocookie.com') ||
      host.includes('youtu.be') ||
      host.includes('vimeo.com')
    );
  } catch {
    return false;
  }
}

function wistia(v) {
  try {
    const u = new URL(v);
    const h = u.hostname.replace(/^www\./, '').toLowerCase();
    if (/(^|\.)wistia\.(net|com)$/i.test(h) && /\/embed\/iframe\/[a-z0-9]+/i.test(u.pathname)) {
      return u.href;
    }
    return '';
  } catch {
    return '';
  }
}

function isDirectVideo(v) {
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(String(v || ''));
}

function getPublishedProjects() {
  return portfolio.filter(p => p && p.published !== false);
}

function getHomeTitle() {
  return titleData.page_title || brandData.brand_name || infoData.name || 'Portfolio';
}

function projectType(p) {
  if (p.item_type === 'link') return projectLinkMode(p) === 'embed' ? 'iframe' : 'url';
  if (p.item_type) return p.item_type;
  // Backward compatibility for older Behance-only project entries.
  if (p.behance_url || p.behance_embed_url) return 'link';
  return 'case_study';
}

function projectLinkMode(p) {
  if (p.link_mode) return p.link_mode;
  return p.embed_url || p.behance_embed_url ? 'embed' : 'url';
}

function projectExternalUrl(p) {
  return safeUrl(p.link_url || p.behance_url || p.url || '');
}

function platformLabel(p) {
  if (p.platform_label || p.platform) return p.platform_label || p.platform;
  const candidate =
    safeUrl(p.link_url || p.behance_url || '') ||
    parseEmbedInput(p.embed_url || p.behance_embed_url || '')?.src ||
    '';
  try {
    const host = new URL(candidate).hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('behance.net')) return 'Behance';
    if (host.includes('wistia.net') || host.includes('wistia.com')) return 'Wistia';
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'YouTube';
    if (host.includes('vimeo.com')) return 'Vimeo';
    if (host.includes('artstation.com')) return 'ArtStation';
    if (host.includes('sketchfab.com')) return 'Sketchfab';
    if (host.includes('instagram.com')) return 'Instagram';
    if (host.includes('linkedin.com')) return 'LinkedIn';
    return host.replace(/^m\./, '');
  } catch {
    return 'External Link';
  }
}

function cssColor(value) {
  const v = String(value || '').trim();
  if (!v || !window.CSS || !CSS.supports('color', v)) return '';
  return v;
}

function numberInRange(value, min, max, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function renderTitle() {
  const t = titleData || {};
  document.title = getHomeTitle();
  const metaDesc = $('metaDescription') || document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', t.meta_description || '');
  const status = t.site_status || '';
  $('siteStatus').textContent = status;
  $('siteStatus').hidden = !status;
  $('projectsHeading').textContent = t.projects_heading || 'Projects';
}

function renderBrand() {
  const b = brandData || {};
  const label = b.brand_name || '';
  const logo = asset(b.brand_logo);
  const brandEl = $('brandHome');
  brandEl.replaceChildren();
  if (logo) {
    const img = document.createElement('img');
    img.className = 'brand-logo';
    img.src = logo;
    img.alt = label || 'Brand logo';
    brandEl.append(img);
  }
  if (label) brandEl.append(document.createTextNode(label));
  $('footerName').textContent = b.footer_name || infoData.name || label;
}

function renderInfo() {
  const p = infoData || {};
  const n = p.name || '';
  $('profileName').textContent = n;
  $('profileName').hidden = !n;
  $('profileRole').textContent = p.role || '';
  $('profileRole').hidden = !p.role;
  $('profileLocation').textContent = p.location || '';
  $('profileLocation').hidden = !p.location;
  $('profileAvailability').textContent = p.availability || '';
  $('profileAvailability').hidden = !p.availability;
  $('profileBio').textContent = p.bio || '';
  $('profileBio').hidden = !p.bio;

  const av = asset(p.avatar);
  $('avatarImage').hidden = !av;
  if (av) {
    $('avatarImage').src = av;
    $('avatarImage').alt = n || 'Profile avatar';
    $('avatarInitial').hidden = true;
  } else {
    $('avatarInitial').textContent = n ? n.charAt(0).toUpperCase() : '';
    $('avatarInitial').hidden = !n;
  }

  const ban = asset(p.banner);
  $('profileBanner').style.backgroundImage = ban ? `url(${JSON.stringify(ban)})` : '';

  const links = [];
  if (p.behance) links.push({ label: 'My Behance', url: p.behance });
  if (p.email) links.push({ label: 'Contact', url: 'mailto:' + p.email });
  if (Array.isArray(p.social_links)) links.push(...p.social_links);

  $('profileLinks').replaceChildren();
  links.forEach(x => {
    const href = String(x.url || '').startsWith('mailto:') ? x.url : safeUrl(x.url);
    if (!href) return;
    const a = document.createElement('a');
    a.className = 'profile-link';
    a.href = href;
    a.textContent = (x.label || 'Link') + ' ↗';
    if (!href.startsWith('mailto:')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    $('profileLinks').append(a);
  });
  $('profileLinks').hidden = !links.length;

  $('statProjects').textContent = getPublishedProjects().length;
  $('statAppreciations').textContent = p.appreciations || '—';
  $('statFollowers').textContent = p.followers || '—';
  $('statFollowing').textContent = p.following || '—';
  $('profileStats').hidden = p.show_stats === false;
}

function renderFilters() {
  const published = getPublishedProjects();
  const cats = ['All', ...new Set(published.map(p => p.category || 'Other'))];
  if (!cats.includes(activeFilter)) activeFilter = 'All';
  $('filters').replaceChildren();
  cats.forEach(c => {
    const b = document.createElement('button');
    b.className = 'filter' + (c === activeFilter ? ' active' : '');
    b.textContent = c;
    b.dataset.filter = c;
    $('filters').append(b);
  });
}

function remoteProjectThumbnail(p) {
  const url = safeUrl(p.link_url || p.url || '') || parseEmbedInput(p.embed_url || '')?.src || '';
  if (!url) return '';
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    let id = '';
    if (host === 'youtu.be') id = u.pathname.split('/').filter(Boolean)[0] || '';
    if (host.includes('youtube.com')) id = u.searchParams.get('v') || u.pathname.match(/\/(?:embed|shorts)\/([^/?]+)/)?.[1] || '';
    if (id) return `https://img.youtube.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
    // Generic page preview fallback. The site may block third-party screenshot services.
    return `https://image.thum.io/get/width/808/crop/632/noanimate/${encodeURIComponent(url)}`;
  } catch { return ''; }
}

function createProjectCard(p) {
  const kind = projectType(p);
  const direct = kind === 'url';
  const href = direct ? projectExternalUrl(p) : '';
  const card = document.createElement(direct && href ? 'a' : 'article');
  card.className = 'project';
  if (direct && href) {
    card.href = href;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.setAttribute('aria-label', `${p.title || 'Project'} — ${platformLabel(p)}`);
  } else {
    card.tabIndex = 0;
    card.setAttribute('role', 'link');
  }

  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  const src = asset(p.thumbnail) || (kind === 'url' || kind === 'iframe' ? remoteProjectThumbnail(p) : '');
  if (src) {
    const im = document.createElement('img');
    im.src = src;
    im.alt = p.title || '';
    im.width = THUMB_WIDTH;
    im.height = THUMB_HEIGHT;
    im.loading = 'lazy';
    im.onerror = () => {
      im.remove();
      thumb.classList.add('thumb-placeholder');
      if (!thumb.querySelector('.thumb-placeholder-text')) {
        const label = document.createElement('span');
        label.className = 'thumb-placeholder-text';
        label.textContent = 'Project thumbnail';
        thumb.append(label);
      }
    };
    thumb.append(im);
  } else {
    thumb.className += ' thumb-placeholder';
    thumb.textContent = 'Project thumbnail';
  }

  if (kind === 'url' || kind === 'iframe') {
    const badge = document.createElement('span');
    badge.className = 'project-badge';
    badge.textContent = p.platform || platformLabel(p);
    thumb.append(badge);
  }

  const title = document.createElement('div');
  title.className = 'ptitle';
  title.textContent = p.title || '';

  const meta = document.createElement('div');
  meta.className = 'pmeta';
  meta.textContent = p.category || 'Other';

  card.append(thumb, title, meta);
  if (!direct || !href) {
    card.onclick = () => openProject(p.slug);
    card.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openProject(p.slug);
      }
    };
  }
  return card;
}

function renderProjects() {
  const published = getPublishedProjects();
  const items = published.filter(p => activeFilter === 'All' || (p.category || 'Other') === activeFilter);
  $('countLabel').textContent = items.length + (items.length === 1 ? ' project' : ' projects');
  $('grid').replaceChildren();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No projects yet.';
    $('grid').append(empty);
    return;
  }
  items.forEach(p => $('grid').append(createProjectCard(p)));
}

function applySectionLayout(section, block, defaultWidth = 100) {
  const bg = cssColor(block.background_color);
  if (bg) section.style.backgroundColor = bg;
  section.style.paddingTop = `${numberInRange(block.padding_top, 0, 500, 0)}px`;
  section.style.paddingBottom = `${numberInRange(block.padding_bottom, 0, 500, 0)}px`;

  const width = numberInRange(block.width, 20, 100, defaultWidth);
  const align = ['left', 'center', 'right'].includes(block.alignment) ? block.alignment : 'center';
  const inner = section.querySelector('.case-section-inner');
  if (!inner) return;
  inner.style.width = `${width}%`;
  inner.style.marginLeft = align === 'right' ? 'auto' : align === 'center' ? 'auto' : '0';
  inner.style.marginRight = align === 'left' ? 'auto' : align === 'center' ? 'auto' : '0';
  const x = numberInRange(block.offset_x, -1500, 1500, 0);
  const y = numberInRange(block.offset_y, -1500, 1500, 0);
  if (x || y) inner.style.transform = `translate(${x}px, ${y}px)`;
}

function videoEmbedUrl(value) {
  return yt(value) || vimeo(value) || wistia(value) || '';
}

function parseEmbedInput(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  if (/<iframe\b/i.test(raw)) {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const el = doc.querySelector('iframe');
    if (!el) return null;

    // DOMParser decodes HTML entities (such as &amp;) inside attributes automatically.
    let rawSrc = (el.getAttribute('src') || '').trim();
    if (rawSrc.startsWith('//')) rawSrc = `https:${rawSrc}`;
    const validated = safeUrl(rawSrc);
    if (!validated) return null;

    const src = videoEmbedUrl(validated) || validated;
    const allowSet = new Set(DEFAULT_IFRAME_ALLOW.split(';').map(s => s.trim()));
    (el.getAttribute('allow') || '').split(';').forEach(part => {
      const token = part.trim().split(/\s+/)[0]?.toLowerCase();
      if (token && IFRAME_ALLOW_LIST.has(token)) allowSet.add(token);
    });

    const sandbox = (el.getAttribute('sandbox') || '')
      .split(/\s+/)
      .map(s => s.trim().toLowerCase())
      .filter(s => IFRAME_SANDBOX_LIST.has(s))
      .join(' ');

    const rawScrolling = (el.getAttribute('scrolling') || '').trim().toLowerCase();
    const scrolling = ['no', 'yes', 'auto'].includes(rawScrolling) ? rawScrolling : '';

    const w = parsePxNumber(el.getAttribute('width'));
    const h = parsePxNumber(el.getAttribute('height'));
    const aspectRatio = w > 0 && h > 0 ? `${w} / ${h}` : '';

    return {
      src,
      title: (el.getAttribute('title') || '').trim(),
      allow: [...allowSet].join('; '),
      sandbox,
      scrolling,
      aspectRatio,
      isVideo: isVideoEmbedHost(src)
    };
  }

  let clean = decodeBasicEntities(raw);
  if (clean.startsWith('//')) clean = `https:${clean}`;
  const validated = safeUrl(clean);
  if (!validated) return null;

  const src = videoEmbedUrl(validated) || validated;
  return {
    src,
    title: '',
    allow: DEFAULT_IFRAME_ALLOW,
    sandbox: '',
    scrolling: '',
    aspectRatio: '',
    isVideo: isVideoEmbedHost(src)
  };
}

function normalizedEmbedUrl(value) {
  return parseEmbedInput(value)?.src || '';
}

function createSafeIframe(config, fallbackTitle = 'Embedded content') {
  const frame = document.createElement('iframe');
  frame.src = config.src;
  frame.title = config.title || fallbackTitle;
  // Project detail embeds must initialize as soon as their page is opened.
  // Lazy loading can leave a just-opened embed as an empty/black rectangle.
  frame.loading = 'eager';
  frame.allow = config.allow || DEFAULT_IFRAME_ALLOW;
  // Wistia/YouTube/Vimeo need their own origin, scripts and media APIs. A
  // sandbox copied from a third-party snippet can silently prevent playback.
  if (config.isVideo || isVideoEmbedHost(config.src)) {
    frame.allow = `${frame.allow}; fullscreen; autoplay; encrypted-media; picture-in-picture`;
  } else if (config.sandbox) {
    // Preserve a supplied sandbox only for non-video embeds.
    frame.setAttribute('sandbox', config.sandbox);
  }
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  if (config.scrolling) frame.setAttribute('scrolling', config.scrolling);
  return frame;
}

function renderVideoBlock(inner, block) {
  const file = asset(block.video_file || block.video || '');
  const url = safeUrl(block.video_url || '');
  const directSource = file || (url && isDirectVideo(url) ? url : '');
  if (directSource) {
    const video = document.createElement('video');
    video.className = 'case-study-video';
    video.controls = block.controls !== false;
    video.playsInline = true;
    video.preload = 'metadata';
    if (block.poster_image) video.poster = asset(block.poster_image);
    const source = document.createElement('source');
    source.src = directSource;
    video.append(source);
    inner.append(video);
    return true;
  }
  const embedConfig = parseEmbedInput(block.embed_url || '') || parseEmbedInput(videoEmbedUrl(url));
  if (!embedConfig) return false;
  const frame = createSafeIframe(embedConfig, block.heading || 'Project video');
  inner.className += ' case-section-video';
  if (embedConfig.aspectRatio) inner.style.aspectRatio = embedConfig.aspectRatio;
  inner.append(frame);
  return true;
}

function renderSections(sections = []) {
  const root = $('caseStudySections');
  root.replaceChildren();
  const ordered = sections.map((s, index) => ({ ...s, __index: index }))
    .sort((a, b) => {
      const ao = Number(a.order);
      const bo = Number(b.order);
      const ah = Number.isFinite(ao) && a.order !== '' && a.order != null;
      const bh = Number.isFinite(bo) && b.order !== '' && b.order != null;
      if (ah && bh) return ao - bo || a.__index - b.__index;
      if (ah) return -1;
      if (bh) return 1;
      return a.__index - b.__index;
    });

  ordered.forEach(block => {
    const type = block.type || block._block || 'text';
    const section = document.createElement('section');
    // Embed sizing belongs to the iframe wrapper, not the whole section,
    // so an optional heading can sit above the video without being clipped.
    section.className = type === 'embed'
      ? 'case-section case-section-embed-section'
      : `case-section case-section-${type}`;
    let embedHasTitle = false;
    const inner = document.createElement('div');
    inner.className = 'case-section-inner';
    section.append(inner);

    if (type === 'image') {
      const src = asset(block.image);
      if (!src) return;
      const figure = document.createElement('figure');
      const im = document.createElement('img');
      im.src = src;
      im.alt = block.alt || block.caption || '';
      im.loading = 'lazy';
      im.decoding = 'async';
      if (block.image_fit === 'cover') im.className = 'image-cover';
      figure.append(im);
      if (block.caption) {
        const cap = document.createElement('figcaption');
        cap.textContent = block.caption;
        figure.append(cap);
      }
      inner.append(figure);
    } else if (type === 'video') {
      if (!renderVideoBlock(inner, block)) return;
    } else if (type === 'embed') {
      const embedConfig = parseEmbedInput(block.embed_url || '');
      if (!embedConfig) return;

      const embedTitle = String(block.embed_title || '').trim();
      embedHasTitle = Boolean(embedTitle);
      if (embedHasTitle) {
        const heading = document.createElement('h2');
        heading.className = 'case-section-embed-title';
        heading.textContent = embedTitle;
        heading.style.fontSize = '18px';
        heading.style.fontWeight = '600';
        heading.style.lineHeight = '1.35';
        heading.style.letterSpacing = '-0.2px';
        heading.style.margin = '0 0 12px';
        inner.append(heading);
      }

      const frameWrap = document.createElement('div');
      frameWrap.className = 'case-section-embed';
      if (embedConfig.aspectRatio) frameWrap.style.aspectRatio = embedConfig.aspectRatio;
      const frame = createSafeIframe(embedConfig, embedTitle || 'Embedded project');
      frameWrap.append(frame);
      inner.append(frameWrap);
    } else if (type === 'spacer') {
      section.style.height = `${numberInRange(block.height, 10, 1200, 80)}px`;
      section.style.padding = '0';
    } else {
      inner.className += ' case-section-text';
      if (block.heading) {
        const heading = document.createElement('h2');
        heading.textContent = block.heading;
        inner.append(heading);
      }
      const content = document.createElement('div');
      content.className = 'case-section-copy markdown-content';
      content.innerHTML = md(block.text || block.body || '');
      inner.append(content);
    }

    applySectionLayout(section, block, type === 'text' ? 85 : 100);
    // Untitled embeds remain flush against adjacent embeds. A titled embed
    // gets breathing room above and below its heading + player group.
    if (type === 'embed' && embedHasTitle) {
      section.style.marginTop = '20px';
      section.style.marginBottom = '20px';
    }
    root.append(section);
  });
  root.hidden = !root.children.length;
}

function renderVideos(videos = []) {
  const root = $('postVideos');
  root.replaceChildren();
  videos.forEach(v => {
    const src = videoEmbedUrl(v);
    if (!src) return;
    const wrap = document.createElement('div');
    wrap.className = 'video';
    const frame = document.createElement('iframe');
    frame.src = src;
    frame.loading = 'lazy';
    frame.allowFullscreen = true;
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    wrap.append(frame);
    root.append(wrap);
  });
  root.hidden = !root.children.length;
}

function renderMusic(project) {
  const root = $('postMusic');
  root.replaceChildren();
  const src = asset(project.music_file || project.music_url || '');
  if (!src) {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  root.className = 'post-music';
  const audio = document.createElement('audio');
  audio.controls = true;
  audio.preload = 'metadata';
  audio.loop = project.music_loop === true;
  audio.autoplay = project.music_autoplay === true;
  const source = document.createElement('source');
  source.src = src;
  audio.append(source);
  root.append(audio);
  if (project.music_autoplay === true) {
    const note = document.createElement('div');
    note.className = 'music-note';
    note.textContent = 'Autoplay có thể bị trình duyệt chặn. Nhấn Play nếu nhạc chưa tự phát.';
    root.append(note);
    // Explicit play attempt lets browsers start playback when their policy allows it.
    audio.play().catch(() => {});
  }
}

function renderExternalEmbed(project) {
  const root = $('behanceArea');
  root.replaceChildren();
  const embedConfig =
    parseEmbedInput(project.embed_url || project.behance_embed_url || '') ||
    parseEmbedInput(videoEmbedUrl(project.link_url || project.behance_url || '')) ||
    parseEmbedInput(project.link_url || '');
  const target = projectExternalUrl(project);

  if (embedConfig) {
    root.className = 'external-embed-area';
    const heading = document.createElement('div');
    heading.className = 'external-embed-heading';
    heading.textContent = `Embedded from ${platformLabel(project)}`;
    const frameWrap = document.createElement('div');
    frameWrap.className = 'external-embed-frame';
    if (embedConfig.aspectRatio || embedConfig.isVideo) {
      frameWrap.classList.add('is-ratio');
      if (embedConfig.aspectRatio) frameWrap.style.aspectRatio = embedConfig.aspectRatio;
    }
    if (embedConfig.isVideo) frameWrap.classList.add('is-video');
    const frame = createSafeIframe(embedConfig, `${project.title || 'Project'} — ${platformLabel(project)}`);
    frameWrap.append(frame);
    root.append(heading, frameWrap);
  } else {
    root.className = 'external-embed-area';
    const note = document.createElement('p');
    note.className = 'embed-fallback-note';
    note.textContent = 'Nền tảng này không cung cấp nội dung nhúng hoặc URL nhúng chưa được thiết lập.';
    root.append(note);
  }

  if (target) {
    const actions = document.createElement('div');
    actions.className = 'behance-actions';
    const link = document.createElement('a');
    link.className = 'btn blue';
    link.href = target;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `Open on ${platformLabel(project)} ↗`;
    actions.append(link);
    root.append(actions);
  }
  root.hidden = false;
}

function stopProjectMedia() {
  const musicRoot = $('postMusic');
  const audio = musicRoot?.querySelector('audio');
  if (audio) {
    audio.pause();
    audio.querySelectorAll('source').forEach(s => s.removeAttribute('src'));
    audio.removeAttribute('src');
    audio.load();
  }
  if (musicRoot) {
    musicRoot.replaceChildren();
    musicRoot.hidden = true;
  }
  document.querySelectorAll('#caseStudySections video').forEach(video => {
    video.pause();
    video.querySelectorAll('source').forEach(s => s.removeAttribute('src'));
    video.removeAttribute('src');
    video.load();
  });
  ['caseStudySections', 'postVideos', 'behanceArea'].forEach(id => {
    const el = $(id);
    if (el) {
      el.replaceChildren();
      el.hidden = true;
    }
  });
}

function openProject(slug) {
  const project = getPublishedProjects().find(x => x.slug === slug);
  if (!project) return;
  stopProjectMedia();

  const kind = projectType(project);
  const isExternalEmbed = kind === 'iframe';
  $('homeView').classList.remove('active');
  $('postView').classList.add('active');
  $('postView').classList.toggle('case-study-view', kind === 'case_study');
  $('postView').classList.toggle('external-project-view', isExternalEmbed);
  $('postView').style.backgroundColor = cssColor(project.background_color) || '#ffffff';
  $('postCategory').textContent = project.category || '';
  $('postTitle').textContent = project.title || '';
  $('postDescription').textContent = project.description || '';
  $('postDescription').hidden = !project.description;

  const cover = asset(project.cover_image) || (project.show_thumbnail_as_cover === true ? asset(project.thumbnail) : '');
  $('postCover').hidden = !cover || isExternalEmbed;
  if (cover && !isExternalEmbed) {
    $('postCover').src = cover;
    $('postCover').alt = project.title || '';
    $('postCover').width = THUMB_WIDTH;
    $('postCover').height = THUMB_HEIGHT;
  }

  if (isExternalEmbed) {
    $('postBody').innerHTML = '';
    $('postBody').hidden = true;
    $('caseStudySections').replaceChildren();
    $('caseStudySections').hidden = true;
    $('postVideos').replaceChildren();
    $('postVideos').hidden = true;
    $('postMusic').replaceChildren();
    $('postMusic').hidden = true;
    renderExternalEmbed(project);
  } else {
    $('behanceArea').replaceChildren();
    $('behanceArea').hidden = true;
    $('postBody').innerHTML = md(project.body || '');
    $('postBody').hidden = !project.body;
    renderSections(project.sections || []);
    renderVideos(project.videos || []);
    renderMusic(project);
  }

  const sep = titleData.project_title_separator ?? ' — ';
  document.title = project.title ? `${project.title}${sep}${getHomeTitle()}` : getHomeTitle();
  const hash = '#project/' + encodeURIComponent(slug);
  if (location.hash !== hash) history.pushState(null, '', hash);
  scrollTo(0, 0);
}

function home(update = true) {
  stopProjectMedia();
  $('postView').classList.remove('active', 'case-study-view', 'external-project-view');
  $('postView').style.backgroundColor = '';
  $('homeView').classList.add('active');
  document.title = getHomeTitle();
  if (update && location.hash) history.pushState(null, '', location.pathname + location.search);
  scrollTo(0, 0);
}

function route() {
  const match = location.hash.match(/^#project\/(.+)$/);
  if (!match) {
    home(false);
    return;
  }
  let slug;
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    slug = match[1];
  }
  openProject(slug);
}

async function getJson(path) {
  const url = new URL(path, document.baseURI);
  url.searchParams.set('v', Date.now());
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw Error(path + ' ' + response.status);
  return response.json();
}

async function boot() {
  $('year').textContent = new Date().getFullYear();

  const results = await Promise.allSettled([
    getJson(DATA_FILES.title),
    getJson(DATA_FILES.brand),
    getJson(DATA_FILES.info),
    getJson(DATA_FILES.caseStudies),
    getJson(DATA_FILES.urlItems),
    getJson(DATA_FILES.iframeItems),
    getJson(DATA_FILES.legacyPortfolio)
  ]);

  const keys = ['title', 'brand', 'info', 'caseStudies', 'urlItems', 'iframeItems', 'legacyPortfolio'];
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(`Failed to load ${DATA_FILES[keys[index]]}:`, result.reason);
    }
  });

  if (results[0].status === 'fulfilled' && results[0].value && typeof results[0].value === 'object') {
    titleData = results[0].value;
  }
  if (results[1].status === 'fulfilled' && results[1].value && typeof results[1].value === 'object') {
    brandData = results[1].value;
  }
  if (results[2].status === 'fulfilled' && results[2].value && typeof results[2].value === 'object') {
    infoData = results[2].value;
  }

  renderTitle();
  renderBrand();

  const typedArrays = results.slice(3, 6).map(r => r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []);
  const legacy = results[6].status === 'fulfilled' && Array.isArray(results[6].value) ? results[6].value : [];
  portfolio = [
    ...typedArrays[0].map(item => ({ ...item, item_type: 'case_study' })),
    ...typedArrays[1].map(item => ({ ...item, item_type: 'url' })),
    ...typedArrays[2].map(item => ({ ...item, item_type: 'iframe' })),
    ...legacy
  ]
    .filter((item, index, all) => item && all.findIndex(other => other.slug === item.slug) === index)
    .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));

  if (results.slice(3, 7).some(r => r.status === 'fulfilled')) {
    renderInfo();
    renderFilters();
    renderProjects();
    route();
  } else {
    renderInfo();
    $('countLabel').textContent = '0 projects';
    const error = document.createElement('div');
    error.className = 'error';
    error.textContent = 'Unable to load project data. Check data/case_studies.json, data/url_items.json and data/iframe_items.json.';
    $('grid').replaceChildren(error);
  }
}

$('brandHome').onclick = event => {
  event.preventDefault();
  home();
};
$('backBtn').onclick = event => {
  event.preventDefault();
  home();
};
$('filters').onclick = event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  activeFilter = button.dataset.filter;
  renderFilters();
  renderProjects();
};
addEventListener('hashchange', route);
addEventListener('popstate', route);
boot();
