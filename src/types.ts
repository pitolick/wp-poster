/** WP REST API への認証情報 */
export interface WPPosterConfig {
  /** WordPress のベース URL（末尾スラッシュなし）例: `https://example.com` */
  url: string;
  /** 投稿に使う WP ユーザー名 */
  username: string;
  /** Application Password（WP 管理画面で発行） */
  appPassword: string;
  /** テスト等から差し替えるための fetch 実装。未指定なら globalThis.fetch */
  fetch?: typeof fetch;
  /**
   * 連続する REST 呼出のスロットル回避用に、各 HTTP リクエスト後に挿入する遅延 (ミリ秒)。
   * `0` または未指定で無効。
   *
   * 短時間に大量の REST 呼出が走る運用 (タグ・カテゴリ解決 + 投稿 + メディアアップロード等)
   * では、ホスティング側 / セキュリティプラグインの「単一ユーザーからの大量アクセス」検知に
   * 引っかかり 503/メンテページが返ることがある。
   */
  requestDelayMs?: number;
  /**
   * カテゴリ解決時、検索で見つからないカテゴリ名を自動作成するかどうか。
   * デフォルト `true` (後方互換)。
   *
   * `false` のとき、未存在のカテゴリ名はスキップされ（投稿の `categories` には付かない）、
   * `onMissingCategory` が指定されていればその名前を渡して呼ばれる。
   *
   * Routine が新規カテゴリ名を frontmatter に書いてしまうのを安全側に倒したい運用
   * （カテゴリ階層を勝手に汚さない）で使う。タグ (`resolveTagIds`) には影響しない。
   */
  createMissingCategories?: boolean;
  /**
   * `createMissingCategories: false` のときに未存在カテゴリ名を呼出側に通知する callback。
   * wp-poster 内では console を呼ばないので、ロギングは呼出側が行う想定。
   */
  onMissingCategory?: (name: string) => void;
  /**
   * `PostInput.seo` をどの SEO プラグインの post meta に書くか。
   *
   * - `'rank-math'`: `rank_math_title` / `rank_math_description` / `rank_math_focus_keyword`
   * - `'yoast'`: `_yoast_wpseo_title` / `_yoast_wpseo_metadesc` / `_yoast_wpseo_focuskw`
   *
   * 未指定のまま `seo` を渡すと `WPPosterError` を投げる（どこにも書かずに捨てないため）。
   *
   * **どちらのプラグインも、初期状態では自分の meta を REST に登録していない。** WP の REST は
   * 登録されていない meta を**エラーを出さずに捨てる**ので、サイト側で `register_post_meta`
   * （`show_in_rest: true`。Yoast のキーは `_` で始まる保護メタなので `auth_callback` も）が要る。
   * 書けたかは `onUnsavedMeta` で確かめられる（README の「SEO メタ」参照）。
   */
  seoPlugin?: SeoPlugin;
  /**
   * 送った meta のうち、保存後の応答に現れなかったキー（＝サイト側で REST に登録されておらず、
   * WP が黙って捨てたキー）を受け取る callback。投稿・更新のたびに、取りこぼしがあったときだけ呼ばれる。
   *
   * 投稿そのものは保存済みなので wp-poster は例外を投げない。止めたいときは callback の中で投げる
   * （メディアの親の設定・cacheBust の後に呼ぶ。投げると publish 等の戻り値は受け取れないので、`postId` を使う）。
   * 値が `null` のキー（削除の指定）は対象にしない。
   * 応答に `meta` が無い（`_fields` で絞った等）ときは確かめられないので呼ばない。
   */
  onUnsavedMeta?: (info: UnsavedMetaInfo) => void;
}

/** `WPPosterConfig.seoPlugin` に指定できる SEO プラグイン */
export type SeoPlugin = 'rank-math' | 'yoast';

/** SEO プラグインに依存しない SEO 項目。`WPPosterConfig.seoPlugin` で各プラグインの meta に置き換える */
export interface SeoInput {
  /** 検索結果に出すタイトル */
  title?: string;
  /** メタディスクリプション */
  description?: string;
  /** フォーカスキーワード */
  focusKeyword?: string;
}

/** `WPPosterConfig.onUnsavedMeta` に渡す情報 */
export interface UnsavedMetaInfo {
  /** 投稿の ID */
  postId: number;
  /** 送ったのに保存後の応答に無かった meta のキー */
  keys: string[];
}

