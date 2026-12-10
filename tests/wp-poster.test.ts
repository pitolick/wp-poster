import { describe, it, expect, vi } from 'vitest';
import { WPPoster } from '../src/index.js';
import type { MarkerTransformer } from '../src/types.js';

interface RecordedCall {
  url: string;
  method: string;
  body?: unknown;
}

function makeRecordingFetch(responder: (call: RecordedCall) => Response): {
  fetch: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const f = vi.fn(async (url: string, init: RequestInit) => {
    const call: RecordedCall = {
      url,
      method: init.method ?? 'GET',
      body: init.body ? tryParse(init.body) : undefined,
    };
    calls.push(call);
    return responder(call);
  }) as unknown as typeof fetch;
  return { fetch: f, calls };
}

function tryParse(body: RequestInit['body']): unknown {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('WPPoster.publish', () => {
  it('最小ケース: タイトル + 本文 → POST /wp/v2/posts', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: 'https://e/p/1', status: 'draft', date: 'd', title: { rendered: 'T' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    const res = await poster.publish({ title: 'T', content: 'Hello' });

    expect(res.id).toBe(1);
    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    expect(post).toBeDefined();
    expect((post!.body as { title: string }).title).toBe('T');
    expect((post!.body as { content: string }).content).toContain('<!-- wp:paragraph -->');
    expect((post!.body as { content: string }).content).toContain('<p>Hello</p>');
  });

  it('タグ・カテゴリは ID に解決される', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.includes('/tags?search=manga'))
        return jsonRes([{ id: 7, name: 'manga', slug: 'manga' }]);
      if (c.url.includes('/categories?search=blog'))
        return jsonRes([{ id: 3, name: 'blog', slug: 'blog' }]);
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({ title: 't', content: 'c', tags: ['manga'], categories: ['blog'] });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    expect((post!.body as { tags: number[] }).tags).toEqual([7]);
    expect((post!.body as { categories: number[] }).categories).toEqual([3]);
  });

  it('featuredImage が undefined のときは featured_media を payload に含めない', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    // featuredImage を指定しない（undefined）
    await poster.publish({ title: 't', content: 'c' });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    // メディアアップロードは発生しない
    expect(calls.some((c) => c.url.includes('/wp/v2/media'))).toBe(false);
    // payload にも featured_media フィールドは存在しない
    expect(post!.body as Record<string, unknown>).not.toHaveProperty('featured_media');
  });

  it('featuredImage を null にするとアイキャッチ解除（featured_media: 0）になる', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({ title: 't', content: 'c', featuredImage: null });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    // メディアアップロードは発生しない
    expect(calls.some((c) => c.url.includes('/wp/v2/media'))).toBe(false);
    // featured_media: 0 が設定される
    expect((post!.body as { featured_media: number }).featured_media).toBe(0);
  });

  it('featuredImage は media アップロード後に featured_media を設定', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url === 'https://cdn/x.jpg')
        return new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      if (c.url.includes('/wp/v2/media') && c.method === 'POST') {
        return jsonRes({ id: 99, source_url: 'https://e/x.jpg', media_type: 'image' }, 201);
      }
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({
      title: 't',
      content: 'c',
      featuredImage: { source: 'https://cdn/x.jpg', alt: 'a' },
    });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    expect((post!.body as { featured_media: number }).featured_media).toBe(99);
  });

  it('featuredImage アップロード後、確定した投稿 ID をメディアの親(post)に設定する', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url === 'https://cdn/x.jpg')
        return new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      // メディアアップロード（生バイナリ POST /wp/v2/media）
      if (c.url.endsWith('/wp/v2/media') && c.method === 'POST') {
        return jsonRes({ id: 99, source_url: 'https://e/x.jpg', media_type: 'image' }, 201);
      }
      // 親設定の後続更新（POST /wp/v2/media/99）
      if (c.url.endsWith('/wp/v2/media/99') && c.method === 'POST') {
        return jsonRes({ id: 99, source_url: 'https://e/x.jpg', media_type: 'image' }, 200);
      }
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 7, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({
      title: 't',
      content: 'c',
      featuredImage: { source: 'https://cdn/x.jpg' },
    });

    // 投稿作成後、メディア 99 の親を投稿 7 に設定する更新が飛ぶ
    const attach = calls.find((c) => c.url.endsWith('/wp/v2/media/99') && c.method === 'POST');
    expect(attach).toBeDefined();
    expect((attach!.body as { post: number }).post).toBe(7);
  });

  it('featuredImage が無いときはメディアの親設定を行わない', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 7, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({ title: 't', content: 'c' });

    // media への更新リクエストは一切発生しない
    expect(calls.some((c) => c.url.includes('/wp/v2/media'))).toBe(false);
  });

  it('markerTransformers を Markdown 変換に反映する', async () => {
    const marker: MarkerTransformer = {
      pattern: /\[affilicard id="(\d+)"\]/g,
      toBlock: (m) => `<!-- wp:shortcode -->\n[affilicard id="${m[1]}"]\n<!-- /wp:shortcode -->`,
    };
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({
      title: 't',
      content: '前\n\n[affilicard id="42"]\n\n後',
      markerTransformers: [marker],
    });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    const body = post!.body as { content: string };
    expect(body.content).toContain('<!-- wp:shortcode -->');
    expect(body.content).toContain('[affilicard id="42"]');
  });

  it('meta は buildMetaPayload を通して付与される', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({
      title: 't',
      content: 'c',
      meta: { rank_math_title: 'SEO', rank_math_description: undefined },
    });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    expect((post!.body as { meta: Record<string, unknown> }).meta).toEqual({
      rank_math_title: 'SEO',
    });
  });

  it('cacheBust フックが投稿後に呼ばれる', async () => {
    const { fetch: f } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST') {
        return jsonRes(
          { id: 1, link: 'https://e/p/1', status: 'publish', date: 'd', title: { rendered: 'T' } },
          201,
        );
      }
      return jsonRes({}, 404);
    });
    const hook = vi.fn();
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.publish({ title: 'T', content: 'c' }, { cacheBust: hook });

    expect(hook).toHaveBeenCalledTimes(1);
    expect((hook.mock.calls[0][0] as { id: number }).id).toBe(1);
  });
});

