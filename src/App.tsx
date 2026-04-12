import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import TopBar from './components/TopBar'
import RecordButton from './components/RecordButton'
import Spinner from './components/Spinner'
import MockStateSwitch from './components/MockStateSwitch'
import ReaderView from './components/ReaderView'
import Sidebar from './components/Sidebar'
import { AppStatus, ViewPage } from './types'
import useRecorder, { type GeneratedFiles } from './hooks/useRecorder'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  useGroupRef,
} from 'react-resizable-panels'
import {
  Pause,
  Play,
  ArrowLeft,
  Eye,
  EyeOff,
  Download,
  FileText,
  FolderOpen,
  Globe,
  Key,
  MessageSquareText,
  Search,
  Square,
  Tags,
  UploadCloud,
} from 'lucide-react'

/** 视图枚举见 `src/types/index.ts`：`ViewPage.HOME | SUMMARY | TRANSCRIPT`，与下方条件渲染一致。 */

const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties

function formatDuration(ms: number) {
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map(n => String(n).padStart(2, '0')).join(':')
}

function filePathToViewPage(filePath: string): ViewPage {
  const norm = filePath.replace(/\\/g, '/').toLowerCase()
  if (norm.endsWith('_纪要.md')) return ViewPage.SUMMARY
  return ViewPage.TRANSCRIPT
}

