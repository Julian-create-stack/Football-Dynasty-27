// Youth academy and scouting network: hiring scouts, running missions,
// generating prospects with an uncertain potential range, recruiting them into
// a 20-player academy, promotion requests, AI youth recruitment and retirement.
import { db } from '../db.js'
import { getSave, getClubRow, addNews } from './world.js'
import { marketValue, wageExpectation } from './transfers.js'
import { YOUTH_NAME_POOLS } from './youth.js'
import {
  CONTINENTS, CONTINENT_NAMES, SCOUT_POSITIONS, randomScoutName, addMonths,
} from './geography.js'

export const ACADEMY_CAP = 20
export const MAX_SCOUT_MONTHS = 6

// Experience drives how many players a scout finds in each monthly report.
const EXPERIENCE_COUNT = { 1: 3, 2: 6, 3: 9, 4: 12, 5: 15 }
// Judgement drives the average potential of the players found.
const JUDGEMENT_AVERAGE = { 1: 66, 2: 72, 3: 79, 4: 82, 5: 86 }
// Starting overall by age band for a discovered prospect.
const AGE_BAND = { 14: [50, 52], 15: [54, 58], 16: [59, 62], 17: [64, 66] }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1))
// Roughly bell-shaped noise with a standard deviation of 0.5.
const normalish = () => Math.random() + Math.random() + Math.random() - 1.5

// Each extra star halves the fee: 10 stars = £10m down to 2 stars = £39,063.
export function scoutCost(overall) {
  return Math.round(10_000_000 / 2 ** (10 - overall))
}

export function scoutOverall(row) {
  return row.judgement + row.experience
}

function buildAttrs(ovr, position) {
  const keys = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physicality', 'finishing',
    'shot_power', 'long_shots', 'positioning', 'volleys', 'penalties', 'short_passing', 'long_passing',
    'vision', 'crossing', 'curve', 'fk_accuracy', 'ball_control', 'agility', 'balance', 'reactions',
    'composure', 'acceleration', 'sprint_speed', 'stamina', 'strength', 'jumping', 'aggression',
    'interceptions', 'awareness', 'standing_tackle', 'sliding_tackle', 'heading', 'gk_diving',
    'gk_handling', 'gk_kicking', 'gk_positioning', 'gk_reflexes']
  const attrs = {}
  for (const k of keys) attrs[k] = clamp(ovr + Math.round((Math.random() - 0.5) * 14), 25, 88)
  if (position === 'GK') {
    for (const k of ['gk_diving', 'gk_handling', 'gk_kicking', 'gk_positioning', 'gk_reflexes']) {
      attrs[k] = clamp(ovr + 4, 40, 85)
    }
  }
  return attrs
}

function nextPlayerId(saveId) {
  const row = db.prepare('SELECT MAX(id) as m FROM players WHERE save_id=?').get(saveId)
  return Math.max(900000, (row?.m || 0) + 1)
}

function nextSquadNumber(saveId, clubId) {
  const used = new Set(db.prepare('SELECT squad_number FROM players WHERE save_id=? AND club_id=?').all(saveId, clubId).map((r) => r.squad_number))
  let n = 30
  while (used.has(n) && n < 99) n++
  return n
}

const GENERIC_FIRST = ['Alex', 'Ben', 'Cem', 'Davi', 'Emre', 'Femi', 'Gabriel', 'Hiro', 'Ismail', 'Jonas',
  'Kofi', 'Lucas', 'Mateo', 'Nico', 'Omar', 'Pedro', 'Quim', 'Rafael', 'Samir', 'Tariq', 'Umar', 'Victor',
  'Wataru', 'Youssef', 'Zaid', 'Andrés', 'Bruno', 'Caio', 'Dmitri', 'Elias']
const GENERIC_LAST = ['Abara', 'Bakker', 'Costa', 'Dembélé', 'Eriksen', 'Ferreira', 'Guler', 'Haddad',
  'Ibrahim', 'Jovanović', 'Kaya', 'Lima', 'Mensah', 'Nakamura', 'Okafor', 'Pereira', 'Quintero', 'Rahimi',
  'Sato', 'Teixeira', 'Ueda', 'Vargas', 'Wang', 'Yilmaz', 'Zubair', 'Andersen', 'Bianchi', 'Cardoso']

