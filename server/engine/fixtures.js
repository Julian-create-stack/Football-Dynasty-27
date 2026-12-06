import { LEAGUES, PAIR_TIER2, clubById } from './data.js'

const DAY = 86400000

export function iso(d) {
  return d.toISOString().slice(0, 10)
}
export function parse(isoStr) {
  return new Date(isoStr + 'T00:00:00Z')
}
export function addDays(isoStr, n) {
  return iso(new Date(parse(isoStr).getTime() + n * DAY))
}
export function dayOfWeek(isoStr) {
  return parse(isoStr).getUTCDay()
}
export function firstSaturdayOnOrAfter(isoStr) {
  let d = parse(isoStr)
  while (d.getUTCDay() !== 6) d = new Date(d.getTime() + DAY)
  return iso(d)
}
export function nextWeekdayOnOrAfter(isoStr, wd) {
  let d = parse(isoStr)
  while (d.getUTCDay() !== wd) d = new Date(d.getTime() + DAY)
  return iso(d)
}

export function seasonWindow(startYear) {
  const start = firstSaturdayOnOrAfter(`${startYear}-08-12`)
  const end = `${startYear + 1}-05-23`
  return { start, end, seasonEnd: `${startYear + 1}-06-30`, nextStart: `${startYear + 1}-07-01` }
}

function leagueDates(start, end, rounds, breakWeeks) {
  const dates = []
  const breaks = new Set(breakWeeks)
  let d = parse(start)
  const endD = parse(end)
  while (d <= endD) {
    const s = iso(d)
    if (d.getUTCDay() === 6 && !breaks.has(s)) dates.push(s)
    d = new Date(d.getTime() + DAY)
  }
  // add midweek (Thursday) rounds if the league needs more matchdays
  if (dates.length < rounds) {
    const extra = []
    d = parse(start)
    while (d <= endD) {
      const s = iso(d)
      if (d.getUTCDay() === 4) extra.push(s)
      d = new Date(d.getTime() + DAY)
    }
    for (const s of extra) {
      if (dates.length >= rounds) break
      if (!dates.includes(s)) dates.push(s)
    }
    dates.sort()
  }
  return dates.slice(0, rounds)
}

export function roundRobin(teams) {
  const list = [...teams]
  if (list.length % 2) list.push(null)
  const n = list.length
  const rounds = []
  for (let r = 0; r < n - 1; r++) {
    const pairs = []
    for (let i = 0; i < n / 2; i++) {
      const a = list[i]
      const b = list[n - 1 - i]
      if (a && b) pairs.push(r % 2 === 0 ? [a, b] : [b, a])
    }
    rounds.push(pairs)
    const fixed = list[0]
    const rest = list.slice(1)
    rest.unshift(rest.pop())
    list.splice(0, list.length, fixed, ...rest)
  }
  return rounds
}

export function doubleRoundRobin(teams) {
  const first = roundRobin(teams)
  const second = first.map((round) => round.map(([h, a]) => [a, h]))
  return [...first, ...second]
}

export const CUP_ROUNDS = ['R32', 'R16', 'QF', 'SF', 'F']
export const EURO_ROUNDS = ['R16', 'QF', 'SF', 'F']

// UEFA Champions League: 36 clubs, eight league-phase matchdays (four home,
// four away, two opponents from each seeding pot), then a two-legged knockout
// playoff, two-legged rounds and a single-match final.
export const UCL_SIZE = 36
export const UCL_POT = 9
export const UCL_TWO_LEG = new Set(['PO', 'R16', 'QF', 'SF'])

export const COMPETITION_NAMES = {
  'premier-league': 'Premier League', 'la-liga': 'LaLiga', bundesliga: 'Bundesliga',
  'serie-a': 'Serie A', 'ligue-1': 'Ligue 1', championship: 'EFL Championship',
  'la-liga-2': 'LaLiga Hypermotion', 'bundesliga-2': '2. Bundesliga', 'serie-b': 'Serie B', 'ligue-2': 'Ligue 2',
  ucl: 'UEFA Champions League', uel: 'UEFA Europa League', uecl: 'UEFA Conference League',
  'cup-eng': 'FA Cup', 'cup-esp': 'Copa del Rey', 'cup-ger': 'DFB-Pokal',
  'cup-ita': 'Coppa Italia', 'cup-fra': 'Coupe de France',
}

