import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// The engine modules open the SQLite file on import, so point DATA_DIR at a
// throwaway directory before importing anything.
const dir = await mkdtemp(path.join(os.tmpdir(), 'ufm-academy-'))
process.env.DATA_DIR = dir

const { db } = await import('../server/db.js')
const { createSave, getSave, getClubRow } = await import('../server/engine/world.js')
const { SEED_CLUBS } = await import('../server/engine/data.js')
const {
  scoutCost, ensureScoutMarket, hireScout, startMission, processScouting,
  processPromotionDeadlines, recruitProspect, removeAcademyPlayer, promoteAcademyPlayer,
  aiYouthRecruitment, retirePlayers, ACADEMY_CAP,
} = await import('../server/engine/academy.js')
const { developPlayers } = await import('../server/engine/advance.js')

const userId = 'tester'
const saveId = createSave({ userId, clubId: SEED_CLUBS[0].id, managerName: 'Tester' })
const save = () => getSave(saveId)
const club = () => getClubRow(saveId, save().club_id)

function addScout({ judgement = 3, experience = 3 } = {}) {
  const id = (db.prepare('SELECT COALESCE(MAX(id),0) m FROM scouts WHERE save_id=?').get(saveId).m || 0) + 1
  db.prepare(`INSERT INTO scouts (save_id,id,name,judgement,experience,status,market_season,hired_date,months_used,allocation_season)
    VALUES (?,?,?,?,?,'hired',?,?,0,?)`).run(saveId, id, `Scout ${id}`, judgement, experience, save().season, save().date, save().season)
  return db.prepare('SELECT * FROM scouts WHERE save_id=? AND id=?').get(saveId, id)
}

let nextId = 700000
function addPlayer({ isYouth = 2, clubId = null, age = 16, ovr = 55, pot = 80, position = 'ST', promoRequestDate = null, primeAge = 27 } = {}) {
  const id = ++nextId
  db.prepare(`INSERT INTO players (save_id,id,name,first,last,nationality,position,alt,age,ovr,pot,club_id,wage,value,
    contract_start,contract_end,foot,height,weight,playstyles,attrs,morale,fitness,form,squad_number,squad_role,is_youth,
    training_focus,training_intensity,generated,prime_age,promo_request_date)
    VALUES (?,?,?,?,?,?,?,'',?,?,?,?,?,?,NULL,NULL,'Right',175,70,'',?,75,100,0,NULL,'Prospect',?,'Balanced','Normal',1,?,?)`)
    .run(saveId, id, `Prospect ${id}`, 'Test', 'Player', 'England', position, age, ovr, pot, clubId, 500, 100000,
      '{}', isYouth, primeAge, promoRequestDate)
  return id
}

function clearAcademy() {
  db.prepare("UPDATE players SET is_youth=0, club_id=NULL, squad_role='Free Agent' WHERE save_id=? AND club_id=? AND is_youth=1")
    .run(saveId, club().id)
}

function addProspect(opts = {}) {
  const id = addPlayer({ isYouth: 2, clubId: null, ...opts })
  db.prepare(`INSERT INTO youth_prospects (save_id,player_id,scout_id,scout_name,report_id,country,continent,pot_low,pot_high,discovered,status)
    VALUES (?,?,1,'Scout 1',NULL,'England','Europe',?,?,?,'prospect')`)
    .run(saveId, id, opts.potLow ?? 70, opts.potHigh ?? 90, save().date)
  return id
}

test('scout fees halve with every star, from £10m down', () => {
  assert.equal(scoutCost(10), 10_000_000)
  assert.equal(scoutCost(9), 5_000_000)
  assert.equal(scoutCost(8), 2_500_000)
  assert.equal(scoutCost(7), 1_250_000)
  assert.equal(scoutCost(6), 625_000)
  assert.equal(scoutCost(5), 312_500)
  assert.equal(scoutCost(4), 156_250)
  assert.equal(scoutCost(3), 78_125)
  assert.equal(scoutCost(2), 39_063)
})

test('the hiring market offers scouts whose judgement and experience differ', () => {
  ensureScoutMarket(saveId, save().season)
  const market = db.prepare("SELECT * FROM scouts WHERE save_id=? AND status='market'").all(saveId)
  assert.ok(market.length >= 6, 'a market should be generated')
  for (const s of market) {
    assert.ok(s.judgement >= 1 && s.judgement <= 5)
    assert.ok(s.experience >= 1 && s.experience <= 5)
  }
  assert.ok(market.some((s) => s.judgement !== s.experience), 'ratings must not always be identical')
})

