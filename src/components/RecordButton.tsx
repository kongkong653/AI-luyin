import { motion, AnimatePresence } from 'framer-motion'
import React, { useMemo } from 'react'
import { Mic, Pause, Play, CheckCircle2 } from 'lucide-react'
import PulseRings from './PulseRings'
import Spinner from './Spinner'
import { AppStatus } from '../types'

function formatTime(ms: number) {
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':')
}

export default function RecordButton({
  status,
  recordMs,
  onClick,
  errorHint,
}: {
  status: AppStatus
  recordMs: number
  onClick: () => void
  /** 最近一次处理失败原因，覆盖默认「录音失败」提示 */
  errorHint?: string | null
}) {
  const isIdle = status === AppStatus.IDLE
  const isRecording = status === AppStatus.RECORDING
  const isPaused = status === AppStatus.PAUSED
  const isProcessing = status === AppStatus.PROCESSING
  const isSuccess = status === AppStatus.SUCCESS
  const isError = status === AppStatus.ERROR
  const disabled = isProcessing

  const timerText = useMemo(() => formatTime(recordMs), [recordMs])

  const outerClasses = [
    'relative',
    'w-[148px] h-[148px]',
    'overflow-visible',
    isIdle ? 'rounded-full' : '',
  ].join(' ')

  const buttonClasses = [
    'w-full h-full',
    'transition-all',
    'flex items-center justify-center',
    disabled ? 'cursor-not-allowed' : 'cursor-pointer',
    isIdle &&
      'rounded-full bg-blue-500 text-white shadow-[0_12px_36px_rgba(59,130,246,0.35)] hover:bg-blue-600 border-none',
    isRecording && 'rounded-[28px] border border-red-300/50 bg-red-50',
    isPaused && 'rounded-[28px] border border-amber-300/50 bg-amber-50',
    isProcessing && 'rounded-[28px] bg-white border border-gray-200',
    isSuccess && 'rounded-full border border-emerald-300/40 bg-emerald-50',
    isError && 'rounded-[28px] border border-red-300/50 bg-red-50',
  ]
    .filter(Boolean)
    .join(' ')

  const icon = (() => {
    if (isRecording) return <Pause size={56} className="text-red-500" />
    if (isPaused) return <Play size={56} className="text-amber-500" />
    if (isProcessing) return null
    if (isSuccess) return <CheckCircle2 size={56} className="text-emerald-500" />
    if (isError) return <Mic size={52} className="text-red-500" />
    return <Mic size={58} className="text-white" />
  })()

  const center = (
    <>
      <AnimatePresence>
        {isRecording && (
          <motion.div
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
        )}
      </AnimatePresence>

      <div className="relative z-10">
        {isProcessing ? <Spinner /> : icon}
      </div>
    </>
  )

  return (
    <div className={outerClasses}>
      <PulseRings active={isRecording} />
      <motion.button
        type="button"
        className={buttonClasses}
        onClick={onClick}
        disabled={disabled}
        whileHover={!disabled ? { scale: 1.05 } : undefined}
        whileTap={{ scale: 0.95 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.2, ease: 'easeInOut' }}
      >
        <motion.div
          animate={{ rotate: isRecording ? 10 : 0 }}
          transition={{ duration: 0.2 }}
        >
          {center}
        </motion.div>
      </motion.button>
        <div className="mt-4 text-center pointer-events-none max-w-md mx-auto">
        <div
          className={`flex min-h-6 items-center justify-center gap-2 font-mono text-sm text-gray-500 ${
            isError && errorHint?.trim() ? 'whitespace-normal break-words px-1 leading-snug' : 'h-6 whitespace-nowrap'
          }`}
        >
          {isIdle ? (
            <Mic size={16} className="text-blue-500 opacity-80" />
          ) : null}
          {isIdle && '点击开始录音'}
          {isRecording && timerText}
          {isPaused && timerText}
          {isProcessing && '正在识别与生成纪要…'}
          {isSuccess && '已生成纪要'}
          {isError && (errorHint?.trim() ? errorHint.trim().slice(0, 200) : '录音失败，请重试')}
        </div>
      </div>
    </div>
  )
}

