import {
  app,
  BrowserWindow,
  shell,
  ipcMain,
  dialog,
  session,
  desktopCapturer,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  type WebContents,
} from 'electron'
import log from 'electron-log'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {
  transcribeAudio,
  formatTranscriptWithSpeakers,
  generateSummaryStream,
  generateTitle,
  chatWithMeeting,
  generateMindMap,
} from '../aiService'
import { exportTasks } from '../exportService'
import {
  extractAudioToMp3,
  getConfiguredFfprobePath,
  getMediaDurationSeconds,
  sliceAudioToMp3Chunks,
} from '../mediaUtils'
import { getConfig, saveConfig } from '../configService'

/** 同一时间仅允许一条 AI 处理管线，避免并发抢占与切片目录冲突 */
let isGlobalProcessing = false

// ---------------------------
// Global logging (main process)
// ---------------------------
log.initialize()
log.transports.file.level = 'info'
log.info('====== AI Audio Note 启动 ======')

process.on('uncaughtException', (error: any) => {
  log.error('全局未捕获异常 (uncaughtException):', error)
})
process.on('unhandledRejection', (error: any) => {
  log.error('未处理的 Promise 拒绝 (unhandledRejection):', error)
})

type HistoryFileEntry = {
  name: string
  path: string
  category: string
  mtime: number
}

type ProcessAudioParams = {
  audioPath: string
  baseDir: string
  fileExt: string
  category: string
  customContext?: string
  focusKeywords?: string
  languagePref?: string
  sender?: WebContents
}

async function moveFileSafely(srcPath: string, destPath: string): Promise<void> {
  await fs.promises.copyFile(srcPath, destPath)
  await fs.promises.unlink(srcPath).catch(e => {
    log.error('[moveFileSafely] unlink source failed', { srcPath, error: e })
  })
}

const SUMMARY_STREAM_DATA_CHANNEL = 'summary-stream-data'
const SUMMARY_STREAM_END_CHANNEL = 'summary-stream-end'

async function transcribeWithAutoSlicing(audioPath: string): Promise<string> {
  const MAX_BYTES = 20 * 1024 * 1024
  const CHUNK_SECONDS = 10 * 60

  const ffprobePath = getConfiguredFfprobePath()
  log.info('[transcribeWithAutoSlicing] 即将探测时长 | ffprobe:', ffprobePath || '(未配置)', '| 文件:', audioPath)

  const stat = await fs.promises.stat(audioPath)
  const durationSeconds = await getMediaDurationSeconds(audioPath).catch(e => {
    log.error('[transcribeWithAutoSlicing] duration probe failed', {
      audioPath,
      ffprobePath,
      error: e,
    })
    throw new Error(`无法获取原始文件时长，已中止处理: ${String(e)}`)
  })
  log.info('[transcribeWithAutoSlicing] 时长探测成功 | ffprobe:', ffprobePath || '(未配置)', '| 秒数:', durationSeconds)
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    log.error('[transcribeWithAutoSlicing] invalid duration detected — aborting', {
      audioPath,
      ffprobePath,
      durationSeconds,
    })
    throw new Error(`音频时长探测异常（${String(durationSeconds)}），已中止切片与转录`)
  }

  const shouldSlice = stat.size > MAX_BYTES || durationSeconds > CHUNK_SECONDS * 1.2
  if (!shouldSlice) {
    return await transcribeAudio(audioPath)
  }

  const { tempDir, chunks } = await sliceAudioToMp3Chunks(audioPath, { chunkSeconds: CHUNK_SECONDS })
  const expectedChunks =
    durationSeconds > 0 ? Math.max(1, Math.ceil(durationSeconds / CHUNK_SECONDS)) : chunks.length
  log.info('预期切片数:', expectedChunks, '实际生成数:', chunks.length)
  try {
    const texts: string[] = []
    for (const [idx, chunkPath] of chunks.entries()) {
      const n = idx + 1
      log.info(`开始处理第 ${n} 个切片...`, chunkPath)
      const t = await transcribeAudio(chunkPath)
      if (t?.trim()) texts.push(t.trim())
      const currentChars = texts.join('\n').length
      log.info(`第 ${n} 个切片处理完毕，当前总字数: ${currentChars}`)
    }
    return texts.join('\n')
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(e => {
      log.error('[transcribeWithAutoSlicing] cleanup tempDir failed', { tempDir, error: e })
    })
  }
}

