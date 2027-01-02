import { describe, test, expect } from 'vitest';
import { isYoutubeUrl } from '../../src/utils/url-matcher';

describe('isYoutubeUrlのテスト', () => {
  describe('Trueを返す場合', () => {
    test('動画URLの時', () => {
      const goodUrlList = [
        'http://www.youtube.com/watch?v=Xx0XXxXXXx0',
        'https://www.youtube.com/watch?v=Xx0XXxXXXx0',
        'http://www.youtube.com/watch?v=Xx0XXxXXXx0&t=1000s',
        'https://www.youtube.com/watch?v=Xx0XXxXXXx0&t=1000s',
      ];

      goodUrlList.forEach((url) => {
        expect(isYoutubeUrl(url)).toBe(true);
      });
    });

    test('共有リンクのURLの時', () => {
      const goodUrlList = [
        'https://youtu.be/Xx0XXxXXXx0',
        'http://youtu.be/Xx0XXxXXXx0',
        'https://youtu.be/Xx0XXxXXXx0?t=1000',
        'http://youtu.be/Xx0XXxXXXx0?t=1000',
      ];

      goodUrlList.forEach((url) => {
        expect(isYoutubeUrl(url)).toBe(true);
      });
    });

    test('クエリにパーセントエンコードされた文字を含む時', () => {
      const goodUrlList = [
        'https://www.youtube.com/watch?v=Xx0XXxXXXx0&ab_channel=%E3%83%86%E3%82%B9%E3%83%88',
        'https://www.youtube.com/watch?v=Xx0XXxXXXx0&pp=ygUEdGVzdA%3D%3D',
        'https://youtu.be/Xx0XXxXXXx0?pp=ygUEdGVzdA%3d%3d&t=1000',
      ];

      goodUrlList.forEach((url) => {
        expect(isYoutubeUrl(url)).toBe(true);
      });
    });

    describe('Falseを返す場合', () => {
      test('URLが正しくない時', () => {
        const badUrlList = [
          'bad-string',
          'https://example.com',
          'http://youtube.com/',
          'http://www.youtube.com/',
          'https://youtu.be/hoge/hoge',
          'https://youtube.com:3000/watch?v=Xx0XXxXXXx0',
          'https://www.youtube.com/playlist?list=XXXXXXXXXXXXXXXXXX-xxxxxxxxxxxxxxx',
        ];

        badUrlList.forEach((url) => {
          expect(isYoutubeUrl(url)).toBe(false);
        });
      });

      test('パーセントエンコードが正しくない時', () => {
        const badUrlList = [
          'https://www.youtube.com/watch?v=Xx0XXxXXXx0&ab_channel=%',
          'https://www.youtube.com/watch?v=Xx0XXxXXXx0&ab_channel=%E3%8',
          'https://youtu.be/Xx0XXxXXXx0?ab_channel=%ZZ',
        ];

        badUrlList.forEach((url) => {
          expect(isYoutubeUrl(url)).toBe(false);
        });
      });

      test('videoIdにパーセントエンコードされた文字を含む時', () => {
        const badUrlList = [
          // 「https://www.youtube.com/watch?v=Xx0XXxXXXx0を見て」のように文章が続く場合
          'https://www.youtube.com/watch?v=Xx0XXxXXXx0%E3%82%92%E8%A6%8B%E3%81%A6',
          'https://www.youtube.com/watch?t=100&v=%22%3E%3Cb%3EXSS%3C%2Fb',
        ];

        badUrlList.forEach((url) => {
          expect(isYoutubeUrl(url)).toBe(false);
        });
      });

      test('XSSを含んでいる時', () => {
        const badUrlList = [
          'https://youtu.be/Xx0XXxXXXx0?onload=alert(1)',
          'https://www.youtube.com/watch?v=Xx0XXxXXXx0&onload=alert(1)',
        ];

        badUrlList.forEach((url) => {
          expect(isYoutubeUrl(url)).toBe(false);
        });
      });
    });
  });
});
