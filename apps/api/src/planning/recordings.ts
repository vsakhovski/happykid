import { type PlanRequest, sample } from '@happykid/shared/planning';
import { z } from 'zod';

export const fields = [
  'birthday',
  'groupActivity',
  'children',
  'ages',
  'turning',
  'adults',
  'composition',
  'location',
  'date',
  'unavailableDate',
  'food',
  'interest',
  'exclude',
  'allow',
  'description',
  'adultPlan',
  'budget',
  'basis',
  'start',
  'duration',
  'clear',
  'question',
  'compare',
  'action',
  'find',
  'unsupported',
  'clarify',
  'removeInterest',
  'replaceInterest',
  'childrenDelta',
  'adultsDelta',
  'budgetPercent',
] as const;
const value = z.union([
  z.string().max(500),
  z.int(),
  z.array(z.int()).max(100),
  z.strictObject({
    anchor: z.enum(['today', 'selected']),
    days: z.int(),
    weekday: z.int().nullable(),
  }),
  z.strictObject({
    month: z.int(),
    day: z.int(),
    year: z.int().nullable(),
    weekday: z.int().nullable(),
  }),
  z.strictObject({ min: z.int().nullable(), max: z.int().nullable() }),
  z.strictObject({ total: z.int(), parts: z.array(z.int().nonnegative()).max(50) }),
  z.strictObject({ position: z.int().positive(), label: z.string().max(150) }),
  z.strictObject({ label: z.string().max(150), key: z.string().max(60) }),
  z.strictObject({ topic: z.string().max(20), references: z.array(z.string().max(120)).max(3) }),
]);
export const observations = z
  .array(
    z.strictObject({
      field: z.enum(fields),
      value,
      quote: z.string().min(1).max(2000),
      strength: z.enum(['preferred', 'important', 'required']),
      tentative: z.boolean().default(false),
    }),
  )
  .max(25);
export type Observations = z.input<typeof observations>;
export type Observation = Observations[number];
export type RejectionReason =
  'quote_mismatch' | 'unsupported_value' | 'conflicting_values' | 'unverified_intent';
export type Interpreter = (
  q: PlanRequest,
  reject?: (edit: Observation, reason: RejectionReason) => void,
  today?: string,
  observe?: (edits: readonly Observation[]) => void,
) => Promise<Observations>;

const canonical = (s: string): string =>
  s
    .normalize('NFC')
    .replace(/[’]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase();
/**
 * Require a literal excerpt at word boundaries without interpreting its meaning.
 * @param message - Source text.
 * @param quote - Supporting excerpt.
 * @returns Whether the excerpt occurs in the source.
 */
export function containsQuote(message: string, quote: string): boolean {
  const text = canonical(message),
    part = canonical(quote);
  if (!part) return false;
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) {
    const end = i + part.length;
    if (/[\p{L}\p{N}]$/u.test(text.slice(0, i)) && /^[\p{L}\p{N}]/u.test(part)) continue;
    if (/[\p{L}\p{N}]$/u.test(part) && /^[\p{L}\p{N}]/u.test(text.slice(end))) continue;
    return true;
  }
  return false;
}
const normalize = (s: string): string => canonical(s).replace(/[.!?]+$/, '');
const examples = new Map<string, string>();
function record(message: string, edits: string): void {
  examples.set(normalize(message), edits);
}
const party = 'birthday|children:1+5|ages:7-10|food:bringOwnFood|food:outsideCake';
record(sample, party);
record(
  'We need some Inspiration. Our daughter turns 11 in 2 weeks on Friday and she wants to selebrate it with 3 Friends (all Girls from her class) and a smaller sister aged 7. What could be a suitable Event for this? Make us surprised!',
  'birthday|turning:11|?children:5|?ages:7-11|?date:2027-04-16|composition:girls',
);