export const CUP_BY_COUNTRY = { England: 'cup-eng', Spain: 'cup-esp', Germany: 'cup-ger', Italy: 'cup-ita', France: 'cup-fra' }

export function domesticCupRoundDate(start, roundIdx) {
  const offsets = [32, 74, 116, 179, 242]
  return addDays(start, offsets[roundIdx] ?? 242)
}
export function euroRoundDate(start, roundIdx) {
  const offsets = [45, 101, 192, 255]
  return addDays(start, offsets[roundIdx] ?? 255)
}
export function uclLeagueDate(start, matchday) {
  return addDays(start, [35, 56, 70, 91, 105, 126, 147, 168][matchday - 1] ?? 168)
}
export function uclKnockoutDate(start, roundIdx, leg = 1) {
  const offsets = [186, 205, 226, 240, 262]
  return addDays(start, (offsets[roundIdx] ?? 262) + (leg === 2 ? 7 : 0))
}

function shuffle(arr, seed = 1) {
  const a = [...arr]
  let s = seed
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Every club plays eight different opponents — four at home, four away, two
// from each of the four seeding pots. Six matchdays pair the pots (one home,
// one away against each rival pot); the last two settle the same-pot games,
// with the odd club out in each pot playing across pots to balance the card.
export function uclPairings(ids, reputationOf = () => 0) {
  const sorted = [...ids].sort((a, b) => reputationOf(b) - reputationOf(a))
  const pots = [0, 1, 2, 3].map((i) => sorted.slice(i * UCL_POT, (i + 1) * UCL_POT))
  const pairings = [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]]
  const cross = []
  for (const [a, b, c, d] of pairings) {
    const first = []
    const second = []
    for (let i = 0; i < UCL_POT; i++) {
      first.push({ home: pots[a][i], away: pots[b][(i + a + b + 1) % UCL_POT] })
      first.push({ home: pots[c][i], away: pots[d][(i + c + d + 1) % UCL_POT] })
      second.push({ home: pots[b][i], away: pots[a][(i + a + b + 3) % UCL_POT] })
      second.push({ home: pots[d][i], away: pots[c][(i + c + d + 3) % UCL_POT] })
    }
    cross.push(first, second)
  }

  const samePot = (pot, round, higherHosts) => {
    const edges = round === 0 ? [[0, 1], [2, 3], [4, 5], [6, 7]] : [[1, 2], [3, 4], [5, 6], [7, 8]]
    return edges.map(([i, j]) => (higherHosts ? { home: pot[j], away: pot[i] } : { home: pot[i], away: pot[j] }))
  }
  const ownFirst = []
  const ownSecond = []
  pots.forEach((pot, p) => {
    const higherHosts = p % 2 === 1
    ownFirst.push(...samePot(pot, 0, higherHosts))
    ownSecond.push(...samePot(pot, 1, higherHosts))
  })
  // Index 8 is free in the first same-pot round, index 0 in the second.
  ownFirst.push({ home: pots[0][8], away: pots[1][8] }, { home: pots[2][8], away: pots[3][8] })
  ownSecond.push({ home: pots[1][0], away: pots[0][0] }, { home: pots[3][0], away: pots[2][0] })

  const rounds = [cross[0], cross[1], ownFirst, cross[2], cross[3], ownSecond, cross[4], cross[5]]
  return { pots, rounds }
}

export function initialEuropeEntrants(clubs) {
  const tier1 = clubs.filter((c) => c.tier === 1)
  const per = {}
  for (const c of tier1) (per[c.leagueId] ||= []).push(c)
  for (const k of Object.keys(per)) per[k].sort((a, b) => b.reputation - a.reputation)
  const ucl = []
  const uel = []
  const uecl = []
  for (const k of Object.keys(per)) {
    ucl.push(...per[k].slice(0, 6))
    uel.push(...per[k].slice(6, 9))
    uecl.push(...per[k].slice(9, 12))
  }
  const taken = new Set([...ucl, ...uel, ...uecl].map((c) => c.id))
  const rest = tier1.filter((c) => !taken.has(c.id)).sort((a, b) => b.reputation - a.reputation)
  for (const c of rest) {
    if (ucl.length < UCL_SIZE) ucl.push(c)
    else if (uel.length < 16) uel.push(c)
    else if (uecl.length < 16) uecl.push(c)
  }
  return { ucl: ucl.slice(0, UCL_SIZE), uel: uel.slice(0, 16), uecl: uecl.slice(0, 16) }
}

