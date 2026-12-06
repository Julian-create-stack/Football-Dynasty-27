import { db } from '../db.js'
import { getClubRow, getSquad, getTactics, getLineup, saveLineup, addNews, getSave, playerOut } from './world.js'
import { formationSlots, positionPenalty, POSITION_GROUP, autoLineup, availablePlayers, effectiveRating } from './positions.js'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const rand = (a = 0, b = 1) => a + Math.random() * (b - a)
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

function avg(arr, fb = 65) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : fb
}

function teamStrength(players, slots, tactics) {
  const g = { GK: [], DEF: [], MID: [], ATT: [] }
  let chem = 0
  for (const p of players) {
    const slot = slots[p.slot]
    if (!slot) continue
    const pen = positionPenalty(p.position, slot.pos)
    chem += pen
    const eff = effectiveRating(p, slot.pos)
    g[POSITION_GROUP[slot.pos]].push(eff)
  }
  const m = (tactics.mentality ?? 3) - 3
  const pr = (tactics.pressing ?? 3) - 3
  const line = (tactics.defLine ?? 3) - 3
  const tempo = (tactics.tempo ?? 3) - 3
  let gk = avg(g.GK, 65)
  let def = avg(g.DEF, 65)
  let mid = avg(g.MID, 65)
  let att = avg(g.ATT, 65)
  att += m * 1.7 + tempo * 0.7
  def -= m * 1.4 - line * 0.45
  mid += pr * 1.0 + tempo * 0.35
  def -= pr * 0.35
  if (tactics.buildup === 'Short Passing') mid += 1.3
  if (tactics.buildup === 'Direct') { att += 1.1; mid -= 0.7 }
  if (tactics.buildup === 'Counter Attack') { att += 0.7; def += 0.8; mid -= 0.5 }
  if (tactics.chanceCreation === 'Through Balls') att += 1.2
  if (tactics.chanceCreation === 'Wing Play') { att += 0.5; mid += 0.5 }
  if (tactics.chanceCreation === 'Possession') mid += 1.1
  const chemistry = clamp(1 - chem / 500, 0.9, 1.03)
  return { gk, def: def * chemistry, mid: mid * chemistry, att: att * chemistry, chem }
}

function attackScore(t) { return t.att * 0.58 + t.mid * 0.42 }
function defenceScore(t) { return t.def * 0.62 + t.gk * 0.2 + t.mid * 0.18 }

function scoreWeight(p) {
  const a = p.attrs || {}
  const base = (a.finishing || 60) * 0.5 + (a.positioning || 60) * 0.35 + (a.shot_power || 60) * 0.15
  const g = POSITION_GROUP[p.position]
  const mult = g === 'ATT' ? 2.2 : g === 'MID' ? 1.1 : g === 'DEF' ? 0.12 : 0.02
  return base * mult
}
function assistWeight(p) {
  const a = p.attrs || {}
  const base = (a.vision || 60) * 0.45 + (a.short_passing || 60) * 0.35 + (a.crossing || 60) * 0.2
  const g = POSITION_GROUP[p.position]
  const mult = g === 'ATT' ? 1.1 : g === 'MID' ? 1.35 : g === 'DEF' ? 0.55 : 0.05
  return base * mult
}

function weightedPick(players, weightFn) {
  const total = players.reduce((s, p) => s + Math.max(1, weightFn(p)), 0)
  let r = Math.random() * total
  for (const p of players) {
    r -= Math.max(1, weightFn(p))
    if (r <= 0) return p
  }
  return players[players.length - 1]
}

function loadTeam(saveId, clubId, { persist = false } = {}) {
  const club = getClubRow(saveId, clubId)
  if (!club) return null
  const squad = getSquad(saveId, clubId)
  const tactics = getTactics(saveId, clubId)
  const slots = formationSlots(tactics.formation)
  const byId = new Map(squad.map((p) => [p.id, p]))
  let lineup = persist ? ensure(saveId, clubId, squad, tactics, slots) : getLineup(saveId, clubId)
  const avail = availablePlayers(squad)
  let starters = lineup.starters
    .map((s) => ({ ...s, player: byId.get(s.playerId) }))
    .filter((s) => s.player && !s.player.injuredUntil && s.player.suspension <= 0)
  if (starters.length < 11) {
    const auto = autoLineup(avail.length >= 11 ? avail : squad, tactics.formation)
    starters = auto.starters.map((s) => ({ ...s, player: byId.get(s.playerId) })).filter((s) => s.player)
  }
  // dedupe
  const seen = new Set()
  starters = starters.filter((s) => {
    if (seen.has(s.playerId)) return false
    seen.add(s.playerId)
    return true
  })
  while (starters.length < 11) {
    const cand = avail.find((p) => !seen.has(p.id))
    if (!cand) break
    seen.add(cand.id)
    starters.push({ playerId: cand.id, slot: starters.length, player: cand })
  }
  const benchIds = lineup.bench.filter((pid) => !seen.has(pid))
  const bench = benchIds.map((pid) => byId.get(pid)).filter((p) => p && !p.injuredUntil && p.suspension <= 0)
  if (!persist) {
    // AI managers rotate tired players instead of running the same XI into the ground.
    const pool = squad.filter((p) => !p.injuredUntil && p.suspension <= 0)
    for (let i = 0; i < starters.length; i++) {
      const st = starters[i]
      const p = st.player
      if (!p || (p.fitness ?? 100) >= 84) continue
      const slotPos = slots[st.slot]?.pos
      let best = null
      let bestScore = effectiveRating(p, slotPos)
      for (const c of pool) {
        if (seen.has(c.id)) continue
        const sc = effectiveRating(c, slotPos)
        if (sc > bestScore + 1.0) { bestScore = sc; best = c }
      }
      if (best) {
        seen.delete(p.id)
        seen.add(best.id)
        starters[i] = { playerId: best.id, slot: st.slot, player: best }
      }
    }
  }
  return { club, squad, byId, tactics, slots, starters, bench, subsUsed: 0 }
}

