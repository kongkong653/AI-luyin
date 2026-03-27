import ffmpeg from 'fluent-ffmpeg'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { app } from 'electron'
import log from 'electron-log'

const isDev = !app.isPackaged

function getCorrectPath(p: string | null | undefined) {
  if (!p) return ''
  // Only rewrite path in packaged app.
  if (!isDev && p.includes('app.asar')) {
    return p.replace('app.asar', 'app.asar.unpacked')
  }
  return p
}

const ffmpegBinaryPath = getCorrectPath((ffmpegStatic as string) || '')
const ffprobeBinaryPath = getCorrectPath(((ffprobeStatic as any)?.path as string) || '')

if (ffmpegBinaryPath) {
  ffmpeg.setFfmpegPath(ffmpegBinaryPath)
  log.info('[FFmpeg Config] Path:', ffmpegBinaryPath)
}
if (ffprobeBinaryPath) {
  ffmpeg.setFfprobePath(ffprobeBinaryPath)
  log.info('[FFprobe Config] Path:', ffprobeBinaryPath)
}

export async function extractAudioToMp3(inputPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ffmpegBinaryPath) {
      reject(new Error('ffmpeg binary not found, please ensure @ffmpeg-installer/ffmpeg is installed'))
      return
    }

    const fileName = `temp_extract_${Date.now()}.mp3`
    const outputPath = path.join(app.getPath('userData'), fileName)

    ffmpeg(inputPath)
      .noVideo()
      .audioCodec('libmp3lame')
      .audioChannels(1)
      .audioBitrate('64k')
      .on('end', () => resolve(outputPath))
      .on('error', err => reject(err))
      .save(outputPath)
  })
}

export async function getMediaDurationSeconds(inputPath: string): Promise<number> {
  return await new Promise((resolve, reject) => {
    if (!ffmpegBinaryPath || !ffprobeBinaryPath) {
      reject(new Error('ffmpeg/ffprobe binary not found'))
      return
    }
    log.info('Using ffprobe path:', (ffmpeg as any)?._ffprobePath || ffprobeBinaryPath)
    ffmpeg.ffprobe(inputPath, (err, metadata) => {
      if (err) {
        log.error('[getMediaDurationSeconds] ffprobe failed', {
          inputPath,
          ffprobePath: (ffmpeg as any)?._ffprobePath || ffprobeBinaryPath,
          error: String(err),
        })
        reject(new Error(`ffprobe failed for ${inputPath}: ${String(err)}`))
        return
      }
      const duration =
        (metadata as any)?.format?.duration ??
        (metadata as any)?.streams?.find((s: any) => typeof s?.duration === 'number')?.duration
      const asNumber = Number(duration)
      if (!Number.isFinite(asNumber) || asNumber <= 0) {
        reject(new Error(`ffprobe returned invalid duration for ${inputPath}: ${String(duration)}`))
        return
      }
      resolve(asNumber)
    })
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

  const baseDir = path.join(app.getPath('temp') || os.tmpdir(), 'luyin_slices')
  const tempDir = path.join(baseDir, `slice_${Date.now()}`)
  await fs.promises.mkdir(tempDir, { recursive: true })

  const outPattern = path.join(tempDir, 'chunk_%03d.mp3')

  await new Promise<void>((resolve, reject) => {
    ffmpeg(inputPath)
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