function playerName(country) {
  const pool = YOUTH_NAME_POOLS.FIRST[country] ? YOUTH_NAME_POOLS : null
  const first = pool ? pick(pool.FIRST[country]) : pick(GENERIC_FIRST)
  const last = pool ? pick(pool.LAST[country]) : pick(GENERIC_LAST)
  return { first, last, name: `${first} ${last}` }
}

function potentialFor(judgement) {
  const avg = JUDGEMENT_AVERAGE[judgement] || 72
  return clamp(Math.round(avg + normalish() * 11), 50, 96)
}

// The estimate shown in a report. Higher judgement narrows it, but even the
// best scouts occasionally misjudge a prospect; the true potential always sits
// inside the reported band.
function potentialRange(pot, judgement) {
  const base = 5 + (5 - judgement) * 1.8
  const half = (base + Math.random() * 5) * (Math.random() < 0.18 ? 1.5 : 1)
  const low = clamp(Math.round(pot - half * (0.3 + Math.random() * 1.7)), 40, pot)
  const high = clamp(Math.round(pot + half * (0.3 + Math.random() * 1.7)), pot, 99)
  return [low, Math.max(high, low + 3)]
}

function createProspect(saveId, scout, { country, continent, position, reportId, date }) {
  const age = randInt(14, 17)
  const pot = potentialFor(scout.judgement)
  const band = AGE_BAND[age] || AGE_BAND[17]
  const ovr = clamp(randInt(band[0], band[1]), 40, pot - 2)
  const [potLow, potHigh] = potentialRange(pot, scout.judgement)
  const { first, last, name } = playerName(country)
  const id = nextPlayerId(saveId)
  const attrs = buildAttrs(ovr, position)
  const primeAge = randInt(25, 30)
  db.prepare(`INSERT INTO players (save_id,id,name,first,last,nationality,position,alt,age,ovr,pot,club_id,wage,value,
    contract_start,contract_end,foot,height,weight,playstyles,attrs,morale,fitness,form,squad_number,squad_role,is_youth,
    training_focus,training_intensity,generated,prime_age)
    VALUES (?,?,?,?,?,?,?,'',?,?,?,NULL,0,?,NULL,NULL,'Right',?,?,'',?,70,100,0,NULL,'Prospect',2,'Balanced','Normal',1,?)`)
    .run(saveId, id, name, first, last, country, position, age, ovr, pot,
      Math.round(marketValue(ovr, age, pot, 3) * 0.6),
      165 + randInt(0, 20), 58 + randInt(0, 16), JSON.stringify(attrs), primeAge)
  db.prepare(`INSERT INTO youth_prospects (save_id,player_id,scout_id,scout_name,report_id,country,continent,pot_low,pot_high,discovered,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,'prospect')`)
    .run(saveId, id, scout.id, scout.name, reportId, country, continent, potLow, potHigh, date)
  return id
}

// ---------------------------------------------------------------- scout market

function insertScout(saveId, season, status = 'market') {
  const judgement = randInt(1, 5)
  const experience = randInt(1, 5)
  const id = (db.prepare('SELECT COALESCE(MAX(id),0) m FROM scouts WHERE save_id=?').get(saveId).m || 0) + 1
  db.prepare(`INSERT INTO scouts (save_id,id,name,judgement,experience,status,market_season,months_used,allocation_season)
    VALUES (?,?,?,?,?,?,?,0,?)`).run(saveId, id, randomScoutName(), judgement, experience, status, season, season)
  return db.prepare('SELECT * FROM scouts WHERE save_id=? AND id=?').get(saveId, id)
}

export function ensureScoutMarket(saveId, season) {
  const market = db.prepare("SELECT COUNT(*) c FROM scouts WHERE save_id=? AND status='market' AND market_season=?").get(saveId, season).c
  if (market >= 6) return
  // A fresh shortlist each season; unhired scouts from an older season move on.
  db.prepare("DELETE FROM scouts WHERE save_id=? AND status='market' AND (market_season IS NULL OR market_season<>?)").run(saveId, season)
  const current = db.prepare("SELECT COUNT(*) c FROM scouts WHERE save_id=? AND status='market' AND market_season=?").get(saveId, season).c
  for (let i = current; i < 10; i++) insertScout(saveId, season, 'market')
}