test('hiring a scout takes the fee out of the transfer budget', () => {
  const scout = addScout({ judgement: 5, experience: 5 })
  db.prepare('UPDATE scouts SET status=\'market\' WHERE save_id=? AND id=?').run(saveId, scout.id)
  db.prepare('UPDATE clubs SET transfer_budget=?, balance=? WHERE save_id=? AND id=?').run(12_000_000, 20_000_000, saveId, club().id)
  hireScout(saveId, scout.id)
  assert.equal(club().transfer_budget, 2_000_000)
  assert.equal(db.prepare('SELECT status FROM scouts WHERE save_id=? AND id=?').get(saveId, scout.id).status, 'hired')
})

test('an unaffordable scout cannot be hired', () => {
  const scout = addScout({ judgement: 5, experience: 5 })
  db.prepare('UPDATE scouts SET status=\'market\' WHERE save_id=? AND id=?').run(saveId, scout.id)
  db.prepare('UPDATE clubs SET transfer_budget=1000 WHERE save_id=? AND id=?').run(saveId, club().id)
  assert.throws(() => hireScout(saveId, scout.id), /cannot afford/i)
  assert.equal(db.prepare('SELECT status FROM scouts WHERE save_id=? AND id=?').get(saveId, scout.id).status, 'market')
})

test('goalkeepers must be scouted alone and four positions is the limit', () => {
  const scout = addScout()
  assert.throws(() => startMission(saveId, scout.id, { continent: 'Europe', country: 'Spain', positions: ['GK', 'CB'], months: 3 }), /goalkeepers only/i)
  assert.throws(() => startMission(saveId, scout.id, { continent: 'Europe', country: 'Spain', positions: ['ST', 'LW', 'RW', 'CAM', 'CM'], months: 3 }), /one and four/i)
  assert.throws(() => startMission(saveId, scout.id, { continent: 'Europe', country: 'Japan', positions: ['ST'], months: 3 }), /country/i)
  const ok = startMission(saveId, scout.id, { continent: 'Europe', country: 'Spain', positions: ['ST', 'LW'], months: 3 })
  assert.equal(ok.returnDate, '2026-10-01')
})

test('a scout cannot exceed six months of missions in a season', () => {
  const scout = addScout()
  startMission(saveId, scout.id, { continent: 'Europe', country: 'Spain', positions: ['ST'], months: 6 })
  const row = db.prepare('SELECT * FROM scouts WHERE save_id=? AND id=?').get(saveId, scout.id)
  db.prepare('UPDATE scouts SET mission_start=NULL, mission_end=NULL, mission_positions=NULL, next_report=NULL WHERE save_id=? AND id=?').run(saveId, scout.id)
  assert.equal(row.months_used, 6)
  assert.throws(() => startMission(saveId, scout.id, { continent: 'Europe', country: 'Spain', positions: ['ST'], months: 3 }), /0 scouting months left/i)
})

test('reports arrive monthly, carry the experience count, and hide exact potential', () => {
  const scout = addScout({ judgement: 5, experience: 1 })
  startMission(saveId, scout.id, { continent: 'Europe', country: 'Spain', positions: ['ST'], months: 3 })
  const s = save()

  processScouting(saveId, '2026-07-31', s)
  assert.equal(db.prepare('SELECT COUNT(*) c FROM youth_reports WHERE save_id=? AND scout_id=?').get(saveId, scout.id).c, 0, 'no report before the first month')

  processScouting(saveId, '2026-08-01', s)
  let reports = db.prepare('SELECT * FROM youth_reports WHERE save_id=? AND scout_id=? ORDER BY date').all(saveId, scout.id)
  assert.equal(reports.length, 1)
  assert.equal(JSON.parse(reports[0].player_ids).length, 3, 'one-star experience finds three players')

  processScouting(saveId, '2026-10-01', s)
  reports = db.prepare('SELECT * FROM youth_reports WHERE save_id=? AND scout_id=? ORDER BY date').all(saveId, scout.id)
  assert.equal(reports.length, 3, 'a three-month mission files three reports')
  assert.deepEqual(reports.map((r) => r.date), ['2026-08-01', '2026-09-01', '2026-10-01'])
  assert.equal(db.prepare('SELECT mission_start FROM scouts WHERE save_id=? AND id=?').get(saveId, scout.id).mission_start, null, 'the scout comes home')

  for (const report of reports) {
    for (const id of JSON.parse(report.player_ids)) {
      const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=?').get(saveId, id)
      const meta = db.prepare('SELECT * FROM youth_prospects WHERE save_id=? AND player_id=?').get(saveId, id)
      assert.equal(p.position, 'ST', 'only the scouted positions are found')
      assert.equal(p.nationality, 'Spain', 'players come from the scouted country')
      assert.ok(p.age >= 14 && p.age <= 17, `age ${p.age} outside 14-17`)
      assert.equal(p.is_youth, 2, 'prospects are not yet in an academy')
      assert.ok(meta.pot_low <= p.pot && p.pot <= meta.pot_high, 'true potential sits inside the reported range')
      assert.ok(meta.pot_high > meta.pot_low, 'the range is not a single number')
    }
  }
})

