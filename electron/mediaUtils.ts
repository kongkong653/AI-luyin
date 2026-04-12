import ffmpeg from 'fluent-ffmpeg'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app } from 'electron'
import log from 'electron-log'

const execFileAsync = promisify(execFile)

/** Unwrap ESM/CJS/Vite-wrapped exports until we get a non-empty string path. */
function unwrapStaticExport(p: any, depth = 0): string {
  if (depth > 6) return ''
  if (typeof p === 'string') {
    const t = p.trim()
    return t
  }
  if (p && typeof p === 'object') {
    const next = (p as { default?: unknown; path?: unknown }).default ?? (p as { path?: unknown }).path ?? p
    if (next !== p) return unwrapStaticExport(next, depth + 1)
  }
  return ''
}

function getRealPath(p: any): string {
  const pathStr = unwrapStaticExport(p)
  if (!pathStr) return ''
  if (!app.isPackaged) return pathStr
  if (pathStr.includes('app.asar')) {
    return pathStr.replace('app.asar', 'app.asar.unpacked')
  }
  return pathStr
}

const isWin = process.platform === 'win32'

function buildPackagedFallbacks(): { ffmpeg: string; ffprobe: string } {
  const root = path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules')
  const arch = process.arch === 'x64' ? 'x64' : process.arch === 'ia32' ? 'ia32' : process.arch
  const ffprobeRel = path.join(
    'ffprobe-static',
    'bin',
    isWin ? 'win32' : process.platform,
    arch,
    isWin ? 'ffprobe.exe' : 'ffprobe',
  )
  return {
    ffmpeg: path.join(root, 'ffmpeg-static', isWin ? 'ffmpeg.exe' : 'ffmpeg'),
    ffprobe: path.join(root, 'ffprobe-static', 'bin', isWin ? 'win32' : process.platform, arch, isWin ? 'ffprobe.exe' : 'ffprobe'),
  }
}

let ffmpegBinaryPath = getRealPath(ffmpegStatic)
let ffprobeBinaryPath = getRealPath(ffprobeStatic)

if (app.isPackaged) {
  const fb = buildPackagedFallbacks()
  if (!ffmpegBinaryPath || !fs.existsSync(ffmpegBinaryPath)) {
    if (fs.existsSync(fb.ffmpeg)) ffmpegBinaryPath = fb.ffmpeg
  }
  if (!ffprobeBinaryPath || !fs.existsSync(ffprobeBinaryPath)) {
    if (fs.existsSync(fb.ffprobe)) ffprobeBinaryPath = fb.ffprobe
  }
}

if (ffmpegBinaryPath) {
  ffmpeg.setFfmpegPath(ffmpegBinaryPath)
  log.info('[FFmpeg 检测] 路径:', ffmpegBinaryPath)
}
if (ffprobeBinaryPath) {
  ffmpeg.setFfprobePath(ffprobeBinaryPath)
  log.info('[FFprobe 检测] 路径:', ffprobeBinaryPath)
}

/** For main process logging / guards */
export function getConfiguredFfprobePath(): string {
  return ffprobeBinaryPath
}

const FFPROBE_DEEP_ARGS = ['-analyzeduration', '100M', '-probesize', '100M'] as const

async function ffprobeCliShow(
  inputPath: string,
  showEntries: string,
  extraArgs: string[] = [],
): Promise<string> {
  if (!ffprobeBinaryPath) throw new Error('ffprobe binary not found')
  const { stdout } = await execFileAsync(
    ffprobeBinaryPath,
    [
      '-v',
      'error',
      ...FFPROBE_DEEP_ARGS,
      ...extraArgs,
      '-show_entries',
      showEntries,
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      inputPath,
    ],
    { maxBuffer: 20 * 1024 * 1024, windowsHide: true },
  )
  return String(stdout ?? '').trim()
}

/**
 * WebM 等容器可能缺少 format.duration；用较大 analyze 深度探测，并回退到音频流 duration。
 */
