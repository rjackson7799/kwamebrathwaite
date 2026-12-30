'use client'

import { useRef } from 'react'
import { tidyFrame, type Box, type PhotoFrame } from '@/lib/newsletter/instagram'
import { HEIGHT, WIDTH } from './instagramCanvas'

interface Props {
  box: Box
  area: Box
  frame: PhotoFrame
  onDrag: (frame: PhotoFrame) => void
  /** Null when the drag was cancelled or nothing moved. */
  onDrop: (frame: PhotoFrame | null) => void
}

interface Drag {
  pointer: number
  resize: boolean
  x: number
  y: number
  frame: PhotoFrame
  box: Box
  next: PhotoFrame | null
}

const CORNERS = [
  'left-0 top-0 cursor-nwse-resize', 'right-0 top-0 cursor-nesw-resize',
  'left-0 bottom-0 cursor-nesw-resize', 'right-0 bottom-0 cursor-nwse-resize',
]

/** Lies over the drawn slide. The sliders beside it do the same for keyboards and screen readers. */
export function PhotoHandles({ box, area, frame, onDrag, onDrop }: Props) {
  const layer = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)

  // Only the part of the photo that shows can be grabbed.
  const left = Math.max(box.x, area.x)
  const top = Math.max(box.y, area.y)
  const width = Math.min(box.x + box.w, area.x + area.w) - left
  const height = Math.min(box.y + box.h, area.y + area.h) - top

  /** The pointer's place in slide pixels. */
  const at = (e: React.PointerEvent) => {
    const rect = layer.current!.getBoundingClientRect()
    return { x: ((e.clientX - rect.left) / rect.width) * WIDTH, y: ((e.clientY - rect.top) / rect.height) * HEIGHT }
  }

  function start(e: React.PointerEvent, resize: boolean) {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointer: e.pointerId, resize, ...at(e), frame, box, next: null }
  }

  function move(e: React.PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    e.stopPropagation()
    const now = at(e)
    if (d.resize) {
      const center = { x: d.box.x + d.box.w / 2, y: d.box.y + d.box.h / 2 }
      const reach = (p: { x: number; y: number }) => Math.hypot(p.x - center.x, p.y - center.y)
      d.next = tidyFrame({ ...d.frame, zoom: d.frame.zoom * (reach(now) / Math.max(reach(d), 1)) })
    } else {
      d.next = tidyFrame({
        ...d.frame,
        x: d.frame.x + (now.x - d.x) / (area.w / 2),
        y: d.frame.y + (now.y - d.y) / (area.h / 2),
      })
    }
    onDrag(d.next)
  }

  function end(e: React.PointerEvent, keep: boolean) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    e.stopPropagation()
    drag.current = null
    onDrop(keep ? d.next : null)
  }

  const events = (resize: boolean) => ({
    onPointerDown: (e: React.PointerEvent) => start(e, resize),
    onPointerMove: move,
    onPointerUp: (e: React.PointerEvent) => end(e, true),
    onPointerCancel: (e: React.PointerEvent) => end(e, false),
  })

  return (
    <div ref={layer} aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
      <div
        {...events(false)} data-photo-handle="move"
        className="absolute pointer-events-auto touch-none cursor-move outline-dashed outline-1 -outline-offset-1 outline-gray-400"
        style={{
          left: `${(left / WIDTH) * 100}%`, top: `${(top / HEIGHT) * 100}%`,
          width: `${(width / WIDTH) * 100}%`, height: `${(height / HEIGHT) * 100}%`,
        }}
      >
        {CORNERS.map((corner) => (
          <span key={corner} {...events(true)} data-photo-handle="resize" className={`absolute touch-none p-1.5 ${corner}`}>
            <span className="block h-3 w-3 border border-black bg-white" />
          </span>
        ))}
      </div>
    </div>
  )
}