record(sample.replace('7–10', 'between 7 and 10'), party);
record(
  'Our daughter is turning eight. She wants to invite five friends. It’s an all-girls group. She loves making things, and we’d like to bring our own cake.',
  'birthday|turning:8|children:6|composition:girls|description:making things|food:outsideCake',
);
record(
  'Just our son, who’s turning eight, and both of us. Something we can do together in Bonn on 18 April 2027 for his birthday.',
  'birthday|children:1|turning:8|adults:2|adultPlan:together|location:Bonn|date:2027-04-18',
);
for (const msg of ['Bonn, 18 April 2027', 'Bonn, April 18, 2027'])
  record(msg, 'location:Bonn|date:2027-04-18');
for (const [msg, edits] of Object.entries({
  'find activities': 'find',
  geburtstag: 'birthday',
  kindergeburtstag: 'birthday',
  'six children and two adults': 'children:6|adults:2',
  'sechs kinder und zwei erwachsene': 'children:6|adults:2',
  'six children und zwei erwachsene': 'children:6|adults:2',
  'maximum €25 per child': 'budget:2500:required|basis:perChild',
  'höchstens 25 euro pro kind': 'budget:2500:required|basis:perChild',
  'höchstens 25 euro per child': 'budget:2500:required|basis:perChild',

  'we want to bring our own cake': 'food:outsideCake',
  'wir möchten unseren eigenen kuchen mitbringen': 'food:outsideCake',
  'wir wohnen in düsseldorf, feiern aber in köln': 'location:Köln',
  'we live in düsseldorf but celebrate in köln': 'location:Köln',
  'wir mögen malen': 'interest:Malen',
  'suche erweitern': 'action:widen',
  'bitte suche erweitern': 'action:widen',
  zurück: 'action:back',
  'pro kind': 'basis:perChild',
  'puzzles instead of painting': 'removeInterest:painting|interest:puzzles',
  'she likes to solve problems': 'interest:solve problems',
  'she loves painting': 'interest:painting',
  'painting is especially important': 'interest:painting:important',
  'we must bring our own meals': 'food:outsideMeals:important',
  'cake is enough': 'clear:outsideMeals|clear:bringOwnFood|food:outsideCake',
  'there will be four adults': 'adults:4',
  'actually eight children': 'children:8',
  'five children in total': 'children:5',
  'we must bring our own food': 'food:bringOwnFood:important',
  'snacks and cake': 'food:outsideSnacks|food:outsideCake',
  'a quiet craft': 'description:a quiet craft',
  'remove group composition': 'clear:groupComposition',
  'no adults': 'adults:0',
  'make a keepsake': 'description:make a keepsake',
  'we did pottery last year': 'unsupported',
  'we live in beuel but celebrate in bonn center': 'location:Bonn center',
  'prefer 11 am for two hours': 'start:1100|duration:120',
  'we want to stay together': 'adultPlan:together',
  'all adults separate': 'adultPlan:allSeparate',
  'meals, drinks and catering': 'food:outsideMeals|food:outsideDrinks|food:catering',
  'four adults will come. painting is especially important': 'adults:4|interest:painting:important',
  'eight children, four adults and painting': 'children:8|adults:4|interest:painting',
  'compare the first three': 'compare:overall@first three',
  'compare the first two': 'compare:overall@first two',
  'compare these': 'compare:overall',
  'compare activities': 'compare:overall',
  'which of these is cheaper': 'compare:price',
  'which would be better if we bring our own cake': 'compare:food',
  'compare clay studio with paper house': 'compare:overall@clay studio@paper house',
  'compare the first and third': 'compare:overall@first@third',
  'compare ages': 'compare:ages',
  'compare supervision': 'compare:supervision',
  'compare start times': 'compare:time',
  'what is the difference between the pottery and painting workshops':
    'compare:overall@pottery@painting',
  'does the second one allow cake': 'question:cake@2',
  'what is the pottery price': 'question:price@pottery',
  'six or seven': 'unsupported',
  'all girls': 'composition:girls',
  'all boys': 'composition:boys',
  'mixed group': 'composition:mixed',
  'go back to beuel': 'action:back',
  'lets try the whole bonn area': 'action:widen',
  'search the bonn area': 'location:Bonn',
  'keep beuel': 'action:decline',
  back: 'action:back',
  widen: 'action:widen',
  'cancel this change': 'action:cancel',
  birthday: 'birthday',
  'group activity': 'groupActivity',
  'per child': 'basis:perChild',
  'per person': 'basis:perParticipant',
  'for everyone': 'basis:total',
  'remove the budget': 'clear:budget',
  'remove the location restriction but keep the same district': 'clear:locationPreference',
  'our twins are inviting four friends': 'children:6',
  'our twins invite four friends': 'children:6',
  'unsere zwillinge laden vier freunde ein': 'children:6',
  'wir feiern mit unseren zwillingen und vier freunden': 'children:6',
  'our birthday child plus three friends and two sisters': 'children:6',
  'ist kuchen bei der zweiten aktivität erlaubt': 'question:cake@der zweiten Aktivität',
  'was kostet das dritte angebot': 'question:price@das dritte Angebot',
  'is cake allowed at option two': 'question:cake@option two',
  'vergleiche die ersten drei': 'compare:overall@die ersten drei',
  '12 children invited, seven confirmed': 'unsupported',
  'can we bring a cake': 'question:cake',
  'is the second activity available on saturday': 'question:time@second',

  'remove animals': 'removeInterest:animals',
  'remove painting': 'removeInterest:painting',
  'remove drinks': 'clear:outsideDrinks',
  'bring snacks': 'food:outsideSnacks',
  'we must bring snacks': 'food:outsideSnacks:important',
  'add climbing': 'interest:climbing',
  'maximum €250 for everyone': 'budget:25000:required|basis:total',
  'at exactly 11 am': 'start:1100:required',
  'at exactly 3 pm': 'start:1500:required',
}))
  record(msg, edits);