// Seeded bracket: strongest vs weakest.
export function seedBracket(clubs, seed = 7) {
  const sorted = [...clubs]
  const n = sorted.length
  const order = []
  for (let i = 0; i < n / 2; i++) {
    order.push(sorted[i], sorted[n - 1 - i])
  }
  return shuffle(order, seed)
}

export function generateUclFixtures(db, saveId, season, startYear, clubs, entrantIds) {
  const reputation = new Map(clubs.map((c) => [c.id, c.reputation ?? 0]))
  const ids = [...new Set((entrantIds || []).filter(Boolean))].filter((id) => reputation.has(id)).slice(0, UCL_SIZE)
  if (ids.length < 8) return 0
  const draw = uclPairings(ids, (id) => reputation.get(id) ?? 0)
  const rounds = draw.rounds
  const start = seasonWindow(startYear).start
  const insert = db.prepare(`INSERT INTO fixtures
    (save_id, season, competition, round, matchday, date, home_id, away_id, played, neutral, bracket, leg)
    VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`)
  let count = 0
  const tx = db.transaction(() => {
    rounds.forEach((games, i) => {
      for (const g of games) {
        insert.run(saveId, season, 'ucl', 'LP', i + 1, uclLeagueDate(start, i + 1), g.home, g.away, 0, null, 1)
        count++
      }
    })
  })
  tx()
  return count
}

// Older careers were seeded with a 16-club knockout; replace that with the
// 36-club league phase as long as the competition has not kicked off yet.
export function repairUclFormat(db) {
  const saves = db.prepare('SELECT id, season, season_start FROM saves').all()
  for (const save of saves) {
    const ucl = db.prepare("SELECT round, played FROM fixtures WHERE save_id=? AND competition='ucl' AND season=?").all(save.id, save.season)
    if (!ucl.length || ucl.some((f) => f.played || f.round === 'LP')) continue
    const clubs = db.prepare('SELECT id, tier, league_id as leagueId, reputation FROM clubs WHERE save_id=?').all(save.id)
    const entrants = initialEuropeEntrants(clubs).ucl
    const startYear = Number(String(save.season_start || `${save.season}-07-01`).slice(0, 4))
    db.transaction(() => {
      db.prepare("DELETE FROM fixtures WHERE save_id=? AND competition='ucl' AND season=?").run(save.id, save.season)
      generateUclFixtures(db, save.id, save.season, startYear, clubs, entrants.map((c) => c.id))
    })()
  }
}

export function generateSeasonFixtures(db, saveId, season, startYear, clubs, opts = {}) {
  const window = seasonWindow(startYear)
  const insert = db.prepare(`INSERT INTO fixtures
    (save_id, season, competition, round, matchday, date, home_id, away_id, played, neutral, bracket, leg)
    VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`)

  const breakWeeks = []
  for (const w of [3, 8, 13, 30]) breakWeeks.push(addDays(window.start, w * 7))

  const byLeague = {}
  for (const c of clubs) {
    ;(byLeague[c.league_id] ||= []).push(c)
  }

  const all = []
  for (const league of LEAGUES) {
    const teams = (byLeague[league.id] || []).map((c) => c.id)
    if (teams.length < 4) continue
    const rounds = doubleRoundRobin(teams)
    const dates = leagueDates(window.start, window.end, rounds.length, breakWeeks)
    rounds.forEach((round, ri) => {
      const date = dates[ri] || window.end
      round.forEach(([home, away]) => {
        all.push([saveId, season, league.id, `MD${ri + 1}`, ri + 1, date, home, away, 0, null, 1])
      })
    })
  }

  // Domestic cups: 32 clubs per country (top tier + second tier by reputation)
  for (const [country, comp] of Object.entries(CUP_BY_COUNTRY)) {
    const pool = clubs.filter((c) => c.country === country).sort((a, b) => b.reputation - a.reputation).slice(0, 32)
    if (pool.length < 16) continue
    const bracket = seedBracket(pool, 11)
    for (let i = 0; i < bracket.length; i += 2) {
      const a = bracket[i]
      const b = bracket[i + 1]
      if (!a || !b) continue
      all.push([saveId, season, comp, 'R32', 1, domesticCupRoundDate(window.start, 0), a.id, b.id, 0, i / 2, 1])
    }
  }

  // European competitions: the Champions League runs its own league phase,
  // the Europa and Conference Leagues keep a straight 16-club knockout.
  const europe = opts.europe
  if (europe) {
    const idOf = (c) => (c && typeof c === 'object' ? c.id : c)
    generateUclFixtures(db, saveId, season, startYear, clubs, (europe.ucl || []).map(idOf))
    for (const comp of ['uel', 'uecl']) {
      const entrants = (europe[comp] || []).map(idOf).filter(Boolean)
      if (entrants.length < 16) continue
      const bracket = seedBracket(entrants.slice(0, 16), comp === 'uel' ? 5 : 9)
      for (let i = 0; i < bracket.length; i += 2) {
        const a = bracket[i]
        const b = bracket[i + 1]
        if (!a || !b) continue
        all.push([saveId, season, comp, 'R16', 1, euroRoundDate(window.start, 0), a, b, 0, i / 2, 1])
      }
    }
  }

  const tx = db.transaction(() => {
    for (const row of all) insert.run(...row)
  })
  tx()
  return { fixtures: all.length, window }
}