export default function App() {
  const isDev = import.meta.env.DEV
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'desktop-layout-v8-percent-fix',
  })
  const groupRef = useGroupRef()
  const homeGroupRef = useGroupRef()
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE)
  const [recordMs, setRecordMs] = useState(0)
  const accumulatedMsRef = useRef(0)
  const segmentStartTsRef = useRef<number | null>(null)
  const [currentPage, setCurrentPage] = useState<ViewPage>(ViewPage.HOME)
  const [lastGeneratedFiles, setLastGeneratedFiles] = useState<GeneratedFiles | null>(null)
  /** 侧边栏点选打开的文件（优先于本次录音生成的路径） */
  const [externalReaderPath, setExternalReaderPath] = useState<string | null>(null)
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0)
  const [scenarioError, setScenarioError] = useState('')
  const [scenarioValue, setScenarioValue] = useState<string>(() => {
    try {
      return localStorage.getItem('scenarioValue') ?? '通用会议'
    } catch {
      return '通用会议'
    }
  })
  const [customScenario, setCustomScenario] = useState<string>(() => {
    try {
      return localStorage.getItem('customScenario') ?? ''
    } catch {
      return ''
    }
  })
  const [focusKeywords, setFocusKeywords] = useState<string>(() => {
    try {
      return localStorage.getItem('focusKeywords') ?? ''
    } catch {
      return ''
    }
  })
  const [languagePref, setLanguagePref] = useState<string>(() => {
    try {
      return localStorage.getItem('languagePref') ?? '纯中文'
    } catch {
      return '纯中文'
    }
  })
  const [outputDir, setOutputDir] = useState<string>(() => {
    try {
      return localStorage.getItem('outputDir') ?? ''
    } catch {
      return ''
    }
  })
  const [processingFileName, setProcessingFileName] = useState('')
  const [streamText, setStreamText] = useState('')
  const activeStreamRef = useRef(false)
  const didHandleStreamEndRef = useRef(false)
  const [keepExtractedAudio, setKeepExtractedAudio] = useState<boolean>(() => {
    try {
      return localStorage.getItem('keepExtractedAudio') === '1'
    } catch {
      return false
    }
  })
  const [isDragging, setIsDragging] = useState(false)
  /** 上一次 AI/录音处理失败说明；新任务开始时必须清空，避免成功仍显示旧错 */
  const [lastProcessError, setLastProcessError] = useState<string | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [isSavingApiKey, setIsSavingApiKey] = useState(false)
  const [isExportingLog, setIsExportingLog] = useState(false)
  const [logExportDir, setLogExportDir] = useState<string>(() => {
    try {
      return localStorage.getItem('logExportDir') ?? ''
    } catch {
      return ''
    }
  })
  const fileInputRef = useRef<HTMLInputElement>(null)
  /** 同步防重：同一事件循环内多次触发时 status 尚未变为 PROCESSING */
  const localFileProcessLockRef = useRef(false)

  const handleGeneratedFiles = useCallback((files: GeneratedFiles) => {
    setLastGeneratedFiles(files)
    setExternalReaderPath(null)
    // If we already handled end via streaming IPC, avoid duplicate refresh.
    if (!didHandleStreamEndRef.current) setHistoryRefreshKey(k => k + 1)
  }, [])

  const onRecorderProcessFinished = useCallback((p: { ok: boolean; error?: string }) => {
    if (p.ok) {
      setLastProcessError(null)
      setCurrentPage(ViewPage.SUMMARY)
    } else {
      setLastProcessError(p.error ?? '处理失败')
    }
  }, [])

  useRecorder(
    status,
    setStatus,
    outputDir || undefined,
    scenarioValue,
    customScenario,
    focusKeywords,
    languagePref,
    handleGeneratedFiles,
    onRecorderProcessFinished,
  )

  useEffect(() => {
    if (status === AppStatus.PROCESSING) {
      // Reset streaming UI when a new processing run starts.
      activeStreamRef.current = true
      didHandleStreamEndRef.current = false
      setStreamText('')
      setLastProcessError(null)
    } else {
      activeStreamRef.current = false
    }
  }, [status])

  useEffect(() => {
    // Wire summary streaming events once; gate by `activeStreamRef`.
    const api = window.electronAPI
    if (!api?.onSummaryStream || !api?.onSummaryStreamEnd) return

    const offData = api.onSummaryStream(text => {
      if (!activeStreamRef.current) return
      setStreamText(prev => prev + text)
    })

    const offEnd = api.onSummaryStreamEnd(paths => {
      // Ensure we only handle once for each run.
      if (!activeStreamRef.current || didHandleStreamEndRef.current) return
      didHandleStreamEndRef.current = true
      activeStreamRef.current = false

      setStreamText('')
      setLastProcessError(null)
      setLastGeneratedFiles({
        summaryPath: paths.summaryPath,
        transcriptPath: paths.transcriptPath,
      })
      setExternalReaderPath(null)
      setHistoryRefreshKey(k => k + 1)
      setCurrentPage(ViewPage.SUMMARY)
      setStatus(AppStatus.SUCCESS)
    })

    return () => {
      offData?.()
      offEnd?.()
    }
  }, [])

  useEffect(() => {
    if (status === AppStatus.RECORDING) {
      // Start (or resume) a new recording segment.
      const startTs = Date.now()
      segmentStartTsRef.current = startTs
      const id = window.setInterval(() => {
        const segStart = segmentStartTsRef.current
        if (segStart == null) return
        const nextMs = accumulatedMsRef.current + (Date.now() - segStart)
        setRecordMs(nextMs)
      }, 120)
      return () => window.clearInterval(id)
    }

    if (status === AppStatus.PAUSED) {
      const segStart = segmentStartTsRef.current
      if (segStart != null) {
        accumulatedMsRef.current += Date.now() - segStart
        segmentStartTsRef.current = null
      }
      setRecordMs(accumulatedMsRef.current)
      return
    }

    // IDLE / PROCESSING / SUCCESS / ERROR
    accumulatedMsRef.current = 0
    segmentStartTsRef.current = null
    setRecordMs(0)
  }, [status])

  useEffect(() => {
    try {
      localStorage.setItem('scenarioValue', scenarioValue)
    } catch {
      // ignore
    }
  }, [scenarioValue])

  useEffect(() => {
    try {
      localStorage.setItem('customScenario', customScenario)
    } catch {
      // ignore
    }
  }, [customScenario])

  useEffect(() => {
    try {
      localStorage.setItem('focusKeywords', focusKeywords)
    } catch {
      // ignore
    }
  }, [focusKeywords])

  useEffect(() => {
    try {
      localStorage.setItem('languagePref', languagePref)
    } catch {
      // ignore
    }
  }, [languagePref])

  useEffect(() => {
    try {
      localStorage.setItem('keepExtractedAudio', keepExtractedAudio ? '1' : '0')
    } catch {
      // ignore
    }
  }, [keepExtractedAudio])

  const onBigButtonClick = () => {
    if (status === AppStatus.IDLE) {
      if (scenarioValue === '自定义分类' && !customScenario.trim()) {
        setScenarioError('请选择“自定义分类”时，请填写分类名称。')
        return
      }
      setScenarioError('')
      setCurrentPage(ViewPage.HOME)
      setLastGeneratedFiles(null)
      setExternalReaderPath(null)
      setStatus(AppStatus.RECORDING)
    }
    else if (status === AppStatus.RECORDING) setStatus(AppStatus.PAUSED)
    else if (status === AppStatus.PAUSED) setStatus(AppStatus.RECORDING)
    else if (status === AppStatus.SUCCESS) {
      setLastProcessError(null)
      setStatus(AppStatus.IDLE)
    } else if (status === AppStatus.ERROR) {
      setLastProcessError(null)
      setStatus(AppStatus.IDLE)
    }
  }

  const onPickOutputDir = async () => {
    const api = window.electronAPI
    if (!api) return
    const dir = await api.selectOutputDirectory()
    if (!dir) return
    setOutputDir(dir)
    try {
      localStorage.setItem('outputDir', dir)
    } catch {
      // ignore
    }
    // eslint-disable-next-line no-console
    console.log('[settings] outputDir=', dir)
  }

  /** 开发用「模拟完成」：需同时带上路径，否则不会出现「查看概要/全文」且无法测导航。 */
  const handleMockSetStatus = (s: AppStatus) => {
    setStatus(s)
    if (s === AppStatus.SUCCESS) {
      setLastGeneratedFiles(prev => {
        if (prev?.summaryPath?.trim() && prev?.transcriptPath?.trim()) return prev
        const base = (outputDir || '.').replace(/[/\\]$/, '')
        return {
          summaryPath: `${base}/mock_纪要.md`,
          transcriptPath: `${base}/mock_对话全文.md`,
        }
      })
    }
  }

  const summaryPath = lastGeneratedFiles?.summaryPath?.trim() ?? ''
  const transcriptPath = lastGeneratedFiles?.transcriptPath?.trim() ?? ''
  const timerText = formatDuration(recordMs)

  const readerFilePath =
    currentPage === ViewPage.HOME
      ? ''
      : externalReaderPath != null
        ? externalReaderPath
        : currentPage === ViewPage.SUMMARY
          ? summaryPath
          : transcriptPath

  const readerTitle =
    readerFilePath.includes('快捷键与使用说明') ? '快捷键与使用说明' : currentPage === ViewPage.SUMMARY ? '会议概要' : '对话全文'

  const handleSidebarSelect = (path: string) => {
    setExternalReaderPath(path)
    setCurrentPage(filePathToViewPage(path))
  }

  const closeReader = () => {
    setCurrentPage(ViewPage.HOME)
    setExternalReaderPath(null)
  }

  const handleLocalFileProcess = useCallback(
    async (filePath: string, fileName?: string) => {
      if (status === AppStatus.PROCESSING || localFileProcessLockRef.current) {
        // eslint-disable-next-line no-console
        console.warn('任务正在处理中，拦截重复点击')
        return
      }
      const api = window.electronAPI
      if (!api) return
      if (!filePath) {
        window.alert('未读取到文件路径，请重试。')
        return
      }

      const nameFromPath = filePath.split(/[\\/]/).pop() || '未命名文件'
      const resolvedName = fileName || nameFromPath
      const isValidMedia =
        /\.(mp4|mp3|wav|m4a|aac|flac|ogg|webm|mov|mkv)$/i.test(resolvedName)

      if (!isValidMedia) {
        window.alert('请上传有效的音视频文件！')
        return
      }

      if (scenarioValue === '自定义分类' && !customScenario.trim()) {
        setScenarioError('请选择“自定义分类”时，请填写分类名称。')
        return
      }

      localFileProcessLockRef.current = true
      setScenarioError('')
      setLastProcessError(null)
      setCurrentPage(ViewPage.HOME)
      setExternalReaderPath(null)
      setProcessingFileName(resolvedName)
      setStatus(AppStatus.PROCESSING)

      try {
        const result = await api.processLocalFile(
          filePath,
          scenarioValue,
          customScenario,
          focusKeywords,
          languagePref,
          keepExtractedAudio,
        )
        if (result.success && result.summaryPath) {
          handleGeneratedFiles({
            summaryPath: result.summaryPath,
            transcriptPath:
              result.transcriptPath ||
              result.summaryPath.replace(/_纪要\.md$/i, '_对话全文.md'),
          })
          setLastProcessError(null)
          setCurrentPage(ViewPage.SUMMARY)
          setStatus(AppStatus.SUCCESS)
          setProcessingFileName('')
          return
        }
        const errMsg = result.error || '未知错误'
        setLastProcessError(errMsg)
        setStatus(AppStatus.ERROR)
        setProcessingFileName('')
        window.alert(`文件处理失败: ${errMsg}`)
      } catch (error) {
        setLastProcessError(String(error))
        setStatus(AppStatus.ERROR)
        setProcessingFileName('')
        window.alert(`文件处理失败: ${String(error)}`)
      } finally {
        localFileProcessLockRef.current = false
      }
    },
    [
      status,
      scenarioValue,
      customScenario,
      focusKeywords,
      languagePref,
      keepExtractedAudio,
      handleGeneratedFiles,
      setStatus,
      setCurrentPage,
      setExternalReaderPath,
    ],
  )

  const processSelectedFile = useCallback(
    async (file: File) => {
      const api = window.electronAPI
      const filePath =
        api?.getFilePath?.(file) ||
        (file as any).path ||
        file.webkitRelativePath
      if (!filePath) {
        window.alert('无法获取文件的本地绝对路径，请确保您是在 Electron 客户端内运行，而不是在普通网页浏览器中！')
        return
      }
      await handleLocalFileProcess(filePath, file.name)
    },
    [handleLocalFileProcess],
  )

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const files = e.dataTransfer.files
    if (!files || files.length === 0) return
    await processSelectedFile(files[0])
  }

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      void processSelectedFile(file)
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  useEffect(() => {
    // SETTINGS 不依赖 readerFilePath；否则当尚未生成任何记录时会被立即强制切回 HOME。
    if (currentPage === ViewPage.HOME || currentPage === ViewPage.SETTINGS) return
    if (!readerFilePath.trim()) {
      setCurrentPage(ViewPage.HOME)
      setExternalReaderPath(null)
    }
  }, [currentPage, readerFilePath])

  useEffect(() => {
    if (currentPage !== ViewPage.SETTINGS) return
    void window.electronAPI?.getConfig?.().then(cfg => {
      setApiKey(cfg?.apiKey || '')
    })
  }, [currentPage])

  useEffect(() => {
    // Recover from previously persisted layouts that accidentally squeezed the sidebar.
    const id = window.setTimeout(() => {
      const layout = groupRef.current?.getLayout()
      const sidebarSize = layout?.sidebar
      const mainSize = layout?.main
      if (
        typeof sidebarSize === 'number' &&
        typeof mainSize === 'number' &&
        sidebarSize < 16 &&
        mainSize > 84
      ) {
        groupRef.current?.setLayout({
          sidebar: 25,
          main: 75,
        })
      }
    }, 0)
    return () => window.clearTimeout(id)
  }, [groupRef, defaultLayout])

  // 全局快捷键（来自主进程 Tray / globalShortcut）
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.onHotkeyAction) return

    return api.onHotkeyAction(action => {
      if (action === 'togglePause') {
        if (status === AppStatus.RECORDING) {
          setStatus(AppStatus.PAUSED)
          return
        }

        if (status === AppStatus.PAUSED) {
          setStatus(AppStatus.RECORDING)
          return
        }

        if (status === AppStatus.IDLE) {
          if (scenarioValue === '自定义分类' && !customScenario.trim()) {
            setScenarioError('请选择“自定义分类”时，请填写分类名称。')
            return
          }
          setScenarioError('')
          setCurrentPage(ViewPage.HOME)
          setLastGeneratedFiles(null)
          setExternalReaderPath(null)
          setStatus(AppStatus.RECORDING)
        }
      }

      if (action === 'stopProcess') {
        if (status === AppStatus.PROCESSING) return
        if (status === AppStatus.RECORDING || status === AppStatus.PAUSED) {
          setStatus(AppStatus.PROCESSING)
        }
      }
    })
  }, [scenarioValue, customScenario, status])

  const handleSaveApiKey = async () => {
    setIsSavingApiKey(true)
    const result = await window.electronAPI?.saveConfig?.({ apiKey: apiKey.trim() })
    setIsSavingApiKey(false)
    if (result?.success) {
      window.alert('设置保存成功！')
      return
    }
    window.alert(`保存失败: ${result?.message || '未知错误'}`)
  }

  useEffect(() => {
    try {
      localStorage.setItem('logExportDir', logExportDir)
    } catch {
      // ignore
    }
  }, [logExportDir])

  const processingOverlayMessage =
    streamText.trim().length > 0
      ? 'AI 正在流式生成摘要，请稍候…'
      : processingFileName.trim()
        ? `正在处理「${processingFileName}」，请稍候…`
        : 'AI 正在拼命识别中，请稍后…'

  return (
    <>
      <Group
        groupRef={groupRef}
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
        className="flex w-screen h-screen overflow-hidden bg-[#F9FAFB] text-gray-800 select-none font-sans"
        style={{ fontFamily: 'Microsoft Yahei, PingFang SC, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif' }}
      >
        <Panel
          id="sidebar"
          defaultSize="28%"
          minSize="20%"
          maxSize="65%"
          className="relative z-10 min-w-0 flex flex-col h-full bg-[#F9FAFB] border-r border-gray-200"
        >
          <Sidebar
            outputDir={outputDir}
            onSelectFile={handleSidebarSelect}
            onOpenSettings={() => setCurrentPage(ViewPage.SETTINGS)}
            selectedPath={currentPage !== ViewPage.HOME ? readerFilePath : null}
            refreshKey={historyRefreshKey}
          />
        </Panel>
        <Separator
          style={noDrag}
          onDoubleClick={() =>
            groupRef.current?.setLayout({
              sidebar: 25,
              main: 75,
            })
          }
          className="relative flex items-center justify-center w-4 -mx-2 z-50 cursor-col-resize group outline-none"
        >
          {/* 默认透明，hover/active 时显示科技蓝细线 */}
          <div className="h-full w-[2px] bg-transparent group-hover:bg-[#4096ff] group-active:bg-[#0066ff] transition-colors duration-200" />
          <div className="absolute top-1/2 -translate-y-1/2 w-1 h-6 rounded-full bg-gray-300 opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
        </Separator>
        <Panel
          id="main"
          defaultSize="72%"
          minSize="35%"
          className="relative z-0 flex flex-col h-full bg-white min-w-0 overflow-hidden shadow-sm rounded-l-2xl"
        >
          <div className="flex flex-col w-full h-full min-w-0 overflow-hidden bg-transparent">
        <AnimatePresence mode="wait">
          {currentPage === ViewPage.HOME ? (
            <motion.div
              key="home"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2, ease: 'easeInOut' }}
              className="relative m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-gray-100/80 bg-white shadow-sm"
              style={noDrag}
            >
            <TopBar />
            {isDev ? (
              <div
                className="pointer-events-none absolute right-4 top-14 z-20 inline-flex max-w-[240px] items-center truncate rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 shadow-sm"
                style={noDrag}
              >
                Dropzone Mounted · {status}
              </div>
            ) : null}

            <Group
              groupRef={homeGroupRef}
              orientation="vertical"
              className="flex h-full flex-1 flex-col overflow-hidden bg-slate-50"
            >
              <Panel id="home-top" defaultSize="64%" minSize="38%">
                <div className="h-full overflow-y-auto flex flex-col items-center justify-start p-6 gap-6">
                {status === AppStatus.RECORDING || status === AppStatus.PAUSED ? (
                  <div className="flex flex-col items-center justify-center gap-8 w-full min-h-[320px] rounded-2xl border border-blue-100/70 bg-white/80 py-10 shadow-sm">
                    <div className="text-4xl font-mono text-gray-700 font-semibold tracking-wider">
                      {timerText}
                    </div>

                    <motion.button
                      type="button"
                      onClick={onBigButtonClick}
                      className="w-32 h-32 rounded-full bg-blue-500 text-white flex items-center justify-center shadow-[0_8px_30px_rgb(59,130,246,0.3)] hover:bg-blue-600 transition-all border-none"
                      style={noDrag}
                      whileTap={{ scale: 0.96 }}
                    >
                      {status === AppStatus.RECORDING ? <Pause size={48} /> : <Play size={48} />}
                    </motion.button>

                    <button
                      type="button"
                      onClick={() => setStatus(AppStatus.PROCESSING)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-sm transition-colors duration-150 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      style={noDrag}
                    >
                      <Square size={16} />
                      结束并生成纪要
                    </button>
                  </div>
                ) : (
                  <div className="flex w-full max-w-2xl flex-col items-center gap-4 rounded-2xl border border-blue-100/70 bg-white/80 px-6 py-8 shadow-sm">
                    <RecordButton
                      status={status}
                      recordMs={recordMs}
                      onClick={onBigButtonClick}
                      errorHint={lastProcessError}
                    />
                    {status === AppStatus.PROCESSING ? (
                      <p className="max-w-lg text-center text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 leading-relaxed">
                        AI 正在识别语音并生成摘要，请稍候… 长录音可能需要 1 分钟以上，请勿关闭窗口或重复点击。
                      </p>
                    ) : null}
                    {status === AppStatus.PROCESSING && streamText ? (
                      <div className="w-full rounded-xl bg-gray-900/95 p-5 shadow-lg overflow-hidden relative">
                        <div className="flex items-center gap-2 mb-3">
                          <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                          <span className="text-xs font-mono text-gray-300">
                            AI 正在流式输出摘要，请稍候…
                          </span>
                        </div>
                        <div className="text-sm text-gray-100 leading-relaxed font-mono whitespace-pre-wrap max-h-[220px] overflow-y-auto">
                          {streamText}
                          <span className="inline-block w-2 h-4 bg-blue-500 ml-1 animate-pulse" />
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileInputChange}
                  accept="audio/*,video/*,.mp4,.mp3,.wav,.m4a"
                  className="hidden"
                />
                <motion.div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={e => {
                    e.preventDefault()
                    e.stopPropagation()
                    setIsDragging(true)
                  }}
                  onDragLeave={e => {
                    e.preventDefault()
                    e.stopPropagation()
                    setIsDragging(false)
                  }}
                  onDrop={e => void handleDrop(e)}
                  animate={{
                    scale: isDragging ? 1.02 : 1,
                    borderColor: isDragging ? '#4096ff' : '#cbd5e1',
                    backgroundColor: isDragging ? '#e6f7ff' : '#ffffff',
                  }}
                  className="mx-auto mt-1 flex min-h-[120px] w-full max-w-md shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/50 p-8 transition-all duration-200 hover:border-blue-300 hover:bg-blue-50"
                  style={noDrag}
                >
                  <UploadCloud size={28} className="mb-2 text-blue-500" />
                  <p className="text-sm font-semibold text-gray-800">点击选择本地文件，或拖拽至此</p>
                  <p className="mt-1 text-xs text-gray-500">支持 MP4 / MP3 / WAV 自动提取处理</p>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation()
                      fileInputRef.current?.click()
                    }}
                    className="mt-4 px-4 py-2 bg-white border border-gray-200 shadow-sm rounded-lg text-sm text-gray-700 hover:bg-gray-50 inline-flex items-center"
                  >
                    <FolderOpen size={16} className="mr-2" />
                    选择本地文件
                  </button>
                  {status === AppStatus.PROCESSING && processingFileName ? (
                    <div className="mt-2 w-full max-w-md space-y-1.5 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                      <div className="font-medium">正在处理：{processingFileName}</div>
                      <div className="text-amber-900/90 leading-snug">
                        AI 正在识别并生成摘要，请稍候；长文件可能需要 1 分钟以上，请勿重复点击。
                      </div>
                    </div>
                  ) : null}
                </motion.div>
                {isDev ? (
                  <div className="mt-4 flex justify-center">
                    <MockStateSwitch onSet={handleMockSetStatus} />
                  </div>
                ) : null}
              </div>
              </Panel>
              <Separator
                style={noDrag}
                onDoubleClick={() =>
                  homeGroupRef.current?.setLayout({
                    'home-top': 64,
                    'home-bottom': 36,
                  })
                }
                className="relative flex items-center justify-center h-4 -my-2 z-20 cursor-row-resize group outline-none bg-transparent"
              >
                <div className="w-full h-[2px] bg-transparent group-hover:bg-[#4096ff] group-active:bg-[#0066ff] transition-colors duration-200" />
                <div className="absolute left-1/2 -translate-x-1/2 w-6 h-1 rounded-full bg-gray-300 opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
              </Separator>
              <Panel id="home-bottom" defaultSize="36%" minSize="22%">
                <div className="h-full overflow-y-auto p-6 bg-white border-t border-gray-100 shadow-[0_-4px_20px_rgba(0,0,0,0.02)]">
                  <div className="bg-white border border-gray-100 rounded-xl shadow-sm p-4 w-full max-w-2xl mx-auto">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="min-w-0">
                        <div className="mb-2 flex items-center gap-2">
                          <Tags size={16} className="text-blue-500" />
                          <label className="text-sm font-semibold text-gray-800">分类</label>
                        </div>
                        <div className="flex items-center gap-3">
                          <select
                            value={scenarioValue}
                            onChange={e => {
                              setScenarioValue(e.target.value)
                              if (scenarioError) setScenarioError('')
                            }}
                            className="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm transition-all duration-150 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                          >
                            <option value="通用会议">通用会议</option>
                            <option value="课堂讲座">课堂讲座</option>
                            <option value="客户访谈">客户访谈</option>
                            <option value="自定义分类">自定义分类</option>
                          </select>
                          {scenarioValue === '自定义分类' ? (
                            <input
                              type="text"
                              value={customScenario}
                              onChange={e => {
                                setCustomScenario(e.target.value)
                                if (scenarioError) setScenarioError('')
                              }}
                              placeholder="输入分类名"
                              className="w-40 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 placeholder:text-gray-400 shadow-sm transition-all focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                          ) : null}
                        </div>
                        {scenarioError ? (
                          <div className="mt-2 text-xs text-rose-500">{scenarioError}</div>
                        ) : null}
                      </div>

                      <div className="min-w-0">
                        <div className="mb-2 flex items-center gap-2">
                          <Globe size={16} className="text-blue-500" />
                          <label className="text-sm font-semibold text-gray-800">输出语言</label>
                        </div>
                        <select
                          value={languagePref}
                          onChange={e => setLanguagePref(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm transition-all duration-150 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        >
                          <option value="纯中文">纯中文</option>
                          <option value="纯英文">纯英文</option>
                          <option value="中英双语">中英双语</option>
                        </select>
                      </div>
                    <div className="md:col-span-2">
                      <div className="mb-2 flex items-center gap-2">
                        <Search size={16} className="text-blue-500" />
                        <label className="text-sm font-semibold text-gray-800">关键词提示</label>
                      </div>
                      <input
                        type="text"
                        value={focusKeywords}
                        onChange={e => setFocusKeywords(e.target.value)}
                        placeholder="可选：添加重点提示（如：帮我提取提到的书名）..."
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 placeholder:text-gray-400 shadow-sm transition-all duration-150 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      />
                    </div>

                    <div className="md:col-span-2 flex items-center gap-3">
                      <button
                        type="button"
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 shadow-sm transition-colors duration-150 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        onClick={() => void onPickOutputDir()}
                        style={noDrag}
                      >
                        <FolderOpen size={16} />
                        选择保存目录
                      </button>
                      <div className="flex-1 truncate text-xs text-gray-500">
                        {outputDir ? outputDir : '（默认：Temp）'}
                      </div>
                    </div>

                    <label className="md:col-span-2 flex items-center gap-2 text-xs text-gray-500">
                      <input
                        type="checkbox"
                        checked={keepExtractedAudio}
                        onChange={e => setKeepExtractedAudio(e.target.checked)}
                        className="h-4 w-4 accent-blue-500"
                      />
                      保留导入文件提取后的 mp3 音频
                    </label>

                    {status === AppStatus.SUCCESS && lastGeneratedFiles ? (
                      <div className="md:col-span-2 grid grid-cols-2 gap-3" style={noDrag}>
                        <button
                          type="button"
                          disabled={!summaryPath}
                          onClick={e => {
                            e.preventDefault()
                            e.stopPropagation()
                            if (!summaryPath) return
                            setExternalReaderPath(null)
                            setCurrentPage(ViewPage.SUMMARY)
                          }}
                          className="relative z-10 inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm text-white shadow-sm transition-colors duration-150 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <FileText size={16} />
                          查看概要
                        </button>
                        <button
                          type="button"
                          disabled={!transcriptPath}
                          onClick={e => {
                            e.preventDefault()
                            e.stopPropagation()
                            if (!transcriptPath) return
                            setExternalReaderPath(null)
                            setCurrentPage(ViewPage.TRANSCRIPT)
                          }}
                          className="relative z-10 inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm text-white shadow-sm transition-colors duration-150 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <MessageSquareText size={16} />
                          对话全文
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              </Panel>
            </Group>
            </motion.div>
          ) : currentPage === ViewPage.SETTINGS ? (
            <motion.div
              key="settings-page"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2, ease: 'easeInOut' }}
              className="m-3 flex w-full flex-1 flex-col overflow-hidden rounded-2xl border border-gray-100/80 bg-white shadow-sm"
              style={noDrag}
            >
              <div className="flex h-12 items-center justify-between border-b border-gray-100 px-4 bg-white">
                <button
                  type="button"
                  onClick={() => setCurrentPage(ViewPage.HOME)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-gray-700 shadow-sm transition-colors hover:bg-gray-50"
                >
                  <ArrowLeft size={14} />
                  返回主页
                </button>
                <h2 className="text-lg font-semibold text-gray-800">系统设置</h2>
                <div className="w-20" />
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 p-6">
                <div className="mx-auto max-w-2xl rounded-2xl border border-gray-100/80 bg-white p-6 shadow-sm">
                  <label className="mb-2 flex items-center gap-2 text-base font-medium text-gray-700">
                    <Key size={16} className="text-blue-500" />
                    API Key 配置
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={e => setApiKey(e.target.value)}
                      placeholder="sk-..."
                      className="w-full rounded-lg border border-gray-200 bg-white pl-3 pr-10 py-2 text-sm leading-5 text-gray-800 shadow-sm transition-all focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(v => !v)}
                      className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
                    >
                      {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setApiKey('')}
                      className="h-8 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-800"
                    >
                      清空 API Key
                    </button>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-gray-500">
                    此密钥将存储在本地用户目录中，仅用于调用大模型服务。
                  </p>

                  <div className="mt-6 flex justify-end gap-4">
                    <button
                      type="button"
                      onClick={() => setCurrentPage(ViewPage.HOME)}
                      className="h-10 rounded-lg border border-gray-200 bg-white px-4 text-sm font-medium text-gray-600 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-800"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveApiKey()}
                      disabled={isSavingApiKey}
                      className="h-10 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isSavingApiKey ? '保存中...' : '保存设置'}
                    </button>
                  </div>
                </div>
                {/* 诊断与维护面板 */}
                <div className="mx-auto mt-6 max-w-2xl rounded-2xl border border-gray-100/80 bg-white p-6 shadow-sm">
                  <label className="mb-2 flex items-center gap-2 text-base font-medium text-gray-700">
                    <FileText size={16} className="text-blue-500" />
                    诊断与维护
                  </label>
                  <p className="mt-1 text-xs leading-5 text-gray-500">
                    当软件出现白屏、文件解析失败或无法调用 AI 模型时，可一键导出运行日志并发送给开发者进行排查。
                  </p>

                  <div className="mt-3 flex items-center gap-3">
                    <div className="min-w-0 flex-1 truncate text-xs text-gray-500" title={logExportDir || '桌面（默认）'}>
                      {logExportDir ? `导出目录：${logExportDir}` : '导出目录：桌面（默认）'}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const api = window.electronAPI as any
                        if (!api?.selectOutputDirectory) {
                          window.alert('当前环境不支持目录选择')
                          return
                        }
                        const dir = await api.selectOutputDirectory()
                        if (dir) setLogExportDir(dir)
                      }}
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-800"
                    >
                      选择导出目录
                    </button>
                  </div>

                  <div className="mt-4 flex justify-start">
                    <button
                      type="button"
                      disabled={isExportingLog}
                      onClick={async () => {
                        setIsExportingLog(true)
                        try {
                          const res = await (window.electronAPI as any)?.exportLogs?.({
                            directory: logExportDir || undefined,
                            filename: 'AI_Audio_Note_Error_Logs.log',
                          })
                          if (res?.success) {
                            window.alert(`日志导出成功！\n文件已保存至：${res.path}`)
                          } else if (res?.message !== '用户取消了保存') {
                            window.alert(`导出失败: ${res?.message}`)
                          }
                        } catch {
                          window.alert('导出时发生未知错误')
                        } finally {
                          setIsExportingLog(false)
                        }
                      }}
                      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 text-sm font-medium text-gray-700 shadow-sm transition-colors hover:bg-gray-50 hover:text-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
                    >
                      <Download size={14} />
                      {isExportingLog ? '导出中...' : '一键导出错误日志'}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          ) : readerFilePath ? (
            <ReaderView
              key={readerFilePath}
              title={readerTitle}
              filePath={readerFilePath}
              isMarkdown={true}
              onBack={closeReader}
              onFileChanged={() => setHistoryRefreshKey(k => k + 1)}
            />
          ) : null}
        </AnimatePresence>
          </div>
        </Panel>
      </Group>

      {status === AppStatus.PROCESSING ? (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/20 pointer-events-auto"
          aria-busy="true"
          aria-live="polite"
          role="alertdialog"
          aria-label="处理中"
        >
          {/* 全屏层 pointer-events-auto 拦截点击；内层卡片用 none 让事件落到全屏层，避免误点穿透 */}
          <div className="pointer-events-none flex flex-col items-center gap-5 rounded-2xl border border-white/70 bg-white/95 px-12 py-10 shadow-2xl">
            <Spinner />
            <p className="max-w-md text-center text-sm font-medium leading-relaxed text-gray-800">
              {processingOverlayMessage}
            </p>
            <p className="max-w-sm text-center text-xs text-gray-500">
              长录音可能需要数分钟，请勿关闭窗口或重复操作。
            </p>
          </div>
        </div>
      ) : null}
    </>
  )
}

