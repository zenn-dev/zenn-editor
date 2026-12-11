import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import {
  access,
  mkdtemp,
  open,
  readFile,
  realpath,
  rm,
  stat,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const MAX_VIDEO_BYTES = 8 * 1024 * 1024;
// 変換前の動画として受け付ける上限。長い録画の先頭だけを使う場合を考慮する
const MAX_VIDEO_SOURCE_BYTES = 1024 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 30;
// 変換済みのMP4は、エンコード時の端数で30秒をわずかに超えることがある
const MAX_MP4_SECONDS = 31;
const MAX_DIMENSION = 1280;
const MIN_DIMENSION = 16;
const MAX_FRAME_RATE = 30;
// 30fpsで31秒ぶんのフレーム数
const MAX_VIDEO_PACKETS = MAX_FRAME_RATE * MAX_MP4_SECONDS;
// 映像と音声が同時に始まるとみなす誤差（秒）
const START_TOLERANCE_SECONDS = 0.001;
const FIXED_CREATION_TIME = new Date(Date.UTC(2000, 0, 1));
const FFMPEG_TIMEOUT_MS = 10 * 60 * 1000;
const FFMPEG_STDERR_LIMIT = 64 * 1024;

const FFMPEG_EXCLUDED_HINT =
  '作業ディレクトリの中、または node_modules の中にある ffmpeg は、安全のため使いません。別の場所にインストールした ffmpeg に PATH を通すか、ffmpeg を含まないディレクトリへ移動してから実行してください';

export const FFMPEG_INSTALL_HINT =
  '動画の変換には ffmpeg が必要です。インストールして PATH を通してから、もう一度実行してください（macOS: brew install ffmpeg、Ubuntu: sudo apt install ffmpeg、Windows: winget install ffmpeg）';

export class VideoInputError extends Error {}

export type PreparedVideo = {
  bytes: Uint8Array;
  contentType: 'video/mp4';
  // ffmpegでH.264 + AACのMP4へ変換した場合はtrue。条件を満たすMP4を詰め替えただけならfalse
  converted: boolean;
  // 30秒を超える部分を切り捨てた場合はtrue
  trimmed: boolean;
};

export type FfmpegResult = {
  code: number | null;
  stderr: string;
  // 制限時間を超えて打ち切った場合はtrue
  timedOut?: boolean;
};
export type FfmpegSearchResult = {
  /** ffmpegの実行ファイルの絶対パス。使えるものがなければnull */
  path: string | null;
  /** 作業ディレクトリの中や node_modules の中にあるため、使わなかったものがあればtrue */
  excluded: boolean;
};
export type VideoConvertDependencies = {
  findFfmpeg: () => Promise<FfmpegSearchResult>;
  runFfmpeg: (ffmpegPath: string, args: string[]) => Promise<FfmpegResult>;
};

/**
 * PATHからffmpegを探す。
 * 実行ファイル名だけを渡して起動すると、Windowsではカレントディレクトリのffmpeg.exeが
 * 先に使われる。また、npx などは作業ディレクトリの node_modules/.bin をPATHの先頭に足す。
 * 他人のリポジトリに置かれた実行ファイルを動かさないよう、PATHの絶対パスの
 * ディレクトリだけを探し、作業ディレクトリの中や node_modules の中にあるものは使わない
 */
export async function findFfmpegInPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<FfmpegSearchResult> {
  const isWindows = platform === 'win32';
  const pathValue = (isWindows ? (env.Path ?? env.PATH) : env.PATH) ?? '';
  const name = isWindows ? 'ffmpeg.exe' : 'ffmpeg';
  const inNodeModules = (value: string) =>
    value.split(path.sep).includes('node_modules');
  let excluded = false;
  let workingDirectory: string;
  try {
    workingDirectory = await realpath(process.cwd());
  } catch {
    return { path: null, excluded };
  }
  for (const directory of pathValue.split(path.delimiter)) {
    if (!directory || !path.isAbsolute(directory)) continue;
    const candidate = path.join(directory, name);
    try {
      // シンボリックリンクをたどる前と、たどった先の両方で判定する
      const resolved = await realpath(candidate);
      if (!(await stat(resolved)).isFile()) continue;
      await access(resolved, constants.X_OK);
      const insideWorkingDirectory = [candidate, resolved].some((value) =>
        [workingDirectory, process.cwd()].some((base) => {
          const relative = path.relative(base, value);
          return !relative.startsWith('..') && !path.isAbsolute(relative);
        })
      );
      if (
        insideWorkingDirectory ||
        inNodeModules(candidate) ||
        inNodeModules(resolved)
      ) {
        excluded = true;
        continue;
      }
      // 呼び出された名前で動作を変える実行ファイルがあるため、PATHにあるパスのまま起動する
      return { path: candidate, excluded };
    } catch {
      // 次の候補を調べる
    }
  }
  return { path: null, excluded };
}

function runFfmpegProcess(
  ffmpegPath: string,
  args: string[]
): Promise<FfmpegResult> {
  return new Promise((resolve, reject) => {
    // シェルを通さず、引数は配列のまま渡す
    const child = spawn(ffmpegPath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    // 入力の長さは先頭に、失敗の理由は末尾に出るため、両方を残す
    let head = '';
    let tail = '';
    let timedOut = false;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      const room = FFMPEG_STDERR_LIMIT - head.length;
      head += chunk.slice(0, room);
      tail = (tail + chunk.slice(room)).slice(-FFMPEG_STDERR_LIMIT);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, FFMPEG_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr: `${head}\n${tail}`, timedOut });
    });
  });
}

