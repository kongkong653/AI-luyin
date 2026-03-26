import { contextBridge, ipcRenderer, webUtils } from 'electron'

// Secure API surface exposed to the renderer.
// Keep this minimal: no raw ipcRenderer leakage.
contextBridge.exposeInMainWorld('electronAPI', {
  saveAudioRecord(
    buffer: ArrayBuffer,
    targetDirectory?: string,
  ): Promise<{ success: boolean; filePath: string }> {
    return ipcRenderer.invoke('save-audio-record', buffer, targetDirectory)
  },

  selectOutputDirectory(): Promise<string> {
    return ipcRenderer.invoke('select-output-dir')
  },

  selectLocalMediaFile(): Promise<string> {
    return ipcRenderer.invoke('select-local-media-file')
  },

  getFilePath(file: File): string {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },

  processAudio(
    audioPath: string,
    category: string,
    customContext: string,
    focusKeywords: string = '',
    languagePref: string,
  ): Promise<{
    success: boolean
    summaryPath: string
    transcriptPath: string
    error?: string
  }> {
    return ipcRenderer.invoke(
      'process-audio',
      audioPath,
      category,
      customContext,
      focusKeywords,
      languagePref,
    )
  },

  processLocalFile(
    filePath: string,
    category: string,
    customContext: string,
    focusKeywords: string,
    languagePref: string,
    keepExtractedAudio: boolean = false,
  ): Promise<{
    success: boolean
    summaryPath: string
    transcriptPath: string
    error?: string
  }> {
    return ipcRenderer.invoke(
      'process-local-file',
      filePath,
      category,
      customContext,
      focusKeywords,
      languagePref,
      keepExtractedAudio,
    )
  },

  readFile(filePath: string): Promise<string> {
    return ipcRenderer.invoke('read-file', filePath)
  },

  writeFile(filePath: string, content: string): Promise<{ success: boolean; message?: string }> {
    return ipcRenderer.invoke('write-file', filePath, content)
  },

  deleteFile(filePath: string): Promise<{ success: boolean; message?: string }> {
    return ipcRenderer.invoke('delete-file', filePath)
  },

  getHistoryFiles(outputDir: string): Promise<
    { name: string; path: string; category: string; mtime: number }[]
  > {
    return ipcRenderer.invoke('get-history-files', outputDir)
  },

  searchHistory(
    outputDir: string,
    keyword: string,
  ): Promise<{ name: string; path: string; category: string; mtime: number }[]> {
    return ipcRenderer.invoke('search-history', outputDir, keyword)
  },

  onHotkeyAction(
    handler: (action: 'togglePause' | 'stopProcess') => void,
  ): () => void {
    const channel = 'app-hotkey-action'
    const listener = (_event: unknown, action: 'togglePause' | 'stopProcess') => {
      handler(action)
    }
    ipcRenderer.on(channel, listener)
    return () => {
      ipcRenderer.removeListener(channel, listener)
    }
  },

  onSummaryStream(callback: (text: string) => void): () => void {
    const channel = 'summary-stream-data'
    const listener = (_event: unknown, text: string) => {
      callback(text)
    }
    ipcRenderer.on(channel, listener)
    return () => {
      ipcRenderer.removeListener(channel, listener)
    }
  },

  onSummaryStreamEnd(
    callback: (paths: { summaryPath: string; transcriptPath: string }) => void,
  ): () => void {
    const channel = 'summary-stream-end'
    const listener = (_event: unknown, paths: { summaryPath: string; transcriptPath: string }) => {
      callback(paths)
    }
    ipcRenderer.on(channel, listener)
    return () => {
      ipcRenderer.removeListener(channel, listener)
    }
  },

  exportTasks(
    payload: any,
  ): Promise<{ success: boolean; message: string }> {
    return ipcRenderer.invoke('export-tasks', payload)
  },

  hideWindow(): Promise<{ success: boolean; message: string }> {
    return ipcRenderer.invoke('hide-window')
  },

  minimizeWindow(): Promise<{ success: boolean; message?: string }> {
    return ipcRenderer.invoke('window-minimize')
  },

  toggleMaximize(): Promise<{ success: boolean; message?: string }> {
    return ipcRenderer.invoke('window-toggle-maximize')
  },

  closeWindow(): Promise<{ success: boolean; message?: string }> {
    return ipcRenderer.invoke('window-close')
  },

  chatMeeting(transcript: string, question: string): Promise<string> {
    return ipcRenderer.invoke('chat-meeting', transcript, question)
  },

  generateMindmap(summary: string): Promise<string> {
    return ipcRenderer.invoke('generate-mindmap', summary)
  },

  getConfig(): Promise<{ apiKey: string }> {
    return ipcRenderer.invoke('get-config')
  },

  saveConfig(config: { apiKey?: string }): Promise<{ success: boolean; message?: string }> {
    return ipcRenderer.invoke('save-config', config)
  },

  exportLogs(opts?: { directory?: string; filename?: string }): Promise<{ success: boolean; path?: string; message?: string }> {
    return ipcRenderer.invoke('export-logs', opts)
  },
})