test('five-star experience files fifteen players in one report', () => {
  const scout = addScout({ judgement: 2, experience: 5 })
  startMission(saveId, scout.id, { continent: 'South America', country: 'Brazil', positions: ['CAM', 'LW', 'RW', 'ST'], months: 3 })
  processScouting(saveId, '2026-08-01', save())
  const report = db.prepare('SELECT * FROM youth_reports WHERE save_id=? AND scout_id=?').get(saveId, scout.id)
  assert.equal(JSON.parse(report.player_ids).length, 15)
})

test('judgement sets the average potential of the players found', () => {
  const high = addScout({ judgement: 5, experience: 5 })
  startMission(saveId, high.id, { continent: 'Europe', country: 'Spain', positions: ['ST'], months: 3 })
  processScouting(saveId, '2026-08-01', save())
  const highReport = db.prepare('SELECT * FROM youth_reports WHERE save_id=? AND scout_id=?').get(saveId, high.id)
  const highPot = JSON.parse(highReport.player_ids).map((id) => db.prepare('SELECT pot FROM players WHERE save_id=? AND id=?').get(saveId, id).pot)
  const highAvg = highPot.reduce((a, b) => a + b, 0) / highPot.length
  assert.ok(highAvg > 78, `five-star judgement should average near 86, got ${highAvg.toFixed(1)}`)

  const low = addScout({ judgement: 1, experience: 5 })
  startMission(saveId, low.id, { continent: 'Europe', country: 'Spain', positions: ['ST'], months: 3 })
  processScouting(saveId, '2026-08-01', save())
  const lowReport = db.prepare('SELECT * FROM youth_reports WHERE save_id=? AND scout_id=?').get(saveId, low.id)
  const lowPot = JSON.parse(lowReport.player_ids).map((id) => db.prepare('SELECT pot FROM players WHERE save_id=? AND id=?').get(saveId, id).pot)
  const lowAvg = lowPot.reduce((a, b) => a + b, 0) / lowPot.length
  assert.ok(lowAvg < 76, `one-star judgement should average near 66, got ${lowAvg.toFixed(1)}`)
})

