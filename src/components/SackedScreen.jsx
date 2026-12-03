import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Loader2, LogOut, ShieldAlert, Target } from 'lucide-react'
import { useGame } from '../store.jsx'
import { api } from '../api.js'
import ClubBadge from './ClubBadge.jsx'
import { Btn, Chip, Panel, Stat } from './ui.jsx'
import { ordinal } from '../lib/format.js'

export default function SackedScreen() {
  const { game, refresh, notify, leaveCareer } = useGame()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(null)
  const { save, sacking, jobOffers = [] } = game
  const season = sacking?.season || save.season

  async function take(clubId) {
    if (busy) return
    setBusy(clubId)
    try {
      await api.post('/career/job-offer', { clubId })
      await refresh()
      notify('New job secured — time to get back to work.', 'success')
      navigate('/dashboard')
    } catch (e) {
      notify(e.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="relative z-10 min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute left-1/2 top-[-22%] h-[560px] w-[1200px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(244,63,94,.22),transparent_65%)] blur-2xl" />
        <div className="absolute bottom-[-30%] right-[-15%] h-[640px] w-[760px] rounded-full bg-[radial-gradient(ellipse,rgba(61,123,255,.16),transparent_65%)] blur-2xl" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,7,13,.25),rgba(5,7,13,.8)_55%,#05070d)]" />
      </div>

      <div className="mx-auto max-w-[1180px] px-5 pb-14 pt-10 sm:px-8">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.24em] text-rose-300/80">
            <ShieldAlert size={14} /> Board decision
          </div>
          <button onClick={() => { leaveCareer(); navigate('/') }}
            className="flex items-center gap-1.5 text-[11.5px] text-white/40 transition hover:text-white/80">
            <LogOut size={13} /> Career menu
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-3">
          <h1 className="display text-[64px] leading-[0.85] text-white sm:text-[92px]">SACKED</h1>
          {sacking?.clubShort && (
            <div className="flex items-center gap-3 pb-1">
              <ClubBadge club={{ short: sacking.clubShort, color1: sacking.color1, color2: sacking.color2 }} size={44} />
              <div>
                <div className="text-[10px] uppercase tracking-[0.2em] text-white/35">Released by</div>
                <div className="display text-[22px] leading-none text-white/85">{sacking.clubName}</div>
              </div>
            </div>
          )}
        </div>

        <p className="mt-5 max-w-[720px] text-[14px] leading-relaxed text-white/55">
          {sacking?.clubName
            ? `The ${sacking.clubName} board have ended your tenure after the ${season}/${String(season + 1).slice(2)} season. Your record is on file — other chairmen are still willing to talk.`
            : `Your time at the club is over. Other chairmen are still willing to talk.`}
        </p>

        <div className="mt-6 grid max-w-[560px] grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="League finish" value={sacking?.position ? ordinal(sacking.position) : '—'} />
          <Stat label="Board target" value={sacking?.target ? ordinal(sacking.target) : '—'} tone="text-[#9fc0ff]" />
          <Stat label="Season" value={`${season}/${String(season + 1).slice(2)}`} />
        </div>

        <div className="mt-10 flex items-center gap-3">
          <h2 className="display text-[26px] leading-none">Job offers</h2>
          <Chip tone={jobOffers.length ? 'lime' : 'rose'}>{jobOffers.length} on the table</Chip>
        </div>

        {jobOffers.length === 0 ? (
          <Panel className="mt-4 p-6 text-[12.5px] text-white/45">
            No club has come calling yet. Advance from the dashboard to see if the phone rings.
          </Panel>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {jobOffers.map((offer) => (
              <Panel key={offer.clubId} className="relative overflow-hidden p-0">
                <div className="pointer-events-none absolute inset-0 opacity-70"
                  style={{ background: `radial-gradient(90% 120% at 6% 0%, ${offer.color1}30, transparent 58%), radial-gradient(70% 120% at 96% 12%, ${offer.color2}22, transparent 58%)` }} />
                <div className="relative p-5">
                  <div className="flex items-center gap-3">
                    <ClubBadge club={offer} size={46} glow />
                    <div className="min-w-0">
                      <div className="display truncate text-[19px] leading-none">{offer.name}</div>
                      <div className="mt-1 text-[10.5px] uppercase tracking-[0.14em] text-white/35">{offer.leagueName}</div>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center gap-2 text-[11px] text-white/45">
                    <Chip>Reputation {offer.reputation}/10</Chip>
                    {offer.target ? <Chip tone="electric"><Target size={10} /> {ordinal(offer.target)} or higher</Chip> : null}
                  </div>
                  <div className="mt-3 min-h-[46px] rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                    <div className="text-[9px] uppercase tracking-[0.14em] text-white/30">Objective</div>
                    <div className="text-[11.5px] text-white/70">{offer.objective || 'Establish the club'}</div>
                    {offer.reason && <div className="mt-0.5 text-[10.5px] text-white/35">{offer.reason}</div>}
                  </div>
                  <Btn variant="primary" className="mt-4 w-full" disabled={!!busy} onClick={() => take(offer.clubId)}>
                    {busy === offer.clubId ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                    Take the job
                  </Btn>
                </div>
              </Panel>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