export async function getMediaDurationSeconds(inputPath: string): Promise<number> {
  if (!ffmpegBinaryPath || !ffprobeBinaryPath) {
    throw new Error('ffmpeg/ffprobe binary not found')
  }

  log.info('[getMediaDurationSeconds] 使用 ffprobe 路径:', ffprobeBinaryPath, '| 输入:', inputPath)

  try {
    let raw = await ffprobeCliShow(inputPath, 'format=duration')
    let asNumber = Number(raw)

    if (!Number.isFinite(asNumber) || asNumber <= 0) {
      raw = await ffprobeCliShow(inputPath, 'stream=duration', ['-select_streams', 'a:0'])
      asNumber = Number(raw)
    }

    if (!Number.isFinite(asNumber) || asNumber <= 0) {
      const streamsOut = await ffprobeCliShow(inputPath, 'stream=duration', ['-select_streams', 'a'])
      const lines = streamsOut
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean)
      const nums = lines.map(l => Number(l)).filter(n => Number.isFinite(n) && n > 0)
      if (nums.length) asNumber = Math.max(...nums)
    }

    log.info('[getMediaDurationSeconds] 探测时长(秒):', asNumber, '| 原始片段:', String(raw).slice(0, 80))

    if (!Number.isFinite(asNumber) || asNumber <= 0) {
      log.error('[getMediaDurationSeconds] invalid duration', {
        inputPath,
        ffprobePath: ffprobeBinaryPath,
        rawPreview: String(raw).slice(0, 200),
      })
      throw new Error(`ffprobe returned invalid duration for ${inputPath}: ${String(raw)}`)
    }

    return asNumber
  } catch (e) {
    log.error('[getMediaDurationSeconds] ffprobe CLI failed', {
      inputPath,
      ffprobePath: ffprobeBinaryPath,
      error: String(e),
    })
    throw e instanceof Error ? e : new Error(String(e))
  }
}

/** 修复 WebM 等缺失时间戳/元数据时的 demux（与 extract 一致思路） */
const WEBM_LIKE_INPUT_OPTS = ['-fflags', '+genpts', '-analyzeduration', '100M', '-probesize', '100M'] as const

export async function extractAudioToMp3(inputPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ffmpegBinaryPath) {
      reject(new Error('ffmpeg binary not found (ffmpeg-static)'))
      return
    }

    const fileName = `temp_extract_${Date.now()}.mp3`
    const outputPath = path.join(app.getPath('userData'), fileName)

    log.info('[extractAudioToMp3] ffmpeg 路径:', ffmpegBinaryPath, '| 输入:', inputPath)

    ffmpeg(inputPath)
      .inputOptions([...WEBM_LIKE_INPUT_OPTS])
      .noVideo()
      .audioCodec('libmp3lame')
      .audioChannels(1)
      .audioBitrate('64k')
      .on('end', () => resolve(outputPath))
      .on('error', err => reject(err))
      .save(outputPath)
  })
}

export type SliceAudioOptions = {
  chunkSeconds?: number
  audioBitrate?: string
}

export async function sliceAudioToMp3Chunks(
  inputPath: string,
  options: SliceAudioOptions = {},
): Promise<{ tempDir: string; chunks: string[] }> {
  const { chunkSeconds = 10 * 60, audioBitrate = '64k' } = options
  if (!ffmpegBinaryPath) {
    throw new Error('ffmpeg binary not found')
  }

  log.info('[sliceAudioToMp3Chunks] ffmpeg 路径:', ffmpegBinaryPath, '| 输入:', inputPath)

  const baseDir = path.join(app.getPath('temp') || os.tmpdir(), 'luyin_slices')
  const tempDir = path.join(baseDir, `slice_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
  await fs.promises.mkdir(tempDir, { recursive: true })

  const outPattern = path.join(tempDir, 'chunk_%03d.mp3')

  await new Promise<void>((resolve, reject) => {
    ffmpeg(inputPath)
      .inputOptions([...WEBM_LIKE_INPUT_OPTS])
      .noVideo()
      .audioCodec('libmp3lame')
      .audioChannels(1)
      .audioBitrate(audioBitrate)
      .outputOptions([
        '-f',
        'segment',
        '-segment_time',
        String(chunkSeconds),
        '-reset_timestamps',
        '1',
      ])
      .on('end', () => resolve())
      .on('error', err => reject(err))
      .save(outPattern)
  })

  const entries = await fs.promises.readdir(tempDir).catch(e => {
    log.error('[sliceAudioToMp3Chunks] read tempDir failed', { tempDir, error: e })
    return []
  })
  const chunks = entries
    .filter(n => n.toLowerCase().endsWith('.mp3'))
    .sort((a, b) => a.localeCompare(b))
    .map(n => path.join(tempDir, n))

  return { tempDir, chunks }
}