test('the academy stops at twenty players', () => {
  clearAcademy()
  const ids = []
  for (let i = 0; i < ACADEMY_CAP; i++) ids.push(addProspect({ pot: 85, potLow: 78, potHigh: 92 }))
  for (const id of ids) recruitProspect(saveId, id)
  const count = db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND club_id=? AND is_youth=1').get(saveId, club().id).c
  assert.equal(count, ACADEMY_CAP)
  const extra = addProspect({ pot: 88, potLow: 80, potHigh: 95 })
  assert.throws(() => recruitProspect(saveId, extra), /full/i)

  removeAcademyPlayer(saveId, ids[0])
  const after = db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND club_id=? AND is_youth=1').get(saveId, club().id).c
  assert.equal(after, ACADEMY_CAP - 1)
  recruitProspect(saveId, extra)
  assert.equal(db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND club_id=? AND is_youth=1').get(saveId, club().id).c, ACADEMY_CAP)
})

test('recruiting keeps the same player and reveals his real potential', () => {
  clearAcademy()
  const id = addProspect({ pot: 87, potLow: 79, potHigh: 93, age: 16 })
  recruitProspect(saveId, id)
  const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=?').get(saveId, id)
  assert.equal(p.pot, 87, 'potential is not rerolled on recruitment')
  assert.equal(p.is_youth, 1)
  assert.equal(p.club_id, club().id)
  assert.ok(p.prime_age >= 25 && p.prime_age <= 30)
  assert.equal(db.prepare('SELECT status FROM youth_prospects WHERE save_id=? AND player_id=?').get(saveId, id).status, 'recruited')
})

test('promoting keeps development intact and clears the request', () => {
  clearAcademy()
  const id = addProspect({ pot: 84, potLow: 76, potHigh: 91 })
  recruitProspect(saveId, id)
  db.prepare('UPDATE players SET promo_request_date=? WHERE save_id=? AND id=?').run('2026-09-01', saveId, id)
  promoteAcademyPlayer(saveId, id)
  const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=?').get(saveId, id)
  assert.equal(p.is_youth, 0)
  assert.equal(p.pot, 84)
  assert.equal(p.promo_request_date, null)
  assert.equal(p.club_id, club().id)
})

test('an academy player who is not promoted within a month leaves for good', () => {
  clearAcademy()
  const id = addProspect({ pot: 82, potLow: 74, potHigh: 90, age: 18 })
  recruitProspect(saveId, id)
  db.prepare('UPDATE players SET promo_request_date=? WHERE save_id=? AND id=?').run('2026-09-01', saveId, id)
  processPromotionDeadlines(saveId, '2026-09-30', save())
  assert.equal(db.prepare('SELECT is_youth FROM players WHERE save_id=? AND id=?').get(saveId, id).is_youth, 1, 'still in the academy before the deadline')
  processPromotionDeadlines(saveId, '2026-10-01', save())
  const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=?').get(saveId, id)
  assert.equal(p.is_youth, 0)
  assert.equal(p.club_id, null)
})

test('development is front-loaded and never passes potential', () => {
  const id = addPlayer({ isYouth: 1, clubId: club().id, age: 15, ovr: 56, pot: 66, primeAge: 30 })
  db.prepare('UPDATE clubs SET training_facilities=10 WHERE save_id=? AND id=?').run(saveId, club().id)
  const before = db.prepare('SELECT ovr FROM players WHERE save_id=? AND id=?').get(saveId, id).ovr
  for (let i = 0; i < 300; i++) developPlayers(saveId, '2026-09-01', 1)
  const after = db.prepare('SELECT ovr FROM players WHERE save_id=? AND id=?').get(saveId, id).ovr
  assert.ok(after > before, 'a young player with room should improve')
  assert.ok(after <= 66, `development must stop at potential, got ${after}`)
})

test('veterans retire and are removed from their squad', () => {
  const id = addPlayer({ isYouth: 0, clubId: club().id, age: 39, ovr: 70, pot: 70 })
  const before = db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND id=?').get(saveId, id).c
  assert.equal(before, 1)
  retirePlayers(saveId, 2026, '2027-06-30', club().id)
  assert.equal(db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND id=?').get(saveId, id).c, 0)
  assert.equal(db.prepare('SELECT COUNT(*) c FROM retirements WHERE save_id=? AND player_id=?').get(saveId, id).c, 1)
})

test('AI clubs recruit one to three 17-19 year olds and the user club does not', () => {
  const clubs = db.prepare('SELECT * FROM clubs WHERE save_id=?').all(saveId)
  const finalPos = {}
  for (const c of clubs) {
    const size = clubs.filter((x) => x.league_id === c.league_id).length
    finalPos[c.id] = { position: Math.max(1, Math.round(size / 2)), size, league: c.league_id }
  }
  const userClubId = club().id
  const idsBefore = new Set(db.prepare('SELECT id FROM players WHERE save_id=?').all(saveId).map((r) => r.id))
  const squadBefore = Object.fromEntries(clubs.map((c) => [c.id,
    db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND club_id=? AND is_youth=0').get(saveId, c.id).c]))

  aiYouthRecruitment(saveId, 2026, '2027-06-30', finalPos, userClubId)

  const recruited = db.prepare('SELECT * FROM players WHERE save_id=?').all(saveId).filter((p) => !idsBefore.has(p.id))
  assert.ok(recruited.every((p) => p.club_id !== userClubId), 'the user club must only use its own academy')
  for (const c of clubs) {
    if (c.id === userClubId) continue
    const mine = recruited.filter((p) => p.club_id === c.id)
    if (squadBefore[c.id] >= 26) { assert.equal(mine.length, 0); continue }
    assert.ok(mine.length >= 1 && mine.length <= 3, `${c.name} recruited ${mine.length}`)
    for (const p of mine) {
      assert.ok(p.age >= 17 && p.age <= 19, `${c.name} signed a ${p.age}-year-old`)
      assert.ok(p.pot >= p.ovr, 'potential must not sit below current ability')
    }
  }
})
