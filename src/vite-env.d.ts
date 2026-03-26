/// <reference types="vite/client" />

declare global {
  interface ElectronAPI {
    saveAudioRecord(
      buffer: ArrayBuffer,
      targetDirectory?: string,
    ): Promise<{ success: boolean; filePath: string }>

    selectOutputDirectory(): Promise<string>
    selectLocalMediaFile(): Promise<string>
    getFilePath(file: File): string

    processAudio(
      audioPath: string,
      category: string,
      customContext: string,
      focusKeywords: string,
      languagePref: string,
    ): Promise<{
      success: boolean
      summaryPath: string
      transcriptPath: string
      error?: string
    }>

    processLocalFile(
      filePath: string,
      category: string,
      customContext: string,
      focusKeywords: string,
      languagePref: string,
      keepExtractedAudio?: boolean,
    ): Promise<{
      success: boolean
      summaryPath: string
      transcriptPath: string
      error?: string
    }>

    readFile(filePath: string): Promise<string>
    writeFile(filePath: string, content: string): Promise<{ success: boolean; message?: string }>
    deleteFile(filePath: string): Promise<{ success: boolean; message?: string }>

    getHistoryFiles(outputDir: string): Promise<
      { name: string; path: string; category: string; mtime: number }[]
    >

    searchHistory(
      outputDir: string,
      keyword: string,
    ): Promise<{ name: string; path: string; category: string; mtime: number }[]>

    onHotkeyAction(
      handler: (action: 'togglePause' | 'stopProcess') => void,
    ): () => void

    exportTasks(
      payload: {
        tasks: string[]
        platform: 'webhook' | 'notion' | 'feishu' | 'internal-oa'
        config?: any
      },
    ): Promise<{ success: boolean; message: string }>

    onSummaryStream(callback: (text: string) => void): () => void

    onSummaryStreamEnd(
      callback: (paths: { summaryPath: string; transcriptPath: string }) => void,
    ): () => void

    hideWindow(): Promise<{ success: boolean; message: string }>

    minimizeWindow(): Promise<{ success: boolean; message?: string }>
    toggleMaximize(): Promise<{ success: boolean; message?: string }>
    closeWindow(): Promise<{ success: boolean; message?: string }>

    chatMeeting(transcript: string, question: string): Promise<string>

    generateMindmap(summary: string): Promise<string>

    getConfig(): Promise<{ apiKey: string }>
    saveConfig(config: { apiKey?: string }): Promise<{ success: boolean; message?: string }>
    exportLogs(
      opts?: { directory?: string; filename?: string },
    ): Promise<{ success: boolean; path?: string; message?: string }>
  }

  interface Window {
    electronAPI?: ElectronAPI
  }
}

export {}

