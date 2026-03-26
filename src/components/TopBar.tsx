import React from 'react'
import { Minus, Square, X } from 'lucide-react'

export default function TopBar() {
  return (
    <div
      className="flex h-[40px] w-full items-center justify-between border-b border-gray-100 bg-white px-4"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <div className="select-none text-xs font-semibold tracking-wide text-gray-800">
        AI Audio Note Desktop
      </div>

      <div
        className="flex items-center gap-1"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <button
          type="button"
          aria-label="minimize"
          tabIndex={-1}
          onMouseDown={e => e.preventDefault()}
          className="flex h-[28px] w-[36px] items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 active:bg-gray-200 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
          onClick={() => void window.electronAPI?.minimizeWindow?.()}
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          aria-label="maximize"
          tabIndex={-1}
          onMouseDown={e => e.preventDefault()}
          className="flex h-[28px] w-[36px] items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 active:bg-gray-200 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
          onClick={() => void window.electronAPI?.toggleMaximize?.()}
        >
          <Square size={14} />
        </button>
        <button
          type="button"
          aria-label="close"
          tabIndex={-1}
          onMouseDown={e => e.preventDefault()}
          className="flex h-[28px] w-[36px] items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-rose-500 hover:text-white active:bg-rose-600 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
          onClick={() => void window.electronAPI?.closeWindow?.()}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  )
}