function ensure(saveId, clubId, squad, tactics, slots) {
  const lineup = getLineup(saveId, clubId)
  const byId = new Map(squad.map((p) => [p.id, p]))
  const invalid = lineup.starters.length !== 11 || lineup.starters.some((s) => {
    const p = byId.get(s.playerId)
    return !p || p.injuredUntil || p.suspension > 0
  })
  if (!invalid) return lineup
  const auto = autoLineup(squad, tactics.formation)
  saveLineup(saveId, clubId, auto.starters, auto.bench)
  return auto
}

function mkSide(team, side) {
  const s = {
    side,
    clubId: team.club.id,
    name: team.club.name,
    short: team.club.short,
    color1: team.club.color1,
    color2: team.club.color2,
    reputation: team.club.reputation,
    tactics: team.tactics,
    formation: team.tactics.formation,
    starters: team.starters.map((st) => ({ playerId: st.playerId, slot: st.slot })),
    bench: team.bench.map((p) => p.id),
    squad: Object.fromEntries(team.squad.map((p) => [p.id, p])),
    subsUsed: 0,
    score: 0,
    stats: { shots: 0, sot: 0, corners: 0, fouls: 0, yellow: 0, red: 0, xg: 0, poss: 50 },
    contrib: {},
  }
  for (const st of s.starters) enterPitch(s, st.playerId, st.slot, true)
  return s
}

// Per-player contribution ledger: the single source of truth for ratings and stats.
function enterPitch(s, playerId, slot, started = false) {
  if (!s.contrib[playerId]) {
    s.contrib[playerId] = {
      min: 0, goals: 0, assists: 0, saves: 0, yellow: 0, red: 0,
      started, slot, noise: rand(-0.16, 0.16),
    }
  }
  return s.contrib[playerId]
}

/**
 * Final (and live) match rating for one player. Built from what the player
 * actually did — goals, assists, saves, cards, minutes and the team's result —
 * so a late substitute who scores is rated on his contribution rather than
 * punished for a short appearance, and a goal alone does not guarantee a high mark.
 */
export function ratingOf(state, side, playerId) {
  const s = state[side]
  const c = s.contrib[playerId]
  if (!c || c.min <= 0) return null
  const p = s.squad[playerId]
  const gf = s.score
  const ga = side === 'home' ? state.away.score : state.home.score
  const group = p ? POSITION_GROUP[p.position] : 'MID'
  let delta = 0
  delta += Math.min(3, c.goals) * 0.8
  delta += Math.min(3, c.assists) * 0.55
  delta += Math.min(12, c.saves) * 0.14
  delta -= c.yellow * 0.28
  delta -= c.red * 1.3
  if (group === 'GK') delta -= ga * 0.3
  else if (group === 'DEF') delta -= ga * 0.13
  else delta -= ga * 0.05
  if (ga === 0 && c.min >= 60 && (group === 'GK' || group === 'DEF')) delta += 0.7
  delta += gf > ga ? 0.28 : gf < ga ? -0.22 : 0
  const weight = clamp(c.min / 60, 0.45, 1)
  return Math.round(clamp(6.55 + delta * weight + c.noise, 3.5, 10) * 10) / 10
}

export function buildMatchState(saveId, fixture, { persist = false } = {}) {
  const userClubId = getSave(saveId)?.club_id
  const home = loadTeam(saveId, fixture.home_id, { persist: persist && fixture.home_id === userClubId })
  const away = loadTeam(saveId, fixture.away_id, { persist: persist && fixture.away_id === userClubId })
  if (!home || !away) throw new Error('Missing team')
  const h = mkSide(home, 'home')
  const a = mkSide(away, 'away')
  const state = {
    fixtureId: fixture.id,
    competition: fixture.competition,
    season: fixture.season,
    minute: 0,
    home: h,
    away: a,
    events: [],
    injuries: [],
    finished: false,
    neutral: !!fixture.neutral,
    referee: pick(REFEREES),
  }
  const sh = teamStrength(home.starters.map((s) => s.player).map((p, i) => ({ ...p, slot: home.starters[i].slot })), home.slots, h.tactics)
  const sa = teamStrength(away.starters.map((s) => s.player).map((p, i) => ({ ...p, slot: away.starters[i].slot })), away.slots, a.tactics)
  const poss = clamp(50 + (sh.mid - sa.mid) * 1.35 + ((h.tactics.tempo || 3) - (a.tactics.tempo || 3)) * 1.5, 30, 70)
  h.stats.poss = Math.round(poss)
  a.stats.poss = 100 - Math.round(poss)
  state.events.push({ minute: 0, type: 'kickoff', club: null, text: `Kick-off at ${fixture.stadium || 'the stadium'}: ${h.name} vs ${a.name}. Referee: ${state.referee}.` })
  return state
}

function sidePlayers(state, side) {
  const s = state[side]
  return s.starters.map((st) => ({ ...s.squad[st.playerId], slot: st.slot })).filter((p) => p && p.id)
}

function currentStrength(state, side) {
  const s = state[side]
  const slots = formationSlots(s.tactics.formation)
  return teamStrength(sidePlayers(state, side), slots, s.tactics)
}

function event(state, minute, type, club, text, extra = {}) {
  const e = { minute, type, club, text, ...extra }
  state.events.push(e)
  return e
}

function scorerCandidates(state, side) {
  return sidePlayers(state, side).filter((p) => p.position !== 'GK')
}

function keeperOf(state, side) {
  const s = state[side]
  const st = s.starters.find((x) => s.squad[x.playerId]?.position === 'GK')
  return st ? { st, player: s.squad[st.playerId] } : null
}

