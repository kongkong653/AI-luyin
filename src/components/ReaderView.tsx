import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import ReactMarkdown from 'react-markdown'
import html2pdf from 'html2pdf.js'
import { asBlob } from 'html-docx-js-typescript'
import { saveAs } from 'file-saver'
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  Minus,
  Edit3,
  Download,
  ListTodo,
  Loader2,
  FileText,
  File as FileIcon,
  MessageSquare,
  Square,
  Network,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { Mermaid } from './Mermaid'

type Props = {
  title: string
  filePath: string
  isMarkdown: boolean
  onBack: () => void
  onFileChanged?: () => void
}

export default function ReaderView({ title, filePath, isMarkdown, onBack, onFileChanged }: Props) {
  const [content, setContent] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const [taskCount, setTaskCount] = useState(0)
  const [viewMode, setViewMode] = useState<'markdown' | 'mindmap'>('markdown')
  const [mindmapCode, setMindmapCode] = useState('')
  const [isGeneratingMap, setIsGeneratingMap] = useState(false)
  const [isChatOpen, setIsChatOpen] = useState(false)
  const [chatQuery, setChatQuery] = useState('')
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'ai'; content: string }>>([])
  const [isChatting, setIsChatting] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [editedContent, setEditedContent] = useState('')
  const hasUnsavedChanges = isEditing && editedContent !== content

  const confirmDiscardIfNeeded = () => {
    if (!hasUnsavedChanges) return true
    return window.confirm('当前有未保存的修改，确定要放弃并离开吗？')
  }

  const [isSavingFile, setIsSavingFile] = useState(false)
  const [isDeletingFile, setIsDeletingFile] = useState(false)
  const isProtectedDoc = /(^|[\\/])快捷键与使用说明\.md$/u.test(filePath)

  const [showExportMenu, setShowExportMenu] = useState(false)
  const contentRef = useRef<HTMLDivElement | null>(null)

  const safeTitle = useMemo(() => {
    const raw = title || '会议纪要'
    return raw
      .replace(/[\\/:*?"<>|\r\n]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60)
  }, [title])

  const handleCopyText = async () => {
    if (!contentRef.current) return
    const text = contentRef.current.innerText || ''
    try {
      await navigator.clipboard.writeText(text)
      window.alert('内容已复制到剪贴板！')
    } catch {
      // Fallback for Electron environments where clipboard permissions can block navigator.clipboard
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.left = '-9999px'
      textarea.style.top = '0'
      document.body.appendChild(textarea)
      textarea.focus()
      textarea.select()
      try {
        document.execCommand('copy')
        window.alert('内容已复制到剪贴板！')
      } catch {
        window.alert('复制失败，请重试。')
      } finally {
        document.body.removeChild(textarea)
      }
    } finally {
      setShowExportMenu(false)
    }
  }

  const handleExportWord = async () => {
    if (!contentRef.current) return
    const htmlInner = contentRef.current.innerHTML || ''
    const htmlString = `<!DOCTYPE html><html><head><meta charset="UTF-8"/></head><body>${htmlInner}</body></html>`
    try {
      const blob = await asBlob(htmlString)
      saveAs(blob, `${safeTitle || '会议纪要'}.docx`)
      setShowExportMenu(false)
    } catch {
      window.alert('导出 Word 失败，请稍后重试。')
    }
  }

  const handleExportPDF = async () => {
    if (!contentRef.current) return
    try {
        const opt = {
        margin: 10,
        filename: `${safeTitle || '会议纪要'}.pdf`,
          image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm' as const, format: 'a4' as const, orientation: 'portrait' as const },
      }
      await html2pdf().set(opt).from(contentRef.current).save()
      setShowExportMenu(false)
    } catch {
      window.alert('导出 PDF 失败，请稍后重试。')
    }
  }

  const extractTasksFromMarkdown = (markdown: string): string[] => {
    if (!markdown) return []

    // Prefer the dedicated section if the LLM followed the strict format.
    const headerRegex = /^#{1,6}\s*🎯\s*待办事项\s*$/m
    const headerMatch = headerRegex.exec(markdown)

    let sectionText = markdown
    if (headerMatch?.index != null) {
      const start = headerMatch.index + headerMatch[0].length
      const rest = markdown.slice(start)
      const nextHeadingIdx = rest.search(/^#{1,6}\s*\S+/m)
      sectionText = nextHeadingIdx >= 0 ? rest.slice(0, nextHeadingIdx) : rest
    }

    const taskRegex = /^\s*-\s\[\s\]\s(.+?)\s*$/gm
    const tasks = Array.from(sectionText.matchAll(taskRegex), m => m[1].trim()).filter(Boolean)

    // De-duplicate to avoid accidental repetition.
    return Array.from(new Set(tasks))
  }

  const normalizeMindmapText = (raw: string): string => {
    if (!raw?.trim()) return ''

    const noFence = raw
      .replace(/```mermaid/gi, '')
      .replace(/```/g, '')
      .trim()

    const firstMindmapIdx = noFence.toLowerCase().indexOf('mindmap')
    if (firstMindmapIdx >= 0) {
      return noFence.slice(firstMindmapIdx).trim()
    }

    return ''
  }

  const buildFallbackMindmapFromMarkdown = (markdown: string): string => {
    const lines = markdown
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)

    const candidates = lines
      .filter(l => l.startsWith('#') || l.startsWith('- '))
      .slice(0, 8)
      .map(l => l.replace(/^#+\s*/, '').replace(/^-+\s*/, '').replace(/[*`[\]]/g, '').trim())
      .filter(Boolean)

    const nodes = (candidates.length > 0 ? candidates : ['核心主题', '关键讨论', '后续行动'])
      .map(t => `    ${t.slice(0, 12)}`)
      .join('\n')

    return `mindmap\n  root((会议纪要))\n${nodes}`
  }

  useEffect(() => {
    if (!isEditing) return
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [isEditing, hasUnsavedChanges])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setContent('')
    setViewMode('markdown')
    setMindmapCode('')
    setChatHistory([])
    setChatQuery('')
    setIsChatOpen(false)
    setIsEditing(false)
    setEditedContent('')

    ;(async () => {
      try {
        const api = window.electronAPI
        if (!api?.readFile) {
          if (!cancelled) setContent('当前环境无法读取文件（electronAPI 不可用）。')
          return
        }
        const text = await api.readFile(filePath)
        if (!cancelled) {
          if (text === '无法读取文件内容') {
            setContent(
              `无法读取文件：\n${filePath}\n\n请确认路径正确、文件仍存在，并完全重启开发进程（主进程 + preload 会重新编译）后再试。`,
            )
          } else {
            setContent(text)
          }
        }
      } catch {
        if (!cancelled) setContent('读取失败，请重试。')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [filePath])

  useEffect(() => {
    if (!isMarkdown || loading) {
      setTaskCount(0)
      return
    }

    const tasks = extractTasksFromMarkdown(content)
    setTaskCount(tasks.length)
  }, [content, isMarkdown, loading])

  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties
  const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties

  const normalizedMindmapCode = useMemo(() => {
    return normalizeMindmapText(mindmapCode)
  }, [mindmapCode])

  const handleExportTasks = async () => {
    const api = window.electronAPI
    if (!api?.exportTasks) {
      alert('导出功能不可用：electronAPI.exportTasks 未就绪')
      return
    }

    const tasks = extractTasksFromMarkdown(content)
    if (!tasks || tasks.length === 0) {
      alert('未找到待办事项')
      return
    }

    setIsExporting(true)
    try {
      // Demo: internal-oa is pre-reserved as requested (webhook/notion/feishu can be added later).
      const result = await api.exportTasks({
        tasks,
        platform: 'internal-oa',
        config: { url: 'YOUR_WEBHOOK_URL_HERE' },
      })

      if (result.success) {
        alert(`成功导出 ${tasks.length} 条待办事项！`)
      } else {
        alert(`导出失败: ${result.message}`)
      }
    } catch (err: any) {
      alert(`导出失败：${err?.message ?? String(err)}`)
    } finally {
      setIsExporting(false)
    }
  }

  const ensureMindmapCode = async () => {
    if (normalizedMindmapCode) return true
    const api = window.electronAPI
    if (!api?.generateMindmap) {
      alert('脑图功能不可用：electronAPI.generateMindmap 未就绪')
      return false
    }
    if (!content.trim()) return false

    setIsGeneratingMap(true)
    try {
      const code = await api.generateMindmap(content)
      let normalized = normalizeMindmapText(code || '')
      if (!normalized) normalized = buildFallbackMindmapFromMarkdown(content)

      if (!normalized) {
        alert('脑图生成失败，请稍后重试。')
        return false
      }
      setMindmapCode(normalized)
      return true
    } catch (err: any) {
      alert(`脑图生成失败：${err?.message ?? String(err)}`)
      return false
    } finally {
      setIsGeneratingMap(false)
    }
  }

  const handleSwitchView = async (mode: 'markdown' | 'mindmap') => {
    if (mode === 'mindmap') {
      const ok = await ensureMindmapCode()
      if (!ok) return
    }
    setViewMode(mode)
  }

  const handleSendMessage = async () => {
    if (!chatQuery.trim() || !content) return
    const question = chatQuery.trim()
    const api = window.electronAPI
    if (!api?.chatMeeting) {
      alert('问答功能不可用：electronAPI.chatMeeting 未就绪')
      return
    }
    setChatQuery('')
    setChatHistory(prev => [...prev, { role: 'user', content: question }])
    setIsChatting(true)
    try {
      const answer = await api.chatMeeting(content, question)
      setChatHistory(prev => [...prev, { role: 'ai', content: answer || '会议中未提及此内容' }])
    } catch {
      setChatHistory(prev => [...prev, { role: 'ai', content: '对话失败，请重试。' }])
    } finally {
      setIsChatting(false)
    }
  }

  const enterEditMode = () => {
    setEditedContent(content)
    setIsEditing(true)
  }

  const handleSaveEdit = async () => {
    if (isProtectedDoc) {
      alert('“快捷键与使用说明”不允许修改。')
      return
    }
    if (!window.electronAPI?.writeFile) {
      alert('保存功能不可用：electronAPI.writeFile 未就绪')
      return
    }
    setIsSavingFile(true)
    try {
      const result = await window.electronAPI.writeFile(filePath, editedContent)
      if (!result.success) {
        alert(`保存失败：${result.message || '未知错误'}`)
        return
      }
      setContent(editedContent)
      setIsEditing(false)
      onFileChanged?.()
      alert('保存成功')
    } finally {
      setIsSavingFile(false)
    }
  }

  const handleDeleteFile = async () => {
    if (isProtectedDoc) {
      alert('“快捷键与使用说明”不允许删除。')
      return
    }
    if (!window.electronAPI?.deleteFile) {
      alert('删除功能不可用：electronAPI.deleteFile 未就绪')
      return
    }
    const ok = window.confirm('确定删除此文件吗？删除后不可恢复。')
    if (!ok) return

    setIsDeletingFile(true)
    try {
      const result = await window.electronAPI.deleteFile(filePath)
      if (!result.success) {
        alert(`删除失败：${result.message || '未知错误'}`)
        return
      }
      onFileChanged?.()
      onBack()
    } finally {
      setIsDeletingFile(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -15 }}
      transition={{ duration: 0.2, ease: 'easeInOut' }}
      className="m-3 flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-xl bg-white border border-gray-100 shadow-sm pointer-events-auto"
      style={noDrag}
      role="dialog"
      aria-modal="true"
    >
      <header
        className="relative grid shrink-0 grid-cols-[auto_1fr_auto] items-center gap-2 border-b border-gray-100 bg-white px-4 pt-8 pb-3 pr-[140px]"
        style={drag}
      >
        <button
          type="button"
          onClick={e => {
            e.stopPropagation()
            if (!confirmDiscardIfNeeded()) return
            onBack()
          }}
          className="relative z-10 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 shadow-sm transition-colors duration-150 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
          style={noDrag}
        >
          <ArrowLeft size={16} />
          <span className="text-sm text-gray-800">返回</span>
        </button>
        <h1 className="pointer-events-none min-w-0 truncate text-center text-sm font-semibold text-gray-800">
          {title}
        </h1>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2" style={noDrag}>
          <div className="flex items-center gap-1 rounded-lg border border-gray-100 bg-gray-50/60 p-1">
          {!isEditing ? (
            <>
              <button
                type="button"
                onClick={enterEditMode}
                disabled={isProtectedDoc}
                className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium text-gray-700 leading-none whitespace-nowrap transition-colors duration-150 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:opacity-50"
                style={noDrag}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Edit3 size={14} className="shrink-0" />
                  编辑
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFile()}
                disabled={isDeletingFile || isProtectedDoc}
                className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium leading-none whitespace-nowrap text-gray-600 transition-colors duration-150 hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                style={noDrag}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Trash2 size={14} className="shrink-0" />
                  删除
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                      if (!confirmDiscardIfNeeded()) return
                  setIsEditing(false)
                  setEditedContent(content)
                }}
                className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium leading-none whitespace-nowrap text-gray-600 transition-colors duration-150 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
                style={noDrag}
              >
                <span className="inline-flex items-center gap-1.5">
                  <X size={14} className="shrink-0" />
                  取消
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEdit()}
                disabled={isSavingFile}
                className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium leading-none whitespace-nowrap text-blue-600 transition-colors duration-150 hover:bg-blue-50 hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:opacity-50"
                style={noDrag}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Save size={14} className="shrink-0" />
                  {isSavingFile ? '保存中...' : '保存'}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void handleSwitchView(viewMode === 'markdown' ? 'mindmap' : 'markdown')}
            disabled={isGeneratingMap || isEditing}
            className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium leading-none whitespace-nowrap text-gray-700 transition-colors duration-150 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:opacity-50"
            style={noDrag}
          >
            <span className="inline-flex items-center gap-1.5">
              <Network size={14} className="shrink-0" />
              {isGeneratingMap ? '生成脑图中...' : viewMode === 'markdown' ? '脑图视图' : 'Markdown 视图'}
            </span>
          </button>

          <div className="relative" onMouseLeave={() => setShowExportMenu(false)}>
            <button
              type="button"
              onClick={() => setShowExportMenu(v => !v)}
              disabled={loading || isEditing || isExporting}
              className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium leading-none whitespace-nowrap text-gray-700 transition-colors duration-150 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:opacity-50"
              style={noDrag}
            >
              <span className="inline-flex items-center gap-1.5">
                <Download size={14} className="shrink-0" />
                导出
                <ChevronDown
                  size={14}
                  className={`shrink-0 transition-transform duration-200 ${showExportMenu ? 'rotate-180' : ''}`}
                />
              </span>
            </button>

            <AnimatePresence>
              {showExportMenu ? (
                <motion.div
                  initial={{ opacity: 0, y: 5, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 5, scale: 0.95 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-0 mt-2 w-44 bg-white border border-gray-100 shadow-lg rounded-xl overflow-hidden z-50 flex flex-col py-1"
                >
                  <button
                    type="button"
                    onClick={() => void handleCopyText()}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors text-left"
                  >
                    <Copy size={14} />
                    复制纯文本
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportWord()}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors text-left"
                  >
                    <FileText size={14} />
                    导出为 Word
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportPDF()}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors text-left"
                  >
                    <FileIcon size={14} />
                    导出为 PDF
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => setIsChatOpen(v => !v)}
            disabled={isEditing}
            className="h-9 shrink-0 rounded-md bg-transparent px-3 text-sm flex items-center justify-center gap-2 font-medium leading-none whitespace-nowrap text-gray-700 transition-colors duration-150 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:opacity-50"
            style={noDrag}
          >
            <MessageSquare size={16} className="shrink-0" />
            AI 问答
          </button>
          </div>

        </div>
      </header>

      {/* Window controls (Electron frameless window) */}
      <div className="fixed right-2 top-2 z-[90] flex items-center gap-1" style={noDrag}>
        <button
          type="button"
          aria-label="minimize"
          tabIndex={-1}
          onClick={() => void window.electronAPI?.minimizeWindow?.()}
          onMouseDown={e => e.preventDefault()}
          className="flex h-[28px] w-[36px] items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 active:bg-gray-200 outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:ring-0 focus-visible:outline-none"
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          aria-label="maximize"
          tabIndex={-1}
          onClick={() => void window.electronAPI?.toggleMaximize?.()}
          onMouseDown={e => e.preventDefault()}
          className="flex h-[28px] w-[36px] items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 active:bg-gray-200 outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:ring-0 focus-visible:outline-none"
        >
          <Square size={14} />
        </button>
        <button
          type="button"
          aria-label="close"
          tabIndex={-1}
          onClick={() => void window.electronAPI?.closeWindow?.()}
          onMouseDown={e => e.preventDefault()}
          className="flex h-[28px] w-[36px] items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-rose-500 hover:text-white active:bg-rose-600 outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:ring-0 focus-visible:outline-none"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex overflow-hidden" style={noDrag}>
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
            {isEditing ? (
              <textarea
                value={editedContent}
                onChange={e => setEditedContent(e.target.value)}
                className="w-full min-h-[360px] rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
              />
            ) : loading ? (
              <div className="text-sm text-gray-500">加载中…</div>
            ) : viewMode === 'mindmap' ? (
              normalizedMindmapCode ? (
                <div ref={contentRef}>
                  <Mermaid chart={normalizedMindmapCode} />
                </div>
              ) : (
                <div className="text-sm text-gray-500">暂无脑图内容</div>
              )
            ) : isMarkdown ? (
              <div ref={contentRef}>
                <article className="prose prose-sm max-w-none prose-headings:text-gray-800 prose-p:text-gray-700 prose-li:text-gray-700 prose-strong:text-gray-800 prose-a:text-blue-600">
                  <ReactMarkdown
                    components={{
                      h3: ({ children }) => (
                        <div className="flex items-center gap-2">
                          <div className="h-4 w-1 rounded-sm bg-blue-500" />
                          <h3 className="m-0 font-semibold text-gray-800">{children}</h3>
                        </div>
                      ),
                    }}
                  >
                    {content}
                  </ReactMarkdown>
                </article>
              </div>
            ) : (
              <div ref={contentRef} className="whitespace-pre-wrap font-mono text-sm leading-relaxed text-gray-700">
                {content}
              </div>
            )}
          </div>

          {isMarkdown && taskCount > 0 ? (
            <div
              className="flex shrink-0 justify-center border-t border-gray-100 bg-white px-5 py-4"
              style={noDrag}
            >
              <button
                type="button"
                onClick={() => void handleExportTasks()}
                disabled={isExporting}
              className="flex h-12 w-full max-w-[420px] items-center justify-center gap-2 rounded-lg bg-blue-600 text-white shadow-sm transition-colors duration-150 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ListTodo size={16} />
                <div className="flex flex-col leading-tight">
                  <span className="text-xs font-semibold">
                    {isExporting ? '导出中...' : '一键导出'}
                  </span>
                  <span className="text-xs font-semibold text-white/90">
                    待办 ({taskCount})
                  </span>
                </div>
              </button>
            </div>
          ) : null}
        </div>

        <AnimatePresence>
          {isChatOpen && !isEditing ? (
            <motion.aside
              key="chat-drawer"
              initial={{ x: 28, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 28, opacity: 0 }}
              transition={{ duration: 0.22, ease: 'easeInOut' }}
              className="flex h-full w-[340px] min-w-[280px] max-w-[45vw] shrink-0 flex-col border-l border-gray-100 bg-white shadow-[-4px_0_24px_rgba(15,23,42,0.05)]"
            >
              <div className="flex items-center justify-between border-b border-gray-100 bg-white px-4 py-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                  <MessageSquare size={16} className="text-blue-500" />
                  文档对话
                </h3>
                <button
                  type="button"
                  onClick={() => setIsChatOpen(false)}
                  className="text-gray-400 transition-colors hover:text-gray-600"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="flex flex-1 flex-col gap-4 overflow-y-auto bg-gray-50 p-4">
                {chatHistory.length === 0 ? (
                  <div className="text-xs text-center text-gray-400 mt-10">
                    你可以问我关于这篇会议的任何细节...
                  </div>
                ) : (
                  chatHistory.map((msg, idx) => (
                    <div
                      key={`${msg.role}-${idx}`}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] p-3 rounded-lg text-sm ${
                          msg.role === 'user'
                            ? 'rounded-tr-none bg-blue-600 text-white'
                            : 'bg-white border border-gray-200 text-gray-700 rounded-tl-none shadow-sm'
                        }`}
                      >
                        {msg.content}
                      </div>
                    </div>
                  ))
                )}
                {isChatting ? (
                  <div className="text-blue-600">
                    <Loader2 size={16} className="animate-spin" />
                  </div>
                ) : null}
              </div>

              <div className="border-t border-gray-100 bg-white p-3">
                <div className="flex items-center gap-2 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 shadow-sm transition-colors duration-150 focus-within:ring-2 focus-within:ring-[#4096ff]/50">
                  <input
                    type="text"
                    value={chatQuery}
                    onChange={e => setChatQuery(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void handleSendMessage()
                      }
                    }}
                    placeholder="问点什么..."
                    className="flex-1 bg-transparent text-sm text-gray-700 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendMessage()}
                    disabled={isChatting || !chatQuery.trim()}
                    className="rounded-lg bg-blue-600 px-3 py-2 text-white transition-colors duration-150 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:cursor-not-allowed disabled:bg-gray-300"
                  >
                    <Send size={14} />
                  </button>
                </div>
              </div>
            </motion.aside>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}