const defaultDependencies: VideoConvertDependencies = {
  findFfmpeg: () => findFfmpegInPath(),
  runFfmpeg: runFfmpegProcess,
};

/**
 * アップロードできる形（H.264 + AAC、長辺1280px・30fps・30秒以内）へ変換するffmpegの引数。
 * 引数は固定で、利用者の入力は入力と出力のパスだけ。どちらも絶対パスで渡すこと
 * （`-` で始まるパスがオプションと解釈されないようにするため）
 */
export function buildFfmpegArgs(
  inputPath: string,
  outputPath: string,
  inputFormat: FfmpegInputFormat
) {
  const videoFilter = [
    // 正方形でない画素（アナモルフィック）は、表示どおりの大きさの正方形の画素にする
    "scale='trunc(iw*sar/2)*2':'ih'",
    'setsar=1',
    // 長辺を1280px以内に縮める。拡大はしない。H.264の4:2:0は偶数の大きさが必要
    "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    // 偶数への丸めで縦横比がわずかに変わると、ffmpegは画素の縦横比を1:1でない値に書き換える。
    // 出力の画素は必ず正方形にする
    'setsar=1',
  ].join(',');
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-y',
    // 入力がほかのファイルやネットワークを参照する形式でも、手元のファイル以外を読ませない
    '-protocol_whitelist',
    'file',
    // 形式は先頭のバイトから決めたものに固定し、ffmpegには中身から推測させない
    '-f',
    inputFormat,
    '-i',
    inputPath,
    '-t',
    String(MAX_VIDEO_SECONDS),
    // 映像と音声は最初の1本だけ。字幕・データのトラックは落とす
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    videoFilter,
    // 遅れて始まる音声は、先頭を無音で0秒から埋める
    '-af',
    'aresample=async=1:first_pts=0',
    // 30fpsを超える映像だけ30fpsに間引く。fpsフィルターの式（min(30,source_fps)）は、
    // ffmpeg 4.4では書けないので、出力のオプションで指定する
    '-fpsmax',
    String(MAX_FRAME_RATE),
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    // 画質を基準にしつつ、30秒で約6.4MB（1.6Mbps）を超えないようにする
    '-crf',
    '23',
    '-maxrate',
    '1600k',
    '-bufsize',
    '3200k',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    // タイトル・位置情報・作成日時・エンコーダ名などのメタデータを書かない
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-fflags',
    '+bitexact',
    '-flags:v',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    outputPath,
  ];
}

/** ffmpegに指定する入力の形式（デマルチプレクサの名前） */
export type FfmpegInputFormat = 'mov' | 'matroska' | 'avi';
type Container = { format: FfmpegInputFormat; isMp4: boolean };