const AREAS = ['the middle third', 'the final third', 'the edge of the box', 'down the left', 'down the right', 'the half-space']
const FOUL_TYPES = ['a late tackle', 'a cynical shirt pull', 'a crunching challenge', 'a rash slide', 'a trip', 'a shoulder barge']
const REFEREES = ['Michael Oliver', 'Anthony Taylor', 'Simon Hooper', 'Craig Pawson', 'Robert Jones', 'Paul Tierney', 'Chris Kavanagh', 'Stuart Attwell']
const CROWD_LINES = [
  'The home end rises as one.',
  'A wall of noise around the ground.',
  'The away section is in full voice.',
  'A nervous hush falls over the stands.',
  'The crowd senses something is coming.',
  'Flags waving behind the goal as the tempo lifts.',
]

function outfield(state, side) {
  return sidePlayers(state, side).filter((p) => p.position !== 'GK')
}

function defenderOf(state, side) {
  const cands = sidePlayers(state, side).filter((p) => POSITION_GROUP[p.position] === 'DEF')
  return cands.length ? weightedPick(cands, (p) => (p.position === 'CB' ? 2 : 1)) : null
}

function nextSeq(state) {
  state.seq = (state.seq || 0) + 1
  return state.seq
}

/**
 * What a watching manager sees before an attempt: possession, territory,
 * pressure. Lines end open ("…") because the outcome lands on the next tick —
 * the clock keeps running the whole time.
 */
function buildUp(state, minute, side, shooter, seq) {
  if (!shooter) return
  const s = state[side]
  const opp = state[side === 'home' ? 'away' : 'home']
  const area = pick(AREAS)
  event(state, minute, 'buildup', side, pick([
    `${shooter.name} drives forward for ${s.name}…`,
    `${s.name} work it into ${area} through ${shooter.name}…`,
    `${shooter.name} takes possession in ${area}…`,
    `${s.name} probe forward, ${shooter.name} on the ball…`,
    `${opp.short} are being pinned back — ${shooter.name} picks it up…`,
  ]), { seq, playerId: shooter.id, playerName: shooter.name })
  if (Math.random() < 0.55) {
    event(state, minute, 'buildup', side, pick([
      'The pressure is building…',
      'He cuts inside and shapes to shoot…',
      `The crowd rises as ${shooter.name} lines it up…`,
      'Space opens up in front of him…',
      'He rides the challenge and keeps going…',
    ]), { seq, playerId: shooter.id, playerName: shooter.name })
  }
}

function doGoal(state, minute, side, shooter = null, { kind = 'open', text = null } = {}) {
  const s = state[side]
  const cands = scorerCandidates(state, side)
  if (!cands.length) return null
  const scorer = shooter && cands.some((p) => p.id === shooter.id) ? shooter : weightedPick(cands, scoreWeight)
  const assistPool = cands.filter((p) => p.id !== scorer.id)
  const assister = kind === 'open' && assistPool.length && Math.random() < 0.72 ? weightedPick(assistPool, assistWeight) : null
  s.score++
  s.stats.shots++
  s.stats.sot++
  s.stats.xg = Math.round((s.stats.xg + rand(0.12, 0.55)) * 100) / 100
  enterPitch(s, scorer.id, s.starters.find((st) => st.playerId === scorer.id)?.slot ?? 0).goals++
  if (assister) enterPitch(s, assister.id, s.starters.find((st) => st.playerId === assister.id)?.slot ?? 0).assists++
  let line = text
  if (!line) {
    const finish = pick([
      'slots it calmly', 'buries it low into the corner', 'lashes it high into the net',
      'sweeps it home first time', 'finishes with real composure',
    ])
    line = Math.random() < 0.08
      ? `It deflects off the crossbar and in! ${scorer.name} will take it.`
      : `GOAL! ${scorer.name} ${finish}${assister ? `, set up by ${assister.name}` : ''}.`
  }
  event(state, minute, 'goal', side, line, {
    playerId: scorer.id, playerName: scorer.name, assistId: assister?.id, assistName: assister?.name,
    score: [state.home.score, state.away.score],
  })
  return scorer
}

function doShot(state, minute, side, onTarget, shooter = null) {
  const s = state[side]
  const cands = scorerCandidates(state, side)
  if (!cands.length) return
  const sh = shooter && cands.some((p) => p.id === shooter.id) ? shooter : weightedPick(cands, scoreWeight)
  const opp = side === 'home' ? 'away' : 'home'
  const gk = keeperOf(state, opp)
  s.stats.shots++
  s.stats.xg = Math.round((s.stats.xg + rand(0.03, 0.22)) * 100) / 100
  if (onTarget) {
    s.stats.sot++
    if (gk) enterPitch(state[opp], gk.player.id, gk.st.slot).saves++
    event(state, minute, 'save', side, pick([
      `${sh.name} tests the keeper and ${gk ? gk.player.name : 'the goalkeeper'} gets a strong hand to it.`,
      `${gk ? gk.player.name : 'The keeper'} parries it away — ${sh.name} was close.`,
      `${sh.name} forces a save at the near post.`,
    ]), { playerId: sh.id, playerName: sh.name })
  } else {
    const roll = Math.random()
    if (roll < 0.16) {
      event(state, minute, 'shot', side, `${sh.name} strikes the crossbar — inches away!`, { playerId: sh.id, playerName: sh.name })
    } else if (roll < 0.32) {
      const blocker = defenderOf(state, opp)
      event(state, minute, 'shot', side, `Blocked! ${blocker ? blocker.name : 'A defender'} throws himself in front of ${sh.name}'s effort.`, { playerId: sh.id, playerName: sh.name })
    } else {
      event(state, minute, 'shot', side, `${sh.name} drags it wide of the far post.`, { playerId: sh.id, playerName: sh.name })
    }
  }
}

