import { describe, it, expect } from 'vitest';
import { markdownToBlocks } from '../src/markdown.js';
import type { MarkerTransformer } from '../src/types.js';

describe('markdownToBlocks: 基本ブロック', () => {
  it('段落を core/paragraph で出力', () => {
    const out = markdownToBlocks('Hello world.');
    expect(out).toContain('<!-- wp:paragraph -->');
    expect(out).toContain('<p>Hello world.</p>');
    expect(out).toContain('<!-- /wp:paragraph -->');
  });

  it('H1〜H4 を core/heading で出力（見出しには wp-block-heading クラスが付く）', () => {
    const out = markdownToBlocks('# Title\n\n## Sub\n\n### Inner\n\n#### Deep');
    expect(out).toContain('<!-- wp:heading {"level":1} -->');
    expect(out).toContain('<h1 class="wp-block-heading">Title</h1>');
    expect(out).toContain('<!-- wp:heading {"level":3} -->');
    expect(out).toContain('<h3 class="wp-block-heading">Inner</h3>');
    expect(out).toContain('<!-- wp:heading {"level":4} -->');
  });

  it('H2 は level が既定値なので属性を出さない', () => {
    // core/heading の level 既定値は 2。既定値を書くとブロックエディタが開いた瞬間に
    // 属性を落とした形へ保存し直すため、記事が「人手編集あり」に化ける。
    const out = markdownToBlocks('## Sub');
    expect(out).toContain('<!-- wp:heading -->');
    expect(out).toContain('<h2 class="wp-block-heading">Sub</h2>');
    expect(out).not.toContain('{"level":2}');
  });

  it('水平線を core/separator で出力（既定の不透明度クラス付き）', () => {
    const out = markdownToBlocks('foo\n\n---\n\nbar');
    expect(out).toContain('<!-- wp:separator -->');
    expect(out).toContain('<hr class="wp-block-separator has-alpha-channel-opacity"/>');
    expect(out).toContain('<!-- /wp:separator -->');
  });

  it('改行で複数ブロックを区切る', () => {
    const out = markdownToBlocks('A\n\nB');
    const matches = out.match(/<!-- wp:paragraph -->/g);
    expect(matches?.length).toBe(2);
  });
});

describe('markdownToBlocks: 複合ブロック', () => {
  it('順序なしリストを core/list で出力（各項目が core/list-item ブロック）', () => {
    // 現行 WP のリストは項目ごとに core/list-item ブロックを持つ。<li> を直接並べると
    // ブロックエディタで開いた瞬間に list-item へ移行され、保存時に別物として書き戻る。
    const out = markdownToBlocks('- a\n- b');
    expect(out).toBe(
      '<!-- wp:list -->\n' +
        '<ul class="wp-block-list"><!-- wp:list-item -->\n' +
        '<li>a</li>\n' +
        '<!-- /wp:list-item -->\n' +
        '\n' +
        '<!-- wp:list-item -->\n' +
        '<li>b</li>\n' +
        '<!-- /wp:list-item --></ul>\n' +
        '<!-- /wp:list -->',
    );
  });

  it('順序付きリストは ordered 属性付き', () => {
    const out = markdownToBlocks('1. one\n2. two');
    expect(out).toContain('<!-- wp:list {"ordered":true} -->');
    expect(out).toContain('<ol class="wp-block-list"><!-- wp:list-item -->');
    expect(out).toContain('<li>one</li>');
    expect(out).toContain('<!-- /wp:list-item --></ol>');
  });

  it('引用ブロックを core/quote で出力', () => {
    const out = markdownToBlocks('> 名言\n> 続き');
    expect(out).toContain('<!-- wp:quote -->');
    expect(out).toContain('<blockquote class="wp-block-quote">');
  });

  it('コードブロックを core/code で出力', () => {
    const out = markdownToBlocks('```\nconst x = 1;\n```');
    expect(out).toContain('<!-- wp:code -->');
    expect(out).toContain('<pre class="wp-block-code"><code>');
    expect(out).toContain('const x = 1;');
  });

  it('独立した画像段落を core/image で出力', () => {
    const out = markdownToBlocks('![alt](https://example.com/x.jpg)');
    expect(out).toContain('<!-- wp:image -->');
    expect(out).toContain('<img src="https://example.com/x.jpg" alt="alt"');
  });

  it('画像の alt に含まれる " < & をエスケープして属性破断を防ぐ', () => {
    const out = markdownToBlocks('![A "B" <C> & D](https://example.com/x.jpg)');
    expect(out).toContain('alt="A &quot;B&quot; &lt;C&gt; &amp; D"');
    // 生の二重引用符が alt 属性内に漏れていない
    expect(out).not.toContain('alt="A "B"');
  });
});