/**
 * 全链路转写与落盘。`audioPath` 应为可直接探测时长、可切片的音频；
 * 录制 WebM 应在调用前经 `extractAudioToMp3` 转为 MP3（修复时间戳/索引后再传此函数）。
 */
async function processAudioAndSave(params: ProcessAudioParams) {
  const {
    audioPath,
    baseDir,
    fileExt,
    category,
    customContext = '',
    focusKeywords = '',
    languagePref = '纯中文',
    sender,
  } = params

  log.info('[processAudioAndSave] 输入音频（应为已修复的 MP3 等）', {
    audioPath,
    fileExt,
    baseDir,
  })

  const actualScenarioLabel =
    category === '自定义分类' && customContext.trim()
      ? customContext.trim()
      : category

  const rawTranscript = (await transcribeWithAutoSlicing(audioPath)).trim()
  if (!rawTranscript || rawTranscript.length < 8) {
    log.error('[processAudioAndSave] empty raw transcript', { audioPath, rawLen: rawTranscript.length })
    throw new Error('语音识别结果为空，请检查音频内容或网络后重试。')
  }

  const looksLikePromptReply = (text: string) => {
    const t = (text || '').trim()
    if (!t) return true
    return (
      t.includes('请提供需要整理的语音识别纯文本内容') ||
      t.includes('请提供语音识别纯文本') ||
      t.includes('请提供需要整理的文本')
    )
  }

  const formattedCandidate = (await formatTranscriptWithSpeakers(rawTranscript, languagePref)).trim()
  const formattedTranscript =
    !formattedCandidate || looksLikePromptReply(formattedCandidate) ? rawTranscript : formattedCandidate
  if (formattedTranscript === rawTranscript && formattedCandidate !== rawTranscript) {
    log.info('[processAudioAndSave] fallback to raw transcript due to suspicious formatted output', {
      rawLen: rawTranscript.length,
      formattedLen: formattedCandidate.length,
    })
  }

  const rawTitlePromise = generateTitle(formattedTranscript, languagePref)
  const summary = await generateSummaryStream(
    formattedTranscript,
    actualScenarioLabel,
    focusKeywords,
    languagePref,
    chunk => {
      try {
        if (sender && typeof chunk === 'string' && chunk) sender.send(SUMMARY_STREAM_DATA_CHANNEL, chunk)
      } catch (e) {
        log.error('[summary-stream] send chunk failed', e)
      }
    },
  )
  const rawTitle = await rawTitlePromise
  if (!summary?.trim() || looksLikePromptReply(summary)) {
    log.error('[processAudioAndSave] invalid summary output', {
      summaryLen: summary?.length ?? 0,
      preview: String(summary || '').slice(0, 120),
    })
    throw new Error('摘要生成异常：模型返回了无效内容，请重试。')
  }

  const ext = fileExt || '.webm'
  const date = new Date()
  const dateText = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`
  const safeScenario = (actualScenarioLabel || '通用会议')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40) || '通用会议'
  const categoryDir = path.join(baseDir, safeScenario)
  await fs.promises.mkdir(categoryDir, { recursive: true })

  const cleanTitle = (rawTitle || '会议记录')
    .replace(/[\\/:*?"<>|\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30)

  const safeTitle = cleanTitle || '会议记录'
  const finalBaseName = `${dateText} ${safeTitle}`

  let resolvedBaseName = finalBaseName
  let suffix = 1
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const candidateAudioPath = path.join(categoryDir, `${resolvedBaseName}${ext}`)
    const candidateDialoguePath = path.join(categoryDir, `${resolvedBaseName}_对话全文.md`)
    const candidateSummaryPath = path.join(categoryDir, `${resolvedBaseName}_纪要.md`)

    const [audioExists, transcriptExists, summaryExists] = await Promise.all([
      fs.promises
        .access(candidateAudioPath)
        .then(() => true)
        .catch(() => false),
      fs.promises
        .access(candidateDialoguePath)
        .then(() => true)
        .catch(() => false),
      fs.promises
        .access(candidateSummaryPath)
        .then(() => true)
        .catch(() => false),
    ])

    if (!audioExists && !transcriptExists && !summaryExists) break
    resolvedBaseName = `${finalBaseName}(${suffix})`
    suffix += 1
  }

  const renamedAudioPath = path.join(categoryDir, `${resolvedBaseName}${ext}`)
  const transcriptPath = path.join(categoryDir, `${resolvedBaseName}_对话全文.md`)
  const summaryPath = path.join(categoryDir, `${resolvedBaseName}_纪要.md`)

  await moveFileSafely(audioPath, renamedAudioPath)
  await fs.promises.writeFile(transcriptPath, formattedTranscript, 'utf-8')
  await fs.promises.writeFile(summaryPath, summary, 'utf-8')
  log.info('[processAudioAndSave] files saved', {
    transcriptPath,
    summaryPath,
    transcriptLen: formattedTranscript.length,
    summaryLen: summary.length,
  })

  try {
    sender?.send(SUMMARY_STREAM_END_CHANNEL, {
      summaryPath,
      transcriptPath,
    })
  } catch (e) {
    log.error('[summary-stream] send end failed', e)
  }

  return { success: true, summaryPath, transcriptPath, savedAudioPath: renamedAudioPath }
}

function ensureApiKeyConfigured(): string | null {
  const apiKey = getConfig().apiKey?.trim()
  if (!apiKey) return 'API Key 未配置，请先在设置中填写！'
  return null
}

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The built directory structure (matches electron-vite-react conventions)
// dist-electron/
//   main/
//   preload/
// dist/ (renderer)
process.env.APP_ROOT = path.join(__dirname, '../..')

export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')
export const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173/'

// Note: WGC capture may depend on GPU availability on Windows.
// Keep hardware acceleration enabled.
if (process.platform === 'win32') app.setAppUserModelId(app.getName())
// Some Windows environments/VMs can crash on GPU/Viz during dev.
// We intentionally keep hardware acceleration enabled for WGC.

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let hotkeysRegistered = false

type HotkeyAction = 'togglePause' | 'stopProcess'

const HOTKEY_CHANNEL = 'app-hotkey-action'

function sendHotkeyAction(action: HotkeyAction) {
  try {
    mainWindow?.webContents?.send(HOTKEY_CHANNEL, action)
  } catch (e) {
    log.error('[hotkey] send failed', e)
  }
}

function toggleWindowVisibility() {
  try {
    if (!mainWindow) return
    if (mainWindow.isVisible()) {
      mainWindow.hide()
    } else {
      mainWindow.show()
      mainWindow.focus()
    }
  } catch (e) {
    log.error('[hotkey] toggleWindowVisibility failed', e)
  }
}

function ensureTray() {
  if (tray) return

  const traySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#60a5fa"/>
      <stop offset="1" stop-color="#22c55e"/>
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="48" height="48" rx="16" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.45)"/>
  <circle cx="32" cy="32" r="18" fill="none" stroke="url(#g)" stroke-width="3"/>
  <path d="M22 30c0 6.5 4.5 12 10 12s10-5.5 10-12" fill="none" stroke="url(#g)" stroke-width="3" stroke-linecap="round"/>
  <rect x="29" y="12" width="6" height="22" rx="3" fill="url(#g)"/>
  </svg>`

  const icon = nativeImage.createFromDataURL(
    `data:image/svg+xml;base64,${Buffer.from(traySvg).toString('base64')}`,
  )

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示/隐藏窗口',
      click: () => toggleWindowVisibility(),
    },
    {
      label: '暂停/继续录音',
      click: () => sendHotkeyAction('togglePause'),
    },
    {
      label: '结束并生成纪要',
      click: () => sendHotkeyAction('stopProcess'),
    },
    { type: 'separator' },
    {
      label: '退出',
      role: 'quit',
    },
  ])

  tray = new Tray(icon)
  tray.setToolTip('AI Audio Note')
  tray.setContextMenu(contextMenu)
}

