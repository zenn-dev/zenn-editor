import { parse } from 'node-html-parser';
import { describe, test, expect } from 'vitest';
import markdownToHtml from '../src/index';

describe('XSS脆弱性のテスト', () => {
  test('<script />はエスケープする', async () => {
    const html = await markdownToHtml('<script>alert("XSS!")</script>');
    expect(html).toMatch('&lt;script&gt;alert("XSS!")&lt;/script&gt;');
  });

  test('"javascript:"構文をリンクにせずにそのままにする', async () => {
    const html = await markdownToHtml('javascript:alert(1)');
    expect(html).toMatch('javascript:alert(1)');
  });

  test('katex内の<img />をエスケープする', async () => {
    const html = await markdownToHtml(`
      $$"<img/src=./ onerror=alert(location)>
      any
      $$`);
    expect(html).toContain('$$"&lt;img/src=./ onerror=alert(location)&gt;');
  });

  test('katex内に仕込まれた<img />をエスケープする', async () => {
    const html = await markdownToHtml(`$$
      e^{i\theta"<img/src=./ onerror=alert(location)>} = \\cos\theta + i\\sin\thetae^{i\theta}
    $$`);
    expect(html).toContain('"&lt;img/src=./ onerror=alert(location)&gt;');
  });
  test('コードブロック内の<img />のXSSをエスケープする', async () => {
    const html = await markdownToHtml(
      `\`\`\`"><img/onerror="alert(location)"src=.>\nany\n\`\`\``
    );
    // Shiki を使用している場合、<pre> タグには shiki クラスが含まれる
    expect(html).toContain('any');
    expect(html).not.toContain('onerror=');
  });
  test('コードブロックのファイル名に仕込まれた<script />をエスケープする', async () => {
    const html = await markdownToHtml(
      `\`\`\`js:<script>alert("XSS")</script>\nany\n\`\`\``
    );
    expect(html).toContain(
      '<span class="code-block-filename">&lt;script&gt;alert("XSS")&lt;/script&gt;</span>'
    );
  });
  test('コードブロック内の<script />をエスケープする', async () => {
    const html = await markdownToHtml(
      `\`\`\`\n<script>alert("XSS")</script>\n\`\`\``
    );
    expect(html).toContain('&lt;script&gt;');
  });
  test('シンタックスハイライトしている<script />をエスケープする', async () => {
    const html = await markdownToHtml(
      `\`\`\`js\n<script>alert("XSS")</script>\n\`\`\``
    );
    // Shiki はインラインスタイルでハイライトするため、<script> タグがエスケープされていることを確認
    expect(html).toContain('&lt;');
    expect(html).toContain('script');
    expect(html).not.toContain('<script>');
  });
  test('mermaid内の<img />をエスケープする', async () => {
    const content = `graph TD\nA["<img src="invalid" onerror=alert('XSS')/>"] --> B`;
    const html = await markdownToHtml(`\`\`\`mermaid\n${content}\`\`\``, {
      embedOrigin: 'https://embed-server.example.com',
    });
    expect(html).toContain(encodeURIComponent(content));
  });
  test('embedOrigin がない場合、mermaid 内の HTML タグを要素として出力しない', async () => {
    const content = `<iframe src="https://example.com/" style="position:fixed;inset:0">\n<img src="x">`;
    const html = await markdownToHtml(`\`\`\`mermaid\n${content}\n\`\`\``);
    expect(html).not.toMatch(/<iframe|<img/);
    expect(html).toContain('&lt;iframe src="https://example.com/"');
  });
  test('embedOrigin がない場合、@[mermaid] 内の HTML タグを要素として出力しない', async () => {
    const html = await markdownToHtml(
      `@[mermaid](<iframe src="https://example.com/" style="position:fixed;inset:0">)`
    );
    expect(html).not.toMatch(/<iframe|<img/);
    expect(html).toContain('&lt;iframe src="https://example.com/"');
  });
  test('customEmbed.mermaid を未定義にした場合も mermaid 内の HTML タグを要素として出力しない', async () => {
    const content = `<iframe src="https://example.com/" style="position:fixed;inset:0">`;
    const html = await markdownToHtml(`\`\`\`mermaid\n${content}\n\`\`\``, {
      customEmbed: { mermaid: undefined },
    });
    expect(html).not.toMatch(/<iframe|<img/);
    expect(html).toContain('&lt;iframe src="https://example.com/"');
  });
  test('html-embed の内容は data-content の外や iframe の外に出ない', async () => {
    const content = `"></iframe><img src=x onerror="alert('XSS')"><script>alert('XSS')</script>`;
    const html = await markdownToHtml(`\`\`\`html-embed\n${content}\n\`\`\``, {
      embedOrigin: 'https://embed-server.example.com',
      htmlEmbed: true,
    });
    // 属性値は encodeURIComponent されているため、`"` や `<` で属性や要素を閉じられない
    expect(html).not.toMatch(/[<"]img|<script|onerror=/);
    expect(html).toMatch(
      /^<span class="embed-block zenn-embedded zenn-embedded-html"><iframe [^<>]+><\/iframe><\/span>$/
    );
  });
  test('figmaのURL内の<img />をエスケープする', async () => {
    const content = `@[figma](https://www.figma.com/file/LKQ4FJ4bTnCSjedbRpk931/Sample-File"></iframe><img src onerror=alert("XSS") />)`;
    const html = await markdownToHtml(content);
    expect(html).toContain('埋め込みに対応しているFigma URLを指定してください');
  });
  test('figma v2 URLのXSSをエスケープする', async () => {
    const content = `@[figma](https://embed.figma.com/design/LKQ4FJ4bTnCSjedbRpk931/Sample-File"></iframe><img src onerror=alert("XSS") />)`;
    const html = await markdownToHtml(content);
    expect(html).toContain('埋め込みに対応しているFigma URLを指定してください');
  });

  test('直接書かれた<audio />は要素として出力しない', async () => {
    const html = await markdownToHtml(
      '<audio src="https://example.com/a.mp3" autoplay></audio>'
    );
    expect(html).not.toContain('<audio');
  });

  test('@[audio] は audioEmbed が有効でも許可していない配信元の音声を出力しない', async () => {
    const html = await markdownToHtml(
      '@[audio](https://example.com/audio/0123456789abcdef0123456789abcdef.m4a)',
      { audioEmbed: true, audioOrigins: ['https://audio.example.com'] }
    );
    expect(html).not.toContain('<audio');
  });

  test('@[audio] は audioEmbed が無効ならリンクの属性に入力値を挿入させない', async () => {
    const html = await markdownToHtml(
      '@[audio](https://example.com/a.m4a" onmouseover="alert(1))'
    );
    const link = parse(html).querySelector('a');

    expect(html).not.toContain('<audio');
    expect(link?.attributes).not.toHaveProperty('onmouseover');
    expect(Object.keys(link?.attributes ?? {}).sort()).toEqual([
      'href',
      'rel',
      'target',
    ]);
  });

  test('@[audio] の相対パスは属性を抜け出せない', async () => {
    const html = await markdownToHtml(
      '@[audio](/files/"onerror=alert(1)".m4a)',
      { audioEmbed: true, audioLocalPaths: true }
    );
    const audio = parse(html).querySelector('audio');

    expect(audio?.attributes).toEqual({
      src: '/files/%22onerror%3Dalert(1)%22.m4a',
      controls: '',
      preload: 'metadata',
    });
  });

  test('@[audio] の相対パスにタグを挿入させない', async () => {
    const html = await markdownToHtml(
      '@[audio](/files/"><img src=x onerror=alert(1)>.m4a)',
      { audioEmbed: true, audioLocalPaths: true }
    );

    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/<[^>]*\sonerror=/);
  });

  test('直接書かれた<video />は要素として出力しない', async () => {
    const html = await markdownToHtml(
      '<video src="https://example.com/a.mp4" autoplay></video>'
    );
    expect(html).not.toContain('<video');
  });

  test('@[video] は videoEmbed が有効でも許可していない配信元の動画を出力しない', async () => {
    const html = await markdownToHtml(
      '@[video](https://example.com/video/0123456789abcdef0123456789abcdef.mp4)',
      { videoEmbed: true, videoOrigins: ['https://video.example.com'] }
    );
    expect(html).not.toContain('<video');
  });

  test('@[video] は videoEmbed が無効ならリンクの属性に入力値を挿入させない', async () => {
    const html = await markdownToHtml(
      '@[video](https://example.com/a.mp4" onmouseover="alert(1))'
    );
    const link = parse(html).querySelector('a');

    expect(html).not.toContain('<video');
    expect(link?.attributes).not.toHaveProperty('onmouseover');
    expect(Object.keys(link?.attributes ?? {}).sort()).toEqual([
      'href',
      'rel',
      'target',
    ]);
  });

  test('@[video] の相対パスは属性を抜け出せない', async () => {
    const html = await markdownToHtml(
      '@[video](/files/"onerror=alert(1)".mp4)',
      { videoEmbed: true, videoLocalPaths: true }
    );
    const video = parse(html).querySelector('video');

    expect(video?.attributes).toEqual({
      src: '/files/%22onerror%3Dalert(1)%22.mp4',
      controls: '',
      preload: 'metadata',
      playsinline: '',
    });
  });

  test('@[video] の相対パスにタグを挿入させない', async () => {
    const html = await markdownToHtml(
      '@[video](/files/"><img src=x onerror=alert(1)>.mp4)',
      { videoEmbed: true, videoLocalPaths: true }
    );

    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/<[^>]*\sonerror=/);
  });
});