for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 99])
  for (const field of ['children', 'adults']) record(n + ' ' + field, field + ':' + n);
for (const label of [
  'Bonn',
  'Beuel',
  'Bonn center',
  'Godesberg',
  'Bad Godesberg',
  'demo quarter',
  '01234',
  '53225',
])
  record(label, 'location:' + label);
for (const label of [
  '17 April 2027',
  '18 April 2027',
  '24 April 2027',
  '2 April 2027',
  '3 April 2027',
]) {
  const iso = '2027-04-' + label.split(' ')[0]?.padStart(2, '0');
  record(label, 'date:' + iso);
  record('Bonn, ' + label, 'location:Bonn|date:' + iso);
}
for (const [msg, edits] of Object.entries({
  'only demo quarter': 'location:demo quarter:required',
  'in Beuel': 'location:Beuel',
  'preferably Beuel': 'location:Beuel:important',
  'only Beuel': 'location:Beuel:required',
  'Bonn, 18 April': 'location:Bonn|date:2027-04-18',
  'Bonn, 17 April': 'location:Bonn|date:2027-04-17',
  'ages 7,8,9': 'ages:7,8,9',
  'ages 7-9': 'ages:7-9',
  'ages 7-10': 'ages:7-10',
  'turning 8': 'turning:8',
  'turning 9': 'turning:9',
  tomorrow: 'date:tomorrow',
  today: 'date:today',
  'this Sunday': 'date:2027-04-04',
  'next weekend': 'clarify:date',
  'move it to next weekend': 'clarify:date',
  '31 April 2027': 'clarify:date',
  '04/05': 'clarify:date',
  '4 May 2027': 'date:2027-05-04',
  'maximum €35.50': 'budget:3550:required',
  'maximum €250': 'budget:25000:required',
  'around €250': 'budget:25000|basis:total',
  'actually, eight children': 'children:8',
  'Maybe widen': '?action:widen',
  'Maybe Bonn': '?location:Bonn',
  'Maybe Bonn, 24 April': '?location:Bonn|?date:2027-04-24',
  'widen search to the whole of bonn': 'action:widen|location:bonn',
  'perhaps 3 adults': '?adults:3',
  'perhaps 4 adults': '?adults:4',
  'change the event date to 24 April 2027': 'date:2027-04-24',
  'maybe move it to 25 April': '?date:2027-04-25',
  'maybe 26 April 2027': '?date:2027-04-26',
  'maybe next saturday': '?date:2027-04-03',
  'vielleicht nächsten samstag': '?date:2027-04-03',
  'am nächsten tag': 'date:next',
  'the next day': 'date:next',
  'malen bitte entfernen': 'removeInterest:Malen',
  'vielleicht suche erweitern': '?action:widen',
  'suche auf 01067 erweitern': 'location:01067',
  'widen search to 01067': 'location:01067',
  'she likes painting, puzzles and climbing':
    'interest:painting|interest:puzzles|interest:climbing',
  'she likes animals': 'interest:animals',
  'she likes origami': 'interest:origami',
  'she likes origami and Japanese calligraphy': 'interest:origami|interest:Japanese calligraphy',
  'she likes Japanese calligraphy and marine biology':
    'interest:Japanese calligraphy|interest:marine biology',
  'remove origami': 'removeInterest:origami',
  'replace the first interest with pottery': 'replaceInterest:pottery',
  'ersetze das erste interesse durch Malen': 'replaceInterest:Malen',
  'anything but painting would be fine': 'exclude:painting',
  'alles außer malen': 'exclude:painting',
  'anything but Malen': 'exclude:painting',
  'no painting': 'exclude:painting',
  'no painting, but puzzles would be great': 'exclude:painting|interest:puzzles',
  'painting is fine again': 'allow:painting',
  'we definitely cannot come tomorrow': 'unavailableDate:tomorrow',
  'morgen können wir nicht': 'unavailableDate:tomorrow',
  'morgen is impossible': 'unavailableDate:tomorrow',
  'no climbing': 'exclude:climbing',
  'kein klettern': 'exclude:climbing',
  'only within 5 km of Beuel': 'clarify:location',
  'we like pottery and need wheelchair access': 'interest:pottery|clarify:activities',
  'maximum €250 and conflicting start times': 'budget:25000:required|clarify:time',
  'group activity in bonn on 17 april 2027 for six children aged eight':
    'groupActivity|location:Bonn|date:2027-04-17|children:6|ages:8-8',
  'about 8 children': '?children:8',
}))
  record(msg, edits);

