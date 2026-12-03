import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// The engine modules open the SQLite file on import, so point DATA_DIR at a
// throwaway directory before importing anything.
const dir = await mkdtemp(path.join(os.tmpdir(), 'ufm-engine-'))
process.env.DATA_DIR = dir

const { db } = await import('../server/db.js')
const { ratingOf, makeSub, tickMatch } = await import('../server/engine/sim.js')
const { transferPeriod, hasTransferredThisPeriod, executeTransfer } = await import('../server/engine/transfers.js')
const { getLineup } = await import('../server/engine/world.js')

const SAVE = 'save-1'

function side(score, contrib, squad) {
  return { score, contrib, squad, starters: Object.keys(contrib).map((id) => ({ playerId: Number(id), slot: 0 })) }
}

function state(homeScore, awayScore, contrib, squad) {
  return { home: side(homeScore, contrib, squad), away: side(awayScore, {}, {}) }
}

function player(id, position) {
  return { id, name: `Player ${id}`, position, ovr: 80 }
}

test('a late substitute who scores is rated on his contribution, not his minutes', () => {
  const squad = { 1: player(1, 'ST') }
  const s = state(1, 0, { 1: { min: 8, goals: 1, assists: 0, saves: 0, yellow: 0, red: 0, started: false, slot: 9, noise: 0 } }, squad)
  const rating = ratingOf(s, 'home', 1)
  assert.ok(rating >= 6.9, `expected a strong rating for a match-winning cameo, got ${rating}`)
  assert.ok(rating <= 8.5, `a single goal should not be an automatic 9+, got ${rating}`)
})

test('a player who never took the pitch has no rating', () => {
  const squad = { 2: player(2, 'CM') }
  const s = state(0, 0, { 2: { min: 0, goals: 0, assists: 0, saves: 0, yellow: 0, red: 0, started: false, slot: 21, noise: 0 } }, squad)
  assert.equal(ratingOf(s, 'home', 2), null)
})

test('a goalkeeper shipping four goals is rated below a clean sheet', () => {
  const squad = { 1: player(1, 'GK'), 2: player(2, 'GK') }
  const beaten = state(0, 4, { 1: { min: 90, goals: 0, assists: 0, saves: 2, yellow: 0, red: 0, started: true, slot: 0, noise: 0 } }, squad)
  const clean = state(0, 0, { 2: { min: 90, goals: 0, assists: 0, saves: 5, yellow: 0, red: 0, started: true, slot: 0, noise: 0 } }, squad)
  const low = ratingOf(beaten, 'home', 1)
  const high = ratingOf(clean, 'home', 2)
  assert.ok(low < 6.2, `conceding four should hurt, got ${low}`)
  assert.ok(high > 7.0, `clean sheet with saves should score well, got ${high}`)
})

test('saves are only credited to the keeper who made them', () => {
  const squad = { 1: player(1, 'GK'), 2: player(2, 'ST') }
  const s = state(0, 0, {
    1: { min: 90, goals: 0, assists: 0, saves: 6, yellow: 0, red: 0, started: true, slot: 0, noise: 0 },
    2: { min: 90, goals: 0, assists: 0, saves: 0, yellow: 0, red: 0, started: true, slot: 9, noise: 0 },
  }, squad)
  assert.ok(ratingOf(s, 'home', 1) > ratingOf(s, 'home', 2))
})