function ensureHotkeys() {
  if (hotkeysRegistered) return
  hotkeysRegistered = true

  // Global shortcuts (Windows/Linux/ macOS all supported via CommandOrControl).
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    sendHotkeyAction('togglePause')
  })

  globalShortcut.register('CommandOrControl+Shift+Enter', () => {
    sendHotkeyAction('stopProcess')
  })

  globalShortcut.register('CommandOrControl+Shift+H', () => {
    toggleWindowVisibility()
  })
}
const preload = path.join(__dirname, '../preload/index.mjs')
const indexHtml = path.join(RENDERER_DIST, 'index.html')

// Save recorded audio to disk (renderer -> main).
// Registered once during module init (not per-window) to avoid duplicate handlers.
ipcMain.handle('save-audio-record', async (_event, buffer: unknown, targetDirectory?: unknown) => {
  try {
    let u8: Uint8Array
    if (buffer instanceof ArrayBuffer) {
      u8 = new Uint8Array(buffer)
    } else if (ArrayBuffer.isView(buffer)) {
      u8 = new Uint8Array(buffer.buffer)
    } else {
      throw new Error('Invalid audio buffer type')
    }

    const nodeBuffer = Buffer.from(u8)

    const tempDir = app.getPath('temp')
    const targetDir =
      typeof targetDirectory === 'string' && targetDirectory.trim()
        ? targetDirectory
        : tempDir

    // Ensure directory exists.
    await fs.promises.mkdir(targetDir, { recursive: true }).catch(() => {})

    const filePath = path.join(targetDir, `record_${Date.now()}.webm`)
    await fs.promises.writeFile(filePath, nodeBuffer)
    return { success: true, filePath }
  } catch (e) {
    log.error('[ipc] save-audio-record failed', e)
    return { success: false, filePath: '' }
  }
})