function doPenalty(state, minute, side, seq) {
  const s = state[side]
  const cands = scorerCandidates(state, side)
  if (!cands.length) return
  const taker = weightedPick(cands, (p) => (p.attrs?.finishing ?? 60) + (p.attrs?.composure ?? 60))
  const opp = side === 'home' ? 'away' : 'home'
  const gk = keeperOf(state, opp)
  event(state, minute, 'penalty', side, `PENALTY to ${s.name}! The referee points to the spot.`, { seq, playerId: taker.id, playerName: taker.name })
  if (Math.random() < 0.76) {
    doGoal(state, minute, side, taker, { kind: 'penalty', text: `GOAL! ${taker.name} sends the keeper the wrong way from the spot.` })
  } else {
    s.stats.shots++
    s.stats.sot++
    if (gk) enterPitch(state[opp], gk.player.id, gk.st.slot).saves++
    event(state, minute, 'save', side, `${taker.name} is denied — ${gk ? gk.player.name : 'the keeper'} guesses right and saves the penalty!`, { seq, playerId: taker.id, playerName: taker.name })
  }
}

function doFoul(state, minute, side) {
  const s = state[side]
  const cands = outfield(state, side)
  if (!cands.length) return
  const p = weightedPick(cands, (x) => 100 - (x.attrs?.composure ?? 60) + (x.attrs?.aggression ?? 60) * 0.4)
  const seq = nextSeq(state)
  s.stats.fouls++
  const slot = s.starters.find((st) => st.playerId === p.id)?.slot ?? 0
  event(state, minute, 'foul', side, `All eyes on the referee after ${p.name} goes in with ${pick(FOUL_TYPES)}…`, { seq, playerId: p.id, playerName: p.name })
  const roll = Math.random()
  const ref = state.referee || 'the referee'
  // A booked player is careful — and the referee gives him a final warning far
  // more often than a second yellow.
  const cardChance = (s.contrib[p.id]?.yellow || 0) > 0 ? 0.05 : 0.20
  if (roll < 0.012) {
    s.stats.red++
    enterPitch(s, p.id, slot).red++
    s.starters = s.starters.filter((st) => st.playerId !== p.id)
    event(state, minute, 'red', side, `RED CARD! ${p.name} is sent off by ${ref} — ${s.name} are down to ${s.starters.length} men.`, { seq, playerId: p.id, playerName: p.name })
  } else if (roll < cardChance) {
    s.stats.yellow++
    const booking = enterPitch(s, p.id, slot)
    booking.yellow++
    if (booking.yellow >= 2) {
      s.stats.red++
      booking.red++
      s.starters = s.starters.filter((st) => st.playerId !== p.id)
      event(state, minute, 'red', side, `SECOND YELLOW! ${p.name} is booked again by ${ref} and is off — ${s.name} down to ${s.starters.length} men.`, { seq, playerId: p.id, playerName: p.name })
    } else {
      event(state, minute, 'yellow', side, `Yellow card for ${p.name} — ${ref} had no choice.`, { seq, playerId: p.id, playerName: p.name })
    }
  } else {
    event(state, minute, 'foul', side, `Only a warning for ${p.name} — ${ref} keeps his cards away.`, { seq, playerId: p.id, playerName: p.name })
  }
  // Roughly one foul in twenty is inside the box and given as a penalty.
  if (Math.random() < 0.05) doPenalty(state, minute, side === 'home' ? 'away' : 'home', seq)
}

function doCorner(state, minute, side) {
  const s = state[side]
  const oppSide = side === 'home' ? 'away' : 'home'
  const seq = nextSeq(state)
  s.stats.corners++
  event(state, minute, 'corner', side, `It's a corner for ${s.name}…`, { seq })
  event(state, minute, 'corner', side, `${state[oppSide].short} get themselves set in the box…`, { seq })
  const takers = outfield(state, side)
  const taker = takers.length ? weightedPick(takers, (p) => (p.attrs?.crossing ?? 60) + (p.attrs?.vision ?? 60) * 0.5) : null
  if (Math.random() < 0.05) {
    const defs = sidePlayers(state, side).filter((p) => POSITION_GROUP[p.position] === 'DEF')
    const header = defs.length
      ? weightedPick(defs, (p) => (p.attrs?.heading ?? 60) + (p.attrs?.jumping ?? 60) + (p.attrs?.strength ?? 60) * 0.5)
      : null
    const scorer = header || weightedPick(takers, scoreWeight)
    doGoal(state, minute, side, scorer, {
      kind: 'corner',
      text: `GOAL! ${scorer.name} rises highest and heads it in from ${taker ? `${taker.name}'s` : 'the'} corner!`,
    })
  } else {
    const clr = defenderOf(state, oppSide)
    const gk = keeperOf(state, oppSide)
    event(state, minute, 'corner', side, pick([
      `${clr ? clr.name : 'The defence'} gets up first and clears ${taker ? `${taker.name}'s` : 'the'} corner away.`,
      `${clr ? clr.name : 'A defender'} heads ${taker ? `${taker.name}'s corner` : 'it'} clear at the near post.`,
      gk ? `${gk.player.name} comes through the crowd and punches ${taker ? `${taker.name}'s corner` : 'it'} clear.` : 'The defence clears it away.',
    ]), { seq })
  }
}