const affilicardMarker: MarkerTransformer = {
  pattern: /\[affilicard id="(\d+)"\]/g,
  toBlock: (m) => `<!-- wp:shortcode -->\n[affilicard id="${m[1]}"]\n<!-- /wp:shortcode -->`,
};

describe('markdownToBlocks: マーカートランスフォーマー結合', () => {
  it('段落内のマーカーがショートコードブロックに変換される', () => {
    const md = '前文。\n\n[affilicard id="42"]\n\n後文。';
    const out = markdownToBlocks(md, { markerTransformers: [affilicardMarker] });
    expect(out).toContain('<!-- wp:shortcode -->');
    expect(out).toContain('[affilicard id="42"]');
    // プレースホルダが残らないこと
    expect(out).not.toContain('WPP_MARKER_');
    // 前文・後文は通常段落として残る
    expect(out).toContain('<p>前文。</p>');
    expect(out).toContain('<p>後文。</p>');
  });

  it('マーカーが wp:paragraph ブロックに入れ子になっていない', () => {
    // バグ: 単独段落のマーカーが <!-- wp:paragraph --> の中に wp:shortcode が
    // 入れ子になって出力されると Gutenberg がブロックを破棄する。
    const md = '前文。\n\n[affilicard id="42"]\n\n後文。';
    const out = markdownToBlocks(md, { markerTransformers: [affilicardMarker] });
    // wp:shortcode が wp:paragraph で包まれていない（直前の閉じが /wp:paragraph）
    const shortcodeStart = out.indexOf('<!-- wp:shortcode -->');
    expect(shortcodeStart).toBeGreaterThan(-1);
    const before = out.slice(0, shortcodeStart);
    const lastParagraphOpen = before.lastIndexOf('<!-- wp:paragraph -->');
    const lastParagraphClose = before.lastIndexOf('<!-- /wp:paragraph -->');
    // wp:shortcode の直前で開いている wp:paragraph があってはいけない
    expect(lastParagraphClose).toBeGreaterThan(lastParagraphOpen);
  });

  it('マーカーがない場合は通常の変換と同じ', () => {
    const md = 'こんにちは';
    const a = markdownToBlocks(md);
    const b = markdownToBlocks(md, { markerTransformers: [affilicardMarker] });
    expect(a).toBe(b);
  });
});

