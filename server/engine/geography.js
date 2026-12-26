// Scouting geography, scout names and calendar helpers for the youth academy.

// The game's eleven scouted outfield/goalkeeping positions. Goalkeepers are
// scouted on their own; the other ten can be mixed, up to four per mission.
export const SCOUT_POSITIONS = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'CF', 'ST']

export const CONTINENTS = {
  Europe: [
    'England', 'Spain', 'Germany', 'Italy', 'France', 'Portugal', 'Holland', 'Belgium',
    'Scotland', 'Wales', 'Republic of Ireland', 'Denmark', 'Sweden', 'Norway', 'Poland',
    'Croatia', 'Serbia', 'Switzerland', 'Austria', 'Turkey', 'Greece', 'Czech Republic',
    'Ukraine', 'Romania',
  ],
  Asia: [
    'Japan', 'Korea Republic', 'China PR', 'Saudi Arabia', 'Qatar', 'United Arab Emirates',
    'Iraq', 'Israel', 'Jordan', 'Kazakhstan', 'Lebanon', 'Philippines', 'Syria', 'Thailand',
    'Uzbekistan', 'Indonesia',
  ],
  Africa: [
    'Nigeria', 'Ghana', 'Senegal', 'Egypt', 'Morocco', 'Algeria', 'Tunisia', 'Cameroon',
    "Côte d'Ivoire", 'South Africa', 'Mali', 'Guinea', 'Congo DR', 'Kenya', 'Zimbabwe',
    'Zambia', 'Angola', 'Burkina Faso', 'Togo', 'Uganda', 'Tanzania', 'Mozambique',
    'Namibia', 'Libya', 'Gabon', 'Gambia', 'Sierra Leone', 'Madagascar', 'Malawi', 'Benin',
  ],
  'North America': [
    'United States', 'Mexico', 'Canada', 'Costa Rica', 'Jamaica', 'Panama',
    'Trinidad and Tobago', 'Haiti', 'Dominican Republic', 'Suriname', 'Barbados', 'Curaçao',
  ],
  'South America': [
    'Brazil', 'Argentina', 'Uruguay', 'Colombia', 'Chile', 'Peru', 'Ecuador', 'Paraguay', 'Venezuela',
  ],
  Oceania: ['Australia', 'New Zealand'],
}

export const CONTINENT_NAMES = Object.keys(CONTINENTS)

export function countryContinent(country) {
  for (const [continent, list] of Object.entries(CONTINENTS)) {
    if (list.includes(country)) return continent
  }
  return null
}

const SCOUT_FIRST = [
  'Alan', 'Bernard', 'Carlos', 'Dario', 'Eddie', 'Fernando', 'Gareth', 'Henrik', 'Ivan',
  'Jorge', 'Klaus', 'Luis', 'Marco', 'Nuno', 'Oscar', 'Paolo', 'Rui', 'Stefan', 'Tomas',
  'Viktor', 'Walter', 'Yuri', 'Andreas', 'Bram', 'Cesar', 'Diego', 'Emil', 'Fabio', 'Gunnar',
  'Hugo', 'Iñaki', 'Jan', 'Karim', 'Lars', 'Miguel', 'Nikola', 'Otto', 'Pedro', 'Rafa',
]
const SCOUT_LAST = [
  'Adler', 'Baptiste', 'Costa', 'Duarte', 'Eriksen', 'Ferraro', 'Gomez', 'Hansen', 'Ivanov',
  'Jansen', 'Kovac', 'Larsen', 'Moretti', 'Novak', 'Oliveira', 'Petrov', 'Quintero', 'Rossi',
  'Silva', 'Torres', 'Ubeda', 'Vidal', 'Weber', 'Xavier', 'Yilmaz', 'Zanetti', 'Bianchi',
  'Cruz', 'Dahl', 'Esposito', 'Fischer', 'Garcia', 'Horvat', 'Ionescu', 'Juric', 'Keller',
]

export function randomScoutName() {
  const f = SCOUT_FIRST[Math.floor(Math.random() * SCOUT_FIRST.length)]
  const l = SCOUT_LAST[Math.floor(Math.random() * SCOUT_LAST.length)]
  return `${f} ${l}`
}

const LAST_DAY = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
}

// Add whole months to an ISO date, clamping to the last day of the target month
// so a mission starting on the 31st still reports on the 28th/30th.
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const total = (y * 12) + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const maxDay = nm === 2 && isLeap(ny) ? 29 : LAST_DAY[nm - 1]
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`
}

export function daysUntil(fromIso, toIso) {
  return Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400000)
}