/** WPPoster.publish() / .update() に渡す投稿入力 */
export interface PostInput {
  title: string;
  /** Markdown 文字列 */
  content: string;
  /** WP の post_name（URL スラッグ）。未指定なら WP 側で title から自動生成 */
  slug?: string;
  status?: 'draft' | 'publish' | 'future' | 'pending' | 'private';
  /** ISO 8601。status='future' のときに使用 */
  date?: string;
  excerpt?: string;
  /** WP ユーザー ID */
  author?: number;
  /** カテゴリ名（存在しないものは新規作成） */
  categories?: string[];
  /** タグ名（存在しないものは新規作成） */
  tags?: string[];
  /** アイキャッチ画像 */
  featuredImage?: ImageInput | null;
  /**
   * SEO プラグインに依存しない SEO 項目。`WPPosterConfig.seoPlugin` のキーに置き換えて `meta` と一緒に送る。
   * `meta` に同じキーを別の値で書くと `WPPosterError`（どちらを優先したかを黙って決めない）
   */
  seo?: SeoInput;
  /** Rank Math 等のメタ（任意の post meta） */
  meta?: PostMeta;
  /** マーカートランスフォーマー（呼び出し側から差し込む） */
  markerTransformers?: MarkerTransformer[];
}

/** 画像入力（source か data のいずれか一方を指定） */
export interface ImageInput {
  /** 画像のソース URL（HTTPS）。data と排他 */
  source?: string;
  /** 生成済み画像の raw バイト列。source と排他 */
  data?: Uint8Array;
  /** data 指定時の MIME（例 image/jpeg）。未指定なら application/octet-stream */
  mimeType?: string;
  /** WP 上のファイル名（拡張子込み）。未指定なら URL/MIME から推定 */
  filename?: string;
  alt?: string;
  caption?: string;
}

/** Rank Math 等の SEO メタ + 任意の post meta（配列/オブジェクトも可） */
export interface PostMeta {
  rank_math_title?: string;
  rank_math_description?: string;
  rank_math_focus_keyword?: string;
  /** その他任意の post meta（CPT の配列メタ等を含む） */
  [key: string]: unknown;
}

/** マーカートランスフォーマー: Markdown 内の特定パターンを Gutenberg ブロック HTML に置換 */
export interface MarkerTransformer {
  /** マッチさせる正規表現（必ず global フラグを使うこと） */
  pattern: RegExp;
  /** マッチに対して返す Gutenberg ブロック HTML 文字列 */
  toBlock: (match: RegExpMatchArray) => string;
}

/** publish/update のレスポンス（WP REST 投稿レスポンスの抜粋） */
export interface WPPostResponse {
  id: number;
  link: string;
  status: string;
  date: string;
  title: { rendered: string };
  /**
   * REST に登録された post meta。WP は登録の無い post type でも空配列 `[]` を返す。
   * `_fields` で絞ると含まれない
   */
  meta?: Record<string, unknown> | unknown[];
}

/** WP REST タグ/カテゴリのレスポンス */
export interface WPTerm {
  id: number;
  name: string;
  slug: string;
}

/** WP REST メディアのレスポンス */
/**
 * `WPClient.getPage` の戻り値。WP REST の一覧系エンドポイントの 1 ページ分。
 *
 * WP は権限で読めない項目（他人の下書きなど）をページから**抜いて**返すが、
 * `X-WP-Total` / `X-WP-TotalPages` は抜く前の件数で数える。そのため
 * 「`per_page` 件に満たないページ＝最後のページ」とは限らない。全ページをたどるときは
 * `totalPages` を見る（`WPClient.getAll` はそうしている）。
 */
export interface WPPage<T> {
  /** そのページの項目 */
  items: T[];
  /** `X-WP-Total`（総件数）。ヘッダが無い・数として読めないときは `null` */
  total: number | null;
  /** `X-WP-TotalPages`（総ページ数）。ヘッダが無い・数として読めないときは `null` */
  totalPages: number | null;
}

/** `WPClient.getAll` のオプション */
export interface GetAllOptions {
  /** 1 ページの件数。`path` に `per_page` が無いときだけ付ける。既定 100（WP REST の上限） */
  perPage?: number;
  /**
   * たどるページ数の上限。既定 1000。超えたら `WPPosterError` を投げる
   * （`page` を無視するサーバーで無限に取り続けないための安全弁。黙って打ち切らない）
   */
  maxPages?: number;
}

export interface WPMedia {
  id: number;
  source_url: string;
  media_type: string;
  /** サイズ別の URL（`sizes.large.source_url` など）。`_fields` で絞ると含まれないことがある */
  media_details?: {
    sizes?: Record<string, { source_url: string; width?: number; height?: number }>;
  };
}

/** `WPClient.uploadMedia` の引数 */
export interface UploadMediaOptions {
  data: Uint8Array;
  filename: string;
  mimeType: string;
  /** メディアのタイトル。未指定だと WP はファイル名か画像の埋め込み情報（IPTC）から決める */
  title?: string;
  alt?: string;
  caption?: string;
  /** 親投稿 ID。設定するとメディアが投稿に紐付き、GET /media?parent= で検出・後片付けできる */
  post?: number;
}