export function scoutDto(row) {
  if (!row) return null
  const overall = scoutOverall(row)
  const onMission = !!row.mission_start
  return {
    id: row.id,
    name: row.name,
    judgement: row.judgement,
    experience: row.experience,
    overall,
    cost: scoutCost(overall),
    status: row.status,
    hiredDate: row.hired_date,
    monthsUsed: row.months_used || 0,
    monthsRemaining: Math.max(0, MAX_SCOUT_MONTHS - (row.months_used || 0)),
    onMission,
    mission: onMission ? {
      continent: row.mission_continent,
      country: row.mission_country,
      positions: JSON.parse(row.mission_positions || '[]'),
      months: row.mission_months,
      start: row.mission_start,
      end: row.mission_end,
      nextReport: row.next_report,
    } : null,
  }
}

export function getHiredScouts(saveId) {
  return db.prepare("SELECT * FROM scouts WHERE save_id=? AND status='hired' ORDER BY id").all(saveId)
}

export function hireScout(saveId, scoutId) {
  const save = getSave(saveId)
  const club = getClubRow(saveId, save.club_id)
  const scout = db.prepare("SELECT * FROM scouts WHERE save_id=? AND id=? AND status='market'").get(saveId, scoutId)
  if (!scout) throw new Error('That scout is no longer available')
  const cost = scoutCost(scoutOverall(scout))
  if (club.transfer_budget < cost) throw new Error(`You cannot afford this scout. ${Math.round(cost / 1e6 * 10) / 10}m needed.`)
  db.transaction(() => {
    db.prepare("UPDATE scouts SET status='hired', hired_date=?, months_used=0, allocation_season=? WHERE save_id=? AND id=?")
      .run(save.date, save.season, saveId, scoutId)
    db.prepare('UPDATE clubs SET transfer_budget=MAX(0, transfer_budget-?), balance=balance-? WHERE save_id=? AND id=?')
      .run(cost, cost, saveId, club.id)
    db.prepare('INSERT INTO finances (save_id,club_id,date,season,type,description,amount) VALUES (?,?,?,?,?,?,?)')
      .run(saveId, club.id, save.date, save.season, 'Scouting', `Scout hire: ${scout.name}`, -cost)
  })()
  addNews(saveId, {
    date: save.date, type: 'youth', clubId: club.id,
    title: `${scout.name} joins the scouting network`,
    body: `${scout.name} has been hired for £${cost.toLocaleString('en-GB')}. Judgement ${scout.judgement}/5, Experience ${scout.experience}/5.`,
  })
  return { ok: true, cost }
}

export function startMission(saveId, scoutId, { continent, country, positions, months }) {
  const save = getSave(saveId)
  const scout = db.prepare("SELECT * FROM scouts WHERE save_id=? AND id=? AND status='hired'").get(saveId, scoutId)
  if (!scout) throw new Error('Scout not found')
  if (scout.mission_start) throw new Error('That scout is already on a mission')
  const monthsWanted = Number(months)
  if (![3, 6].includes(monthsWanted)) throw new Error('A mission must be three or six months')
  const used = scout.months_used || 0
  if (used + monthsWanted > MAX_SCOUT_MONTHS) {
    throw new Error(`That scout has ${Math.max(0, MAX_SCOUT_MONTHS - used)} scouting months left this season`)
  }
  if (!CONTINENTS[continent]) throw new Error('Choose a continent')
  if (!CONTINENTS[continent].includes(country)) throw new Error('Choose a country on that continent')
  const list = Array.isArray(positions) ? [...new Set(positions)] : []
  if (!list.length || list.length > 4) throw new Error('Choose between one and four positions')
  if (list.some((p) => !SCOUT_POSITIONS.includes(p))) throw new Error('Unknown position selected')
  if (list.includes('GK') && list.length > 1) throw new Error('A goalkeeper mission must scout goalkeepers only')

  const start = save.date
  const end = addMonths(start, monthsWanted)
  db.prepare(`UPDATE scouts SET mission_continent=?, mission_country=?, mission_positions=?, mission_months=?,
    mission_start=?, mission_end=?, next_report=?, months_used=? WHERE save_id=? AND id=?`)
    .run(continent, country, JSON.stringify(list), monthsWanted, start, end, addMonths(start, 1), used + monthsWanted, saveId, scoutId)
  addNews(saveId, {
    date: start, type: 'youth', clubId: save.club_id,
    title: `${scout.name} travels to ${country}`,
    body: `A ${monthsWanted}-month mission scouting ${list.join(', ')} in ${country}. Reports arrive monthly from ${addMonths(start, 1)}.`,
  })
  return { ok: true, returnDate: end }
}