// 静止画や音声だけのファイルを表すブランド（HEIC・AVIF・M4Aなど）
const NON_VIDEO_BRANDS = [
  'heic',
  'heix',
  'hevc',
  'heim',
  'heis',
  'mif1',
  'msf1',
  'avif',
  'avis',
  'M4A ',
  'M4B ',
];

/**
 * ファイルの先頭から、動画のコンテナ（MP4・MOV・WebM・Matroska・AVI）かを調べる。
 * 拡張子が動画でも、プレイリストなどのほかのファイルを参照する形式を
 * ffmpegに読ませないようにする
 */
function detectContainer(header: Uint8Array): Container | null {
  const ascii = (start: number, end: number) =>
    Buffer.from(header.subarray(start, end)).toString('latin1');
  if (header.length < 12) return null;
  const boxType = ascii(4, 8);
  if (boxType === 'ftyp') {
    const brand = ascii(8, 12);
    if (NON_VIDEO_BRANDS.includes(brand)) return null;
    return { format: 'mov', isMp4: brand !== 'qt  ' };
  }
  // ftypを持たない古いQuickTime
  if (['moov', 'mdat', 'wide', 'free', 'skip'].includes(boxType)) {
    return { format: 'mov', isMp4: false };
  }
  // WebM・Matroska（EBML）
  if (
    header[0] === 0x1a &&
    header[1] === 0x45 &&
    header[2] === 0xdf &&
    header[3] === 0xa3
  )
    return { format: 'matroska', isMp4: false };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'AVI ') {
    return { format: 'avi', isMp4: false };
  }
  return null;
}

