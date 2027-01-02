import { vi, describe, test, expect } from 'vitest';
import { parse } from 'node-html-parser';
import markdownToHtml from '../../../src/index';

describe('Youtube埋め込み要素のテスト', () => {
  const validVideoId = 'exampletest'; // 11文字する
  const invalidVideoId = '@bad-video-id';

  describe('デフォルトの挙動', () => {
    describe('有効なvideoIdの場合', () => {
      test('<iframe />に変換する', async () => {
        const html = await markdownToHtml(`@[youtube](${validVideoId})`);
        const iframe = parse(html).querySelector(`span.embed-youtube iframe`);

        expect(iframe?.attributes).toEqual(
          expect.objectContaining({
            src: `https://www.youtube-nocookie.com/embed/${validVideoId}`,
          })
        );
      });
    });

    describe('URLのクエリがパーセントエンコードされている場合', () => {
      const url = `https://www.youtube.com/watch?v=${validVideoId}&t=90s&ab_channel=%E3%83%86%E3%82%B9%E3%83%88`;

      test.each([url, `@[youtube](${url})`])(
        'videoIdと開始位置だけを使って<iframe />に変換する: %s',
        async (markdown) => {
          const html = await markdownToHtml(markdown);
          const iframe = parse(html).querySelector(`span.embed-youtube iframe`);

          expect(iframe?.attributes.src).toBe(
            `https://www.youtube-nocookie.com/embed/${validVideoId}?start=90`
          );
        }
      );
    });

    describe('無効なvideoIdの場合', () => {
      test('エラーメッセージを出力する', async () => {
        const html = await markdownToHtml(`@[youtube](${invalidVideoId})`);
        expect(html).toContain('YouTubeのvideoIDが不正です');
      });
    });
  });

  describe('customEmbed.youtube()を設定している場合', () => {
    test('渡した関数を実行する', async () => {
      const customizeText = 'customized text';
      const mock = vi.fn().mockReturnValue(customizeText);
      const html = await markdownToHtml(`@[youtube](${validVideoId})`, {
        customEmbed: { youtube: mock },
      });

      expect(mock).toBeCalled();
      expect(html.includes(customizeText)).toBe(true);
    });
  });
});