// ------------------------------------------------------------ monthly reports

function generateReport(saveId, save, scout, date) {
  const positions = JSON.parse(scout.mission_positions || '[]')
  const count = EXPERIENCE_COUNT[scout.experience] || 3
  const info = db.prepare('INSERT INTO youth_reports (save_id,scout_id,scout_name,date,continent,country,positions,player_ids,read) VALUES (?,?,?,?,?,?,?,\'[]\',0)')
    .run(saveId, scout.id, scout.name, date, scout.mission_continent, scout.mission_country, scout.mission_positions)
  const reportId = Number(info.lastInsertRowid)
  const ids = []
  for (let i = 0; i < count; i++) {
    ids.push(createProspect(saveId, scout, {
      country: scout.mission_country,
      continent: scout.mission_continent,
      position: pick(positions),
      reportId,
      date,
    }))
  }
  db.prepare('UPDATE youth_reports SET player_ids=? WHERE id=?').run(JSON.stringify(ids), reportId)
  addNews(saveId, {
    date, type: 'youth', clubId: save.club_id,
    title: `Scouting report: ${scout.mission_country}`,
    body: `${scout.name} has filed a report with ${count} prospect${count === 1 ? '' : 's'} from ${scout.mission_country}.`,
  })
  return reportId
}

export function processScouting(saveId, date, save) {
  const scouts = db.prepare('SELECT * FROM scouts WHERE save_id=? AND mission_start IS NOT NULL').all(saveId)
  for (const scout of scouts) {
    let next = scout.next_report
    let guard = 0
    while (next && date >= next && next <= scout.mission_end && guard < 12) {
      generateReport(saveId, save, scout, next)
      next = addMonths(next, 1)
      guard++
    }
    if (date >= scout.mission_end) {
      db.prepare(`UPDATE scouts SET mission_continent=NULL, mission_country=NULL, mission_positions=NULL,
        mission_months=NULL, mission_start=NULL, mission_end=NULL, next_report=NULL WHERE save_id=? AND id=?`)
        .run(saveId, scout.id)
      addNews(saveId, {
        date, type: 'youth', clubId: save.club_id,
        title: `${scout.name} returns from ${scout.mission_country}`,
        body: `${scout.name} is back from a ${scout.mission_months}-month mission in ${scout.mission_country}. Reports stay available in the youth academy.`,
      })
    } else if (next !== scout.next_report) {
      db.prepare('UPDATE scouts SET next_report=? WHERE save_id=? AND id=?').run(next, saveId, scout.id)
    }
  }
}

// --------------------------------------------------------- promotion requests

function academyPlayers(saveId, clubId) {
  return db.prepare('SELECT * FROM players WHERE save_id=? AND club_id=? AND is_youth=1 ORDER BY pot DESC').all(saveId, clubId)
}

export function processPromotionRequests(saveId, date, save) {
  if (!save.club_id) return
  if (Number(date.slice(8, 10)) !== 1) return
  const players = academyPlayers(saveId, save.club_id).filter((p) => !p.promo_request_date)
  for (const p of players) {
    if (p.age < 17 || p.age > 19) continue
    if (Math.random() >= 0.09) continue
    db.prepare('UPDATE players SET promo_request_date=? WHERE save_id=? AND id=?').run(date, saveId, p.id)
    addNews(saveId, {
      date, type: 'youth', clubId: save.club_id,
      title: `${p.name} wants first-team football`,
      body: `Your academy player ${p.name} is becoming frustrated with their lack of senior opportunities and wants to be promoted to the first team. You have one month to promote them or they will leave.`,
    })
  }
}