function doInjury(state, minute, side) {
  const s = state[side]
  const cands = sidePlayers(state, side).filter((p) => p.position !== 'GK')
  if (!cands.length) return
  const p = weightedPick(cands, (x) => 40 + (100 - (x.fitness ?? 100)) * 4)
  const weeks = Math.random() < 0.6 ? 1 : Math.random() < 0.8 ? 3 : 6
  state.injuries.push({ playerId: p.id, clubId: s.clubId, name: p.name, weeks })
  event(state, minute, 'injury', side, pick([
    `${p.name} goes down and stays down — the physio is on.`,
    `${p.name} pulls up and signals straight to the bench.`,
    `${p.name} is down in pain after that challenge.`,
    `The stretcher is being readied for ${p.name}.`,
    `${p.name} waves to the bench — he cannot go on.`,
  ]), { playerId: p.id, playerName: p.name })
  if (s.bench.length && s.subsUsed < 5) {
    const sub = s.bench.shift()
    const slot = s.starters.find((st) => st.playerId === p.id)?.slot ?? 0
    s.starters = s.starters.filter((st) => st.playerId !== p.id)
    s.starters.push({ playerId: sub.id, slot })
    enterPitch(s, sub.id, slot, false)
    s.subsUsed++
    event(state, minute, 'sub', side, `${sub.name} replaces ${p.name}.`, { playerId: sub.id, playerName: sub.name })
  }
}

function aiSubs(state, minute, side) {
  const s = state[side]
  if (s.subsUsed >= 5 || !s.bench.length || minute < 55) return
  const losing = s.score < (side === 'home' ? state.away.score : state.home.score)
  const wantSub = (losing && minute > 62) || minute > 74 || Math.random() < 0.03
  if (!wantSub) return
  const starters = sidePlayers(state, side)
  const tired = starters.filter((p) => (p.fitness ?? 100) < 78 || (p.position !== 'GK' && Math.random() < 0.15))
  const outP = tired.length ? pick(tired) : null
  const sub = s.bench.shift()
  if (!sub) return
  const slot = outP ? s.starters.find((st) => st.playerId === outP.id)?.slot ?? 0 : s.starters.find((st) => s.squad[st.playerId]?.position === 'GK')?.slot ?? 0
  if (outP) s.starters = s.starters.filter((st) => st.playerId !== outP.id)
  s.starters.push({ playerId: sub.id, slot })
  enterPitch(s, sub.id, slot, false)
  s.subsUsed++
  event(state, minute, 'sub', side, `${sub.name} comes on for ${outP ? outP.name : s.name}.`, { playerId: sub.id, playerName: sub.name })
}

function accrueMinutes(state) {
  for (const side of ['home', 'away']) {
    const s = state[side]
    for (const st of s.starters) {
      const c = s.contrib[st.playerId]
      if (c) c.min += 1
    }
  }
}

/**
 * Possession is a live number, not a pre-match estimate: it drifts toward the
 * side currently controlling midfield and swings when a red card leaves a team
 * a man short.
 */
function driftPossession(state, sh, sa) {
  const men = state.home.starters.length - state.away.starters.length
  const target = clamp(50 + (sh.mid - sa.mid) * 1.35 + men * 3.2, 24, 76)
  const cur = state.home.stats.poss
  const next = Math.round(clamp(cur + (target - cur) * 0.07 + rand(-1.2, 1.2), 22, 78))
  state.home.stats.poss = next
  state.away.stats.poss = 100 - next
}

export function tickMatch(state, minutes = 1) {
  if (state.finished) return state
  const target = Math.min(90, state.minute + minutes)
  for (let m = state.minute + 1; m <= target; m++) {
    state.minute = m
    accrueMinutes(state)
    if (m === 45) {
      event(state, 45, 'added', null, `The fourth official signals ${1 + Math.floor(Math.random() * 3)} minutes of added time.`)
      event(state, 45, 'ht', null, `Half-time: ${state.home.name} ${state.home.score} - ${state.away.score} ${state.away.name}.`)
      continue
    }
    if (m === 90) break
    const sh = currentStrength(state, 'home')
    const sa = currentStrength(state, 'away')
    driftPossession(state, sh, sa)
    if (Math.random() < 0.05) event(state, m, 'crowd', null, pick(CROWD_LINES))
    const homeAdv = state.neutral ? 0 : 1.0
    const atkH = attackScore(sh) + homeAdv
    const atkA = attackScore(sa)
    const defH = defenceScore(sh) + homeAdv * 0.6
    const defA = defenceScore(sa)
    const lamH = clamp(1.34 * Math.exp((atkH - defA) / 22.0) * 1.03, 0.14, 4.2)
    const lamA = clamp(1.30 * Math.exp((atkA - defH) / 22.0) * 0.96, 0.12, 4.0)

    // fatigue accumulates through the match
    const fatH = 1 + (m > 60 ? (m - 60) / 170 : 0)
    const pGoalH = (lamH / 90) * fatH
    const pGoalA = (lamA / 90) * fatH
    const r = Math.random()
    if (r < pGoalH) {
      const shooter = weightedPick(scorerCandidates(state, 'home'), scoreWeight)
      buildUp(state, m, 'home', shooter, nextSeq(state))
      doGoal(state, m, 'home', shooter)
    } else if (r < pGoalH + pGoalA) {
      const shooter = weightedPick(scorerCandidates(state, 'away'), scoreWeight)
      buildUp(state, m, 'away', shooter, nextSeq(state))
      doGoal(state, m, 'away', shooter)
    } else {
      const shotH = (lamH * 6.2) / 90
      const shotA = (lamA * 6.2) / 90
      const s = Math.random()
      if (s < shotH) {
        const shooter = weightedPick(scorerCandidates(state, 'home'), scoreWeight)
        buildUp(state, m, 'home', shooter, nextSeq(state))
        doShot(state, m, 'home', Math.random() < 0.42, shooter)
      } else if (s < shotH + shotA) {
        const shooter = weightedPick(scorerCandidates(state, 'away'), scoreWeight)
        buildUp(state, m, 'away', shooter, nextSeq(state))
        doShot(state, m, 'away', Math.random() < 0.42, shooter)
      } else {
        // Corners average around ten a game, split by who is on top.
        const cornerTotal = 0.14
        const cornerH = cornerTotal * (atkH / (atkH + atkA))
        const c = Math.random()
        if (c < cornerH) doCorner(state, m, 'home')
        else if (c < cornerTotal) doCorner(state, m, 'away')
        else if (c < cornerTotal + 0.30) doFoul(state, m, Math.random() < 0.5 ? 'home' : 'away')
        else if (c < cornerTotal + 0.305) doInjury(state, m, Math.random() < 0.5 ? 'home' : 'away')
        else if (c < cornerTotal + 0.345) aiSubs(state, m, Math.random() < 0.5 ? 'home' : 'away')
      }
    }
  }
  if (target >= 90) {
    state.finished = true
    event(state, 90, 'added', null, `The board goes up: ${2 + Math.floor(Math.random() * 4)} minutes added on.`)
    event(state, 90, 'ft', null, `Full-time: ${state.home.name} ${state.home.score} - ${state.away.score} ${state.away.name}.`)
  }
  return state
}