async function readHeader(filePath: string): Promise<Uint8Array> {
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * アップロードできる形のMP4かを調べる。
 * H.264（Baseline・Main・High）の映像1本と、AAC-LCの音声0〜1本だけを持ち、
 * 大きさ・長さ・フレーム数が上限以内で、回転や正方形でない画素を使わないもの
 */
export async function isUploadableMp4(bytes: Uint8Array): Promise<boolean> {
  if (!bytes.length || bytes.length > MAX_VIDEO_BYTES) return false;
  const { BufferSource, Input, MP4 } = await import('mediabunny');
  // 信頼できないファイルを読むため、受け付ける形式の解析だけを有効にする
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  try {
    const tracks = await input.getTracks();
    const videoTracks = tracks.filter((track) => track.isVideoTrack());
    const audioTracks = tracks.filter((track) => track.isAudioTrack());
    if (
      videoTracks.length !== 1 ||
      audioTracks.length > 1 ||
      tracks.length !== videoTracks.length + audioTracks.length
    )
      return false;

    const [video] = videoTracks;
    const [audio] = audioTracks;
    // avc1.PPCCLL のPPがプロファイル。Baseline(42)・Main(4d)・High(64)は4:2:0の8ビット
    const videoCodec = await video.getCodecParameterString();
    if (
      video.codec !== 'avc' ||
      !videoCodec ||
      !/^avc1\.(42|4d|64)[0-9a-f]{4}$/i.test(videoCodec)
    )
      return false;
    const { codedWidth, codedHeight } = video;
    if (
      Math.max(codedWidth, codedHeight) > MAX_DIMENSION ||
      Math.min(codedWidth, codedHeight) < MIN_DIMENSION ||
      (await video.getRotation()) !== 0 ||
      (await video.getSquarePixelWidth()) !== codedWidth ||
      (await video.getSquarePixelHeight()) !== codedHeight
    )
      return false;
    if (Math.abs(await video.getFirstTimestamp()) > START_TOLERANCE_SECONDS)
      return false;
    const { packetCount } = await video.computePacketStats();
    if (packetCount < 1 || packetCount > MAX_VIDEO_PACKETS) return false;

    if (audio) {
      if (
        audio.codec !== 'aac' ||
        (await audio.getCodecParameterString()) !== 'mp4a.40.2' ||
        audio.sampleRate > 48000 ||
        audio.numberOfChannels > 2 ||
        // エンコーダの遅延ぶん、負の時刻から始まることがある。遅れて始まる音声は受け付けない
        (await audio.getFirstTimestamp()) > START_TOLERANCE_SECONDS
      )
        return false;
    }

    const duration = await input.computeDuration();
    return (
      Number.isFinite(duration) && duration > 0 && duration <= MAX_MP4_SECONDS
    );
  } catch {
    return false;
  } finally {
    input.dispose();
  }
}

/**
 * H.264とAACのパケットだけを新しいMP4へ詰め替える。
 * 入力のメタデータ（タイトル、位置情報、トラック名など）を一切渡さないため、
 * ffmpegが書く空のメタデータの箱も、元のファイルのメタデータも出力に残らない。
 * 映像・音声は再エンコードしない
 */
async function repackMp4(bytes: Uint8Array): Promise<Uint8Array> {
  const {
    BufferSource,
    BufferTarget,
    EncodedAudioPacketSource,
    EncodedPacketSink,
    EncodedVideoPacketSource,
    Input,
    MP4,
    Mp4OutputFormat,
    Output,
  } = await import('mediabunny');
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!videoTrack) throw new Error();

    const output = new Output({
      // 再生の開始に必要な情報（moov）を先頭に置く
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });
    const videoSource = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(videoSource);
    const audioSource = audioTrack ? new EncodedAudioPacketSource('aac') : null;
    if (audioSource) output.addAudioTrack(audioSource);
    // 既定では変換した時刻が書き込まれるため、固定の値にする
    output.setMetadataTags({ creationTime: FIXED_CREATION_TIME });
    await output.start();

    const copyVideo = async () => {
      const decoderConfig = await videoTrack.getDecoderConfig();
      if (!decoderConfig) throw new Error();
      let first = true;
      for await (const packet of new EncodedPacketSink(videoTrack).packets()) {
        await videoSource.add(packet, first ? { decoderConfig } : undefined);
        first = false;
      }
      videoSource.close();
    };
    const copyAudio = async () => {
      if (!audioTrack || !audioSource) return;
      const decoderConfig = await audioTrack.getDecoderConfig();
      if (!decoderConfig) throw new Error();
      let first = true;
      for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
        await audioSource.add(packet, first ? { decoderConfig } : undefined);
        first = false;
      }
      audioSource.close();
    };
    try {
      // 出力は映像と音声を時刻順に並べるため、片方だけを先に進めると待たされる。並行して渡す
      await Promise.all([copyVideo(), copyAudio()]);
      await output.finalize();
    } catch (error) {
      await output.cancel().catch(() => undefined);
      throw error;
    }
    if (!output.target.buffer) throw new Error();
    return new Uint8Array(output.target.buffer);
  } finally {
    input.dispose();
  }
}

// ffmpegが標準エラーに出す入力の長さ（`Duration: 00:00:35.12, start: …`）を秒で返す
function parseSourceDuration(stderr: string): number | null {
  const match = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function lastStderrLine(stderr: string) {
  const lines = stderr
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean);
  // 最後の行は「Conversion failed!」のような一般的な文言のことが多いため、原因を表す行を優先する
  const line =
    lines.findLast((value) => /error|unknown|invalid|no such/i.test(value)) ??
    lines.pop();
  if (!line) return '';
  // 端末の制御文字を取り除く
  // eslint-disable-next-line no-control-regex
  return line.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 300);
}

