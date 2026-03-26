import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Eye, EyeOff, Key, X } from 'lucide-react'

type Props = {
  isOpen: boolean
  onClose: () => void
}

export default function SettingsModal({ isOpen, onClose }: Props) {
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    void window.electronAPI?.getConfig?.().then(cfg => {
      setApiKey(cfg?.apiKey || '')
    })
  }, [isOpen])

  const handleSave = async () => {
    setIsSaving(true)
    const result = await window.electronAPI?.saveConfig?.({ apiKey: apiKey.trim() })
    setIsSaving(false)
    if (result?.success) {
      window.alert('设置保存成功！')
      onClose()
      return
    }
    window.alert(`保存失败: ${result?.message || '未知错误'}`)
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-sm p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[520px] overflow-hidden rounded-xl bg-white border border-gray-100 shadow-sm"
          >
            <div className="flex items-center justify-between border-b border-gray-100 bg-white px-6 py-4">
              <h2 className="flex items-center gap-2 text-xl font-semibold leading-none text-gray-800">
                ⚙️ 系统设置
              </h2>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
              >
                <X size={20} />
              </button>
            </div>

            <div className="px-6 py-5 space-y-3">
              <label className="block text-base font-medium text-gray-700 mb-2 flex items-center gap-2">
                <Key size={16} className="text-blue-500" />
                API Key 配置
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(v => !v)}
                  className="absolute right-2 h-7 w-7 inline-flex items-center justify-center rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-xs leading-5 text-gray-500">
                此密钥将存储在本地用户目录中，仅用于调用大模型服务。
              </p>
            </div>

            <div className="flex items-center justify-end gap-4 border-t border-gray-100 bg-white px-6 py-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-lg border border-gray-200 bg-white px-4 text-sm font-medium text-gray-600 shadow-sm transition-colors duration-150 hover:bg-gray-50 hover:text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={isSaving}
                className="h-10 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white shadow-sm transition-colors duration-150 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50 disabled:opacity-50"
              >
                {isSaving ? '保存中...' : '保存设置'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
