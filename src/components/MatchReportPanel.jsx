import React from 'react'
import clsx from 'clsx'
import { ArrowLeftRight, CircleDot, Info } from 'lucide-react'
import ClubBadge from './ClubBadge.jsx'
import { Chip, Empty, Panel, SectionHead } from './ui.jsx'
import { dateLong, ratingTone } from '../lib/format.js'

function SheetRow({ p, muted }) {
  return (
    <div className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.03]">
      <span className="w-6 text-right text-[10px] text-white/25">{p.number}</span>
      <span className="w-7 text-[9px] text-white/35">{p.position}</span>
      <span className={clsx('min-w-0 flex-1 truncate text-[11.5px]', muted ? 'text-white/50' : 'text-white/75')}>
        {p.name}
        {p.goals > 0 && <span className="ml-1 text-[9.5px] font-bold text-[#c8ff4d]">{'\u26bd'.repeat(Math.min(3, p.goals))}</span>}
        {p.assists > 0 && <span className="ml-1 text-[9px] font-semibold text-[#9fc0ff]">A{p.assists > 1 ? p.assists : ''}</span>}
        {p.red > 0 && <span className="ml-1 rounded bg-rose-500/25 px-1 text-[8px] font-bold text-rose-200">OFF</span>}
        {p.yellow > 0 && p.red === 0 && <span className="ml-1 inline-block h-2 w-1.5 rounded-sm bg-amber-400 align-middle" />}
      </span>
      <span className="w-8 text-right text-[9.5px] text-white/30">{p.minutes != null ? `${p.minutes}'` : ''}</span>
      <span className={clsx('w-7 text-right text-[11px] font-semibold', ratingTone(p.rating))}>{p.rating != null ? p.rating.toFixed(1) : '—'}</span>
    </div>
  )
}