async function convertWithFfmpeg(
  inputPath: string,
  inputFormat: FfmpegInputFormat,
  dependencies: VideoConvertDependencies
): Promise<{ bytes: Uint8Array; trimmed: boolean }> {
  const { path: ffmpegPath, excluded } = await dependencies.findFfmpeg();
  if (!ffmpegPath) {
    throw new VideoInputError(
      excluded ? FFMPEG_EXCLUDED_HINT : FFMPEG_INSTALL_HINT
    );
  }

  // 変換の途中のファイルは、本人だけが読める一時ディレクトリに置き、終わったら消す
  const workDirectory = await mkdtemp(
    path.join(path.resolve(os.tmpdir()), 'zenn-video-')
  );
  try {
    const outputPath = path.join(workDirectory, 'output.mp4');
    let result: FfmpegResult;
    try {
      result = await dependencies.runFfmpeg(
        ffmpegPath,
        buildFfmpegArgs(inputPath, outputPath, inputFormat)
      );
    } catch {
      throw new VideoInputError(
        `ffmpeg を実行できませんでした。${FFMPEG_INSTALL_HINT}`
      );
    }
    if (result.timedOut) {
      throw new VideoInputError(
        'ffmpeg での変換が10分以内に終わらなかったため中断しました'
      );
    }
    if (result.code !== 0) {
      const detail = lastStderrLine(result.stderr);
      throw new VideoInputError(
        `ffmpeg で動画を変換できませんでした。動画ファイルと、ffmpeg が libx264 に対応していることを確認してください${
          detail ? `（ffmpeg: ${detail}）` : ''
        }`
      );
    }
    let encoded: Buffer;
    try {
      const { size } = await stat(outputPath);
      // 30秒・1.6Mbpsの上限で変換するため、通常は超えない
      if (size > MAX_VIDEO_BYTES * 2) throw new Error();
      encoded = await readFile(outputPath);
    } catch {
      throw new VideoInputError('ffmpeg で動画を変換できませんでした');
    }
    const sourceDuration = parseSourceDuration(result.stderr);
    return {
      bytes: encoded,
      trimmed: sourceDuration !== null && sourceDuration > MAX_VIDEO_SECONDS,
    };
  } finally {
    await rm(workDirectory, { recursive: true, force: true }).catch(
      () => undefined
    );
  }
}

/**
 * 動画をアップロードできる形式（30秒以内・8MB以下、H.264 + AACのMP4）に整える。
 * 条件を満たすMP4は再エンコードせずに詰め替える。それ以外は、利用者の環境のffmpegで
 * 先頭30秒を変換してから詰め替える（Node.jsにはH.264のエンコーダがないため）。
 *
 * どちらの経路でも、タイトル・位置情報・作成日時などコンテナのメタデータは出力に含めない
 */
export async function prepareVideoForUpload(
  filePath: string,
  dependencies: VideoConvertDependencies = defaultDependencies
): Promise<PreparedVideo> {
  const inputPath = path.resolve(filePath);
  const unreadable = new VideoInputError('動画ファイルを読み込めませんでした');
  const unsupported = new VideoInputError(
    'MP4・MOV・WebM・MKV・AVI形式の動画を指定してください'
  );

  let size: number;
  let container: Container | null;
  try {
    const metadata = await stat(inputPath);
    if (!metadata.isFile()) throw new Error();
    size = metadata.size;
    container = size > 0 ? detectContainer(await readHeader(inputPath)) : null;
  } catch {
    throw unreadable;
  }
  if (size < 1 || size > MAX_VIDEO_SOURCE_BYTES) {
    throw new VideoInputError('1GB以下の動画を指定してください');
  }
  if (!container) throw unsupported;

  let source: Uint8Array | undefined;
  let trimmed = false;
  if (container.isMp4 && size <= MAX_VIDEO_BYTES) {
    let bytes: Buffer;
    try {
      bytes = await readFile(inputPath);
    } catch {
      throw unreadable;
    }
    if (await isUploadableMp4(bytes)) source = bytes;
  }
  const converted = source === undefined;
  if (source === undefined) {
    ({ bytes: source, trimmed } = await convertWithFfmpeg(
      inputPath,
      container.format,
      dependencies
    ));
  }

  let bytes: Uint8Array;
  try {
    bytes = await repackMp4(source);
  } catch {
    throw new VideoInputError(
      '動画をアップロード用のMP4へ変換できませんでした'
    );
  }
  if (bytes.length > MAX_VIDEO_BYTES) {
    throw new VideoInputError(
      '変換後の動画が8MBを超えました。動画を短くするか、解像度を下げてから指定してください'
    );
  }
  // 厳密な検査はサーバーが行う。ここでは、長さや大きさが上限に収まっていることを確かめる
  if (!(await isUploadableMp4(bytes))) {
    throw new VideoInputError(
      '動画をアップロードできる形式（30秒以内、長辺16〜1280px、H.264 + AAC）へ変換できませんでした'
    );
  }
  return { bytes, contentType: 'video/mp4', converted, trimmed };
}
