const cheerio = require('cheerio');
const { fetchApi } = require('@libs/fetch');

const SITE = 'https://www.literotica.com';
const STORY_PATH = /^\/s\/[a-z0-9][a-z0-9-]*\/?$/i;
const SERIES_PATH = /^\/series\/se\/[a-z0-9]+\/?$/i;

class Literotica {
  constructor() {
    this.id = 'literotica';
    this.name = 'Literotica';
    this.icon = 'src/en/literotica/icon.png';
    this.site = SITE;
    this.version = '1.0.6';
    this.filters = {
      sort: {
        label: 'Organizar histórias',
        type: 'Picker',
        value: 'recent',
        options: [
          { label: 'New — mais recentes', value: 'recent' },
          { label: 'Popular', value: 'popular' },
          { label: 'Favorites', value: 'favorites' },
        ],
      },
      genres: {
        label: 'Categorias',
        type: 'Checkbox',
        value: [],
        options: [
          { label: 'Anal', value: 'anal-sex-stories' },
          { label: 'BDSM', value: 'bdsm-stories' },
          { label: 'Fan Fiction & Celebrities', value: 'celebrity-stories' },
          { label: 'Crossdressing', value: 'crossdressing' },
          { label: 'Erotic Couplings', value: 'erotic-couplings' },
          { label: 'Erotic Horror', value: 'erotic-horror' },
          { label: 'Exhibitionist & Voyeur', value: 'exhibitionist-voyeur' },
          { label: 'Fetish', value: 'fetish-stories' },
          { label: 'First Time', value: 'first-time-sex-stories' },
          { label: 'Gay Male', value: 'gay-sex-stories' },
          { label: 'Group Sex', value: 'group-sex-stories' },
          { label: 'Lesbian Sex', value: 'lesbian-sex-stories' },
          { label: 'Loving Wives', value: 'loving-wives' },
          { label: 'Mature', value: 'mature-sex' },
          { label: 'Mind Control', value: 'mind-control' },
          { label: 'Non-Erotic', value: 'non-erotic-stories' },
          { label: 'NonHuman', value: 'non-human-stories' },
          { label: 'Novels and Novellas', value: 'erotic-novels' },
          { label: 'Romance', value: 'adult-romance' },
          { label: 'Sci-Fi & Fantasy', value: 'science-fiction-fantasy' },
          { label: 'Toys & Masturbation', value: 'masturbation-stories' },
          { label: 'Transgender', value: 'transgender' },
        ],
      },
    };
  }

  async popularNovels(page, options = {}) {
    // Newer LNReader versions pass { filters }, while older wrappers may pass
    // the filter object directly as the second argument.
    const filters = options.filters || options;
    const sort = filters.sort?.value || (options.showLatestNovels ? 'recent' : 'recent');
    const categories = Array.isArray(filters.genres?.value) ? filters.genres.value : [];
    const paths = categories.length
      ? categories.map(value => this.categoryPath(value, sort, page))
      : [this.sectionPath(sort, page)];
    const stories = [];
    const seen = new Set();
    for (const path of paths) {
      for (const story of await this.fetchStories(path)) {
        if (!seen.has(story.path)) {
          seen.add(story.path);
          stories.push(story);
        }
      }
    }
    return stories;
  }

  async searchNovels(query, page) {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return (await this.fetchStories(`/s/?page=${page}`)).filter(story =>
      story.name.toLowerCase().includes(needle),
    );
  }

  sectionPath(sort, page) {
    const suffix = `?page=${page}`;
    if (sort === 'popular') return `/top/stories${suffix}`;
    if (sort === 'favorites') return `/favorites/stories${suffix}`;
    return `/new/stories${suffix}`;
  }

  categoryPath(category, sort, page) {
    if (sort === 'favorites') {
      const favorite = {
        'taboo-sex-stories': 'taboo-incest-9',
        'anal-sex-stories': 'anal-37',
        'bdsm-stories': 'bdsm-31',
        'chain-stories': 'chain-stories-28',
        crossdressing: 'crossdressing-58',
        'erotic-couplings': 'erotic-couplings-2',
        'erotic-horror': 'erotic-horror-51',
        'exhibitionist-voyeur': 'exhibitionist-voyeur-4',
        'celebrity-stories': 'fan-fiction-celebrities-27',
        'fetish-stories': 'fetish-5',
        'first-time-sex-stories': 'first-time-40',
        'gay-sex-stories': 'gay-male-6',
        'group-sex-stories': 'group-sex-7',
        'lesbian-sex-stories': 'lesbian-sex-11',
        'loving-wives': 'loving-wives-12',
        'mature-sex': 'mature-26',
        'mind-control': 'mind-control-29',
        'non-erotic-stories': 'non-erotic-35',
        'non-human-stories': 'nonhuman-14',
        'erotic-novels': 'novels-and-novellas-33',
        'adult-romance': 'romance-15',
        'science-fiction-fantasy': 'sci-fi-fantasy-38',
        'masturbation-stories': 'toys-masturbation-16',
        transgender: 'transgender-48',
      }[category];
      if (favorite) return `/favorites/stories/${favorite}?page=${page}`;
    }
    return `/c/${category}?page=${page}`;
  }