function penaltyWinner(f) {
  if (f.pen_home != null && f.pen_away != null && f.pen_home !== f.pen_away) return f.pen_home > f.pen_away ? f.home_id : f.away_id
  return f.home_id
}

function knockoutWinner(f) {
  if (f.home_goals !== f.away_goals) return f.home_goals > f.away_goals ? f.home_id : f.away_id
  return penaltyWinner(f)
}

// League-phase standings, used to seed the knockout draw.
function uclStandings(db, saveId, season) {
  const rows = db.prepare(`SELECT home_id, away_id, home_goals, away_goals, played FROM fixtures
    WHERE save_id=? AND competition='ucl' AND season=? AND round='LP'`).all(saveId, season)
  const table = new Map()
  const row = (id) => {
    if (!table.has(id)) table.set(id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 })
    return table.get(id)
  }
  for (const f of rows) { row(f.home_id); row(f.away_id) }
  for (const f of rows) {
    if (!f.played) continue
    const h = row(f.home_id)
    const a = row(f.away_id)
    h.p++; a.p++
    h.gf += f.home_goals; h.ga += f.away_goals
    a.gf += f.away_goals; a.ga += f.home_goals
    if (f.home_goals > f.away_goals) { h.w++; h.pts += 3; a.l++ }
    else if (f.home_goals < f.away_goals) { a.w++; a.pts += 3; h.l++ }
    else { h.d++; a.d++; h.pts++; a.pts++ }
  }
  return [...table.values()].sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || String(x.id).localeCompare(String(y.id)))
}

// Winners of a two-legged round, in bracket order. Level on aggregate means
// the second leg's shootout decided it.
function uclTieWinners(db, saveId, season, round) {
  const legs = db.prepare(`SELECT * FROM fixtures WHERE save_id=? AND competition='ucl' AND season=? AND round=? ORDER BY bracket, leg`)
    .all(saveId, season, round)
  const ties = new Map()
  for (const f of legs) {
    const key = f.bracket ?? 0
    if (!ties.has(key)) ties.set(key, [])
    ties.get(key).push(f)
  }
  return [...ties.keys()].sort((a, b) => a - b).map((key) => {
    const tie = ties.get(key).sort((a, b) => (a.leg || 1) - (b.leg || 1))
    const first = tie[0]
    const second = tie.find((f) => (f.leg || 1) === 2)
    if (!second) return knockoutWinner(first)
    const one = first.home_goals + second.away_goals
    const two = first.away_goals + second.home_goals
    if (one !== two) return one > two ? first.home_id : first.away_id
    return penaltyWinner(second)
  })
}

function insertUclTie(db, saveId, season, round, roundIdx, bracket, first, second, start) {
  const legs = UCL_TWO_LEG.has(round) ? 2 : 1
  const neutral = round === 'F' ? 1 : 0
  const insert = db.prepare(`INSERT INTO fixtures
    (save_id, season, competition, round, matchday, date, home_id, away_id, played, neutral, bracket, leg)
    VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`)
  insert.run(saveId, season, 'ucl', round, 1, uclKnockoutDate(start, roundIdx, 1), first, second, neutral, bracket, 1)
  if (legs === 2) insert.run(saveId, season, 'ucl', round, 2, uclKnockoutDate(start, roundIdx, 2), second, first, 0, bracket, 2)
}

