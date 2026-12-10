import type { PostMeta, SeoInput, SeoPlugin } from './types.js';
import { WPPosterError } from './errors.js';

/**
 * WP REST API の `meta` フィールドに渡せる形に正規化する。
 * undefined の値を取り除く（REST は undefined を不正値として 400 を返すことがある）。
 * 配列・オブジェクト値はそのまま通す（CPT の配列メタ対応）。
 */
export function buildMetaPayload(meta: PostMeta | undefined): Record<string, unknown> {
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

/** SEO 項目 → 各 SEO プラグインの post meta のキー */
export const SEO_META_KEYS: Readonly<Record<SeoPlugin, Readonly<Record<keyof SeoInput, string>>>> =
  {
    'rank-math': {
      title: 'rank_math_title',
      description: 'rank_math_description',
      focusKeyword: 'rank_math_focus_keyword',
    },
    yoast: {
      title: '_yoast_wpseo_title',
      description: '_yoast_wpseo_metadesc',
      focusKeyword: '_yoast_wpseo_focuskw',
    },
  };

/**
 * SEO 項目を、指定した SEO プラグインの post meta に置き換える。値が undefined の項目は含めない。
 *
 * - `seo` に値があるのに `plugin` が未指定・未知なら `WPPosterError`（どこにも書かずに捨てないため）
 * - `seo` の項目に未知のキーがあれば `WPPosterError`（綴り間違いを黙って捨てない）
 */
export function seoToMeta(
  seo: SeoInput | undefined,
  plugin: SeoPlugin | undefined,
): Record<string, string> {
  if (!seo) return {};
  const entries = Object.entries(seo).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return {};
  if (plugin === undefined) {
    throw new WPPosterError('seo を渡すときは WPPosterConfig.seoPlugin を指定してください');
  }
  if (!Object.hasOwn(SEO_META_KEYS, plugin)) {
    throw new WPPosterError(
      `seoPlugin must be one of: ${Object.keys(SEO_META_KEYS).join(', ')} (got ${JSON.stringify(plugin)})`,
    );
  }
  const keys = SEO_META_KEYS[plugin];
  const out: Record<string, string> = {};
  for (const [field, value] of entries) {
    if (!Object.hasOwn(keys, field)) {
      throw new WPPosterError(
        `unknown seo field: ${field} (expected one of: ${Object.keys(keys).join(', ')})`,
      );
    }
    if (typeof value !== 'string') {
      throw new WPPosterError(`seo.${field} must be a string`);
    }
    out[keys[field as keyof SeoInput]] = value;
  }
  return out;
}

/**
 * `seo` を置き換えた meta と、`meta` に直接書いた meta を合わせる。
 * 同じキーに別の値があれば `WPPosterError`（どちらを優先したかを黙って決めない）。
 */
export function mergeSeoMeta(
  seoMeta: Record<string, string>,
  meta: Record<string, unknown>,
): Record<string, unknown> {
  for (const [key, value] of Object.entries(seoMeta)) {
    if (Object.hasOwn(meta, key) && meta[key] !== value) {
      throw new WPPosterError(
        `meta.${key} と seo が同じキーに別の値を指定しています（どちらか一方にしてください）`,
      );
    }
  }
  return { ...meta, ...seoMeta };
}

/**
 * 送った meta のうち、保存後の応答の `meta` に無いキーを返す（WP が REST に登録の無い meta を黙って捨てたもの）。
 * 応答に `meta` が無い（`_fields` で絞った等）ときは確かめられないので `null`。
 * 値が `null` のキー（削除の指定）は対象にしない。
 */
export function findUnsavedMetaKeys(
  sent: Record<string, unknown>,
  responseMeta: Record<string, unknown> | unknown[] | undefined,
): string[] | null {
  if (responseMeta === undefined || responseMeta === null) return null;
  // PHP の空の連想配列は JSON で [] になる（登録された meta が 1 つも無い post type）
  const saved = Array.isArray(responseMeta) ? {} : responseMeta;
  // null は削除の指定。消えていて当然なので数えない
  return Object.keys(sent).filter((key) => sent[key] !== null && !Object.hasOwn(saved, key));
}