describe('WPPoster.update', () => {
  it('既存投稿に対して POST /wp/v2/posts/:id を発行', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url.endsWith('/wp/v2/posts/42') && c.method === 'POST') {
        return jsonRes(
          { id: 42, link: '', status: 'publish', date: 'd', title: { rendered: 'T' } },
          200,
        );
      }
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await poster.update(42, { status: 'publish' });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts/42') && c.method === 'POST');
    expect(post).toBeDefined();
    expect((post!.body as { status: string }).status).toBe('publish');
  });
});

describe('WPPoster.upsertBySlug', () => {
  const base = { url: 'https://wp.example', username: 'u', appPassword: 'p' };

  function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  it('slug 不一致なら create する（created=true）', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([])) // findBySlug → なし
      .mockResolvedValueOnce(jsonResponse({ id: 11, link: 'https://wp.example/?p=11' })); // createAt
    const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });

    const res = await poster.upsertBySlug('affilicard_product', {
      title: '来世ではちゃんとします 1巻',
      content: '',
      slug: 'dmm-books-b950rshes00197',
      status: 'publish',
      meta: { affilicard_listings: [{ platform: 'dmm-books', external_id: 'b950rshes00197' }] },
    });

    expect(res).toEqual({ id: 11, created: true, link: 'https://wp.example/?p=11' });
    expect(fetchMock.mock.calls[1][0]).toBe('https://wp.example/wp-json/wp/v2/affilicard_product');
  });

  it('slug 一致なら id 指定 update し、payload に slug を含めない（created=false）', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 99 }])) // findBySlug → あり
      .mockResolvedValueOnce(jsonResponse({ id: 99, link: 'https://wp.example/?p=99' })); // updateAt
    const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });

    const res = await poster.upsertBySlug('affilicard_product', {
      title: 'X',
      content: '',
      slug: 'dmm-books-b950rshes00197',
      status: 'publish',
    });

    expect(res.created).toBe(false);
    expect(res.id).toBe(99);
    expect(res.link).toBe('https://wp.example/?p=99');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://wp.example/wp-json/wp/v2/affilicard_product/99',
    );
    const sentBody = JSON.parse(fetchMock.mock.calls[1][1]?.body as string);
    expect(sentBody.slug).toBeUndefined(); // 更新時は slug を再送しない
  });

  it('create 経路で featuredImage を付けると確定 ID をメディアの親に設定する', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url === 'https://cdn/x.jpg')
        return new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      if (c.url.endsWith('/wp/v2/media') && c.method === 'POST') {
        return jsonResponse({ id: 55, source_url: 'https://e/x.jpg', media_type: 'image' }, 201);
      }
      if (c.url.endsWith('/wp/v2/media/55') && c.method === 'POST') {
        return jsonResponse({ id: 55, source_url: 'https://e/x.jpg', media_type: 'image' }, 200);
      }
      if (c.url.endsWith('/wp/v2/affilicard_product') && c.method === 'POST') {
        return jsonResponse({ id: 21, link: 'https://wp.example/?p=21' }, 201);
      }
      // findBySlug（GET）→ なし
      return jsonResponse([]);
    });
    const poster = new WPPoster({ ...base, fetch: f });

    await poster.upsertBySlug('affilicard_product', {
      title: 'X',
      content: '',
      slug: 'p-1',
      status: 'publish',
      featuredImage: { source: 'https://cdn/x.jpg' },
    });

    const attach = calls.find((c) => c.url.endsWith('/wp/v2/media/55') && c.method === 'POST');
    expect(attach).toBeDefined();
    expect((attach!.body as { post: number }).post).toBe(21);
  });

  it('slug 未指定はエラー', async () => {
    const poster = new WPPoster({ ...base, fetch: vi.fn() as unknown as typeof fetch });
    await expect(poster.upsertBySlug('posts', { title: 'X', content: '' })).rejects.toThrow(/slug/);
  });

  describe('statusOnUpdate', () => {
    function existingThenUpdate(): ReturnType<typeof vi.fn> {
      return vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([{ id: 99 }])) // findBySlug → あり
        .mockResolvedValueOnce(jsonResponse({ id: 99, link: 'https://wp.example/?p=99' }));
    }
    function sentBodyOf(fetchMock: ReturnType<typeof vi.fn>, call = 1): Record<string, unknown> {
      return JSON.parse(fetchMock.mock.calls[call][1]?.body as string);
    }
    const input = { title: 'X', content: '', slug: 'p-1', status: 'draft' as const };

    it('既定（未指定）は更新時も status を送る（従来どおり）', async () => {
      const fetchMock = existingThenUpdate();
      const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });
      await poster.upsertBySlug('posts', input);
      expect(sentBodyOf(fetchMock).status).toBe('draft');
    });

    it("'send' は更新時も status を送る", async () => {
      const fetchMock = existingThenUpdate();
      const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });
      await poster.upsertBySlug('posts', input, { statusOnUpdate: 'send' });
      expect(sentBodyOf(fetchMock).status).toBe('draft');
    });

    it("'omit' は更新時に status を送らない（公開記事を下書きに戻さない）", async () => {
      const fetchMock = existingThenUpdate();
      const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });
      const res = await poster.upsertBySlug('posts', input, { statusOnUpdate: 'omit' });
      expect(res).toEqual({ id: 99, created: false, link: 'https://wp.example/?p=99' });
      const body = sentBodyOf(fetchMock);
      expect('status' in body).toBe(false);
      expect(body.title).toBe('X'); // 他のフィールドは送る
    });

    it("'omit' でも新規作成では status を送る", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([])) // findBySlug → なし
        .mockResolvedValueOnce(jsonResponse({ id: 11, link: 'https://wp.example/?p=11' }));
      const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });
      const res = await poster.upsertBySlug('posts', input, { statusOnUpdate: 'omit' });
      expect(res.created).toBe(true);
      expect(sentBodyOf(fetchMock).status).toBe('draft');
    });

    it('null も既定値に置き換えず、通信する前にエラーにする', async () => {
      const fetchMock = vi.fn();
      const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });
      await expect(
        poster.upsertBySlug('posts', input, {
          statusOnUpdate: null as unknown as 'omit',
        }),
      ).rejects.toThrow(/statusOnUpdate/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('不正な値は通信する前にエラーにする（JS からの綴り間違いを黙って send 扱いにしない）', async () => {
      const fetchMock = vi.fn();
      const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });
      await expect(
        poster.upsertBySlug('posts', input, {
          statusOnUpdate: 'omitt' as unknown as 'omit',
        }),
      ).rejects.toThrow(/statusOnUpdate/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('非正規化 slug でも正規化後の slug で検索し update 経路を取る', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 77 }])) // findBySlug → あり
      .mockResolvedValueOnce(jsonResponse({ id: 77, link: 'https://wp.example/?p=77' }));
    const poster = new WPPoster({ ...base, fetch: fetchMock as unknown as typeof fetch });

    const res = await poster.upsertBySlug('posts', {
      title: 'X',
      content: '',
      slug: 'Foo / Bar',
      status: 'draft',
    });

    expect(res.created).toBe(false);
    expect(res.id).toBe(77);
    const findUrl = fetchMock.mock.calls[0][0] as string;
    expect(findUrl).toContain('slug=foo-bar'); // 正規化後の slug で検索している
  });
});