function participantList(state, side) {
  const s = state[side]
  return Object.keys(s.contrib)
    .map((key) => {
      const id = Number(key)
      const c = s.contrib[key]
      const p = s.squad[id]
      if (!p || !c || c.min <= 0) return null
      const onPitch = s.starters.some((st) => st.playerId === id)
      return {
        id: p.id, name: p.name, position: p.position, number: p.squadNumber, ovr: p.ovr,
        fitness: p.fitness, rating: ratingOf(state, side, id), minutes: c.min,
        goals: c.goals, assists: c.assists, saves: c.saves, yellow: c.yellow, red: c.red,
        started: !!c.started, slot: c.slot, onPitch,
      }
    })
    .filter(Boolean)
    .sort((a, b) => (a.started === b.started ? (a.started ? a.slot - b.slot : b.minutes - a.minutes) : a.started ? -1 : 1))
}

export function publicState(state, { reveal = true } = {}) {
  const side = (s) => ({
    clubId: s.clubId, name: s.name, short: s.short, color1: s.color1, color2: s.color2,
    score: s.score, formation: s.tactics.formation, subsUsed: s.subsUsed,
    stats: s.stats,
    tactics: s.tactics,
    players: participantList(state, s.side),
    starters: s.starters.map((st) => {
      const p = s.squad[st.playerId]
      return p ? {
        id: p.id, name: p.name, position: p.position, slot: st.slot, ovr: p.ovr, fitness: p.fitness,
        rating: ratingOf(state, s.side, p.id), minutes: s.contrib[p.id]?.min ?? 0, number: p.squadNumber,
      } : null
    }).filter(Boolean),
    bench: s.bench.map((id) => {
      const p = s.squad[id]
      return p ? { id: p.id, name: p.name, position: p.position, ovr: p.ovr, fitness: p.fitness, number: p.squadNumber } : null
    }).filter(Boolean),
  })
  return {
    fixtureId: state.fixtureId,
    competition: state.competition,
    minute: state.minute,
    finished: state.finished,
    pens: state.pens || null,
    home: side(state.home),
    away: side(state.away),
    events: reveal ? state.events : state.events.filter((e) => ['goal', 'ht', 'ft', 'red'].includes(e.type)),
  }
}

const KNOCKOUT_ROUNDS = new Set(['R32', 'R16', 'QF', 'SF', 'F', 'PO'])
const TWO_LEG_ROUNDS = new Set(['PO', 'R16', 'QF', 'SF'])

function tieGoalsFor(f, clubId) {
  return f.home_id === clubId ? f.home_goals : f.away_goals
}

/**
 * A knockout tie is decided on the night, or on aggregate when it has two legs.
 * Level after that goes to penalties — the second leg's shootout settles it.
 */
function needsShootout(saveId, fixture, state) {
  if (!KNOCKOUT_ROUNDS.has(fixture.round)) return false
  const twoLeg = fixture.competition === 'ucl' && TWO_LEG_ROUNDS.has(fixture.round)
  // A single leg is settled on the night; a two-legged tie on the aggregate.
  if (!twoLeg) return state.home.score === state.away.score
  if ((fixture.leg || 1) !== 2) return false
  const other = db.prepare(`SELECT * FROM fixtures WHERE save_id=? AND competition=? AND season=? AND round=? AND bracket=? AND id!=?`)
    .get(saveId, fixture.competition, fixture.season, fixture.round, fixture.bracket, fixture.id)
  if (!other || !other.played) return false
  const home = state.home.score + tieGoalsFor(other, fixture.home_id)
  const away = state.away.score + tieGoalsFor(other, fixture.away_id)
  return home === away
}

/** Best of five, then sudden death. Returns the running score and every kick. */
export function runShootout(state) {
  const score = { home: 0, away: 0 }
  const kicks = []
  const used = { home: new Set(), away: new Set() }
  const kick = (side) => {
    const opp = side === 'home' ? 'away' : 'home'
    const pool = outfield(state, side)
    const fresh = pool.filter((p) => !used[side].has(p.id))
    const list = fresh.length ? fresh : pool
    const taker = list.length ? weightedPick(list, (p) => (p.attrs?.finishing ?? 60) + (p.attrs?.composure ?? 60)) : null
    const gk = keeperOf(state, opp)
    const skill = taker ? ((taker.attrs?.finishing ?? 60) + (taker.attrs?.composure ?? 60)) / 2 : 62
    const keep = gk ? ((gk.player.attrs?.gk_reflexes ?? 60) + (gk.player.attrs?.gk_diving ?? 60)) / 2 : 60
    const scored = Math.random() < clamp(0.80 + (skill - keep) / 300, 0.58, 0.94)
    if (taker) used[side].add(taker.id)
    if (scored) score[side]++
    kicks.push({ side, scored, playerName: taker?.name || state[side].short, score: [score.home, score.away] })
  }
  let homeTaken = 0
  let awayTaken = 0
  for (let i = 0; i < 5; i++) {
    kick('home'); homeTaken++
    if (score.home > score.away + (5 - awayTaken)) break
    kick('away'); awayTaken++
    if (score.away > score.home + (5 - homeTaken)) break
  }
  let guard = 0
  while (score.home === score.away && guard++ < 15) { kick('home'); kick('away') }
  return { home: score.home, away: score.away, kicks }
}

