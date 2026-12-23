import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { absoluteSocialTags, allPathHeaders, notFoundPage, siteUrl } from '../vite.config.js';

/**
 * Social tags of a build as a property map.
 * @param {Record<string, string | undefined>} env Environment.
 * @returns {Record<string, unknown>} Property to content.
 */
const tagsFor = (env) => Object.fromEntries(absoluteSocialTags(siteUrl(env)).map((t) => [t.attrs?.property, t.attrs?.content]));

describe('absolute social tags', () => {
  it('point at SITE_URL, with or without its last slash, also on Cloudflare', () => {
    for (const SITE_URL of ['https://user.example.com/game', 'https://user.example.com/game/']) {
      expect(tagsFor({ SITE_URL, CF_PAGES: '1' })).toMatchObject({
        'og:url': 'https://user.example.com/game/',
        'og:image': 'https://user.example.com/game/og-image.png',
      });
    }
  });

  it('point at the Cloudflare site on a Cloudflare build', () => {
    expect(tagsFor({ CF_PAGES: '1' })).toMatchObject({
      'og:url': 'https://laisaochodung.pages.dev/',
      'og:image': 'https://laisaochodung.pages.dev/og-image.png',
    });
  });

  it('are left out when the host is unknown', () => {
    expect(tagsFor({})).toEqual({});
    expect(tagsFor({ SITE_URL: '' })).toEqual({});
  });

  it('reject an address that is not https', () => {
    expect(() => siteUrl({ SITE_URL: 'http://example.com/' })).toThrow(/https/u);
    expect(() => siteUrl({ SITE_URL: 'example.com' })).toThrow(/https/u);
  });

  it('state the size of the shipped image', () => {
    const png = readFileSync(new URL('../public/og-image.png', import.meta.url));
    const tags = tagsFor({ CF_PAGES: '1' });
    expect([String(png.readUInt32BE(16)), String(png.readUInt32BE(20))]).toEqual([tags['og:image:width'], tags['og:image:height']]);
    expect(png.length).toBeLessThan(300_000);
  });
});

describe('404 page', () => {
  it.each(['/', '/laisaochodung/'])('links home under the base %s', (base) => {
    const html = notFoundPage(base);
    expect(html).toContain(`<a href="${base}">`);
    expect(html).toContain(`href="${base}favicon.svg"`);
  });

  it('has nothing the Content-Security-Policy would block', () => {
    expect(notFoundPage('/')).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=/u);
  });
});

describe('preview headers', () => {
  it('are those of the all-paths block only', () => {
    const text = '# note\n/*\n  X-One: a: b\n\n  X-Two: c\n/assets/*\n  X-Three: d\n';
    expect(allPathHeaders(text)).toEqual({ 'X-One': 'a: b', 'X-Two': 'c' });
    expect(() => allPathHeaders('/*\n  broken\n')).toThrow(/malformed/u);
    expect(() => allPathHeaders('/x\n  A: b\n')).toThrow(/no "\/\*" block/u);
  });

  it('carry the shipped Content-Security-Policy', () => {
    const headers = allPathHeaders(readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'));
    expect(headers['Content-Security-Policy']).toContain("default-src 'self'");
  });

  it('allow the aboutme widget its hosts and its inline style, and no inline script', () => {
    const headers = allPathHeaders(readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'));
    const policy = headers['Content-Security-Policy'].split('; ');
    expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net/npm/@tiennm99/");
    expect(policy).toContain("connect-src 'self' blob: https://aboutme.tiennm99.workers.dev");
    expect(policy).toContain("img-src 'self' data: blob: https://avatars.githubusercontent.com");
    expect(policy).toContain("style-src 'self'");
    expect(policy).toContain("style-src-elem 'self' 'unsafe-inline'");
  });
});