export function processPromotionDeadlines(saveId, date, save) {
  if (!save.club_id) return
  const pending = db.prepare('SELECT * FROM players WHERE save_id=? AND club_id=? AND is_youth=1 AND promo_request_date IS NOT NULL')
    .all(saveId, save.club_id)
  for (const p of pending) {
    if (date < addMonths(p.promo_request_date, 1)) continue
    db.prepare("UPDATE players SET club_id=NULL, is_youth=0, squad_role='Free Agent', promo_request_date=NULL, contract_end=? WHERE save_id=? AND id=?")
      .run(save.season, saveId, p.id)
    db.prepare('INSERT INTO transfers (save_id,player_id,player_name,from_club,to_club,fee,wage,type,date,season) VALUES (?,?,?,?,NULL,0,?,\'youth_departure\',?,?)')
      .run(saveId, p.id, p.name, save.club_id, p.wage, date, save.season)
    addNews(saveId, {
      date, type: 'youth', clubId: save.club_id,
      title: `${p.name} leaves the academy`,
      body: `${p.name} was not promoted within the month and has left the youth academy to pursue first-team football elsewhere.`,
    })
  }
}

// ------------------------------------------------------- academy transactions

export function academyCount(saveId, clubId) {
  return db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND club_id=? AND is_youth=1').get(saveId, clubId).c
}

export function recruitProspect(saveId, playerId) {
  const save = getSave(saveId)
  const club = getClubRow(saveId, save.club_id)
  const meta = db.prepare("SELECT * FROM youth_prospects WHERE save_id=? AND player_id=? AND status='prospect'").get(saveId, playerId)
  if (!meta) throw new Error('That prospect is no longer available')
  const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=?').get(saveId, playerId)
  if (!p) throw new Error('Prospect not found')
  const count = academyCount(saveId, club.id)
  if (count >= ACADEMY_CAP) throw new Error(`Your academy is full (${count}/${ACADEMY_CAP}). Remove a youth player before recruiting another.`)
  const number = nextSquadNumber(saveId, club.id)
  db.transaction(() => {
    db.prepare(`UPDATE players SET club_id=?, is_youth=1, squad_number=?, squad_role='Prospect', wage=?,
      contract_start=?, contract_end=?, value=?, promo_request_date=NULL WHERE save_id=? AND id=?`)
      .run(club.id, number, wageExpectation(p, club), save.date, save.season + 2,
        marketValue(p.ovr, p.age, p.pot, 2), saveId, playerId)
    db.prepare("UPDATE youth_prospects SET status='recruited' WHERE save_id=? AND player_id=?").run(saveId, playerId)
  })()
  addNews(saveId, {
    date: save.date, type: 'youth', clubId: club.id,
    title: `${p.name} joins the academy`,
    body: `${p.name} (${p.age}, ${p.position}) has joined the youth academy. True potential revealed: ${p.pot}.`,
  })
  return { ok: true, pot: p.pot }
}

export function removeAcademyPlayer(saveId, playerId) {
  const save = getSave(saveId)
  const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=? AND club_id=? AND is_youth=1').get(saveId, playerId, save.club_id)
  if (!p) throw new Error('Academy player not found')
  db.transaction(() => {
    db.prepare("UPDATE players SET club_id=NULL, is_youth=0, squad_role='Free Agent', promo_request_date=NULL, contract_end=? WHERE save_id=? AND id=?")
      .run(save.season, saveId, playerId)
    db.prepare('DELETE FROM lineups WHERE save_id=? AND player_id=?').run(saveId, playerId)
    db.prepare('INSERT INTO transfers (save_id,player_id,player_name,from_club,to_club,fee,wage,type,date,season) VALUES (?,?,?,?,NULL,0,?,\'youth_release\',?,?)')
      .run(saveId, playerId, p.name, save.club_id, p.wage, save.date, save.season)
  })()
  addNews(saveId, {
    date: save.date, type: 'youth', clubId: save.club_id,
    title: `${p.name} removed from the academy`,
    body: `${p.name} has been removed from the youth squad and is now a free agent.`,
  })
  return { ok: true }
}

