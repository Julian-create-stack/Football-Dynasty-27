import React, { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Play, Pause } from 'lucide-react'

// A watching manager sees the play build: possession, pressure, the attempt,
// the outcome. Lines arrive on their own timer so nothing is cut in half, and
// the match clock keeps running behind them unless the manager pauses.
const TONE = {
  goal: 'text-[#c8ff4d]',
  shootout: 'text-[#c8ff4d]',
  penalty: 'text-amber-300',
  red: 'text-rose-300',
  yellow: 'text-amber-300',
  save: 'text-[#9fc0ff]',
  corner: 'text-[#c9b6ff]',
  foul: 'text-white/50',
  crowd: 'text-white/35',
  added: 'text-white/50',
  buildup: 'text-white/45',
  shot: 'text-white/55',
  injury: 'text-rose-300',
  sub: 'text-[#c9b6ff]',
  kickoff: 'text-white/45',
  ht: 'text-white/60',
  ft: 'text-white',
}
const LOUD = new Set(['goal', 'red', 'penalty', 'yellow'])

export default function LiveTicker({ events = [], minute = 0, paused, onToggle }) {
  const total = events.length
  const [cursor, setCursor] = useState(total)

  useEffect(() => { if (total < cursor) setCursor(total) }, [total, cursor])

  // Pausing stops the clock and the commentary together: anything already
  // played out is shown so the paused minute and the last line agree.
  useEffect(() => { if (paused && cursor < total) setCursor(total) }, [paused, total, cursor])

  useEffect(() => {
    if (paused || cursor >= total) return
    // Fall behind badly (fast forward) and the ticker catches up instead of
    // queueing every line forever.
    const behind = total - cursor
    const t = setTimeout(() => setCursor((c) => (total - c > 6 ? total - 1 : c + 1)), behind > 6 ? 0 : 1100)
    return () => clearTimeout(t)
  }, [cursor, total, paused])

  const shown = events.slice(Math.max(0, cursor - 3), Math.max(1, cursor))

  return (
    <div className={clsx('relative overflow-hidden rounded-2xl border bg-[#080d18]/92 backdrop-blur-xl',
      paused ? 'border-amber-400/35' : 'border-white/[0.08]')}>
      <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-3 py-2">
        <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em]',
          paused ? 'bg-amber-400 text-black' : 'bg-lime text-black')}>
          {!paused && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-black/60" />}
          {paused ? `Paused · ${minute}'` : `${minute}'`}
        </span>
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.18em] text-white/30">Live commentary</span>
        <button onClick={onToggle}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10.5px] font-semibold text-white/70 transition hover:bg-white/10 hover:text-white">
          {paused ? <Play size={11} /> : <Pause size={11} />}
          {paused ? 'Resume' : 'Pause'}
        </button>
      </div>

      <div className="min-h-[92px] space-y-1.5 px-4 py-3">
        {shown.length === 0 && <div className="py-4 text-center text-[11.5px] text-white/25">Awaiting kick-off…</div>}
        {shown.map((e, i) => {
          const newest = i === shown.length - 1
          return (
            <div key={`${e.minute}-${i}-${e.text?.slice(0, 8)}`}
              className={clsx('flex items-start gap-2 text-[12.5px] leading-snug', newest ? 'opacity-100' : 'opacity-35')}>
              <span className="mt-0.5 w-6 shrink-0 text-right text-[9.5px] font-semibold text-white/25">{e.minute}'</span>
              <span className={clsx(TONE[e.type] || 'text-white/55', newest && LOUD.has(e.type) && 'font-semibold')}>{e.text}</span>
            </div>
          )
        })}
      </div>

      {paused && (
        <div className="border-t border-white/[0.06] px-4 py-1.5 text-[10px] text-white/30">
          Clock stopped at {minute}' — check the stats and ratings, then resume.
        </div>
      )}
    </div>
  )
}
