import React, { useEffect, useRef } from 'react'
import mermaid from 'mermaid'

mermaid.initialize({
  startOnLoad: false,
  theme: 'default',
  mindmap: { padding: 10 },
})

export const Mermaid: React.FC<{ chart: string }> = ({ chart }) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<string>('')

  useEffect(() => {
    if (!containerRef.current || !chart) return

    containerRef.current.innerHTML = ''
    errorRef.current = ''

    ;(async () => {
      try {
        await mermaid.parse(chart)
        const { svg } = await mermaid.render(`mermaid-svg-${Date.now()}`, chart)
        if (containerRef.current) containerRef.current.innerHTML = svg
      } catch (e: any) {
        const msg = e?.message ?? String(e)
        errorRef.current = msg
        // eslint-disable-next-line no-console
        console.error('Mermaid render error', e)
        if (containerRef.current) {
          containerRef.current.innerHTML = `<div style="color:#ef4444;font-size:12px;white-space:pre-wrap;line-height:1.5;">脑图渲染失败：${msg}</div>`
        }
      }
    })()
  }, [chart])

  return <div ref={containerRef} className="flex justify-center w-full overflow-auto" />
}