// Process recorded audio with AI (STT + LLM summary).
// WebM 录制常缺索引/时长元数据：先转 MP3 再探测时长与切片，避免 ffprobe 只读到零点几秒。
ipcMain.handle(
  'process-audio',
  async (
    event,
    audioPath: string,
    category: string = '通用会议',
    customContext: string = '',
    focusKeywords: string = '',
    languagePref: string = '纯中文',
  ) => {
  const keyError = ensureApiKeyConfigured()
  if (keyError) {
    log.error('[ipc] process-audio blocked:', keyError)
    return { success: false, summaryPath: '', transcriptPath: '', error: keyError }
  }
  if (isGlobalProcessing) {
    log.warn('[ipc] process-audio rejected: global busy')
    return { success: false, summaryPath: '', transcriptPath: '', error: '已有任务正在处理' }
  }
  isGlobalProcessing = true
  let repairedMp3Path = ''
  try {
    log.info('[ipc] process-audio: 先转码修复索引/时长', { originalPath: audioPath })
    repairedMp3Path = await extractAudioToMp3(audioPath)
    log.info('[ipc] process-audio: 转码完成，使用 MP3 继续处理', { repairedMp3Path })

    return await processAudioAndSave({
      audioPath: repairedMp3Path,
      baseDir: path.dirname(audioPath),
      fileExt: '.mp3',
      category,
      customContext,
      focusKeywords,
      languagePref,
      sender: event.sender,
    })
  } catch (error) {
    log.error('[ipc] process-audio failed', error)
    return { success: false, summaryPath: '', transcriptPath: '', error: String(error) }
  } finally {
    if (repairedMp3Path) {
      await fs.promises.unlink(repairedMp3Path).catch(() => {
        // 成功时 moveFileSafely 已删除源临时文件，此处忽略 ENOENT
      })
    }
    isGlobalProcessing = false
  }
})

