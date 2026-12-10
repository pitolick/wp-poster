import { describe, it, expect } from 'vitest';
import { buildMetaPayload, findUnsavedMetaKeys, mergeSeoMeta, seoToMeta } from '../src/meta.js';
import { WPPosterError } from '../src/errors.js';

describe('buildMetaPayload', () => {
  it('undefined を除外して REST が受け取れる形にする', () => {
    const out = buildMetaPayload({
      rank_math_title: 'タイトル',
      rank_math_description: undefined,
      custom: 'x',
    });
    expect(out).toEqual({
      rank_math_title: 'タイトル',
      custom: 'x',
    });
  });

  it('空オブジェクトは空オブジェクトを返す', () => {
    expect(buildMetaPayload({})).toEqual({});
  });

  it('boolean / number もそのまま含める', () => {
    const out = buildMetaPayload({ rank_math_focus_keyword: 'kw', _custom_flag: true, _count: 3 });
    expect(out).toEqual({ rank_math_focus_keyword: 'kw', _custom_flag: true, _count: 3 });
  });
});

describe('buildMetaPayload 配列メタ', () => {
  it('オブジェクト配列の meta 値をそのまま通す', () => {
    const listings = [{ platform: 'dmm-books', external_id: 'b950rshes00197', price: '100' }];
    const out = buildMetaPayload({ affilicard_listings: listings });
    expect(out.affilicard_listings).toEqual(listings);
  });

  it('undefined の値は除去する', () => {
    const out = buildMetaPayload({ a: 'x', b: undefined });
    expect(out).toEqual({ a: 'x' });
  });

  it('null の値は通す（undefined のみ除去）', () => {
    const out = buildMetaPayload({ a: null });
    expect(out).toEqual({ a: null });
  });
});

describe('seoToMeta', () => {
  it('rank-math のキーに置き換える', () => {
    expect(seoToMeta({ title: 'T', description: 'D', focusKeyword: 'K' }, 'rank-math')).toEqual({
      rank_math_title: 'T',
      rank_math_description: 'D',
      rank_math_focus_keyword: 'K',
    });
  });

  it('yoast のキーに置き換える', () => {
    expect(seoToMeta({ title: 'T', description: 'D', focusKeyword: 'K' }, 'yoast')).toEqual({
      _yoast_wpseo_title: 'T',
      _yoast_wpseo_metadesc: 'D',
      _yoast_wpseo_focuskw: 'K',
    });
  });

  it('undefined の項目は含めない・空文字は明示指定として送る', () => {
    expect(seoToMeta({ title: '', description: undefined }, 'yoast')).toEqual({
      _yoast_wpseo_title: '',
    });
  });

  it('seo が無い・中身が無いなら seoPlugin が無くても空', () => {
    expect(seoToMeta(undefined, undefined)).toEqual({});
    expect(seoToMeta({}, undefined)).toEqual({});
    expect(seoToMeta({ title: undefined }, undefined)).toEqual({});
  });

  it('seoPlugin が無いのに値があれば投げる（黙って捨てない）', () => {
    expect(() => seoToMeta({ title: 'T' }, undefined)).toThrow(WPPosterError);
  });

  it('未知の seoPlugin・未知の項目・文字列でない値は投げる', () => {
    expect(() => seoToMeta({ title: 'T' }, 'aioseo' as never)).toThrow(/seoPlugin must be one of/);
    expect(() => seoToMeta({ titel: 'T' } as never, 'yoast')).toThrow(/unknown seo field: titel/);
    expect(() => seoToMeta({ title: 1 } as never, 'yoast')).toThrow(/seo.title must be a string/);
    expect(() => seoToMeta({ toString: 'T' } as never, 'yoast')).toThrow(/unknown seo field/);
  });
});

describe('mergeSeoMeta', () => {
  it('seo と meta を合わせる', () => {
    expect(mergeSeoMeta({ rank_math_title: 'T' }, { other: 1 })).toEqual({
      rank_math_title: 'T',
      other: 1,
    });
  });

  it('同じキーに同じ値なら通す', () => {
    expect(mergeSeoMeta({ rank_math_title: 'T' }, { rank_math_title: 'T' })).toEqual({
      rank_math_title: 'T',
    });
  });

  it('同じキーに別の値なら投げる', () => {
    expect(() => mergeSeoMeta({ rank_math_title: 'T' }, { rank_math_title: 'X' })).toThrow(
      WPPosterError,
    );
  });
});

describe('findUnsavedMetaKeys', () => {
  it('応答の meta に無いキーを返す', () => {
    expect(findUnsavedMetaKeys({ a: 1, b: 2 }, { a: 1 })).toEqual(['b']);
  });

  it('値が空でもキーがあれば保存されたとみなす', () => {
    expect(findUnsavedMetaKeys({ a: 'x' }, { a: '' })).toEqual([]);
  });

  it('応答の meta が空配列（登録された meta が無い）なら全部', () => {
    expect(findUnsavedMetaKeys({ a: 1 }, [])).toEqual(['a']);
  });

  it('null（削除の指定）のキーは数えない', () => {
    expect(findUnsavedMetaKeys({ a: null, b: 1 }, {})).toEqual(['b']);
  });

  it('応答に meta が無ければ確かめられないので null', () => {
    expect(findUnsavedMetaKeys({ a: 1 }, undefined)).toBeNull();
  });
});