describe('WPPoster: 本文の画像', () => {
  function respond() {
    return makeRecordingFetch((c) => {
      if (c.url === 'https://cdn/p.jpg')
        return new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      if (c.url.includes('/wp/v2/media?') && c.method === 'GET') return jsonRes([]);
      if (c.url.endsWith('/wp/v2/media') && c.method === 'POST')
        return jsonRes(
          {
            id: 55,
            source_url: 'https://e/u/p.jpg',
            media_type: 'image',
            media_details: { sizes: { large: { source_url: 'https://e/u/p-724x1024.jpg' } } },
          },
          201,
        );
      if (/\/wp\/v2\/media\/55$/.test(c.url) && c.method === 'POST')
        return jsonRes({ id: 55, source_url: 'https://e/u/p.jpg', media_type: 'image' });
      if (c.url.includes('/wp/v2/posts?slug=')) return jsonRes([]);
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST')
        return jsonRes(
          { id: 8, link: 'https://e/p/8', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      return jsonRes({}, 404);
    });
  }

  it('id の無い画像をアップロードして画像ブロックに id を入れ、投稿確定後に親を設定する', async () => {
    const { fetch: f, calls } = respond();
    const seen: string[] = [];
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });
    const res = await poster.upsertBySlug(
      'posts',
      { title: 't', slug: 's', content: '![ポスター](https://cdn/p.jpg)' },
      { onContentImage: (i) => seen.push(i.action) },
    );

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST')!;
    const content = (post.body as { content: string }).content;
    expect(content).toContain(
      '<!-- wp:image {"id":55,"sizeSlug":"large","linkDestination":"none"} -->',
    );
    expect(content).toContain(
      'src="https://e/u/p-724x1024.jpg" alt="ポスター" class="wp-image-55"',
    );
    expect(seen).toEqual(['uploaded']);
    expect(res.contentImages).toEqual([expect.objectContaining({ action: 'uploaded', id: 55 })]);
    // アップロード時のメタ設定（title/alt）とは別に、投稿確定後に親を設定する
    const parentSet = calls.filter(
      (c) => /\/wp\/v2\/media\/55$/.test(c.url) && (c.body as { post?: number }).post === 8,
    );
    expect(parentSet).toHaveLength(1);
  });

  it('resolveContentImages: false なら外部 URL のまま出し、メディアに触らない', async () => {
    const { fetch: f, calls } = respond();
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });
    const res = await poster.publish(
      { title: 't', content: '![ポスター](https://cdn/p.jpg)' },
      { resolveContentImages: false },
    );
    expect(res.id).toBe(8);
    expect(calls.some((c) => c.url.includes('/wp/v2/media'))).toBe(false);
    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST')!;
    expect((post.body as { content: string }).content).toContain(
      '<img src="https://cdn/p.jpg" alt="ポスター"/>',
    );
  });
});

