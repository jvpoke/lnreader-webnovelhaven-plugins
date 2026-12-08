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
    this.version = '1.0.0';
    this.filters = undefined;
  }

  async popularNovels(page) {
    if (page > 1) return [];
    return this.fetchStories('/s/');
  }

  async searchNovels(query, page) {
    if (page > 1) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return (await this.fetchStories('/s/')).filter(story =>
      story.name.toLowerCase().includes(needle),
    );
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
      chapters = [{
        name: title,
        path: this.toPath(path),
        chapterNumber: this.chapterNumber(title, path) || 1,
      }];
    }

    return { path: this.toPath(path), name, cover, summary, chapters };
  }

  async parseChapter(path) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const content = this.storyContent($);
    if (!content || !content.length || !content.text().trim()) {
      throw new Error(`Literotica: story text not found at ${path}`);
    }

    content
      .find(
        'script, style, noscript, iframe, form, .comments, #comments, .comments-area, .story-nav, .story-navigation, .share, .sharing, .ads, [class*="advert"], [id*="advert"]',
      )
      .remove();
    content.find('a').each((_, element) => {
      const href = $(element).attr('href') || '';
      if (/^https?:\/\//i.test(href)) $(element).attr('target', '_blank');
    });

    const result = content.html();
    if (!result || !content.text().trim()) {
      throw new Error(`Literotica: empty story at ${path}`);
    }
    return result;
  }

  async fetchStories(path) {
    const html = await this.fetchHtml(path);
    const $ = cheerio.load(html);
    const stories = [];
    const seen = new Set();

    $('a[href]').each((_, element) => {
      const storyPath = this.toPath($(element).attr('href') || '');
      const name = this.normalizeText($(element).text());
      if (
        STORY_PATH.test(storyPath) &&
        name.length > 1 &&
        !seen.has(storyPath) &&
        !$(element).closest('.comments, #comments, .comment, footer').length
      ) {
        seen.add(storyPath);
        stories.push({ name, path: storyPath });
      }
    });
    return stories;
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
    let best;
    let bestLength = 0;
    for (const selector of candidates) {
      $(selector).each((_, element) => {
        const text = $(element).text().trim();
        if (text.length > bestLength) {
          best = $(element);
          bestLength = text.length;
        }
      });
    }
    return best;
  }

  storyTitle($) {
    return this.normalizeText(
      $('meta[property="og:title"]').attr('content') || $('h1').first().text(),
    );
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

  ensureSlash(path) {
    return path === '/' ? path : path.replace(/\/$/, '');
  }

  normalizeText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }
}

exports.default = new Literotica();
