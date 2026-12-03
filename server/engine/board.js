// Board expectations, the end-of-season review and the job market that opens
// when a manager is sacked. Everything here is pure so it can be unit tested.

export function ordinal(n) {
  const v = Number(n) || 0
  const s = ['th', 'st', 'nd', 'rd']
  const m = v % 100
  return `${v}${s[(m - 20) % 10] || s[m] || s[0]}`
}

// The board states its objective as a finishing position, derived from the
// club's standing inside its league: the strongest clubs must win it, the
// weakest must stay up.
export function objectiveFor(club, leagueClubs) {
  const sorted = [...leagueClubs].sort((a, b) => b.reputation - a.reputation)
  const idx = sorted.findIndex((c) => c.id === club.id)
  const n = Math.max(sorted.length, 2)
  if (idx >= 0 && idx <= 1) return { label: 'Win the league title', target: 1 }
  if (idx >= 0 && idx <= 4) return { label: 'Finish in the top five', target: Math.min(5, n) }
  if (idx >= 0 && idx <= 9) return { label: 'Finish in the top ten', target: Math.min(10, n) }
  if (idx < 0 || idx <= Math.floor(n * 0.65)) return { label: 'Finish in the top half', target: Math.ceil(n / 2) }
  return { label: 'Avoid relegation', target: Math.max(1, n - 3) }
}

function fallbackTarget(club, size) {
  const rep = club.reputation || 5
  if (rep >= 8) return 5
  if (rep >= 6.5) return 10
  return Math.ceil(size * 0.6)
}

// Judge the manager's league finish against the board's target.
// - Meeting the target always keeps the job.
// - A club with a big reputation has no margin: miss the target and you are out.
// - A smaller club tolerates a bad-but-not-terrible finish, but only if the team
//   actually improved on last season. Standing still costs you the job.
export function evaluateSeason({ club, position, size, previousPosition = null }) {
  const target = Number(club.objective_target) || fallbackTarget(club, size)
  const reputation = club.reputation || 5
  const tolerance = reputation >= 6.5 ? 0 : reputation >= 5 ? 2 : 4
  const gap = position - target
  const improved = previousPosition == null || position < previousPosition

  if (gap <= 0) {
    const strong = gap <= -2
    return {
      sacked: false, target, delta: strong ? 6 : 3,
      headline: 'End-of-season board review',
      body: strong
        ? `The board is delighted — finishing ${ordinal(position)} comfortably beat the objective of ${ordinal(target)} or higher.`
        : `The board is satisfied. A ${ordinal(position)} finish meets the objective of ${ordinal(target)} or higher.`,
    }
  }

  if (gap <= tolerance && improved) {
    return {
      sacked: false, target, delta: -5,
      headline: 'End-of-season board review',
      body: `The board wanted ${ordinal(target)} or higher and is concerned by ${ordinal(position)}${previousPosition != null ? ` after last season's ${ordinal(previousPosition)}` : ''}. There must be progress next season.`,
    }
  }

  let body
  if (reputation >= 6.5) {
    body = `A ${ordinal(position)}-place finish is below the ${ordinal(target)} the board demanded at a club of this stature. You have been relieved of your duties.`
  } else if (previousPosition != null && !improved) {
    body = `The board set an objective of ${ordinal(target)}. Finishing ${ordinal(position)}, no better than last season's ${ordinal(previousPosition)}, has cost you your job.`
  } else {
    body = `The board set an objective of ${ordinal(target)}. Finishing ${ordinal(position)} is too far below it, and you have been sacked.`
  }
  return { sacked: true, target, delta: -20, headline: `Sacked by ${club.name}`, body }
}

// Clubs willing to hire a manager whose last job ended at `oldClub`. Offers
// come from clubs a rung or two below that level, spread across leagues.
export function pickJobOffers(clubs, oldClub, { limit = 3 } = {}) {
  const reach = oldClub.reputation >= 6 ? oldClub.reputation - 1 : oldClub.reputation
  const floor = Math.max(1, reach - 3)
  let eligible = clubs.filter((c) => c.id !== oldClub.id && c.reputation <= reach && c.reputation >= floor)
  if (eligible.length < limit) {
    eligible = clubs
      .filter((c) => c.id !== oldClub.id && c.reputation <= oldClub.reputation)
      .sort((a, b) => b.reputation - a.reputation)
      .slice(0, limit * 3)
  }
  const byLeague = new Map()
  for (const c of eligible) {
    const list = byLeague.get(c.league_id) || []
    list.push(c)
    byLeague.set(c.league_id, list)
  }
  const leagues = [...byLeague.values()].sort(() => Math.random() - 0.5)
  const picks = []
  for (const list of leagues) {
    picks.push(list[Math.floor(Math.random() * list.length)])
    if (picks.length >= limit) break
  }
  return picks
}