test('a substitute who comes on plays real minutes and is rated', () => {
  const slots = ['GK', 'LB', 'CB', 'CB', 'RB', 'CM', 'CDM', 'CM', 'LW', 'ST', 'RW']
  const mk = (prefix) => {
    const squad = {}
    const starters = slots.map((position, i) => {
      const id = prefix * 100 + i
      squad[id] = player(id, position)
      return { playerId: id, slot: i }
    })
    const bench = [prefix * 100 + 90, prefix * 100 + 91]
    for (const id of bench) squad[id] = player(id, 'ST')
    const contrib = {}
    for (const st of starters) contrib[st.playerId] = { min: 0, goals: 0, assists: 0, saves: 0, yellow: 0, red: 0, started: true, slot: st.slot, noise: 0 }
    return {
      side: prefix === 1 ? 'home' : 'away', clubId: `c${prefix}`, name: `Club ${prefix}`, short: `C${prefix}`,
      starters, bench, squad, contrib, subsUsed: 0, score: 0,
      tactics: { formation: '4-3-3', mentality: 3, pressing: 3, defLine: 3, tempo: 3 },
      stats: { shots: 0, sot: 0, corners: 0, fouls: 0, yellow: 0, red: 0, xg: 0, poss: 50 },
    }
  }
  const state = { minute: 0, events: [], injuries: [], home: mk(1), away: mk(2), finished: false, neutral: false }
  tickMatch(state, 10)
  const onPitch = state.home.starters.find((st) => state.home.squad[st.playerId].position !== 'GK')
  const benchId = state.home.bench[0]
  const sub = makeSub(state, 'home', onPitch.playerId, benchId)
  assert.equal(sub.ok, true)
  tickMatch(state, 80)

  const entry = state.home.contrib[benchId]
  assert.ok(entry.min > 0 && entry.min < 90, `substitute minutes should be tracked, got ${entry.min}`)
  const rating = ratingOf(state, 'home', benchId)
  assert.ok(rating >= 5 && rating <= 9, `substitute must receive a rating, got ${rating}`)
  // anyone who never took the pitch is not rated
  for (const id of state.home.bench) assert.equal(ratingOf(state, 'home', id), null)
})

test('transfer periods split into the summer and winter windows', () => {
  assert.deepEqual(transferPeriod('2026-08-14'), { key: '2026-summer', start: '2026-07-01', end: '2026-09-01' })
  assert.deepEqual(transferPeriod('2027-01-20'), { key: '2026-winter', start: '2027-01-01', end: '2027-01-31' })
  assert.equal(transferPeriod('2026-11-03'), null)
})

test('a player cannot complete two moves in the same window', () => {
  db.prepare('INSERT INTO clubs (save_id,id,name) VALUES (?,?,?)').run(SAVE, 'A', 'Club A')
  db.prepare('INSERT INTO clubs (save_id,id,name) VALUES (?,?,?)').run(SAVE, 'B', 'Club B')
  db.prepare('INSERT INTO clubs (save_id,id,name) VALUES (?,?,?)').run(SAVE, 'C', 'Club C')
  db.prepare('INSERT INTO players (save_id,id,name,club_id,wage,is_youth) VALUES (?,?,?,?,?,0)')
    .run(SAVE, 10, 'Guillaume Restes', 'A', 10000)

  assert.equal(hasTransferredThisPeriod(SAVE, 10, '2026-08-01'), false)
  const first = executeTransfer(SAVE, 10, 'B', { fee: 100, date: '2026-08-01', season: 2026 })
  assert.ok(first, 'the first move should complete')
  assert.equal(hasTransferredThisPeriod(SAVE, 10, '2026-08-20'), true)

  const second = executeTransfer(SAVE, 10, 'C', { fee: 100, date: '2026-08-20', season: 2026 })
  assert.equal(second, null, 'the second move in the same window must be refused')
  assert.equal(db.prepare('SELECT club_id FROM players WHERE save_id=? AND id=?').get(SAVE, 10).club_id, 'B')

  // a new window lifts the restriction
  assert.equal(hasTransferredThisPeriod(SAVE, 10, '2027-01-05'), false)
  const winter = executeTransfer(SAVE, 10, 'C', { fee: 100, date: '2027-01-05', season: 2026 })
  assert.ok(winter, 'a move in the next window is allowed')
})