export function promoteAcademyPlayer(saveId, playerId) {
  const save = getSave(saveId)
  const p = db.prepare('SELECT * FROM players WHERE save_id=? AND id=? AND club_id=? AND is_youth=1').get(saveId, playerId, save.club_id)
  if (!p) throw new Error('Academy player not found')
  db.prepare("UPDATE players SET is_youth=0, squad_role='Prospect', promo_request_date=NULL WHERE save_id=? AND id=?")
    .run(saveId, playerId)
  addNews(saveId, {
    date: save.date, type: 'youth', clubId: save.club_id,
    title: `${p.name} promoted`,
    body: `${p.name} has been promoted from the youth academy to the senior squad.`,
  })
  return { ok: true }
}

// ------------------------------------------------------- season transitions

export function resetScoutAllocations(saveId, season) {
  db.prepare('UPDATE scouts SET months_used=0, allocation_season=? WHERE save_id=?').run(season, saveId)
  db.prepare("DELETE FROM scouts WHERE save_id=? AND status='market'").run(saveId)
  ensureScoutMarket(saveId, season)
}

const TIER1_AVERAGE = [86, 82, 78, 74]
const TIER2_AVERAGE = [74, 68, 65, 60]

export function aiYouthRecruitment(saveId, season, date, finalPos, userClubId) {
  const clubs = db.prepare('SELECT * FROM clubs WHERE save_id=?').all(saveId)
  const ins = db.prepare(`INSERT INTO players (save_id,id,name,first,last,nationality,position,alt,age,ovr,pot,club_id,wage,value,
    contract_start,contract_end,foot,height,weight,playstyles,attrs,morale,fitness,form,squad_number,squad_role,is_youth,
    training_focus,training_intensity,generated,prime_age)
    VALUES (?,?,?,?,?,?,?,'',?,?,?,?,?,?,?,?,'Right',?,?,'',?,75,100,0,?, 'Prospect',0,'Balanced','Normal',1,?)`)
  const addTransfer = db.prepare('INSERT INTO transfers (save_id,player_id,player_name,from_club,to_club,fee,wage,type,date,season) VALUES (?,?,?,NULL,?,0,?,\'youth\',?,?)')
  let recruited = 0
  for (const c of clubs) {
    if (c.id === userClubId) continue
    const fp = finalPos[c.id]
    if (!fp || !fp.size) continue
    const squadSize = db.prepare('SELECT COUNT(*) c FROM players WHERE save_id=? AND club_id=? AND is_youth=0').get(saveId, c.id).c
    if (squadSize >= 26) continue
    const quarter = clamp(Math.ceil((fp.position / fp.size) * 4), 1, 4)
    const average = (c.tier === 1 ? TIER1_AVERAGE : TIER2_AVERAGE)[quarter - 1]
    const n = randInt(1, 3)
    const usedNumbers = new Set(db.prepare('SELECT squad_number FROM players WHERE save_id=? AND club_id=?').all(saveId, c.id).map((r) => r.squad_number))
    for (let i = 0; i < n && squadSize + i < 26; i++) {
      const age = randInt(17, 19)
      const pot = clamp(Math.round(average + normalish() * 8), 45, 96)
      const band = AGE_BAND[age] || AGE_BAND[17]
      const ovr = clamp(randInt(band[0], band[1]), 40, pot - 2)
      const position = pick(['GK', 'CB', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CM', 'CAM', 'LW', 'RW', 'ST', 'ST'])
      const id = nextPlayerId(saveId)
      const { first, last, name } = playerName(c.country)
      let number = 30
      while (usedNumbers.has(number) && number < 99) number++
      usedNumbers.add(number)
      const wage = Math.round((250 + pot * 40) / 100) * 100
      ins.run(saveId, id, name, first, last, c.country, position, age, ovr, pot, c.id, wage,
        marketValue(ovr, age, pot, 3), date, season + 3, 165 + randInt(0, 20), 58 + randInt(0, 16),
        JSON.stringify(buildAttrs(ovr, position)), number, randInt(25, 30))
      addTransfer.run(saveId, id, name, c.id, wage, date, season)
      recruited++
    }
  }
  return recruited
}

export function retirePlayers(saveId, season, date, userClubId) {
  const rows = db.prepare(`SELECT * FROM players WHERE save_id=? AND is_youth=0 AND age>=33
    AND (club_id IS NOT NULL OR age>=35)`).all(saveId)
  let retired = 0
  const delLine = db.prepare('DELETE FROM lineups WHERE save_id=? AND player_id=?')
  const delPlayer = db.prepare('DELETE FROM players WHERE save_id=? AND id=?')
  const record = db.prepare('INSERT INTO retirements (save_id,player_id,name,age,club_id,season,date) VALUES (?,?,?,?,?,?,?)')
  const tx = db.transaction(() => {
    for (const p of rows) {
      if (p.age < 38 && Math.random() >= Math.min(0.95, (p.age - 32) * 0.18)) continue
      record.run(saveId, p.id, p.name, p.age, p.club_id, season, date)
      delLine.run(saveId, p.id)
      delPlayer.run(saveId, p.id)
      retired++
      if (p.club_id === userClubId) {
        addNews(saveId, {
          date, type: 'club', clubId: userClubId,
          title: `${p.name} retires`,
          body: `${p.name} has announced his retirement at the age of ${p.age} after a long career.`,
        })
      }
    }
  })
  tx()
  return retired
}

// --------------------------------------------------------------- read models

function prospectMap(saveId) {
  const rows = db.prepare(`SELECT p.*, yp.pot_low, yp.pot_high, yp.scout_name, yp.country, yp.continent,
    yp.discovered, yp.status as prospect_status
    FROM youth_prospects yp JOIN players p ON p.save_id=yp.save_id AND p.id=yp.player_id WHERE yp.save_id=?`).all(saveId)
  const map = {}
  for (const r of rows) {
    map[r.id] = {
      id: r.id, name: r.name, age: r.age, nationality: r.nationality, position: r.position,
      ovr: r.ovr, potLow: r.pot_low, potHigh: r.pot_high,
      country: r.country, continent: r.continent, scoutName: r.scout_name,
      status: r.prospect_status, discovered: r.discovered,
    }
  }
  return map
}

export function academyState(saveId, save) {
  const club = getClubRow(saveId, save.club_id)
  ensureScoutMarket(saveId, save.season)
  const scouts = getHiredScouts(saveId).map(scoutDto)
  const market = db.prepare("SELECT * FROM scouts WHERE save_id=? AND status='market' AND market_season=? ORDER BY (judgement+experience) DESC")
    .all(saveId, save.season).map(scoutDto)
  const reports = db.prepare('SELECT * FROM youth_reports WHERE save_id=? ORDER BY date DESC, id DESC LIMIT 40').all(saveId)
  const prospects = prospectMap(saveId)
  const reportDtos = reports.map((r) => ({
    id: r.id, date: r.date, scoutName: r.scout_name, country: r.country, continent: r.continent,
    positions: JSON.parse(r.positions || '[]'), read: !!r.read,
    players: JSON.parse(r.player_ids || '[]').map((id) => prospects[id]).filter(Boolean),
  }))
  const academy = academyPlayers(saveId, club.id).map((p) => ({
    id: p.id, name: p.name, age: p.age, nationality: p.nationality, position: p.position,
    ovr: p.ovr, pot: p.pot, primeAge: p.prime_age, value: p.value, wage: p.wage,
    promoRequestDate: p.promo_request_date,
    promoDeadline: p.promo_request_date ? addMonths(p.promo_request_date, 1) : null,
  }))
  return {
    season: save.season,
    date: save.date,
    capacity: ACADEMY_CAP,
    count: academy.length,
    budget: club.transfer_budget,
    scouts,
    market,
    reports: reportDtos,
    unread: reports.filter((r) => !r.read).length,
    academy,
    pending: academy.filter((p) => p.promoRequestDate),
    geography: CONTINENTS,
    continents: CONTINENT_NAMES,
    positions: SCOUT_POSITIONS,
    maxMonths: MAX_SCOUT_MONTHS,
  }
}

export function markReportsRead(saveId) {
  db.prepare('UPDATE youth_reports SET read=1 WHERE save_id=?').run(saveId)
  return { ok: true }
}