describe('WPPoster: 引用の中の画像（解決から出力まで）', () => {
  it('画像の直後に引用元が続く引用でも、id 付きの画像ブロックと引用元の段落を出す', async () => {
    const { fetch: f, calls } = makeRecordingFetch((c) => {
      if (c.url === 'https://cdn/p.jpg')
        return new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      if (c.url.includes('/wp/v2/media?') && c.method === 'GET') return jsonRes([]);
      if (c.url.endsWith('/wp/v2/media') && c.method === 'POST')
        return jsonRes(
          {
            id: 55,
            source_url: 'https://e/u/p.jpg',
            media_type: 'image',
            media_details: { sizes: {} },
          },
          201,
        );
      if (/\/wp\/v2\/media\/55$/.test(c.url))
        return jsonRes({ id: 55, source_url: 'https://e/u/p.jpg', media_type: 'image' });
      if (c.url.endsWith('/wp/v2/posts') && c.method === 'POST')
        return jsonRes(
          { id: 8, link: '', status: 'draft', date: 'd', title: { rendered: '' } },
          201,
        );
      return jsonRes({}, 404);
    });
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });
    await poster.publish({
      title: 't',
      content: '> ![ポスター](https://cdn/p.jpg)\n> 引用元：公式',
    });
    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST')!;
    const content = (post.body as { content: string }).content;
    expect(content).toContain(
      '<!-- wp:image {"id":55,"sizeSlug":"full","linkDestination":"none"} -->',
    );
    expect(content).toContain('<p>引用元：公式</p>');
    expect(content).not.toContain('{id=');
  });
});