function resolveShootout(saveId, fixture, state) {
  if (!needsShootout(saveId, fixture, state)) return null
  const result = runShootout(state)
  state.pens = { home: result.home, away: result.away }
  const secondLeg = fixture.competition === 'ucl' && (fixture.leg || 1) === 2
  event(state, 90, 'shootout', null, `${secondLeg ? 'Level on aggregate — i' : 'I'}t goes to a penalty shootout.`)
  for (const k of result.kicks) {
    event(state, 90, 'shootout', k.side, k.scored
      ? `${k.playerName} scores — ${k.score[0]}-${k.score[1]}.`
      : `${k.playerName} misses — ${k.score[0]}-${k.score[1]}.`, { playerName: k.playerName, scored: k.scored })
  }
  const winner = result.home > result.away ? state.home : state.away
  event(state, 90, 'shootout', null, `${winner.name} win the shootout ${Math.max(result.home, result.away)}-${Math.min(result.home, result.away)}.`)
  return result
}

export function applyResult(saveId, fixture, state) {
  const already = db.prepare('SELECT played FROM fixtures WHERE save_id=? AND id=?').get(saveId, fixture.id)
  if (!already || already.played) return { homeScore: state.home.score, awayScore: state.away.score, duplicate: true }

  const season = fixture.season
  const save = getSave(saveId)
  const date = save.date
  const homeScore = state.home.score
  const awayScore = state.away.score
  const poss = state.home.stats.poss
  const lineups = { home: participantList(state, 'home'), away: participantList(state, 'away') }
  // Unused substitutes: kept so the report can show the bench alongside the XI.
  const benchOf = (side) => state[side].bench.map((id) => {
    const p = state[side].squad[id]
    return p ? { id: p.id, name: p.name, position: p.position, number: p.squadNumber, ovr: p.ovr } : null
  }).filter(Boolean)
  const stats = { home: state.home.stats, away: state.away.stats, possession: [poss, 100 - poss], lineups, bench: { home: benchOf('home'), away: benchOf('away') } }
  const pens = resolveShootout(saveId, fixture, state)
  db.prepare('UPDATE fixtures SET played=1, home_goals=?, away_goals=?, pen_home=?, pen_away=?, events=?, stats=?, attendance=? WHERE save_id=? AND id=?')
    .run(homeScore, awayScore, pens?.home ?? null, pens?.away ?? null, JSON.stringify(state.events), JSON.stringify(stats), state.attendance || 0, saveId, fixture.id)

  const upsert = db.prepare(`INSERT INTO stats (save_id,player_id,season,apps,starts,goals,assists,minutes,rating_sum,yellow,red,clean_sheets,saves)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(save_id,player_id,season) DO UPDATE SET
      apps=apps+excluded.apps, starts=starts+excluded.starts, goals=goals+excluded.goals, assists=assists+excluded.assists,
      minutes=minutes+excluded.minutes, rating_sum=rating_sum+excluded.rating_sum, yellow=yellow+excluded.yellow,
      red=red+excluded.red, clean_sheets=clean_sheets+excluded.clean_sheets, saves=saves+excluded.saves`)
  const updatePlayer = db.prepare('UPDATE players SET fitness=?, morale=?, form=?, injured_until=?, injury_type=?, suspension=? WHERE save_id=? AND id=?')
  const userClub = save.club_id
  const injuredList = []

  for (const side of ['home', 'away']) {
    const s = state[side]
    const isHome = side === 'home'
    const gf = isHome ? homeScore : awayScore
    const ga = isHome ? awayScore : homeScore
    const result = gf > ga ? 1 : gf < ga ? -1 : 0
    for (const entry of lineups[side]) {
      const p = s.squad[entry.id]
      if (!p) continue
      const minutes = entry.minutes
      const concededZero = ga === 0
      const cs = concededZero && minutes >= 60 && ['GK', 'DEF'].includes(POSITION_GROUP[p.position]) ? 1 : 0
      upsert.run(saveId, p.id, season, 1, entry.started ? 1 : 0, entry.goals, entry.assists, minutes,
        entry.rating, entry.yellow, entry.red, cs, entry.saves)
      const fatigue = (4 + (s.tactics.pressing ?? 3) * 0.9 + (s.tactics.tempo ?? 3) * 0.6 + rand(-1, 2)) * (minutes / 90)
      const newFit = clamp(Math.round((p.fitness ?? 100) - fatigue), 18, 100)
      const moraleDelta = result > 0 ? 2 : result < 0 ? -2 : 0
      const newMorale = clamp(Math.round((p.morale ?? 75) + moraleDelta + (entry.rating - 6.8) * 1.2), 25, 95)
      const newForm = clamp((p.form ?? 0) * 0.8 + (entry.rating - 6.9) * 0.5, -1.5, 1.5)
      const susp = entry.red ? 1 + (Math.random() < 0.35 ? 1 : 0) : Math.max(0, (p.suspension || 0) - (p.suspension > 0 ? 1 : 0))
      updatePlayer.run(newFit, newMorale, Math.round(newForm * 100) / 100, p.injuredUntil || null, p.injuryType || null, susp, saveId, p.id)
    }
    // suspensions tick down for players who were already suspended
    db.prepare('UPDATE players SET suspension = MAX(0, suspension - 1) WHERE save_id=? AND club_id=? AND suspension>0 AND id NOT IN (SELECT player_id FROM lineups WHERE save_id=? AND club_id=? AND slot<20)')
      .run(saveId, s.clubId, saveId, s.clubId)
  }

  // finances + attendance
  const homeClub = getClubRow(saveId, fixture.home_id)
  const fill = clamp(0.68 + homeClub.reputation * 0.028 + rand(-0.05, 0.06), 0.45, 0.99)
  const attendance = Math.round(homeClub.capacity * fill)
  const ticket = 22 + homeClub.reputation * 4
  const gate = Math.round(attendance * ticket)
  db.prepare('UPDATE fixtures SET attendance=? WHERE save_id=? AND id=?').run(attendance, saveId, fixture.id)
  db.prepare('UPDATE clubs SET balance = balance + ? WHERE save_id=? AND id=?').run(gate, saveId, fixture.home_id)
  db.prepare('INSERT INTO finances (save_id,club_id,date,season,type,description,amount) VALUES (?,?,?,?,?,?,?)')
    .run(saveId, fixture.home_id, date, season, 'Matchday', `Gate receipts vs ${state.away.short}`, gate)

  // board confidence for user's club
  if (userClub === fixture.home_id || userClub === fixture.away_id) {
    const isHome = userClub === fixture.home_id
    const gf = isHome ? homeScore : awayScore
    const ga = isHome ? awayScore : homeScore
    const delta = gf > ga ? 2 : gf < ga ? -2 : 0
    db.prepare('UPDATE clubs SET board_confidence = MAX(5, MIN(100, board_confidence + ?)) WHERE save_id=? AND id=?').run(delta, saveId, userClub)
    const user = getClubRow(saveId, userClub)
    const opp = getClubRow(saveId, isHome ? fixture.away_id : fixture.home_id)
    addNews(saveId, {
      date, type: 'result', clubId: userClub,
      title: `${user.short} ${gf}-${ga} ${opp.short}`,
      body: `${user.name} ${gf > ga ? 'beat' : gf < ga ? 'lost to' : 'drew with'} ${opp.name} ${gf}-${ga} in the ${fixture.competition}.`,
    })
  }
  for (const inj of state.injuries || []) {
    const days = inj.weeks * 7 + Math.floor(rand(0, 6))
    const until = new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
    const type = inj.weeks >= 4 ? 'Long-term injury' : inj.weeks >= 2 ? 'Muscle injury' : 'Knock'
    db.prepare('UPDATE players SET injured_until=?, injury_type=? WHERE save_id=? AND id=?').run(until, type, saveId, inj.playerId)
    db.prepare('INSERT INTO injury_history (save_id,player_id,date,type,days) VALUES (?,?,?,?,?)').run(saveId, inj.playerId, date, type, days)
    if (inj.clubId === userClub) {
      addNews(saveId, { date, type: 'injury', clubId: userClub, title: `${inj.name} injured`, body: `${inj.name} has suffered a ${type.toLowerCase()} and is expected to be out until ${until}.` })
    }
  }
  for (const inj of injuredList) {
    if (inj.clubId === userClub) {
      addNews(saveId, { date, type: 'injury', clubId: userClub, title: `${inj.name} injured`, body: `${inj.name} has suffered a ${inj.type.toLowerCase()} and is expected to be out until ${inj.until}.` })
    }
  }
  state.attendance = attendance
  return { homeScore, awayScore }
}