function TeamSheet({ title, short, color1, color2, players, isUser, subs, score, bench = [] }) {
  const starters = players.filter((p) => p.started !== false)
  const cameOn = players.filter((p) => p.started === false)
  return (
    <Panel className={clsx('overflow-hidden', isUser && 'ring-1 ring-electric/30')}>
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <ClubBadge club={{ short, color1, color2 }} size={20} />
          <span className="truncate text-[12.5px] font-semibold">{title}</span>
          {isUser && <Chip tone="electric">You</Chip>}
        </div>
        <span className="display text-[18px] text-white/85">{score}</span>
      </div>
      <div className="scroll-thin max-h-[460px] overflow-y-auto p-2">
        <div className="kicker mb-1 px-2 !text-[8.5px]">Starting XI</div>
        {starters.map((p) => <SheetRow key={p.id} p={p} />)}
        {!starters.length && <div className="px-2 py-6 text-center text-[11px] text-white/30">No player data recorded.</div>}
        {cameOn.length > 0 && (
          <div className="mt-2 border-t border-white/[0.06] pt-2">
            <div className="kicker mb-1 px-2 !text-[8.5px]">Bench · came on</div>
            {cameOn.map((p) => <SheetRow key={p.id} p={p} />)}
          </div>
        )}
        {bench.length > 0 && (
          <div className="mt-2 border-t border-white/[0.06] pt-2">
            <div className="kicker mb-1 px-2 !text-[8.5px]">Bench · unused</div>
            {bench.map((p) => <SheetRow key={p.id} p={{ ...p, minutes: null, rating: null }} muted />)}
          </div>
        )}
        {subs.length > 0 && (
          <div className="mt-2 border-t border-white/[0.06] px-2 pt-2">
            <div className="kicker mb-1 !text-[8.5px]">Substitutions</div>
            {subs.map((s, i) => (
              <div key={i} className="flex items-center gap-1.5 text-[10px] text-white/40">
                <ArrowLeftRight size={9} className="shrink-0 text-[#c9b6ff]" />
                <span className="w-6 shrink-0 text-right text-white/25">{s.minute}'</span>
                <span className="truncate">{s.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  )
}

export default function MatchReportPanel({ fixture, events = [], stats = {}, userClubId }) {
  if (!fixture) return null
  const lineups = stats.lineups || { home: [], away: [] }
  const scorers = (side) => events.filter((e) => e.type === 'goal' && e.club === side)
  const subs = (side) => events.filter((e) => e.type === 'sub' && e.club === side)
  const hasLineups = (lineups.home?.length || 0) + (lineups.away?.length || 0) > 0
  const hs = stats.home || {}
  const as = stats.away || {}
  const statRows = [
    ['Possession', hs.poss, as.poss, '%'],
    ['Shots', hs.shots, as.shots, ''],
    ['On target', hs.sot, as.sot, ''],
    ['Expected goals', Number(hs.xg || 0).toFixed(2), Number(as.xg || 0).toFixed(2), ''],
    ['Fouls', hs.fouls, as.fouls, ''],
    ['Yellow cards', hs.yellow, as.yellow, ''],
  ]

  return (
    <div className="space-y-4">
      <Panel className="overflow-hidden">
        <div className="relative px-4 py-5 sm:px-8"
          style={{ background: `radial-gradient(60% 130% at 0% 0%, ${fixture.home_color}26, transparent 55%), radial-gradient(60% 130% at 100% 0%, ${fixture.away_color}26, transparent 55%)` }}>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-8">
            <div className="flex flex-col items-center text-center">
              <ClubBadge club={{ short: fixture.home_short, color1: fixture.home_color }} size={54} glow />
              <div className="display mt-2 text-[16px] leading-none sm:text-[20px]">{fixture.home_short}</div>
            </div>
            <div className="text-center">
              <div className="display text-[46px] leading-none tracking-tight sm:text-[58px]">
                {fixture.home_goals} <span className="text-white/25">–</span> {fixture.away_goals}
              </div>
              <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-white/40">Full time</div>
            </div>
            <div className="flex flex-col items-center text-center">
              <ClubBadge club={{ short: fixture.away_short, color1: fixture.away_color }} size={54} glow />
              <div className="display mt-2 text-[16px] leading-none sm:text-[20px]">{fixture.away_short}</div>
            </div>
          </div>
          <div className="mt-3 text-center text-[10.5px] text-white/35">
            {fixture.competition} · {dateLong(fixture.date)}{fixture.attendance ? ` · ${fixture.attendance.toLocaleString()} attendance` : ''}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        {['home', 'away'].map((side) => (
          <Panel key={side} className="p-4">
            <SectionHead kicker="Goals" title={`${side === 'home' ? fixture.home_short : fixture.away_short} scorers`} />
            <div className="mt-2 space-y-1">
              {scorers(side).map((g, i) => (
                <div key={i} className="flex items-center gap-2 text-[11.5px] text-white/70">
                  <CircleDot size={11} className="shrink-0 text-[#c8ff4d]" />
                  <span className="w-7 text-right text-[10px] text-white/30">{g.minute}'</span>
                  <span className="min-w-0 flex-1 truncate">{g.playerName}</span>
                  {g.assistName && <span className="shrink-0 text-[9.5px] text-white/30">assist {g.assistName}</span>}
                </div>
              ))}
              {!scorers(side).length && <div className="text-[11px] text-white/30">No goals.</div>}
            </div>
          </Panel>
        ))}
      </div>

      <Panel className="p-4">
        <SectionHead kicker="Match" title="Team statistics" />
        <div className="mt-3 space-y-3">
          {statRows.map(([label, h, a, suffix]) => {
            const hn = Number(h) || 0
            const an = Number(a) || 0
            const total = hn + an || 1
            return (
              <div key={label}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="w-12 font-semibold text-white/80">{h}{suffix}</span>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-white/30">{label}</span>
                  <span className="w-12 text-right font-semibold text-white/80">{a}{suffix}</span>
                </div>
                <div className="flex h-1.5 gap-1 overflow-hidden rounded-full">
                  <div className="rounded-full bg-gradient-to-r from-[#3d7bff] to-[#7c9dff]" style={{ width: `${(hn / total) * 100}%` }} />
                  <div className="rounded-full bg-gradient-to-r from-[#a78bfa] to-[#8b5cf6]" style={{ width: `${(an / total) * 100}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </Panel>

      {hasLineups ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <TeamSheet title={fixture.home_name} short={fixture.home_short} color1={fixture.home_color} color2={fixture.home_color2}
            players={lineups.home} bench={stats.bench?.home || []} subs={subs('home')} score={fixture.home_goals} isUser={fixture.home_id === userClubId} />
          <TeamSheet title={fixture.away_name} short={fixture.away_short} color1={fixture.away_color} color2={fixture.away_color2}
            players={lineups.away} bench={stats.bench?.away || []} subs={subs('away')} score={fixture.away_goals} isUser={fixture.away_id === userClubId} />
        </div>
      ) : (
        <Panel>
          <Empty icon={Info} title="No player ratings stored" text="This match was played before detailed player ratings were recorded." />
        </Panel>
      )}
    </div>
  )
}