ipcMain.handle(
  'process-local-file',
  async (
    event,
    filePath: string,
    category: string = '通用会议',
    customContext: string = '',
    focusKeywords: string = '',
    languagePref: string = '纯中文',
    keepExtractedAudio: boolean = false,
  ) => {
    const keyError = ensureApiKeyConfigured()
    if (keyError) {
      log.error('[ipc] process-local-file blocked:', keyError)
      return { success: false, summaryPath: '', transcriptPath: '', error: keyError }
    }
    if (isGlobalProcessing) {
      log.warn('[ipc] process-local-file rejected: global busy')
      return { success: false, summaryPath: '', transcriptPath: '', error: '已有任务正在处理' }
    }
    isGlobalProcessing = true
    let extractedAudioPath = ''
    try {
      extractedAudioPath = await extractAudioToMp3(filePath)
      const result = await processAudioAndSave({
        audioPath: extractedAudioPath,
        baseDir: path.dirname(filePath),
        fileExt: '.mp3',
        category,
        customContext,
        focusKeywords,
        languagePref,
        sender: event.sender,
      })
      if (result.success && !keepExtractedAudio && result.savedAudioPath) {
        await fs.promises.unlink(result.savedAudioPath).catch(() => {})
      }
      return {
        success: result.success,
        summaryPath: result.summaryPath,
        transcriptPath: result.transcriptPath,
      }
    } catch (error) {
      log.error('[ipc] process-local-file failed', error)
      if (extractedAudioPath) {
        await fs.promises.unlink(extractedAudioPath).catch(() => {})
      }
      return { success: false, summaryPath: '', transcriptPath: '', error: String(error) }
    } finally {
      isGlobalProcessing = false
    }
  },
)

// Read local file as UTF-8 text (renderer -> main).
ipcMain.handle('read-file', async (_event, filePath: unknown) => {
  try {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return '无法读取文件内容'
    }
    const resolved = path.normalize(path.resolve(filePath.trim()))
    return await fs.promises.readFile(resolved, 'utf-8')
  } catch (e) {
    log.error('[ipc] read-file error', e)
    return '无法读取文件内容'
  }
})

// Write local file content as UTF-8 text (renderer -> main).
ipcMain.handle('write-file', async (_event, filePath: unknown, content: unknown) => {
  try {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { success: false, message: '文件路径无效' }
    }
    if (typeof content !== 'string') {
      return { success: false, message: '写入内容无效' }
    }
    const resolved = path.normalize(path.resolve(filePath.trim()))
    const parsedName = path.parse(resolved).name
    if (parsedName === '快捷键与使用说明') {
      return { success: false, message: '该说明文档不允许修改' }
    }
    await fs.promises.writeFile(resolved, content, 'utf-8')
    return { success: true }
  } catch (e: any) {
    log.error('[ipc] write-file error', e)
    return { success: false, message: e?.message ?? String(e) }
  }
})

// Delete local file (renderer -> main).
ipcMain.handle('delete-file', async (_event, filePath: unknown) => {
  try {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { success: false, message: '文件路径无效' }
    }
    const resolved = path.normalize(path.resolve(filePath.trim()))
    const parsedName = path.parse(resolved).name
    if (parsedName === '快捷键与使用说明') {
      return { success: false, message: '该说明文档不允许删除' }
    }
    await fs.promises.unlink(resolved)
    return { success: true }
  } catch (e: any) {
    log.error('[ipc] delete-file error', e)
    return { success: false, message: e?.message ?? String(e) }
  }
})