describe('WPPoster: seo と meta の保存確認', () => {
  const postRes = (meta?: unknown) =>
    jsonRes(
      {
        id: 7,
        link: '',
        status: 'draft',
        date: 'd',
        title: { rendered: '' },
        ...(meta === undefined ? {} : { meta }),
      },
      201,
    );

  it('seo を seoPlugin のキーに置き換えて meta と一緒に送る', async () => {
    const { fetch: f, calls } = makeRecordingFetch(() => postRes());
    const poster = new WPPoster({
      url: 'https://e',
      username: 'u',
      appPassword: 'p',
      fetch: f,
      seoPlugin: 'yoast',
    });

    await poster.publish({
      title: 't',
      content: 'c',
      seo: { title: 'SEO', description: '説明' },
      meta: { other: 1 },
    });

    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    expect((post!.body as { meta: Record<string, unknown> }).meta).toEqual({
      other: 1,
      _yoast_wpseo_title: 'SEO',
      _yoast_wpseo_metadesc: '説明',
    });
  });

  it('seoPlugin が無いのに seo を渡すと、何も送る前に投げる', async () => {
    const { fetch: f, calls } = makeRecordingFetch(() => postRes());
    const poster = new WPPoster({ url: 'https://e', username: 'u', appPassword: 'p', fetch: f });

    await expect(
      poster.publish({
        title: 't',
        content: 'c',
        tags: ['新しいタグ'],
        featuredImage: { source: 'https://e/a.jpg' },
        seo: { title: 'SEO' },
      }),
    ).rejects.toThrow(/seoPlugin/);
    expect(calls).toEqual([]);
  });

  it('seo も meta も無ければ meta を送らない', async () => {
    const { fetch: f, calls } = makeRecordingFetch(() => postRes());
    const poster = new WPPoster({
      url: 'https://e',
      username: 'u',
      appPassword: 'p',
      fetch: f,
      seoPlugin: 'rank-math',
    });
    await poster.publish({ title: 't', content: 'c' });
    const post = calls.find((c) => c.url.endsWith('/wp/v2/posts') && c.method === 'POST');
    expect(post!.body).not.toHaveProperty('meta');
  });

  it('応答の meta に無いキーを onUnsavedMeta に知らせる', async () => {
    const { fetch: f } = makeRecordingFetch(() => postRes({ rank_math_title: 'SEO' }));
    const onUnsavedMeta = vi.fn();
    const poster = new WPPoster({
      url: 'https://e',
      username: 'u',
      appPassword: 'p',
      fetch: f,
      seoPlugin: 'rank-math',
      onUnsavedMeta,
    });

    await poster.publish({ title: 't', content: 'c', seo: { title: 'SEO', description: 'D' } });

    expect(onUnsavedMeta).toHaveBeenCalledWith({ postId: 7, keys: ['rank_math_description'] });
  });

  it('全部保存されていれば・応答に meta が無ければ・meta を送っていなければ呼ばない', async () => {
    for (const [meta, input] of [
      [{ a: 1 }, { meta: { a: 1 } }],
      [undefined, { meta: { a: 1 } }],
      [[], {}],
    ] as const) {
      const { fetch: f } = makeRecordingFetch(() => postRes(meta));
      const onUnsavedMeta = vi.fn();
      const poster = new WPPoster({
        url: 'https://e',
        username: 'u',
        appPassword: 'p',
        fetch: f,
        onUnsavedMeta,
      });
      await poster.publish({ title: 't', content: 'c', ...input });
      expect(onUnsavedMeta).not.toHaveBeenCalled();
    }
  });

  it('update・upsertBySlug（既存の更新）でも確かめる', async () => {
    const { fetch: f } = makeRecordingFetch((c) => {
      if (c.method === 'GET') return jsonRes([{ id: 7 }]);
      return postRes([]);
    });
    const onUnsavedMeta = vi.fn();
    const poster = new WPPoster({
      url: 'https://e',
      username: 'u',
      appPassword: 'p',
      fetch: f,
      onUnsavedMeta,
    });

    await poster.update(7, { meta: { a: 1 } });
    await poster.upsertBySlug('posts', { title: 't', content: 'c', slug: 's', meta: { b: 1 } });

    expect(onUnsavedMeta.mock.calls).toEqual([
      [{ postId: 7, keys: ['a'] }],
      [{ postId: 7, keys: ['b'] }],
    ]);
  });

  it('onUnsavedMeta が投げても、メディアの親の設定と cacheBust は済んでいる', async () => {
    const { fetch: f } = makeRecordingFetch(() => postRes([]));
    const cacheBust = vi.fn();
    const poster = new WPPoster({
      url: 'https://e',
      username: 'u',
      appPassword: 'p',
      fetch: f,
      onUnsavedMeta: () => {
        throw new Error('unsaved');
      },
    });
    await expect(
      poster.publish({ title: 't', content: 'c', meta: { a: 1 } }, { cacheBust }),
    ).rejects.toThrow('unsaved');
    expect(cacheBust).toHaveBeenCalledTimes(1);
  });
});
