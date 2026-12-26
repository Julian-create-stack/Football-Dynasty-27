import React, { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import {
  GraduationCap, Telescope, MapPin, Users, Check, ArrowUpCircle, Trash2,
  Loader2, UserPlus, Sparkles, CalendarDays, AlertTriangle,
} from 'lucide-react'
import { api } from '../api.js'
import { useGame } from '../store.jsx'
import { Btn, Chip, Empty, Field, Meter, Modal, Panel, Pos, Select, Spinner, Stat, TableWrap, Tabs } from '../components/ui.jsx'
import { money, dateMed, ovrTone } from '../lib/format.js'
import { flagEmoji } from '../lib/nations.js'

function stars(n) {
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n))
}

function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const total = (y * 12) + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

function StarRow({ value, label }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10px] uppercase tracking-[0.12em] text-white/35">{label}</span>
      <span className="text-[12px] tracking-tight text-amber-300">{stars(value)}</span>
    </div>
  )
}

export default function Youth() {
  const { notify, game } = useGame()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('overview')
  const [busy, setBusy] = useState(null)
  const [missionScout, setMissionScout] = useState(null)
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [form, setForm] = useState({ continent: 'Europe', country: 'England', positions: [], months: 3 })

  const load = () => api.get('/youth').then(setData).catch((e) => notify(e.message, 'error'))

  useEffect(() => {
    setLoading(true)
    load().finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (tab !== 'reports' || !data?.unread) return
    api.post('/youth/reports/read').then(() => setData((d) => (d ? { ...d, unread: 0 } : d))).catch(() => {})
  }, [tab, data?.unread])

  const act = async (path, body, message) => {
    setBusy(body?.playerId || body?.scoutId || 'x')
    try {
      const res = await api.post(path, body)
      await load()
      notify(message, 'success')
      return res
    } catch (e) {
      notify(e.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const countries = useMemo(() => data?.geography?.[form.continent] || [], [data, form.continent])

  if (loading && !data) return <Spinner label="Opening the academy" />
  if (!data) return <Empty icon={GraduationCap} title="Academy unavailable" text="Reload the page to try again." />

  const atCapacity = data.count >= data.capacity
  const openMission = (scout) => {
    setForm({ continent: 'Europe', country: 'England', positions: [], months: 3 })
    setMissionScout(scout)
  }
  const togglePosition = (pos) => {
    setForm((f) => {
      if (pos === 'GK') return { ...f, positions: f.positions.includes('GK') ? [] : ['GK'] }
      const without = f.positions.filter((p) => p !== 'GK')
      if (without.includes(pos)) return { ...f, positions: without.filter((p) => p !== pos) }
      if (without.length >= 4) return f
      return { ...f, positions: [...without, pos] }
    })
  }
  const submitMission = async () => {
    if (!missionScout) return
    const res = await act('/youth/mission', {
      scoutId: missionScout.id, continent: form.continent, country: form.country,
      positions: form.positions, months: form.months,
    }, `${missionScout.name} is on his way to ${form.country}`)
    if (res) setMissionScout(null)
  }

  const returnDate = addMonths(game?.save?.date || data.date, form.months)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kicker mb-1.5">Recruitment</div>
          <h1 className="display text-[34px] leading-none sm:text-[40px]">Youth Academy</h1>
          <p className="mt-1.5 text-[12px] text-white/40">
            Hire scouts, send them around the world and turn uncertain reports into first-team players.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={atCapacity ? 'rose' : 'violet'}>
            <GraduationCap size={11} /> Academy {data.count}/{data.capacity}
          </Chip>
          <Chip tone="emerald">{money(data.budget)} transfer budget</Chip>
          {data.unread > 0 && <Chip tone="amber"><Sparkles size={11} /> {data.unread} new report{data.unread === 1 ? '' : 's'}</Chip>}
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'scouts', label: `Scouts (${data.scouts.length})` },
          { key: 'reports', label: `Reports${data.unread ? ` · ${data.unread}` : ''}` },
          { key: 'academy', label: `Youth squad (${data.count})` },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Academy" value={`${data.count}/${data.capacity}`} sub={atCapacity ? 'Full — remove a player to recruit' : 'Places available'} tone={atCapacity ? 'text-rose-300' : undefined} />
            <Stat label="Scouts" value={data.scouts.length} sub={`${data.scouts.filter((s) => !s.onMission).length} at home`} />
            <Stat label="On missions" value={data.scouts.filter((s) => s.onMission).length} sub="Reports arrive monthly" />
            <Stat label="Promotion requests" value={data.pending.length} sub="One month to act" tone={data.pending.length ? 'text-amber-300' : undefined} />
          </div>

          {data.pending.length > 0 && (
            <Panel className="overflow-hidden border-amber-400/25">
              <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
                <AlertTriangle size={14} className="text-amber-300" />
                <span className="text-[13px] font-semibold">Wants first-team football</span>
              </div>
              <div className="divide-y divide-white/[0.05]">
                {data.pending.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="text-[14px]">{flagEmoji(p.nationality)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-white/90">{p.name}</div>
                      <div className="text-[11px] text-white/40">{p.age} · {p.position} · OVR {p.ovr} · POT {p.pot}</div>
                    </div>
                    <Chip tone="amber">Deadline {dateMed(p.promoDeadline)}</Chip>
                    <Btn size="sm" variant="lime" icon={busy === p.id ? Loader2 : ArrowUpCircle} disabled={busy === p.id}
                      onClick={() => act('/youth/promote', { playerId: p.id }, `${p.name} promoted to the senior squad`)}>
                      Promote
                    </Btn>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <span className="text-[13px] font-semibold">Upcoming scouting reports</span>
              <span className="text-[11px] text-white/35">{data.scouts.filter((s) => s.onMission).length} scouts away</span>
            </div>
            {data.scouts.filter((s) => s.onMission).length === 0 ? (
              <Empty icon={Telescope} title="No scouts away" text="Hire a scout and send them on a mission from the Scouts tab." />
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {data.scouts.filter((s) => s.onMission).map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-white/90">{s.name}</div>
                      <div className="text-[11px] text-white/40">
                        <MapPin size={10} className="mr-1 inline" />{s.mission.country} · {s.mission.positions.join(', ')} · back {dateMed(s.mission.end)}
                      </div>
                    </div>
                    <Chip tone="electric"><CalendarDays size={11} /> Next report {dateMed(s.mission.nextReport)}</Chip>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'scouts' && (
        <div className="space-y-4">
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <span className="text-[13px] font-semibold">Your scouts</span>
              <span className="text-[11px] text-white/35">Six months of scouting per season</span>
            </div>
            {data.scouts.length === 0 ? (
              <Empty icon={Users} title="No scouts hired" text="Hire a scout from the market below to start finding prospects." />
            ) : (
              <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.scouts.map((s) => (
                  <div key={s.id} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-white/90">{s.name}</div>
                        <div className="text-[10.5px] text-white/35">Overall {s.overall}/10</div>
                      </div>
                      <span className="display text-[20px] text-white/70">{s.overall}</span>
                    </div>
                    <div className="mt-2.5 space-y-1.5">
                      <StarRow label="Judgement" value={s.judgement} />
                      <StarRow label="Experience" value={s.experience} />
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-white/45">
                      <span>{s.monthsRemaining} months left</span>
                      {s.onMission
                        ? <Chip tone="electric">Away until {dateMed(s.mission.end)}</Chip>
                        : <Chip tone={s.monthsRemaining ? 'lime' : 'rose'}>{s.monthsRemaining ? 'Available' : 'Done for season'}</Chip>}
                    </div>
                    {s.onMission ? (
                      <div className="mt-2 rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-2 text-[11px] text-white/50">
                        <MapPin size={10} className="mr-1 inline" />{s.mission.country} · {s.mission.positions.join(', ')}
                      </div>
                    ) : (
                      <Btn size="sm" className="mt-2.5 w-full" icon={Telescope}
                        disabled={!s.monthsRemaining}
                        onClick={() => openMission(s)}>
                        {s.monthsRemaining ? 'Send on mission' : 'No months remaining'}
                      </Btn>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <span className="text-[13px] font-semibold">Scouts available to hire</span>
              <span className="text-[11px] text-white/35">Fees come out of your transfer budget</span>
            </div>
            <TableWrap maxH="max-h-[520px]">
              <table className="data-table">
                <thead><tr><th>Scout</th><th>Judgement</th><th>Experience</th><th>Overall</th><th>Fee</th><th></th></tr></thead>
                <tbody>
                  {data.market.map((s) => {
                    const afford = data.budget >= s.cost
                    return (
                      <tr key={s.id}>
                        <td><span className="text-[12.5px] text-white/90">{s.name}</span></td>
                        <td><span className="text-[12px] text-amber-300">{stars(s.judgement)}</span></td>
                        <td><span className="text-[12px] text-amber-300">{stars(s.experience)}</span></td>
                        <td><span className="display text-[16px]">{s.overall}</span><span className="text-[10px] text-white/35">/10</span></td>
                        <td className={clsx('text-[12px]', afford ? 'text-white/70' : 'text-rose-300')}>{money(s.cost)}</td>
                        <td>
                          <Btn size="sm" variant={afford ? 'primary' : 'ghost'} icon={busy === s.id ? Loader2 : UserPlus}
                            disabled={!afford || busy === s.id}
                            onClick={() => act('/youth/hire', { scoutId: s.id }, `${s.name} hired`)}>
                            {afford ? 'Hire' : 'Too costly'}
                          </Btn>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!data.market.length && <Empty icon={Users} title="Market empty" text="A new group of scouts is available each season." />}
            </TableWrap>
          </Panel>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-4">
          {!data.reports.length && (
            <Panel><Empty icon={Telescope} title="No reports yet" text="Your scouts file a report one month after a mission begins." /></Panel>
          )}
          {data.reports.map((r) => (
            <Panel key={r.id} className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
                <div>
                  <div className="text-[13px] font-semibold">{r.country} <span className="text-white/30">·</span> {r.continent}</div>
                  <div className="text-[11px] text-white/40">{r.scoutName} · {dateMed(r.date)} · {r.positions.join(', ')}</div>
                </div>
                <Chip tone="violet">{r.players.length} prospects</Chip>
              </div>
              <TableWrap maxH="max-h-none">
                <table className="data-table">
                  <thead>
                    <tr><th>Player</th><th>Age</th><th>Pos</th><th>OVR</th><th>Estimated potential</th><th>Status</th><th></th></tr>
                  </thead>
                  <tbody>
                    {r.players.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="text-[14px]">{flagEmoji(p.nationality)}</span>
                            <span className="max-w-[190px] truncate text-[12.5px] text-white/90">{p.name}</span>
                          </div>
                        </td>
                        <td>{p.age}</td>
                        <td><Pos pos={p.position} /></td>
                        <td><span className={clsx('display text-[16px]', ovrTone(p.ovr))}>{p.ovr}</span></td>
                        <td><span className="text-[12.5px] font-medium text-[#c9b6ff]">{p.potLow}–{p.potHigh}</span></td>
                        <td>
                          {p.status === 'recruited'
                            ? <Chip tone="emerald"><Check size={10} /> In academy</Chip>
                            : <span className="text-[11px] text-white/35">Available</span>}
                        </td>
                        <td>
                          {p.status !== 'recruited' && (
                            <Btn size="sm" variant={atCapacity ? 'ghost' : 'lime'} icon={busy === p.id ? Loader2 : GraduationCap}
                              disabled={atCapacity || busy === p.id}
                              onClick={() => act('/youth/recruit', { playerId: p.id }, `${p.name} joined the academy`)}>
                              {atCapacity ? 'Academy full' : 'Recruit'}
                            </Btn>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </Panel>
          ))}
        </div>
      )}

      {tab === 'academy' && (
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
            <span className="text-[13px] font-semibold">Youth squad</span>
            <Chip tone={atCapacity ? 'rose' : 'violet'}>{data.count}/{data.capacity}</Chip>
          </div>
          <TableWrap maxH="max-h-[calc(100vh-300px)]">
            <table className="data-table">
              <thead>
                <tr><th>Player</th><th>Age</th><th>Pos</th><th>OVR</th><th>Potential</th><th>Prime</th><th>Development</th><th></th></tr>
              </thead>
              <tbody>
                {data.academy.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="text-[14px]">{flagEmoji(p.nationality)}</span>
                        <div className="min-w-0">
                          <div className="max-w-[180px] truncate text-[12.5px] text-white/90">{p.name}</div>
                          {p.promoRequestDate && (
                            <div className="text-[10px] text-amber-300">Wants promotion · by {dateMed(p.promoDeadline)}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>{p.age}</td>
                    <td><Pos pos={p.position} /></td>
                    <td><span className={clsx('display text-[16px]', ovrTone(p.ovr))}>{p.ovr}</span></td>
                    <td><span className="text-[12.5px] font-medium text-[#c9b6ff]">{p.pot}</span></td>
                    <td className="text-white/50">{p.primeAge}</td>
                    <td className="w-[160px]">
                      <Meter value={p.ovr} max={p.pot} tone="violet" right={`${p.ovr} / ${p.pot}`} />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1.5">
                        <Btn size="sm" icon={busy === p.id ? Loader2 : ArrowUpCircle} disabled={busy === p.id}
                          onClick={() => act('/youth/promote', { playerId: p.id }, `${p.name} promoted to the senior squad`)}>
                          Promote
                        </Btn>
                        <Btn size="sm" icon={busy === p.id ? Loader2 : Trash2} disabled={busy === p.id}
                          onClick={() => setConfirmRemove(p)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.academy.length && (
              <Empty icon={GraduationCap} title="Academy empty" text="Recruit prospects from your scouts' reports." />
            )}
          </TableWrap>
        </Panel>
      )}

      <Modal
        open={!!confirmRemove}
        onClose={() => setConfirmRemove(null)}
        kicker="Youth squad"
        title="Remove from Youth Squad"
        footer={
          <div className="flex justify-end gap-2">
            <Btn size="sm" onClick={() => setConfirmRemove(null)}>Cancel</Btn>
            <Btn size="sm" variant="primary" icon={Trash2}
              onClick={() => {
                const p = confirmRemove
                setConfirmRemove(null)
                act('/youth/remove', { playerId: p.id }, `${p.name} removed from the academy`)
              }}>
              Remove player
            </Btn>
          </div>
        }
      >
        <p className="text-[12.5px] leading-relaxed text-white/60">
          {confirmRemove?.name} will leave the youth academy and become a free agent. You will not be able to develop him further.
        </p>
      </Modal>

      <Modal
        open={!!missionScout}
        onClose={() => setMissionScout(null)}
        kicker="Scouting mission"
        title={missionScout?.name || 'Mission'}
        footer={
          <div className="flex items-center justify-between gap-3">
            <div className="text-[11px] text-white/40">Returns {dateMed(returnDate)}</div>
            <div className="flex gap-2">
              <Btn size="sm" onClick={() => setMissionScout(null)}>Cancel</Btn>
              <Btn size="sm" variant="primary" icon={busy ? Loader2 : Telescope}
                disabled={!form.positions.length || busy}
                onClick={submitMission}>
                Confirm mission
              </Btn>
            </div>
          </div>
        }
      >
        {missionScout && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5">
              <StarRow label="Judgement" value={missionScout.judgement} />
              <StarRow label="Experience" value={missionScout.experience} />
            </div>
            <p className="text-[11.5px] leading-relaxed text-white/45">
              Judgement shapes the quality of the players found; Experience decides how many arrive in each monthly report.
              {missionScout.monthsRemaining < 6 && ` This scout has ${missionScout.monthsRemaining} scouting months left this season.`}
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Continent">
                <Select value={form.continent} onChange={(e) => {
                  const continent = e.target.value
                  setForm((f) => ({ ...f, continent, country: data.geography[continent][0] }))
                }}>
                  {data.continents.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Country">
                <Select value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}>
                  {countries.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
            </div>

            <Field label={`Positions (up to four${form.positions.includes('GK') ? ' — goalkeeper alone' : ''})`}>
              <div className="flex flex-wrap gap-1.5">
                {data.positions.map((p) => {
                  const active = form.positions.includes(p)
                  return (
                    <button key={p} type="button" onClick={() => togglePosition(p)}
                      className={clsx('rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                        active ? 'border-electric/50 bg-electric/20 text-[#cfe0ff]' : 'border-white/10 bg-white/[0.03] text-white/45 hover:text-white/75')}>
                      {p}
                    </button>
                  )
                })}
              </div>
              {!form.positions.length && <div className="mt-1.5 text-[11px] text-rose-300">Select at least one position.</div>}
            </Field>

            <Field label="Mission length">
              <div className="flex gap-2">
                {[3, 6].map((m) => {
                  const disabled = missionScout.monthsRemaining < m
                  return (
                    <button key={m} type="button" disabled={disabled}
                      onClick={() => setForm((f) => ({ ...f, months: m }))}
                      className={clsx('flex-1 rounded-lg border px-3 py-2 text-[12px] font-semibold transition',
                        form.months === m ? 'border-electric/50 bg-electric/20 text-[#cfe0ff]' : 'border-white/10 bg-white/[0.03] text-white/45',
                        disabled && 'cursor-not-allowed opacity-35')}>
                      {m} months
                      <span className="mt-0.5 block text-[10px] font-normal text-white/35">{m === 3 ? '3 reports' : '6 reports'}</span>
                    </button>
                  )
                })}
              </div>
            </Field>
          </div>
        )}
      </Modal>
    </div>
  )
}
