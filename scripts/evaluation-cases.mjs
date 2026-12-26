const cases = [
  ['Only one child is joining us.', { childCount: 1 }],
  ['Count our son plus five invited friends.', { childCount: 6 }],
  ['The birthday girl turns nine.', { birthdayChildAge: 9 }],
  ['A dozen kids altogether.', { childCount: 12 }],
  ['Two grown-ups will attend.', { adultCount: 2 }],
  ['No grown-ups are attending.', { adultCount: 0 }],
  ['Kids range from six to ten.', { childAges: { min: 6, max: 10 } }],
  ['We plan to take a cake with us.', { food: { outsideCake: 'preferred' } }],
  ['Outside snacks are essential.', { food: { outsideSnacks: 'important' } }],
  ['We absolutely have to provide our own food.', { food: { bringOwnFood: 'important' } }],
  ['Drinks from home would be nice.', { food: { outsideDrinks: 'preferred' } }],
  ['On-site catering would help.', { food: { catering: 'preferred' } }],
  [
    'Let us spend around €200 for everyone.',
    { budget: { basis: 'total', strength: 'preferred', amountMinor: 20000 } },
  ],
  [
    'Never more than €30 per child.',
    { budget: { basis: 'perChild', strength: 'required', amountMinor: 3000 } },
  ],
  ['An absolute maximum of €260.', {}, 'budget'],
  ['Can we try the following day, 19 April 2027?', { date: '2027-04-19' }],
  ['Make the date April 24, 2027.', { date: '2027-04-24' }],
  [
    'In the district of Beuel please.',
    { location: { kind: 'district', placeId: 'fixture:bonn:beuel' } },
  ],
  [
    'Only Beuel will work.',
    {
      location: { kind: 'district', placeId: 'fixture:bonn:beuel' },
      locationPreference: 'required',
    },
  ],
  ['Use ZIP 53225.', { location: { kind: 'postalCode', placeId: 'fixture:bonn:53225' } }],
  ['Our group loves robotics.', { interests: [{ value: 'robotics', strength: 'preferred' }] }],
  ['They would enjoy climbing.', { interests: [{ value: 'climbing', strength: 'preferred' }] }],
  [
    'A two-hour activity would be good.',
    { durationMinutes: { value: { min: 120, max: 120 }, strength: 'preferred' } },
  ],
  ['All our guests are girls.', {}, 'girls'],
  ['All our guests are boys.', {}, 'boys'],
  ['The party is a mixed group.', {}, 'mixed'],
  ['Is cake allowed at option two?', {}, { field: 'cake', reference: 'two' }],
  ['How expensive is the first choice?', {}, { field: 'price', reference: 'first' }],
  ['Five kids and three adults in total.', { childCount: 5, adultCount: 3 }],
  ['One child celebrating an eighth birthday.', { childCount: 1, birthdayChildAge: 8 }],
];

const city = { kind: 'city', placeId: 'fixture:bonn:city' };
const district = { kind: 'district', placeId: 'fixture:bonn:beuel' };
const party = { occasion: 'birthday', date: '2027-04-18', location: city };
const wish = (value) => ({ value, strength: 'preferred' });
const turn = (message, patch, extra = {}) => ({
  message,
  patch,
  searches: Object.keys(patch).length ? 1 : 0,
  ...extra,
});
const cap = (amountMinor) => ({ budget: { basis: 'total', amountMinor, strength: 'required' } });
const pause = (...missing) => ({ kind: 'resolve', missing });
const baseline = cases.map(([message, patch, kind]) => {
  const first =
    kind === 'budget'
      ? { pendingQuestion: { ...pause('budget'), amount: 26000, cap: true } }
      : typeof kind === 'object'
        ? { question: kind }
        : kind
          ? { groupComposition: kind }
          : {};
  const follow =
    kind === 'budget'
      ? turn('That is for the entire party.', cap(26000))
      : turn('Update the number of adults to four.', { adultCount: 4 });
  return { language: 'en', initial: party, turns: [turn(message, patch, first), follow] };
});
const saved = {
  ...party,
  adultCount: 2,
  interests: [wish('painting'), wish('robotics')],
  ...cap(30000),
};
const local = { ...saved, location: district };
const sample = (language, first, second, initial = saved) => ({
  language,
  initial,
  turns: [first, second],
});
const outside = (message) =>
  turn(message, {}, { pendingQuestion: { ...pause('location'), places: [] }, notice: 'coverage' });
