import React from 'react'
import clsx from 'clsx'
import { Panel } from './ui.jsx'

// The shootout the way the manager watched it: every kick in order, the ones
// that went in and the ones that did not.
export default function PenaltyShootout({ pens, events = [], homeShort, awayShort }) {
  if (!pens) return null
  const kicks = events.filter((e) => e.type === 'shootout' && e.playerName)
  const rows = { home: kicks.filter((k) => k.club === 'home'), away: kicks.filter((k) => k.club === 'away') }
  const winner = pens.home === pens.away ? null : pens.home > pens.away ? 'home' : 'away'

  return (
    <Panel className="p-4">
      <div className="flex items-center justify-between">
        <div className="kicker">Penalty shootout</div>
        <div className="display text-[20px] leading-none">
          {pens.home} <span className="text-white/25">–</span> {pens.away}
        </div>
      </div>
      <div className="mt-3 space-y-2">
        {['home', 'away'].map((side) => (
          <div key={side} className="flex items-center gap-2">
            <span className={clsx('w-16 shrink-0 truncate text-[11px] font-semibold', winner === side ? 'text-[#c8ff4d]' : 'text-white/45')}>
              {side === 'home' ? homeShort : awayShort}
            </span>
            <div className="flex flex-wrap gap-1">
              {rows[side].map((k, i) => (
                <span key={i} title={`${k.playerName} — ${k.scored ? 'scored' : 'missed'}`}
                  className={clsx('h-3 w-3 rounded-full', k.scored ? 'bg-[#c8ff4d]' : 'border border-rose-400/70 bg-rose-500/20')} />
              ))}
              {!rows[side].length && <span className="text-[10px] text-white/25">—</span>}
            </div>
            <span className="display ml-auto text-[13px] text-white/70">{pens[side]}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}
