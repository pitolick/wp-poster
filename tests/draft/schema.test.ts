import { describe, it, expect } from 'vitest';
import { validateFrontmatter } from '../../src/draft/schema.js';

describe('validateFrontmatter', () => {
  it('title だけあれば ok=true', () => {
    const r = validateFrontmatter({ title: 'テスト' });
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('title が無いと ok=false で errors に乗る', () => {
    const r = validateFrontmatter({});
    expect(r.ok).toBe(false);
    expect(r.errors).toContain('title is required and must be a non-empty string');
  });

  it('title が空文字列なら ok=false', () => {
    const r = validateFrontmatter({ title: '' });
    expect(r.ok).toBe(false);
  });

  it('title が string でなければ ok=false', () => {
    const r = validateFrontmatter({ title: 123 });
    expect(r.ok).toBe(false);
  });

  it('status が許可された値なら ok=true', () => {
    for (const s of ['draft', 'publish', 'future', 'pending', 'private']) {
      const r = validateFrontmatter({ title: 't', status: s });
      expect(r.ok).toBe(true);
    }
  });

  it('status が未知の値なら ok=false', () => {
    const r = validateFrontmatter({ title: 't', status: 'unknown' });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('status'))).toBe(true);
  });

  it('author が number 以外なら ok=false', () => {
    const r = validateFrontmatter({ title: 't', author: 'abc' });
    expect(r.ok).toBe(false);
  });

  it('author が整数なら ok=true', () => {
    const r = validateFrontmatter({ title: 't', author: 3 });
    expect(r.ok).toBe(true);
  });

  it('author が float なら ok=false（WP REST はユーザー ID＝整数のみ）', () => {
    const r = validateFrontmatter({ title: 't', author: 1.5 });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('author'))).toBe(true);
  });

  it('slug が空文字列なら ok=false（既存 slug の消去事故防止）', () => {
    const r = validateFrontmatter({ title: 't', slug: '' });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('slug'))).toBe(true);
  });

  it('categories が string[] でなければ ok=false', () => {
    const r = validateFrontmatter({ title: 't', categories: 'manga' });
    expect(r.ok).toBe(false);
  });

  it('categories の要素が string でなければ ok=false', () => {
    const r = validateFrontmatter({ title: 't', categories: ['ok', 123] });
    expect(r.ok).toBe(false);
  });

  it('featuredImage に source が無ければ ok=false', () => {
    const r = validateFrontmatter({ title: 't', featuredImage: { alt: 'no source' } });
    expect(r.ok).toBe(false);
  });

  it('featuredImage が null なら ok=true（明示的にアイキャッチなし）', () => {
    const r = validateFrontmatter({ title: 't', featuredImage: null });
    expect(r.ok).toBe(true);
  });

  it('meta の値は string / number / boolean のみ', () => {
    const r1 = validateFrontmatter({ title: 't', meta: { a: 'x', b: 1, c: true } });
    expect(r1.ok).toBe(true);
    const r2 = validateFrontmatter({ title: 't', meta: { a: { nested: 1 } } });
    expect(r2.ok).toBe(false);
  });

  it('未知のトップレベルキーは warnings に乗る（errors にはならない）', () => {
    const r = validateFrontmatter({ title: 't', customField: { foo: 'bar' } });
    expect(r.ok).toBe(true);
    expect(r.warnings).toContain('unknown frontmatter key: customField');
  });

  it('source は known key として扱われ warning を出さない（orchestrator 用トレースメタ）', () => {
    const r = validateFrontmatter({
      title: 't',
      source: { generator: 'claude-routine', skill: 'e-comi-sale-check' },
    });
    expect(r.ok).toBe(true);
    expect(r.warnings).not.toContain('unknown frontmatter key: source');
  });

  it('source が object でなければ ok=false', () => {
    const r = validateFrontmatter({ title: 't', source: 'claude-routine' });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('source'))).toBe(true);
  });

  it('extraKnownKeys に含めた未知キーは warning を出さない（呼び出し側拡張）', () => {
    const withOpt = validateFrontmatter(
      { title: 't', products: [{ title: 'P' }] },
      { extraKnownKeys: ['products'] },
    );
    expect(withOpt.warnings).not.toContain('unknown frontmatter key: products');
  });

  it('extraKnownKeys を渡さなければ未知キーは従来どおり warning に乗る', () => {
    const withoutOpt = validateFrontmatter({ title: 't', products: [{ title: 'P' }] });
    expect(withoutOpt.warnings).toContain('unknown frontmatter key: products');
  });
});

describe('validateFrontmatter: seo', () => {
  it('title / description / focusKeyword の文字列なら ok', () => {
    const r = validateFrontmatter({
      title: 't',
      seo: { title: 'S', description: 'D', focusKeyword: 'K' },
    });
    expect(r).toEqual({ ok: true, errors: [], warnings: [] });
  });

  it('オブジェクトでない・未知の項目・文字列でない値はエラー', () => {
    expect(validateFrontmatter({ title: 't', seo: 'x' }).errors).toContain(
      'seo must be an object if specified',
    );
    const r = validateFrontmatter({ title: 't', seo: { titel: 'S', description: 1 } });
    expect(r.ok).toBe(false);
    expect(r.errors).toContain(
      'unknown seo field: titel (expected one of: title, description, focusKeyword)',
    );
    expect(r.errors).toContain('seo.description must be a string');
  });
});