ipcMain.handle('get-history-files', async (_event, outputDir: unknown) => {
  const history: HistoryFileEntry[] = []
  try {
    if (typeof outputDir !== 'string' || !outputDir.trim()) return history
    const root = path.normalize(path.resolve(outputDir.trim()))
    if (!fs.existsSync(root)) return history

    const categories = await fs.promises.readdir(root, { withFileTypes: true })
    for (const cat of categories) {
      if (!cat.isDirectory()) continue
      const catPath = path.join(root, cat.name)
      const files = await fs.promises.readdir(catPath)
      for (const file of files) {
        if (!file.toLowerCase().endsWith('.md')) continue
        const full = path.join(catPath, file)
        const stat = await fs.promises.stat(full)
        history.push({
          name: file.replace(/\.md$/i, ''),
          path: full,
          category: cat.name,
          mtime: stat.mtimeMs,
        })
      }
    }

    // Also include Markdown files directly under the root (treat as "总目录").
    const rootEntries = await fs.promises.readdir(root, { withFileTypes: true })
    for (const entry of rootEntries) {
      if (!entry.isFile()) continue
      const file = entry.name
      if (!file.toLowerCase().endsWith('.md')) continue

      const full = path.join(root, file)
      const stat = await fs.promises.stat(full)
      history.push({
        name: file.replace(/\.md$/i, ''),
        path: full,
        category: '总目录',
        mtime: stat.mtimeMs,
      })
    }
    return history.sort((a, b) => b.mtime - a.mtime)
  } catch (e) {
    log.error('[ipc] get-history-files error', e)
    return history
  }
})

// Search history by file name and Markdown content.
ipcMain.handle('search-history', async (_event, outputDir: unknown, keyword: unknown) => {
  const results: HistoryFileEntry[] = []
  try {
    if (typeof outputDir !== 'string' || !outputDir.trim()) return results
    if (typeof keyword !== 'string' || !keyword.trim()) return results

    const root = path.normalize(path.resolve(outputDir.trim()))
    if (!fs.existsSync(root)) return results

    const lowerKeyword = keyword.trim().toLowerCase()
    const categories = await fs.promises.readdir(root, { withFileTypes: true })

    for (const cat of categories) {
      if (!cat.isDirectory()) continue
      const catPath = path.join(root, cat.name)
      const files = await fs.promises.readdir(catPath)

      for (const file of files) {
        if (!file.toLowerCase().endsWith('.md')) continue

        const filePath = path.join(catPath, file)
        const name = file.replace(/\.md$/i, '')

        const content = await fs.promises.readFile(filePath, 'utf-8')
        if (!content) continue

        const matched =
          name.toLowerCase().includes(lowerKeyword) ||
          content.toLowerCase().includes(lowerKeyword)

        if (!matched) continue

        const stat = await fs.promises.stat(filePath)
        results.push({
          name,
          path: filePath,
          category: cat.name,
          mtime: stat.mtimeMs,
        })
      }
    }

    // Root-level Markdown search.
    const rootEntries = await fs.promises.readdir(root, { withFileTypes: true })
    for (const entry of rootEntries) {
      if (!entry.isFile()) continue
      const file = entry.name
      if (!file.toLowerCase().endsWith('.md')) continue

      const filePath = path.join(root, file)
      const name = file.replace(/\.md$/i, '')
      const content = await fs.promises.readFile(filePath, 'utf-8')
      if (!content) continue

      const matched =
        name.toLowerCase().includes(lowerKeyword) ||
        content.toLowerCase().includes(lowerKeyword)

      if (!matched) continue

      const stat = await fs.promises.stat(filePath)
      results.push({
        name,
        path: filePath,
        category: '总目录',
        mtime: stat.mtimeMs,
      })
    }

    return results.sort((a, b) => b.mtime - a.mtime)
  } catch (e) {
    log.error('[ipc] search-history error', e)
    return results
  }
})

// Export extracted todo tasks to external platforms.
ipcMain.handle('export-tasks', async (_event, payload) => {
  return await exportTasks(payload)
})

ipcMain.handle('chat-meeting', async (_event, transcript: string, question: string) => {
  return await chatWithMeeting(transcript, question)
})

ipcMain.handle('generate-mindmap', async (_event, summary: string) => {
  return await generateMindMap(summary)
})