// Decode the fixed recording format only. Never split the parent's input into clauses.
function decode(spec: string, quote: string): Observation {
  const [name, raw = '', strength = 'preferred'] = spec.split(':');
  const tentative = name?.startsWith('?') ?? false;
  const field = tentative ? name?.slice(1) : name;
  let value: unknown = raw;
  if (['children', 'adults', 'turning', 'duration', 'start'].includes(field ?? ''))
    value = Number(raw);
  if (field === 'children' && raw === '1+5') value = { total: 6, parts: [1, 5] };
  if (field === 'ages') {
    const [min, max] = raw.split('-').map(Number);
    value = raw.includes(',') ? raw.split(',').map(Number) : { min, max };
  }
  if (field === 'budget') value = Number(raw);
  if (field === 'interest' && raw === 'solve problems') value = { label: raw, key: 'puzzles' };
  if (field === 'interest' && raw === 'Malen') value = { label: raw, key: 'painting' };
  if (field === 'replaceInterest') value = { position: 1, label: raw };
  if (field === 'date' || field === 'unavailableDate') {
    if (raw === 'next' || raw === 'tomorrow' || raw === 'today')
      value = {
        anchor: raw === 'next' ? 'selected' : 'today',
        days: raw === 'today' ? 0 : 1,
        weekday: null,
      };
  }
  if (field === 'question' || field === 'compare') {
    const [topic, ...references] = raw.split('@');
    value = { topic, references };
  }
  return observations.element.parse({ field, value, strength, tentative, quote });
}
/**
 * Replay only a known synthetic turn. The resolver applies it to the submitted state.
 * @param q - Planning turn.
 * @returns Recorded proposed values.
 */
export const recorded: Interpreter = async (q): Promise<Observations> => {
  const spec = examples.get(normalize(q.message));
  if (!spec) return [];
  return spec.split('|').map((item): Observation => decode(item, q.message));
};