  async parseNovel(path) {
    const storyHtml = await this.fetchHtml(path);
    const story = cheerio.load(storyHtml);
    const title = this.storyTitle(story) || path;
    const summary = this.storySummary(story);
    const cover =
      story('meta[property="og:image"]').attr('content') ||
      story('meta[name="twitter:image"]').attr('content');
    const seriesPath = this.findSeries(story);
    let chapters = [];
    let name = title;

    if (seriesPath) {
      const seriesHtml = await this.fetchHtml(seriesPath);
      const series = cheerio.load(seriesHtml);
      const seriesTitle = this.normalizeText(series('h1').first().text());
      if (seriesTitle) name = seriesTitle;
      chapters = this.collectSeriesChapters(series);
    }

    if (!chapters.length) {
      chapters = [{ name: title, path: this.toPath(path) }];
    }

    chapters = await this.expandStoryPages(chapters, title);

    return { path: this.toPath(path), name, cover, summary, chapters };
  }

  async parseChapter(path) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const title = this.storyTitle($);
    const content = this.storyContent($);
    if (!content || !content.length || !content.text().trim()) {
      throw new Error(`Literotica: story text not found at ${path}`);
    }

    content
      .find(
        'script, style, noscript, iframe, form, ins, .comments, #comments, .comments-area, .story-nav, .story-navigation, .story-pagination, .pagination, .pager, .share, .sharing, .ads, .ad, .ad-container, .ad-wrapper, .adunit, .adsbygoogle, .advert, .advertisement, [data-ad], [class*="advert"], [id*="advert"], [class*="banner"], [id*="banner"], [class^="ad-"], [id^="ad-"]',
      )
      .remove();
    content.find('a').each((_, element) => {
      const href = $(element).attr('href') || '';
      const text = this.normalizeText($(element).text());
      if (/previous page|next page|go to page number|^page\s+\d+$/i.test(text)) {
        $(element).closest('p, li, nav, div').remove();
      } else if (/^https?:\/\//i.test(href)) {
        $(element).attr('target', '_blank');
      }
    });

    // Keep the actual story title as the chapter heading, but do not include
    // the page header (author, series info, Page N of M, or Story Info).
    const firstHeading = this.normalizeText(content.find('h1, h2, h3').first().text());
    if (title && firstHeading.toLowerCase() !== title.toLowerCase()) {
      content.prepend(`<h1>${this.escapeHtml(title)}</h1>`);
    }