function advanceUcl(db, saveId) {
  const save = db.prepare('SELECT * FROM saves WHERE id=?').get(saveId)
  if (!save) return
  const season = save.season
  const fixtures = db.prepare(`SELECT round, played FROM fixtures WHERE save_id=? AND competition='ucl' AND season=?`)
    .all(saveId, season)
  const league = fixtures.filter((f) => f.round === 'LP')
  if (!league.length || league.some((f) => !f.played)) return
  const start = seasonWindow(Number(String(save.season_start || `${season}-07-01`).slice(0, 4))).start
  const has = (round) => fixtures.some((f) => f.round === round)
  const complete = (round) => {
    const set = fixtures.filter((f) => f.round === round)
    return set.length > 0 && set.every((f) => f.played)
  }

  if (!has('PO')) {
    const table = uclStandings(db, saveId, season)
    if (table.length < 24) return
    // 9th-16th are seeded and host the second leg; 17th-24th are unseeded.
    const seeded = table.slice(8, 16).map((r) => r.id)
    const unseeded = table.slice(16, 24).map((r) => r.id)
    for (let i = 0; i < 8; i++) insertUclTie(db, saveId, season, 'PO', 0, i, unseeded[7 - i], seeded[i], start)
    return
  }
  if (!complete('PO')) return

  const seededR16 = uclStandings(db, saveId, season).slice(0, 8).map((r) => r.id)
  const chain = [
    { round: 'R16', idx: 1, from: 'PO', seeded: seededR16 },
    { round: 'QF', idx: 2, from: 'R16' },
    { round: 'SF', idx: 3, from: 'QF' },
    { round: 'F', idx: 4, from: 'SF' },
  ]
  for (const step of chain) {
    if (!complete(step.from)) return
    if (has(step.round)) { if (!complete(step.round)) return; continue }
    const winners = uclTieWinners(db, saveId, season, step.from)
    if (step.seeded) {
      for (let i = 0; i < winners.length; i++) insertUclTie(db, saveId, season, step.round, step.idx, i, winners[7 - i], step.seeded[i], start)
    } else {
      for (let i = 0; i < winners.length / 2; i++) insertUclTie(db, saveId, season, step.round, step.idx, i, winners[2 * i], winners[2 * i + 1], start)
    }
    return
  }
}

export function maybeAdvanceCup(db, saveId, competition) {
  if (competition === 'ucl') return advanceUcl(db, saveId)
  const fixtures = db.prepare(`SELECT * FROM fixtures WHERE save_id=? AND competition=? ORDER BY bracket`).all(saveId, competition)
  if (!fixtures.length) return
  const rounds = competition.startsWith('cup-') ? CUP_ROUNDS : EURO_ROUNDS
  const byRound = {}
  for (const f of fixtures) (byRound[f.round] ||= []).push(f)
  const current = rounds.find((r) => byRound[r] && byRound[r].some((f) => !f.played))
  if (!current) return
  const roundFixtures = byRound[current]
  if (roundFixtures.some((f) => !f.played)) return
  const idx = rounds.indexOf(current)
  if (idx === rounds.length - 1) return
  const next = rounds[idx + 1]
  if (byRound[next]?.length) return
  const save = db.prepare('SELECT * FROM saves WHERE id=?').get(saveId)
  const seasonStartYear = Number(save.season_start.slice(0, 4))
  const start = seasonWindow(seasonStartYear).start
  const date = competition.startsWith('cup-') ? domesticCupRoundDate(start, idx + 1) : euroRoundDate(start, idx + 1)
  const winners = roundFixtures
    .sort((a, b) => a.bracket - b.bracket)
    .map((f) => knockoutWinner(f))
  const insert = db.prepare(`INSERT INTO fixtures
    (save_id, season, competition, round, matchday, date, home_id, away_id, played, neutral, bracket, leg)
    VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`)
  const tx = db.transaction(() => {
    for (let i = 0; i < winners.length; i += 2) {
      if (!winners[i] || !winners[i + 1]) continue
      insert.run(saveId, save.season, competition, next, idx + 2, date, winners[i], winners[i + 1], next === 'F' ? 1 : 0, i / 2, 1)
    }
  })
  tx()
}

export function clubName(id) {
  return clubById[id]?.name || id
}

export function leaguePair(leagueId) {
  return PAIR_TIER2[leagueId] || null
}
