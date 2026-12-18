const cheerio = require('cheerio');
const { fetchApi } = require('@libs/fetch');

const SITE = 'https://reapernovels.com';
const NOVEL_PATH = /^\/story\/[a-z0-9][a-z0-9-]*\/?$/i;
const CHAPTER_PATH = /^\/story\/[a-z0-9][a-z0-9-]*\/chapter\/[^/]+\/?$/i;

class ReaperNovels {
  constructor() {
    this.id = 'reapernovels';
    this.name = 'Reaper Novels';
    this.icon = 'src/en/reapernovels/icon.png';
    this.site = SITE;
    this.version = '1.0.1';
    this.filters = undefined;
  }

  async popularNovels(page) {
    const path = page > 1 ? `/novels/page/${page}/` : '/novels/';
    return this.fetchStories(path);
  }

  async searchNovels(query, page) {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const path = page > 1
      ? `/novels/page/${page}/?q=${encodeURIComponent(query)}`
      : `/novels/?q=${encodeURIComponent(query)}`;
    const stories = await this.fetchStories(path);
    return stories.filter(story => story.name.toLowerCase().includes(needle));
  }

  async parseNovel(path) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const name = this.normalizeText(
      $('.story__identity-title, .story__title, h1').first().text(),
    ) || path;
    const cover = this.imageUrl(
      $('meta[property="og:image"]').attr('content') ||
        $('.story__identity img, .story__cover img, .story__image img').first().attr('src'),
    );
    const summary = this.normalizeText(
      $('meta[name="description"]').attr('content') ||
        $('.mi-syn-text, .story__summary, .story__synopsis, #sp-synopsis, .mystic-synopsis')
          .first()
          .text(),
    );

    const chapters = await this.collectChapters(path, $, html);
    if (!chapters.length) {
      throw new Error(`Reaper Novels: no chapters listed at ${path}`);
    }