ipcMain.handle('get-config', () => getConfig())
ipcMain.handle('save-config', (_event, config) => saveConfig(config))

type ExportLogsOptions = {
  directory?: string
  filename?: string
}

// Export run-time error logs (main process).
ipcMain.handle('export-logs', async (_event, opts?: ExportLogsOptions) => {
  try {
    const logFile = log.transports.file.getFile()
    const logPath = logFile.path
    const filename = opts?.filename?.trim() || 'AI_Audio_Note_Error_Logs.log'

    // If renderer provides a target directory, skip dialog for a faster UX.
    if (opts?.directory && typeof opts.directory === 'string' && opts.directory.trim()) {
      const dir = opts.directory.trim()
      const filePath = path.join(dir, filename)
      await fs.promises.mkdir(dir, { recursive: true }).catch(() => {})
      await fs.promises.copyFile(logPath, filePath)
      return { success: true, path: filePath }
    }

    const options = {
      title: '导出运行日志',
      defaultPath: path.join(app.getPath('desktop'), filename),
      filters: [{ name: 'Log Files', extensions: ['log', 'txt'] }],
    }

    const saveResult = (mainWindow
      ? await dialog.showSaveDialog(mainWindow, options)
      : await dialog.showSaveDialog(options)) as unknown as { canceled: boolean; filePath?: string }

    const { canceled, filePath } = saveResult
    if (!canceled && filePath) {
      await fs.promises.copyFile(logPath, filePath)
      return { success: true, path: filePath }
    }

    return { success: false, message: '用户取消了保存' }
  } catch (error: any) {
    log.error('导出日志失败:', error)
    return { success: false, message: error?.message ?? String(error) }
  }
})

// Hide window to keep the tray/background running.
ipcMain.handle('hide-window', async () => {
  try {
    mainWindow?.hide()
    return { success: true, message: 'hidden' }
  } catch (e: any) {
    log.error('[ipc] hide-window failed', e)
    return { success: false, message: e?.message ?? String(e) }
  }
})

ipcMain.handle('window-minimize', async () => {
  try {
    mainWindow?.minimize()
    return { success: true }
  } catch (e: any) {
    log.error('[ipc] window-minimize failed', e)
    return { success: false, message: e?.message ?? String(e) }
  }
})

ipcMain.handle('window-toggle-maximize', async () => {
  try {
    if (!mainWindow) return { success: false, message: 'no-window' }
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return { success: true }
  } catch (e: any) {
    log.error('[ipc] window-toggle-maximize failed', e)
    return { success: false, message: e?.message ?? String(e) }
  }
})

// Note: This app usually lives in tray; "close" hides by default.
ipcMain.handle('window-close', async () => {
  try {
    mainWindow?.hide()
    return { success: true }
  } catch (e: any) {
    log.error('[ipc] window-close failed', e)
    return { success: false, message: e?.message ?? String(e) }
  }
})

// Example IPC stub (optional).
ipcMain.handle('app:ping', () => 'pong')

