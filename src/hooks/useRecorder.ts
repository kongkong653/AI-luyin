import { useEffect, useRef } from 'react'
import { AppStatus } from '../types'

type SaveResult = { success: boolean; filePath: string }

export type GeneratedFiles = { summaryPath: string; transcriptPath: string }

export type ProcessFinishPayload = { ok: boolean; error?: string }

export default function useRecorder(
  status: AppStatus,
  setStatus: (s: AppStatus) => void,
  outputDir?: string,
  scenarioValue: string = '通用会议',
  customScenario: string = '',
  focusKeywords: string = '',
  languagePref: string = '纯中文',
  onGeneratedFiles?: (files: GeneratedFiles) => void,
  onProcessFinished?: (p: ProcessFinishPayload) => void,
) {
  const onGeneratedFilesRef = useRef(onGeneratedFiles)
  onGeneratedFilesRef.current = onGeneratedFiles
  const onProcessFinishedRef = useRef(onProcessFinished)
  onProcessFinishedRef.current = onProcessFinished
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const stoppingRef = useRef(false)

  useEffect(() => {
    // Start recording when entering RECORDING.
    if (status !== AppStatus.RECORDING) return
    // Only init/start when we don't yet have a recorder instance.
    // This keeps pause/resume from accidentally destroying chunks/stream.
    if (recorderRef.current) return

    let cancelled = false

    ;(async () => {
      try {
        // Starting a brand new session.
        stoppingRef.current = false
        chunksRef.current = []

        streamRef.current?.getTracks().forEach((t: MediaStreamTrack) => t.stop())
        streamRef.current = null
        recorderRef.current?.stop()
        recorderRef.current = null

        // Capture system/desktop audio in Electron (recommended path).
        // Uses `navigator.mediaDevices.getDisplayMedia` with main-process
        // `session.setDisplayMediaRequestHandler({ audio: 'loopback' })`.
        const stream = await (navigator.mediaDevices as any).getDisplayMedia({
          audio: true,
          video: true,
        })
        if (cancelled) {
          stream.getTracks().forEach((t: MediaStreamTrack) => t.stop())
          return
        }

        const audioTracks = stream.getAudioTracks()
        if (!audioTracks || audioTracks.length === 0) {
          // Best-effort cleanup: stop/destroy video tracks to avoid background capture.
          stream.getVideoTracks().forEach((track: MediaStreamTrack) => track.stop())
          stream.getTracks().forEach((t: MediaStreamTrack) => t.stop())
          // eslint-disable-next-line no-console
          console.error('[Recorder Error]: 无法捕获系统声音（未找到 AudioTrack）')
          setStatus(AppStatus.ERROR)
          return
        }

        // Keep only the system audio track.
        const systemAudioStream = new MediaStream([audioTracks[0]])
        // Immediately stop/destroy video tracks to avoid screen recording + large files.
        stream.getVideoTracks().forEach((track: MediaStreamTrack) => track.stop())

        streamRef.current = systemAudioStream

        const mimeCandidates = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ]
        const preferredMimeType = mimeCandidates.find(m =>
          typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
        )

        const recorder = new MediaRecorder(
          systemAudioStream,
          preferredMimeType ? { mimeType: preferredMimeType } : undefined,
        )
        recorderRef.current = recorder

        recorder.ondataavailable = ev => {
          if (!ev.data) return
          if (ev.data.size > 0) chunksRef.current.push(ev.data)
        }

        recorder.onerror = ev => {
          // eslint-disable-next-line no-console
          console.error('[recorder] error', ev)
          setStatus(AppStatus.ERROR)
        }

        // Use default start() so the final chunk is emitted on stop.
        // This is generally more reliable than relying on a timeslice in quick-stop UX.
        recorder.start()
      } catch (e) {
        // eslint-disable-next-line no-console
        const err = e as any
        const name = err?.name ?? 'Error'
        const message = err?.message ?? String(err)
        console.error('[Recorder Error]:', name, message)

        if (name === 'NotAllowedError') {
          console.error('[Recorder Error]: 桌面音频捕获被拒绝（Permission denied）')
          console.error('[Recorder Error]: 可能需要先允许“屏幕共享/桌面录制/音频捕获”权限，然后重试')
        } else if (name === 'NotFoundError') {
          console.error('[Recorder Error]: 找不到桌面捕获源或无法获取音频轨道（请检查是否有可共享的屏幕/窗口）')
        }

        // eslint-disable-next-line no-console
        console.error('[Recorder Error]: 无法捕获系统声音（无法建立 desktop 音频流）')
        setStatus(AppStatus.ERROR)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [status, setStatus])

  useEffect(() => {
    const recorder = recorderRef.current
    if (!recorder) return

    // MediaRecorder supports pause/resume; keep stream and recorder alive.
    if (status === AppStatus.PAUSED) {
      if (recorder.state === 'recording') recorder.pause()
      return
    }

    if (status === AppStatus.RECORDING) {
      if (recorder.state === 'paused') recorder.resume()
      return
    }
  }, [status])

  useEffect(() => {
    // Stop recording when entering PROCESSING (user clicked stop).
    if (status !== AppStatus.PROCESSING) return
    if (stoppingRef.current) return

    stoppingRef.current = true

    const stopAndSave = async () => {
      try {
        // In case user stops very quickly, MediaRecorder/getUserMedia may still be initializing.
        // Wait briefly for recorder to become available.
        const deadline = Date.now() + 3000
        while (!recorderRef.current && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 80))
        }

        const recorder = recorderRef.current
        if (!recorder) {
          onProcessFinishedRef.current?.({ ok: false, error: '录音器未就绪，请稍后重试。' })
          setStatus(AppStatus.ERROR)
          stoppingRef.current = false
          return
        }

        await new Promise<void>(resolve => {
          recorder.onstop = () => resolve()
          if (recorder.state !== 'inactive') recorder.stop()
          else resolve()
        })

        // `dataavailable` may arrive slightly after `onstop`.
        await new Promise(resolve => setTimeout(resolve, 250))

        const chunks = chunksRef.current
        if (!chunks || chunks.length === 0) {
          // eslint-disable-next-line no-console
          console.error('[audio] empty chunks, likely stopped too early')
          onProcessFinishedRef.current?.({ ok: false, error: '录音过短或未采集到数据，请重试。' })
          setStatus(AppStatus.ERROR)
          return
        }
        const mimeType = recorder.mimeType || 'audio/webm'
        const blob = new Blob(chunks, { type: mimeType })
        const buffer = await blob.arrayBuffer()

        const api = window.electronAPI
        if (!api) {
          onProcessFinishedRef.current?.({ ok: false, error: 'Electron API 不可用。' })
          setStatus(AppStatus.ERROR)
          return
        }

        const result: SaveResult = await api
          .saveAudioRecord(buffer, outputDir)
          .catch(() => ({
            success: false,
            filePath: '',
          }))

        // Stop tracks to release mic.
        streamRef.current?.getTracks().forEach(t => t.stop())
        streamRef.current = null
        recorderRef.current = null
        stoppingRef.current = false

        if (result?.success && result.filePath) {
          // eslint-disable-next-line no-console
          console.log('[audio] saved to', result.filePath)
          // 保持在 PROCESSING 状态，继续调用 AI 处理
          try {
            const aiResult = await api.processAudio(
              result.filePath,
              scenarioValue,
              customScenario,
              focusKeywords,
              languagePref,
            )
            if (aiResult?.success && aiResult.summaryPath) {
              const summaryPath = aiResult.summaryPath
              const transcriptPath =
                aiResult.transcriptPath ||
                summaryPath.replace(/_纪要\.md$/i, '_对话全文.md')
              // eslint-disable-next-line no-console
              console.log(
                '[ai] processed successfully, summary saved at',
                summaryPath,
                'transcript:',
                transcriptPath,
              )
              onGeneratedFilesRef.current?.({
                summaryPath,
                transcriptPath,
              })
              onProcessFinishedRef.current?.({ ok: true })
              setStatus(AppStatus.SUCCESS)
            } else {
              // eslint-disable-next-line no-console
              console.error('[ai] process failed')
              const msg =
                typeof aiResult?.error === 'string' && aiResult.error.trim()
                  ? aiResult.error
                  : 'AI 处理失败'
              onProcessFinishedRef.current?.({ ok: false, error: msg })
              setStatus(AppStatus.ERROR)
            }
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error('[ai] processAudio failed', err)
            onProcessFinishedRef.current?.({ ok: false, error: String(err) })
            setStatus(AppStatus.ERROR)
          }
        } else {
          onProcessFinishedRef.current?.({ ok: false, error: '保存录音文件失败。' })
          setStatus(AppStatus.ERROR)
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('[recorder] stop/save failed', e)
        stoppingRef.current = false
        onProcessFinishedRef.current?.({ ok: false, error: String(e) })
        setStatus(AppStatus.ERROR)
      }
    }

    void stopAndSave()
  }, [status, setStatus, outputDir, scenarioValue, customScenario, focusKeywords, languagePref])

  useEffect(() => {
    // Final cleanup on unmount.
    return () => {
      try {
        recorderRef.current?.stop()
      } catch {
        // ignore
      }
      try {
        streamRef.current?.getTracks().forEach(t => t.stop())
      } catch {
        // ignore
      }
    }
  }, [])
}