export function simulateFixture(saveId, fixture, { persist = false } = {}) {
  const state = buildMatchState(saveId, fixture, { persist })
  tickMatch(state, 90)
  applyResult(saveId, fixture, state)
  return state
}

export function startLiveMatch(saveId, fixture) {
  const existing = db.prepare('SELECT state FROM live_matches WHERE save_id=? AND fixture_id=?').get(saveId, fixture.id)
  if (existing) return JSON.parse(existing.state)
  const state = buildMatchState(saveId, fixture, { persist: true })
  db.prepare('INSERT OR REPLACE INTO live_matches (save_id,fixture_id,state) VALUES (?,?,?)').run(saveId, fixture.id, JSON.stringify(state))
  return state
}

export function saveLiveMatch(saveId, fixtureId, state) {
  db.prepare('INSERT OR REPLACE INTO live_matches (save_id,fixture_id,state) VALUES (?,?,?)').run(saveId, fixtureId, JSON.stringify(state))
}

export function tickLiveMatch(saveId, fixture, minutes) {
  const state = startLiveMatch(saveId, fixture)
  tickMatch(state, minutes)
  if (state.finished) {
    applyResult(saveId, fixture, state)
    db.prepare('DELETE FROM live_matches WHERE save_id=? AND fixture_id=?').run(saveId, fixture.id)
  } else {
    saveLiveMatch(saveId, fixture.id, state)
  }
  return state
}

export function makeSub(state, side, outId, inId) {
  const s = state[side]
  if (!s || s.subsUsed >= 5) return { ok: false, message: 'No substitutions remaining.' }
  const slot = s.starters.find((st) => st.playerId === Number(outId))
  if (!slot) return { ok: false, message: 'Player is not on the pitch.' }
  const idx = s.bench.indexOf(Number(inId))
  if (idx < 0) return { ok: false, message: 'Player is not on the bench.' }
  const sub = s.squad[inId]
  s.starters = s.starters.filter((st) => st.playerId !== Number(outId))
  s.starters.push({ playerId: Number(inId), slot: slot.slot })
  s.bench.splice(idx, 1)
  enterPitch(s, Number(inId), slot.slot, false)
  s.subsUsed++
  event(state, state.minute, 'sub', side, `${sub.name} replaces ${s.squad[outId]?.name}.`, { playerId: Number(inId), playerName: sub.name })
  return { ok: true }
}