describe('markdownToBlocks: 改ページ・続きを読む', () => {
  it('単独行の <!--nextpage--> を core/nextpage にする', () => {
    const out = markdownToBlocks('1 ページ目。\n\n<!--nextpage-->\n\n2 ページ目。');
    expect(out).toBe(
      '<!-- wp:paragraph -->\n<p>1 ページ目。</p>\n<!-- /wp:paragraph -->\n\n' +
        '<!-- wp:nextpage -->\n<!--nextpage-->\n<!-- /wp:nextpage -->\n\n' +
        '<!-- wp:paragraph -->\n<p>2 ページ目。</p>\n<!-- /wp:paragraph -->',
    );
  });

  it('空行を挟まず次の段落が続いても core/nextpage にする', () => {
    const out = markdownToBlocks('<!--nextpage-->\n次の段落');
    expect(out).toContain('<!-- wp:nextpage -->\n<!--nextpage-->\n<!-- /wp:nextpage -->');
    expect(out).toContain('<p>次の段落</p>');
  });

  it('<!--more--> を core/more にする', () => {
    expect(markdownToBlocks('<!--more-->')).toBe(
      '<!-- wp:more -->\n<!--more-->\n<!-- /wp:more -->',
    );
    expect(markdownToBlocks('<!--more -->')).toBe(
      '<!-- wp:more -->\n<!--more-->\n<!-- /wp:more -->',
    );
  });

  it('<!--more 文言--> は customText 付きの core/more にする', () => {
    expect(markdownToBlocks('<!--more 続きを読む-->')).toBe(
      '<!-- wp:more {"customText":"続きを読む"} -->\n<!--more 続きを読む-->\n<!-- /wp:more -->',
    );
  });

  it('customText の属性はコメントを壊す文字を \\u 形式にする', () => {
    const out = markdownToBlocks('<!--more <b>"A" & B</b>-->');
    expect(out).toContain(
      '<!-- wp:more {"customText":"\\u003cb\\u003e\\u0022A\\u0022 \\u0026 B\\u003c/b\\u003e"} -->',
    );
    expect(out).toContain('<!--more <b>"A" & B</b>-->');
  });

  it('似ているが違うコメント・ほかの HTML は従来どおり core/html', () => {
    expect(markdownToBlocks('<!--moreover-->')).toContain('<!-- wp:html -->');
    expect(markdownToBlocks('<!--nextpage 2-->')).toContain('<!-- wp:html -->');
    expect(markdownToBlocks('<div>x</div>')).toBe(
      '<!-- wp:html -->\n<div>x</div>\n<!-- /wp:html -->',
    );
  });

  it('段落の中に書いた <!--nextpage--> はブロックにしない', () => {
    const out = markdownToBlocks('文中 <!--nextpage--> の例');
    expect(out).not.toContain('<!-- wp:nextpage -->');
  });

  it('<!--more--> の次の行の <!--noteaser--> は noTeaser 付きの core/more にまとめる', () => {
    expect(markdownToBlocks('<!--more-->\n<!--noteaser-->\n\n本文')).toBe(
      '<!-- wp:more {"noTeaser":true} -->\n<!--more-->\n<!--noteaser-->\n<!-- /wp:more -->\n\n' +
        '<!-- wp:paragraph -->\n<p>本文</p>\n<!-- /wp:paragraph -->',
    );
    expect(markdownToBlocks('<!--more 続き-->\n<!--noteaser-->')).toBe(
      '<!-- wp:more {"customText":"続き","noTeaser":true} -->\n<!--more 続き-->\n<!--noteaser-->\n<!-- /wp:more -->',
    );
  });

  it('<!--more--> の後でない <!--noteaser--> は core/html のまま', () => {
    expect(markdownToBlocks('<!--noteaser-->')).toBe(
      '<!-- wp:html -->\n<!--noteaser-->\n<!-- /wp:html -->',
    );
    expect(markdownToBlocks('<!--nextpage-->\n<!--noteaser-->')).toContain('<!-- wp:html -->');
  });

  it('引用の中の <!--nextpage--> / <!--more--> はブロックにしない（最上位にしか置けない）', () => {
    const out = markdownToBlocks('> <!--nextpage-->\n>\n> <!--more-->');
    expect(out).not.toContain('<!-- wp:nextpage');
    expect(out).not.toContain('<!-- wp:more');
  });
});

describe('markdownToBlocks: 続きを読むの文言の境界', () => {
  it('コメントの後に文字が続く行は core/html のまま', () => {
    const out = markdownToBlocks('<!--more 続き-->本文<!--other-->');
    expect(out).not.toContain('<!-- wp:more');
    expect(out).toContain('<!-- wp:html -->');
  });

  it('文言の末尾のバックスラッシュで属性の JSON を壊さない', () => {
    const out = markdownToBlocks('<!--more path\\-->');
    const m = /^<!-- wp:more (\{.*\}) -->/.exec(out);
    expect(m).not.toBeNull();
    expect(JSON.parse(m![1])).toEqual({ customText: 'path\\' });
  });

  it('文言の中の引用符は \\u0022 にして、JSON として読める', () => {
    const out = markdownToBlocks('<!--more a"b\\"c-->');
    const m = /^<!-- wp:more (\{.*\}) -->/.exec(out);
    expect(m![1]).not.toMatch(/[^\\]\\"/);
    expect(JSON.parse(m![1])).toEqual({ customText: 'a"b\\"c' });
  });
});

describe('markdownToBlocks: 続きを読むの判定の速さ', () => {
  it('空白の多い閉じていない行でも時間がかからない', () => {
    const start = Date.now();
    const out = markdownToBlocks(`<!--more${' '.repeat(50000)}x-->y`);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(out).not.toContain('<!-- wp:more');
  });

  it('<!--more\t文言--> のタブ区切りも受け付ける', () => {
    expect(markdownToBlocks('<!--more\t続き-->')).toContain('{"customText":"続き"}');
  });
});