test('a transferred player is removed from his old club line-up', () => {
  db.prepare('INSERT INTO clubs (save_id,id,name) VALUES (?,?,?)').run(SAVE, 'D', 'Club D')
  db.prepare('INSERT INTO players (save_id,id,name,club_id,is_youth) VALUES (?,?,?,?,0)').run(SAVE, 20, 'Leaving Player', 'D')
  db.prepare('INSERT INTO players (save_id,id,name,club_id,is_youth) VALUES (?,?,?,?,0)').run(SAVE, 21, 'Staying Player', 'D')
  db.prepare('INSERT INTO lineups (save_id,club_id,player_id,slot) VALUES (?,?,?,?)').run(SAVE, 'D', 20, 0)
  db.prepare('INSERT INTO lineups (save_id,club_id,player_id,slot) VALUES (?,?,?,?)').run(SAVE, 'D', 21, 1)

  executeTransfer(SAVE, 20, 'B', { fee: 0, date: '2026-08-02', season: 2026 })
  const lineup = getLineup(SAVE, 'D')
  assert.deepEqual(lineup.starters.map((s) => s.playerId), [21])
})

test('stale line-up rows left by an older save are pruned on read', () => {
  db.prepare('INSERT INTO clubs (save_id,id,name) VALUES (?,?,?)').run(SAVE, 'E', 'Club E')
  db.prepare('INSERT INTO players (save_id,id,name,club_id,is_youth) VALUES (?,?,?,?,0)').run(SAVE, 30, 'Present Player', 'E')
  // 31 no longer belongs to club E (sold before the fix shipped)
  db.prepare('INSERT INTO players (save_id,id,name,club_id,is_youth) VALUES (?,?,?,?,0)').run(SAVE, 31, 'Sold Player', 'B')
  db.prepare('INSERT INTO lineups (save_id,club_id,player_id,slot) VALUES (?,?,?,?)').run(SAVE, 'E', 30, 0)
  db.prepare('INSERT INTO lineups (save_id,club_id,player_id,slot) VALUES (?,?,?,?)').run(SAVE, 'E', 31, 1)

  const lineup = getLineup(SAVE, 'E')
  assert.deepEqual(lineup.starters.map((s) => s.playerId), [30])
  const remaining = db.prepare('SELECT player_id FROM lineups WHERE save_id=? AND club_id=?').all(SAVE, 'E')
  assert.deepEqual(remaining.map((r) => r.player_id), [30])
})

test('board targets follow a club\'s standing in the league', async () => {
  const { objectiveFor } = await import('../server/engine/board.js')
  const clubs = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, reputation: 10 - i * 0.4 }))
  assert.equal(objectiveFor(clubs[0], clubs).target, 1)
  assert.equal(objectiveFor(clubs[3], clubs).target, 5)
  assert.equal(objectiveFor(clubs[7], clubs).target, 10)
  assert.equal(objectiveFor(clubs[19], clubs).target, 17)
})

test('a big club that misses its board objective is sacked', async () => {
  const { evaluateSeason } = await import('../server/engine/board.js')
  const city = { name: 'Manchester City', reputation: 9, objective_target: 5 }
  assert.equal(evaluateSeason({ club: city, position: 4, size: 20 }).sacked, false)
  assert.equal(evaluateSeason({ club: city, position: 6, size: 20 }).sacked, true)
  const villa = { name: 'Aston Villa', reputation: 7, objective_target: 10 }
  assert.equal(evaluateSeason({ club: villa, position: 10, size: 20 }).sacked, false)
  assert.equal(evaluateSeason({ club: villa, position: 11, size: 20 }).sacked, true)
})

test('a small club survives a bad finish only while it improves', async () => {
  const { evaluateSeason } = await import('../server/engine/board.js')
  const club = { name: 'Coventry', reputation: 4, objective_target: 15 }
  assert.equal(evaluateSeason({ club, position: 17, size: 20, previousPosition: 19 }).sacked, false)
  assert.equal(evaluateSeason({ club, position: 17, size: 20, previousPosition: 16 }).sacked, true)
  assert.equal(evaluateSeason({ club, position: 20, size: 20, previousPosition: 18 }).sacked, true)
})

test('job offers come from clubs below the job that was lost', async () => {
  const { pickJobOffers } = await import('../server/engine/board.js')
  const clubs = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, league_id: `l${i % 4}`, reputation: 10 - i * 0.4 }))
  const old = clubs[0]
  const offers = pickJobOffers(clubs, old)
  assert.equal(offers.length, 3)
  assert.ok(offers.every((o) => o.id !== old.id && o.reputation <= 9))
})
