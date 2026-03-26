import React from 'react'
import { AppStatus } from '../types'

function SmallButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="h-9 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm transition-colors duration-150 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#4096ff]/50"
      onClick={onClick}
    >
      {label}
    </button>
  )
}

export default function MockStateSwitch({
  onSet,
}: {
  onSet: (s: AppStatus) => void
}) {
  return (
    <div className="flex justify-center gap-2">
      <SmallButton label="录制" onClick={() => onSet(AppStatus.RECORDING)} />
      <SmallButton label="处理" onClick={() => onSet(AppStatus.PROCESSING)} />
      <SmallButton label="暂停" onClick={() => onSet(AppStatus.PAUSED)} />
      <SmallButton label="完成" onClick={() => onSet(AppStatus.SUCCESS)} />
    </div>
  )
}