    const result = content.html();
    if (!result || !content.text().trim()) {
      throw new Error(`Literotica: empty story at ${path}`);
    }
    return result;
  }

  async fetchStories(path, section) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const scope = this.sectionScope($, section);
    const stories = [];
    const seen = new Set();

    scope.find('a[href]').each((_, element) => {
      const storyPath = this.toPath($(element).attr('href') || '');
      const name = this.normalizeText($(element).text());
      if (
        STORY_PATH.test(storyPath) &&
        name.length > 1 &&
        !seen.has(storyPath) &&
        !$(element).closest('.comments, #comments, .comment, footer').length
      ) {
        seen.add(storyPath);
        const card = $(element).closest(
          'article, li, .story-card, .story-list-item, .work, .card',
        );
        const image = card.find('img').first();
        const imageValue =
          image.attr('src') ||
          image.attr('data-src') ||
          image.attr('data-lazy-src') ||
          image.attr('data-original') ||
          this.srcsetFirst(image.attr('srcset'));
        const cover = this.absoluteImageUrl(imageValue);
        stories.push(cover ? { name, path: storyPath, cover } : { name, path: storyPath });
      }
    });
    return stories;
  }

  sectionScope($, section) {
    if (!section) return $.root();
    const pattern = section === 'popular' ? /recently popular/i : /new stories/i;
    const heading = $('h1, h2, h3, h4').filter((_, element) =>
      pattern.test(this.normalizeText($(element).text())),
    ).first();
    if (!heading.length) return $.root();

    const nodes = [];
    let node = heading[0].nextSibling;
    while (node) {
      if (node.type === 'tag' && /^h[1-4]$/i.test(node.name)) break;
      nodes.push(node);
      node = node.nextSibling;
    }
    return nodes.length ? $(nodes) : heading.parent();
  }

  collectSeriesChapters($) {
    const chapters = [];
    const seen = new Set();
    $('a[href]').each((_, element) => {
      const path = this.toPath($(element).attr('href') || '');
      const name = this.normalizeText($(element).text());
      if (!STORY_PATH.test(path) || !name || seen.has(path)) return;
      seen.add(path);
      chapters.push({
        name,
        path,
        chapterNumber: this.chapterNumber(name, path),
      });
    });
    chapters.sort((a, b) => {
      if (a.chapterNumber == null) return 1;
      if (b.chapterNumber == null) return -1;
      return a.chapterNumber - b.chapterNumber;
    });
    return chapters;
  }

  async expandStoryPages(chapters, fallbackTitle) {
    const expanded = [];
    for (const chapter of chapters) {
      let pages = [{ path: chapter.path, number: 1 }];
      try {
        const html = await this.fetchHtml(chapter.path);
        pages = this.findStoryPages(cheerio.load(html), chapter.path);
      } catch (_) {
        // Keep the story link if a page cannot be inspected yet.
      }
      for (const page of pages) {
        const pageName = this.normalizeText(
          `${chapter.name || fallbackTitle}${page.number > 1 ? ` - Page ${page.number}` : ''}`,
        );
        expanded.push({
          name: pageName,
          path: page.path,
          chapterNumber:
            chapter.chapterNumber == null
              ? page.number
              : chapter.chapterNumber * 1000 + page.number,
        });
      }
    }
    return expanded;
  }

  findStoryPages($, basePath) {
    const base = this.toPath(basePath);
    const pages = [{ path: base, number: 1 }];
    const seen = new Set([base]);
    $('a[href]').each((_, element) => {
      const candidate = this.toStoryPagePath($(element).attr('href') || '');
      const match = candidate.match(/\?page=(\d+)$/i);
      if (!match || !candidate.startsWith(`${base}?page=`)) return;
      if (seen.has(candidate)) return;
      seen.add(candidate);
      pages.push({ path: candidate, number: Number(match[1]) });
    });
    return pages.sort((a, b) => a.number - b.number);
  }

  storyContent($) {
    const candidates = [
      '#tabpanel-storytext',
      '.story-text',
      '.storytext',
      '.story-body',
      '.b-story-body-x',
      '.panel-story',
      'article',
      'main',
    ];
    for (const selector of candidates) {
      const candidate = $(selector).filter((_, element) => $(element).text().trim()).first();
      if (candidate.length) return candidate;
    }
    return undefined;
  }

  storyTitle($) {
    return this.normalizeText(
      $('h1').first().text() || $('meta[property="og:title"]').attr('content'),
    );
  }

  escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  storySummary($) {
    return this.normalizeText(
      $('meta[name="description"]').attr('content') ||
        $('.story-description, .story-summary, .description').first().text(),
    );
  }

  findSeries($) {
    let result;
    $('a[href]').each((_, element) => {
      if (result) return;
      const path = this.toPath($(element).attr('href') || '');
      if (SERIES_PATH.test(path)) result = path;
    });
    return result;
  }

  chapterNumber(name, path) {
    const match = `${name} ${path}`.match(
      /(?:chapter|ch\.?|part|pt\.?)\s*[-#.]?\s*(\d+)/i,
    );
    return match ? Number(match[1]) : undefined;
  }

  async fetchHtml(path) {
    const url = /^https?:\/\//i.test(path) ? path : `${this.site}${path}`;
    const response = await fetchApi(url);
    if (!response.ok) {
      throw Object.assign(
        new Error(`HTTP ${response.status} while fetching ${url}`),
        { status: response.status },
      );
    }
    return response.text();
  }

  toPath(value) {
    const raw = value.trim().split(/[?#]/)[0];
    if (!raw) return '/';
    if (/^https?:\/\//i.test(raw)) {
      const match = raw.match(/^https?:\/\/([^/]+)(\/.*)?$/i);
      if (!match || !/^(www\.)?literotica\.com$/i.test(match[1])) return raw;
      return this.ensureSlash(match[2] || '/');
    }
    return this.ensureSlash(raw.startsWith('/') ? raw : `/${raw}`);
  }

  toStoryPagePath(value) {
    const raw = value.trim().split('#')[0];
    if (!raw) return '/';
    if (/^https?:\/\//i.test(raw)) {
      const match = raw.match(/^https?:\/\/([^/]+)(\/[^?]*)?(\?[^#]*)?$/i);
      if (!match || !/^(www\.)?literotica\.com$/i.test(match[1])) return raw;
      return `${this.ensureSlash(match[2] || '/')}${match[3] || ''}`;
    }
    const match = raw.match(/^([^?]+)(\?[^#]*)?$/);
    const path = match[1].startsWith('/') ? match[1] : `/${match[1]}`;
    return `${this.ensureSlash(path)}${match[2] || ''}`;
  }

  ensureSlash(path) {
    return path === '/' ? path : path.replace(/\/$/, '');
  }

  normalizeText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  srcsetFirst(value) {
    return String(value || '')
      .split(',')[0]
      .trim()
      .split(/\s+/)[0];
  }

  absoluteImageUrl(value) {
    const image = String(value || '').trim();
    if (!image || image.startsWith('data:')) return undefined;
    if (image.startsWith('//')) return `https:${image}`;
    if (image.startsWith('/')) return `${this.site}${image}`;
    if (/^https?:\/\//i.test(image)) return image;
    return `${this.site}/${image.replace(/^\.\//, '')}`;
  }
}

exports.default = new Literotica();
