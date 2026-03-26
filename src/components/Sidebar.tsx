import React, { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { BookOpenText, FileText, FolderOpen, Search, Settings, Tag } from 'lucide-react'

export type HistoryFileItem = {
  name: string
  path: string
  category: string
  mtime: number
}

type Props = {
  outputDir: string
  onSelectFile: (path: string) => void
  onOpenSettings?: () => void
  selectedPath?: string | null
  refreshKey?: number
}

export default function Sidebar({
  outputDir,
  onSelectFile,
  onOpenSettings,
  selectedPath,
  refreshKey = 0,
}: Props) {
  const [items, setItems] = useState<HistoryFileItem[]>([])
  const [loading, setLoading] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<HistoryFileItem[] | null>(null)
  const [isSearching, setIsSearching] = useState(false)

  useEffect(() => {
    const api = window.electronAPI
    if (!api?.getHistoryFiles || !outputDir.trim()) {
      setItems([])
      return
    }
    let cancelled = false
    setLoading(true)
    void api
      .getHistoryFiles(outputDir)
      .then(list => {
        if (!cancelled) setItems(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        if (!cancelled) setItems([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [outputDir, refreshKey])

  useEffect(() => {
    const q = searchQuery.trim()
    if (!q) {
      setSearchResults(null)
      setIsSearching(false)
      return
    }
    if (!outputDir.trim()) {
      setSearchResults(null)
      setIsSearching(false)
      return
    }

    let cancelled = false
    setIsSearching(true)
    const timer = window.setTimeout(() => {
      const api = window.electronAPI
      if (!api?.searchHistory) {
        if (!cancelled) {
          setSearchResults([])
          setIsSearching(false)
        }
        return
      }

      api
        .searchHistory(outputDir, q)
        .then(list => {
          if (cancelled) return
          setSearchResults(Array.isArray(list) ? list : [])
        })
        .catch(() => {
          if (cancelled) return
          setSearchResults([])
        })
        .finally(() => {
          if (cancelled) return
          setIsSearching(false)
        })
    }, 300)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [searchQuery, outputDir])

  const byCategory = useMemo(() => {
    const m = new Map<string, HistoryFileItem[]>()
    for (const it of items) {
      const key = it.category || '未分类'
      const arr = m.get(key) ?? []
      arr.push(it)
      m.set(key, arr)
    }
    for (const arr of m.values()) {
      arr.sort((a, b) => b.mtime - a.mtime)
    }
    return [...m.entries()].sort((a, b) => {
      if (a[0] === '总目录' && b[0] !== '总目录') return -1
      if (a[0] !== '总目录' && b[0] === '总目录') return 1
      return a[0].localeCompare(b[0], 'zh-CN')
    })
  }, [items])

  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

  const q = searchQuery.trim()

  return (
    <motion.aside
      initial={false}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, ease: 'easeInOut' }}
      className="flex flex-col w-full h-full min-w-0 bg-[#F9FAFB]"
      style={noDrag}
    >
      <div className="shrink-0 flex items-center gap-2 px-3 py-4">
        <BookOpenText size={18} className="shrink-0 text-blue-500" />
        <div className="min-w-0 overflow-hidden transition-all duration-200">
          <div className="truncate whitespace-nowrap text-xs uppercase tracking-wider text-gray-500">知识库</div>
          <div className="mt-0.5 truncate whitespace-nowrap text-sm font-semibold text-gray-800">历史记录</div>
        </div>
      </div>

      <div className="shrink-0 p-4 pt-2 transition-all duration-200">
        <div className="flex items-center gap-2">
          <Search size={16} className="text-gray-400" />
          <input
            type="text"
            placeholder="搜索纪要全文..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto px-2.5 py-2.5">
        <AnimatePresence mode="wait">
          {q ? (
            <motion.div
              key="search"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="space-y-2"
            >
              {!outputDir.trim() ? (
                <p className="flex items-center gap-2 px-1 text-xs leading-relaxed text-gray-500">
                  <FolderOpen size={14} className="text-gray-500" />
                  请先选择保存目录后再进行全文检索。
                </p>
              ) : isSearching ? (
                <p className="px-1 text-xs text-gray-500">搜索中…</p>
              ) : searchResults && searchResults.length > 0 ? (
                <ul className="list-none m-0 p-0 space-y-1">
                  {searchResults.map((f, index) => {
                    const active = selectedPath === f.path
                    return (
                      <motion.li
                        key={f.path}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{
                          delay: index * 0.05,
                          duration: 0.25,
                          ease: 'easeOut',
                        }}
                      >
                        <motion.button
                          type="button"
                          onClick={() => onSelectFile(f.path)}
                          whileHover={{ x: 2 }}
                          whileTap={{ scale: 0.99 }}
                          className={[
                            'px-3 py-2 text-sm text-gray-700 rounded-md hover:bg-gray-100 cursor-pointer mb-1 transition-colors w-full text-left',
                            active ? 'bg-gray-100' : '',
                          ].join(' ')}
                          title={f.name}
                        >
                          <div className="flex items-center gap-3">
                            <FileText size={16} className={active ? 'text-gray-700' : 'text-gray-400'} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate whitespace-nowrap text-sm font-medium leading-snug">{f.name}</div>
                            <div className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-gray-500">
                              <Tag size={12} className="shrink-0 opacity-80 text-gray-400" />
                              <span className="truncate whitespace-nowrap">所属分类: {f.category}</span>
                            </div>
                          </div>
                          </div>
                        </motion.button>
                      </motion.li>
                    )
                  })}
                </ul>
              ) : (
                <p className="px-1 text-xs text-gray-500">未找到相关内容</p>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="grouped"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="space-y-3"
            >
              {!outputDir.trim() ? (
                <p className="flex items-center gap-2 px-1 text-xs leading-relaxed text-gray-500">
                  <FolderOpen size={14} className="text-gray-500" />
                  在右侧选择保存目录后，将列出该目录下各分类中的 Markdown 文件。
                </p>
              ) : loading ? (
                <p className="px-1 text-xs text-gray-500">加载中…</p>
              ) : items.length === 0 ? (
                <p className="px-1 text-xs text-gray-500">暂无 .md 记录</p>
              ) : (
                <div className="space-y-3">
                  {byCategory.map(([category, files]) => (
                    <div key={category}>
                      <div
                        className="mb-2 mt-4 truncate whitespace-nowrap px-1.5 text-xs font-bold uppercase tracking-wider text-gray-500"
                        title={category}
                      >
                        {category}
                      </div>
                      <ul className="list-none m-0 p-0 space-y-1">
                        {files.map((f, index) => {
                          const active = selectedPath === f.path
                          return (
                            <motion.li
                              key={f.path}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{
                                delay: index * 0.05,
                                duration: 0.25,
                                ease: 'easeOut',
                              }}
                            >
                              <motion.button
                                type="button"
                                onClick={() => onSelectFile(f.path)}
                                whileHover={{ x: 2 }}
                                whileTap={{ scale: 0.99 }}
                                className={[
                                  'px-3 py-2 text-sm text-gray-700 rounded-md hover:bg-gray-100 cursor-pointer mb-1 transition-colors w-full text-left',
                                  active ? 'bg-gray-100' : '',
                                ].join(' ')}
                                title={f.name}
                              >
                                <div className="flex items-center gap-3">
                                  <FileText size={16} className={active ? 'text-gray-700' : 'text-gray-400'} />
                                  <span className="truncate whitespace-nowrap">{f.name}</span>
                                </div>
                              </motion.button>
                            </motion.li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="shrink-0 border-t border-gray-100 p-3 transition-all duration-200">
        <button
          type="button"
          onClick={() => onOpenSettings?.()}
          className="inline-flex h-10 w-full min-w-0 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 shadow-sm transition-colors duration-150 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
        >
          <Settings size={16} className="shrink-0" />
          <span className="truncate whitespace-nowrap">系统设置</span>
        </button>
      </div>
    </motion.aside>
  )
}
