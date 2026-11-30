import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { CalendarDays, ChevronRight, Swords, Trophy } from 'lucide-react'
import { api } from '../api.js'
import { useGame } from '../store.jsx'
import ClubBadge from '../components/ClubBadge.jsx'
import { Chip, Empty, Panel, Select, Spinner, Tabs } from '../components/ui.jsx'
import { dateShort } from '../lib/format.js'

const ROUND_LABEL = { R32: 'Round of 32', R16: 'Round of 16', QF: 'Quarter-final', SF: 'Semi-final', F: 'Final' }
const roundLabel = (r) => ROUND_LABEL[r] || (r?.startsWith?.('MD') ? `Matchday ${r.slice(2)}` : r || 'Fixture')

export default function Fixtures() {
  const { game, notify } = useGame()
  const navigate = useNavigate()
  const [comp, setComp] = useState(game?.league?.id || 'premier-league')
  const [view, setView] = useState('all')
  const [mine, setMine] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    const params = new URLSearchParams({ comp })
    if (mine && game?.club?.id) params.set('club', game.club.id)
    api.get(`/fixtures?${params}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'))
      .finally(() => setLoading(false))
  }, [comp, mine])

  const fixtures = useMemo(
    () => (data?.fixtures || []).filter((f) => (view === 'all' ? true : view === 'results' ? f.played : !f.played)),
    [data, view],
  )

  const groups = useMemo(() => {
    const map = new Map()
    for (const f of fixtures) {
      const key = f.round || 'Fixture'
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(f)
    }
    return [...map.entries()]
  }, [fixtures])

  const comps = data?.competitions || []
  const leagues = comps.filter((c) => c.kind === 'league' && c.tier === 1)
  const cups = comps.filter((c) => c.kind === 'cup')
  const europe = comps.filter((c) => c.kind === 'europe')
  const playedCount = (data?.fixtures || []).filter((f) => f.played).length
  const userClubId = game?.club?.id

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kicker mb-1.5">Fixtures</div>
          <h1 className="display text-[34px] leading-none sm:text-[40px]">Every match</h1>
          <p className="mt-1.5 text-[12px] text-white/40">All fixtures in the competition, including matches between AI clubs. Open any completed match for its full report.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip><CalendarDays size={11} /> {playedCount} played</Chip>
          <Chip tone="electric"><Trophy size={11} /> {(data?.fixtures || []).length} fixtures</Chip>
        </div>
      </div>

      <Panel className="flex flex-wrap items-center gap-3 p-3">
        <Select className="!w-auto min-w-[230px]" value={comp} onChange={(e) => setComp(e.target.value)}>
          <optgroup label="Leagues">{leagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          <optgroup label="Domestic cups">{cups.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          <optgroup label="Europe">{europe.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
        </Select>
        <Tabs size="sm" tabs={[{ key: 'all', label: 'All' }, { key: 'results', label: 'Results' }, { key: 'upcoming', label: 'Upcoming' }]} value={view} onChange={setView} />
        <button onClick={() => setMine((m) => !m)}
          className={clsx('ml-auto rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition',
            mine ? 'border-electric/50 bg-electric/12 text-white' : 'border-white/[0.07] bg-white/[0.02] text-white/40 hover:text-white/70')}>
          My club only
        </button>
      </Panel>

      {loading && !data ? <Spinner label="Loading fixtures" /> : null}

      {!loading && !fixtures.length && (
        <Panel><Empty icon={Swords} title="No fixtures to show" text="Nothing matches this filter yet. Try another competition or view." /></Panel>
      )}

      <div className="space-y-3">
        {groups.map(([round, list]) => (
          <Panel key={round} className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
              <span className="display text-[16px]">{roundLabel(round)}</span>
              <span className="text-[10px] text-white/30">{list[0]?.date ? dateShort(list[0].date) : ''}</span>
            </div>
            <div className="divide-y divide-white/[0.04]">
              {list.map((f) => {
                const isMine = f.homeId === userClubId || f.awayId === userClubId
                return (
                  <button key={f.id} disabled={!f.played}
                    onClick={() => navigate(`/report/${f.id}`)}
                    className={clsx('flex w-full items-center gap-2 px-3 py-2 text-left transition sm:gap-3',
                      f.played ? 'hover:bg-white/[0.04]' : 'cursor-default', isMine && 'bg-electric/[0.06]')}>
                    <span className="hidden w-14 shrink-0 text-[10px] text-white/30 sm:block">{dateShort(f.date)}</span>
                    <span className="flex min-w-0 flex-1 items-center justify-end gap-2">
                      <span className={clsx('truncate text-right text-[12px]', f.played && f.homeGoals > f.awayGoals ? 'font-semibold text-white' : 'text-white/65')}>{f.homeName}</span>
                      <ClubBadge club={{ short: f.homeShort, color1: f.homeColor }} size={17} />
                    </span>
                    <span className="w-[64px] shrink-0 text-center">
                      {f.played
                        ? <span className="display text-[14px] text-white/85">{f.homeGoals} – {f.awayGoals}</span>
                        : <span className="text-[9.5px] uppercase tracking-[0.12em] text-white/25">vs</span>}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <ClubBadge club={{ short: f.awayShort, color1: f.awayColor }} size={17} />
                      <span className={clsx('truncate text-[12px]', f.played && f.awayGoals > f.homeGoals ? 'font-semibold text-white' : 'text-white/65')}>{f.awayName}</span>
                    </span>
                    {f.played
                      ? <ChevronRight size={13} className="shrink-0 text-white/25" />
                      : <span className="hidden shrink-0 text-[9px] uppercase tracking-[0.1em] text-white/20 sm:block">Upcoming</span>}
                  </button>
                )
              })}
            </div>
          </Panel>
        ))}
      </div>
    </div>
  )
}
