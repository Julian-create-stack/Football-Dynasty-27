import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Clock } from 'lucide-react'
import { api } from '../api.js'
import { useGame } from '../store.jsx'
import MatchReportPanel from '../components/MatchReportPanel.jsx'
import { Btn, Empty, Panel, Spinner } from '../components/ui.jsx'
import { dateLong } from '../lib/format.js'

export default function MatchReport() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { notify } = useGame()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    api.get(`/fixture/${id}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'))
      .finally(() => setLoading(false))
  }, [id])

  if (loading) return <Spinner label="Loading match report" />
  if (!data) return <Panel><Empty icon={Clock} title="Match unavailable" text="This fixture could not be loaded." /></Panel>

  const { fixture, events, stats, played, userClubId } = data

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1.5 text-[11.5px] text-white/40 hover:text-white/80">
          <ArrowLeft size={13} /> Back
        </button>
        <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/30">{fixture.competition} · {dateLong(fixture.date)}</span>
      </div>

      {played ? (
        <MatchReportPanel fixture={fixture} events={events} stats={stats} userClubId={userClubId} />
      ) : (
        <Panel className="p-6">
          <Empty icon={Clock} title="Not played yet"
            text={`${fixture.home_name} vs ${fixture.away_name} has not been played. Play it first to read the report.`}
            action={<Btn onClick={() => navigate('/fixtures')}>Back to fixtures</Btn>} />
        </Panel>
      )}
    </div>
  )
}