// Select output directory for saved recordings.
ipcMain.handle('select-output-dir', async () => {
  const options = {
    title: '选择录音保存目录',
    properties: ['openDirectory'] as any,
    defaultPath: app.getPath('documents'),
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  const asReturn = result as unknown as { canceled: boolean; filePaths: string[] }
  if (asReturn.canceled) return ''
  return asReturn.filePaths?.[0] ?? ''
})

// Select one local media file for import (renderer -> main).
ipcMain.handle('select-local-media-file', async () => {
  const options = {
    title: '选择要导入的音视频文件',
    properties: ['openFile'] as any,
    filters: [
      {
        name: '媒体文件',
        extensions: ['mp4', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'webm', 'mov', 'mkv'],
      },
      { name: '所有文件', extensions: ['*'] },
    ],
    defaultPath: app.getPath('documents'),
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  const asReturn = result as unknown as { canceled: boolean; filePaths: string[] }
  if (asReturn.canceled) return ''
  return asReturn.filePaths?.[0] ?? ''
})

app.whenReady().then(() => {
  // 1) Permission interceptor: allow media input (audio) for this app.
  // Must be set inside app.whenReady().then() and before window creation.
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback, details) => {
      try {
        // Unconditionally allow desktop capture related permissions.
        if (permission === 'media' || permission === 'display-capture') {
          callback(true)
          return
        }
      } catch (e) {
        log.error('[permissionRequestHandler] failed', e)
      }
      callback(false)
    },
  )

  // 2) Desktop audio loopback for getDisplayMedia.
  // Renderer will call:
  //   navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
  // Electron routes it to this handler.
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      const reqAny = request as any

      // If Electron provides a frame, prefer it (more reliable than a random source).
      if (reqAny?.frame) {
        try {
          callback({ video: reqAny.frame, audio: 'loopback' })
        } catch (e) {
          log.error('[setDisplayMediaRequestHandler] callback(frame) failed', e)
          callback({ video: null as any })
        }
        return
      }

      // Fallback: choose the first screen source.
      void desktopCapturer
        .getSources({
          types: ['screen'],
          thumbnailSize: { width: 32, height: 32 },
        })
        .then(sources => {
          const first = sources?.[0]
          if (!first) {
            callback({ video: null as any })
            return
          }
          callback({ video: first, audio: 'loopback' })
        })
        .catch(e => {
          log.error('[setDisplayMediaRequestHandler] failed', e)
          callback({ video: null as any })
        })
    },
    // Ask system picker if available. It often selects a WGC-compatible source.
    { useSystemPicker: true } as any,
  )

  // 3) Create window
  mainWindow = new BrowserWindow({
    width: 900,
    height: 600,
    minWidth: 700,
    minHeight: 500,
    useContentSize: true,
    resizable: true,
    frame: false,
    alwaysOnTop: true,
    webPreferences: {
      preload,
      // Security spec
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  // 3) Always open devtools (detached)
  mainWindow.webContents.openDevTools({ mode: 'detach' })

  // 6) Tray + global hotkeys.
  ensureTray()
  ensureHotkeys()

  // 4) Load renderer
  // In dev we must always load Vite server to avoid stale dist UI.
  if (VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(VITE_DEV_SERVER_URL)
  } else if (fs.existsSync(indexHtml)) {
    mainWindow.loadFile(indexHtml)
  }

  // 5) Link handling
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
})

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll()
  } catch (e) {
    log.error('[will-quit] unregisterAll failed', e)
  }
  try {
    tray?.destroy()
    tray = null
  } catch (e) {
    log.error('[will-quit] tray destroy failed', e)
  }
})

app.on('window-all-closed', () => {
  mainWindow = null
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (mainWindow) return
  app.whenReady().then(() => {
    // Ensure permission handler is set (safe to call multiple times).
    session.defaultSession.setPermissionRequestHandler(
      (_webContents, permission, callback, details) => {
        try {
          if (permission === 'media') {
            const mediaTypes: string[] | undefined = (details as any)?.mediaTypes
            if (!mediaTypes || mediaTypes.includes('audio')) {
              callback(true)
              return
            }
          }
        } catch (e) {
          log.error('[activate.permissionRequestHandler] failed', e)
        }
        callback(false)
      },
    )

    mainWindow = new BrowserWindow({
      width: 900,
      height: 600,
      minWidth: 700,
      minHeight: 500,
      useContentSize: true,
      resizable: true,
      frame: false,
      alwaysOnTop: true,
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    })

    mainWindow.webContents.openDevTools({ mode: 'detach' })

    if (VITE_DEV_SERVER_URL) {
      mainWindow.loadURL(VITE_DEV_SERVER_URL)
    } else if (fs.existsSync(indexHtml)) {
      mainWindow.loadFile(indexHtml)
    }

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        shell.openExternal(url)
      }
      return { action: 'deny' }
    })

    mainWindow.on('closed', () => {
      mainWindow = null
    })
  })
})