    return { path: this.toPath(path), name, cover, summary, chapters };
  }

  async parseChapter(path) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const content = $(
      '.chapter-formatting, .chapter__content, .chapter-content, .chapter__body, .reader-content, .singular__content, main article',
    )
      .filter((_, element) => this.normalizeText($(element).text()).length > 20)
      .first();
    if (!content.length) {
      throw new Error(`Reaper Novels: chapter content not found at ${path}`);
    }

    content
      .find(
        'script, style, noscript, iframe, form, .chapter__headline, .chapter__meta, .chapter__navigation, .chapter-navigation, .post-navigation, .comments, .comment-section, .share, .sharing, .ads, .ad, .login, .login-prompt, .paywall, .subscription-wall, .reader-gate, [data-ad], [class*="advert"], [id*="advert"], [class*="banner"], [id*="banner"], [class*="login"], [id*="login"]',
      )
      .remove();
    content.find('a').each((_, element) => {
      const text = this.normalizeText($(element).text());
      const href = $(element).attr('href') || '';
      if (/^(previous|next|back to|chapter list|table of contents)/i.test(text)) {
        $(element).closest('p, li, nav, div').remove();
      } else if (/^https?:\/\//i.test(href)) {
        $(element).attr('target', '_blank');
      }
    });
    content.find('*').each((_, element) => {
      if (/sign in to keep reading|create an account to continue/i.test(this.normalizeText($(element).text()))) {
        $(element).closest('p, section, div').remove();
      }
    });

    const result = content.html();
    if (!result || !content.text().trim()) {
      throw new Error(`Reaper Novels: empty chapter at ${path}`);
    }
    return result;
  }

  async fetchStories(path) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const stories = [];
    const seen = new Set();

    $('li.card._story, article.card._story, .archive__posts .card._story').each((_, element) => {
      const card = $(element);
      const link = card.find('.card__title a[href], h2 a[href], h3 a[href]').first();
      const storyPath = this.toPath(link.attr('href') || '');
      const name = this.normalizeText(link.text());
      if (!NOVEL_PATH.test(storyPath) || !name || seen.has(storyPath)) return;
      seen.add(storyPath);
      const image = card.find('img').first();
      stories.push({
        name,
        path: storyPath,
        cover: this.imageUrl(
          image.attr('src') || image.attr('data-src') || image.attr('data-lazy-src') || image.attr('srcset'),
        ),
      });
    });

    if (!stories.length) {
      $('a[href*="/story/"]').each((_, element) => {
        const storyPath = this.toPath($(element).attr('href') || '');
        const name = this.normalizeText($(element).text());
        if (!NOVEL_PATH.test(storyPath) || !name || seen.has(storyPath)) return;
        seen.add(storyPath);
        stories.push({ name, path: storyPath });
      });
    }
    return stories;
  }

  async collectChapters(path, $, html) {
    const documents = [{ $, html }];
    const indexPaths = [];
    const seenIndexes = new Set();
    $('.mystic-index-pages a[href], .reaper-cl-pills a[href]').each((_, element) => {
      const candidate = this.toStoryPagePath($(element).attr('href') || '');
      if (candidate.startsWith(`${this.toPath(path)}?chapter_index=`) && !seenIndexes.has(candidate)) {
        seenIndexes.add(candidate);
        indexPaths.push(candidate);
      }
    });

    const extra = await Promise.all(indexPaths.map(async indexPath => {
      try {
        const indexHtml = await this.fetchHtml(indexPath);
        return { $, html: indexHtml };
      } catch (_) {
        return undefined;
      }
    }));
    documents.push(...extra.filter(Boolean).map(document => ({
      $: cheerio.load(document.html),
      html: document.html,
    })));

    const chapters = [];
    const seen = new Set();
    for (const document of documents) {
      const root = document.$;
      root.find('.reaper-cl-row a[href], a.reaper-cl-row[href], a[href*="/chapter/"]').each((_, element) => {
        const chapterPath = this.toStoryPagePath(root(element).attr('href') || '');
        if (!CHAPTER_PATH.test(chapterPath) || seen.has(chapterPath)) return;
        const name = this.normalizeText(
          root(element).find('.reaper-cl-title, .reaper-cl-titleline').text() || root(element).text(),
        ) || chapterPath;
        seen.add(chapterPath);
        chapters.push({
          name,
          path: chapterPath,
          chapterNumber: this.chapterNumber(name, chapterPath),
        });
      });
    }
    chapters.sort((a, b) => {
      if (a.chapterNumber == null || b.chapterNumber == null) return 0;
      return a.chapterNumber - b.chapterNumber;
    });
    return chapters;
  }

  chapterNumber(name, path) {
    const match = `${name} ${path}`.match(/\/chapter\/([^/]+)/i);
    if (!match) return undefined;
    const number = Number(match[1]);
    return Number.isFinite(number) ? number : undefined;
  }

  async fetchHtml(path) {
    const url = /^https?:\/\//i.test(path) ? path : `${this.site}${path}`;
    const response = await fetchApi(url);
    if (!response.ok) {
      throw Object.assign(new Error(`HTTP ${response.status} while fetching ${url}`), {
        status: response.status,
      });
    }
    return response.text();
  }

  toPath(value) {
    const raw = String(value || '').trim().split('#')[0];
    if (!raw) return '/';
    if (/^https?:\/\//i.test(raw)) {
      const match = raw.match(/^https?:\/\/([^/]+)(\/[^?]*)?(\?[^#]*)?$/i);
      if (!match || !/^(www\.)?reapernovels\.com$/i.test(match[1])) return raw;
      return `${this.ensureSlash(match[2] || '/')}${match[3] || ''}`;
    }
    const match = raw.match(/^([^?]+)(\?[^#]*)?$/);
    return `${this.ensureSlash(match[1].startsWith('/') ? match[1] : `/${match[1]}`)}${match[2] || ''}`;
  }

  toStoryPagePath(value) {
    return this.toPath(value).replace(/#.*$/, '');
  }

  ensureSlash(path) {
    return path === '/' ? path : path.replace(/\/$/, '') + '/';
  }

  imageUrl(value) {
    const raw = String(value || '').split(',')[0].trim().split(/\s+/)[0];
    if (!raw || raw.startsWith('data:')) return undefined;
    if (raw.startsWith('//')) return `https:${raw}`;
    if (/^https?:\/\//i.test(raw)) return raw;
    return `${this.site}/${raw.replace(/^\/+/, '')}`;
  }

  normalizeText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }
}

exports.default = new ReaperNovels();