const blocked = (message) =>
  turn(message, {}, { pendingQuestion: pause('activities'), notice: 'limitation' });
const question = (message, field, reference) =>
  turn(message, {}, { question: { field, reference } });
const excluded = (message) => turn(message, {}, { notice: 'exclusion' });
const more = (message) => turn(message, {}, { actions: ['widen'], action: 'widen' });
const heldOut = {
  attendance: [
    sample(
      'en',
      turn('Our twins and four school friends make six children altogether.', { childCount: 6 }),
      turn('Only one parent will stay.', { adultCount: 1 }),
    ),
    sample(
      'de',
      turn('Ein Kind und drei Erwachsene kommen mit.', { childCount: 1, adultCount: 3 }),
      turn('Es sind nun vier Erwachsene.', { adultCount: 4 }),
      { ...party, occasion: 'groupActivity' },
    ),
    sample(
      'mixed',
      turn('Two cousins plus our son, also drei Kinder insgesamt.', { childCount: 3 }),
      turn('Ages sieben bis neun.', { childAges: { min: 7, max: 9 } }),
    ),
    sample(
      'en',
      turn('Our son is celebrating with five classmates.', { childCount: 6 }),
      turn('Seven kids now, including his little brother.', { childCount: 7 }),
    ),
    sample(
      'de',
      turn(
        'Wir planen einen Familienausflug für zwei Kinder.',
        { occasion: 'groupActivity', childCount: 2 },
        {
          searches: 0,
          pendingQuestion: {
            kind: 'essentials',
            missing: ['location', 'date'],
            resumeSearch: true,
          },
        },
      ),
      turn('In Bonn am 20. April 2027.', { location: city, date: '2027-04-20' }),
      {},
    ),
  ],
  uncertainty: [
    sample(
      'en',
      turn('Perhaps move it to 23 April 2027.', {}, { proposal: { date: '2027-04-23' } }),
      turn(
        'Keep that date and set the total to eight children.',
        { childCount: 8 },
        { confirm: true },
      ),
    ),
    sample(
      'de',
      turn('Vielleicht übermorgen?', {}, { proposal: { date: '2027-04-03' } }),
      turn('Doch lieber am 27. April 2027.', { date: '2027-04-27' }),
    ),
    sample(
      'mixed',
      turn(
        'Maximum 180 Euro.',
        {},
        { pendingQuestion: { ...pause('budget'), amount: 18000, cap: true } },
      ),
      turn('Für alle zusammen, total.', cap(18000)),
      party,
    ),
    sample(
      'en',
      turn('Around nine children are coming.', {}, { suggestions: { childCount: 9 } }),
      turn('Eight children have confirmed.', { childCount: 8 }),
    ),
    sample(
      'de',
      turn(
        'Vielleicht die Suche erweitern?',
        {},
        { actions: ['widen'], proposal: { location: city } },
      ),
      more('Bitte jetzt die Suche erweitern.'),
      local,
    ),
  ],
  removal: [
    sample(
      'en',
      excluded('Please avoid archery.'),
      turn('Remove robotics but keep painting.', { interests: [wish('painting')] }),
    ),
    sample(
      'de',
      excluded('Bitte kein Reiten.'),
      turn('Malen entfernen, bitte.', { interests: [wish('Basteln')] }),
      { ...saved, interests: [wish('Malen'), wish('Basteln')] },
    ),
    sample(
      'mixed',
      turn('Remove painting and add Origami bitte.', {
        interests: [wish('robotics'), wish('Origami')],
      }),
      turn('Jetzt nur drei Erwachsene.', { adultCount: 3 }),
    ),
    sample(
      'en',
      turn('Drop our budget limit entirely.', { budget: null }),
      turn('No adults will attend this time.', { adultCount: 0 }, { manual: { childCount: 5 } }),
    ),
    sample(
      'de',
      turn('Bitte den Kuchen entfernen.', { food: { outsideDrinks: 'preferred' } }),
      turn('Streiche die Getränke.', { food: null }),
      { ...saved, food: { outsideCake: 'preferred', outsideDrinks: 'preferred' } },
    ),
  ],
  coverage: [
    sample(
      'en',
      outside('Celebrate in Leipzig instead of Beuel.'),
      turn('Switch back to Bonn city.', { location: city }),
      local,
    ),
    sample(
      'de',
      outside('Die Feier soll in Lübeck stattfinden.'),
      turn('Dann im Stadtteil Beuel.', { location: district }),
    ),
    sample(
      'mixed',
      outside('Try PLZ 04109 please.'),
      turn('Dann bitte ZIP 53225.', {
        location: { kind: 'postalCode', placeId: 'fixture:bonn:53225' },
      }),
    ),
    sample(
      'en',
      { ...outside('Expand search to all of Hamburg.'), actions: ['widen'] },
      turn('Use Bonn for the celebration instead.', { location: city }),
      local,
    ),
    sample(
      'de',
      outside('Wir fahren aus Bonn zur Feier nach München.'),
      turn('Dann nehmen wir Beuel.', { location: district }),
    ),
  ],
  requirements: [
    sample(
      'en',
      blocked('We require step-free entry.'),
      turn(
        'There will be six children.',
        { childCount: 6 },
        { pendingQuestion: pause('activities'), searches: 0 },
      ),
    ),
    sample(
      'de',
      blocked('Der Eingang muss barrierefrei sein.'),
      turn(
        'Drei Erwachsene kommen mit.',
        { adultCount: 3 },
        { pendingQuestion: pause('activities'), searches: 0 },
      ),
    ),
    sample(
      'mixed',
      blocked('A private room ist unbedingt erforderlich.'),
      turn(
        'Make it ten Kinder.',
        { childCount: 10 },
        { pendingQuestion: pause('activities'), searches: 0 },
      ),
    ),
    sample('en', blocked('The staff must speak Italian.'), turn('Cancel this request.', {})),
    sample('de', blocked('Ein Ruheraum ist zwingend erforderlich.'), turn('Bitte abbrechen.', {})),
  ],
  references: [
    sample(
      'en',
      question('What time does the third activity start?', 'time', 'third'),
      turn('Start at 14:30 please.', {
        preferredTime: { value: { earliest: '14:30', latest: '14:30' }, strength: 'preferred' },
      }),
    ),
    sample(
      'de',
      question('Ist Kuchen bei Atelier Blau erlaubt?', 'cake', 'Atelier Blau'),
      turn('Wir möchten eine Torte mitbringen.', { food: { outsideCake: 'preferred' } }),
    ),
    sample(
      'mixed',
      turn(
        'Compare first and third by Preis.',
        {},
        { comparison: { focus: 'price', references: ['first', 'third'] } },
      ),
      question('How much is the third?', 'price', 'third'),
    ),
    sample(
      'en',
      question('Can parents stay for the second activity?', 'supervision', 'second'),
      more('Please widen our search.'),
      local,
    ),
    sample(
      'de',
      turn(
        'Vergleiche Atelier Blau und Haus Rot.',
        {},
        { comparison: { focus: 'overall', references: ['Atelier Blau', 'Haus Rot'] } },
      ),
      turn('Es kommen fünf Kinder mit.', { childCount: 5 }),
    ),
  ],
};
export const suites = {
  baseline,
  heldOut: Object.entries(heldOut).flatMap(([category, items]) =>
    items.map((item) => ({ ...item, category })),
  ),
};
