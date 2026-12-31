// Independently authored two-turn synthetic plans. Expected values are supplied by the
// case author and never derived from interpretation or model responses.
const children = (childCount) => ({ childCount });
const adults = (adultCount) => ({ adultCount });
const age = (birthdayChildAge) => ({ birthdayChildAge });
const ages = (min, max) => ({ childAges: { min, max } });
const duration = (min) => ({
  durationMinutes: { value: { min, max: min }, strength: 'preferred' },
});
const time = (earliest) => ({
  preferredTime: { value: { earliest, latest: earliest }, strength: 'preferred' },
});
const cost = (euros, basis = 'total') => ({
  budget: { amountMinor: euros * 100, basis, strength: 'preferred' },
});
const food = (key) => ({ food: { [key]: 'preferred' } });
const hobby = (value) => ({ interests: [{ value, strength: 'preferred' }] });
const place = { location: { kind: 'district', placeId: 'fixture:bonn:beuel' } };
const zip = { location: { kind: 'postalCode', placeId: 'fixture:bonn:53225' } };
const turn = (message, patch) => ({ message, patch, searches: 1 });
function suite(language, rows) {
  return rows.map(([first, a, second, b]) => ({
    language,
    initial: {
      occasion: 'birthday',
      date: '2027-04-18',
      location: { kind: 'city', placeId: 'fixture:bonn:city' },
    },
    turns: [turn(first, a), turn(second, b)],
  }));
}
export const supplement = {
  en: suite('en', [
    [
      'Our guest list is final at seven kids.',
      children(7),
      'Actually nine kids will attend.',
      children(9),
    ],
    ['My son turns six.', age(6), 'He likes puppetry.', hobby('puppetry')],
    ['We expect three adults.', adults(3), 'Our group has four children.', children(4)],
    ['We would like a 90 minute session.', duration(90), 'Start it at 11:30.', time('11:30')],
    ['We prefer Beuel for the venue.', place, 'We would like catering.', food('catering')],
    ['The budget is 185 euros total.', cost(185), 'Allow 215 euros total instead.', cost(215)],
    ['The youngest is 5 and the oldest is 8.', ages(5, 8), 'Five adults are coming.', adults(5)],
    [
      'Move our party to 12 May 2027.',
      { date: '2027-05-12' },
      'Make it one day later.',
      { date: '2027-05-13' },
    ],
    [
      'Twelve children and one adult will attend.',
      { ...children(12), ...adults(1) },
      'Change that to two adults.',
      adults(2),
    ],
    [
      'They enjoy painting.',
      hobby('painting'),
      'We want to bring our own snacks.',
      food('outsideSnacks'),
    ],
    [
      'Budget around 18 euros per child.',
      cost(18, 'perChild'),
      'There will be six children total.',
      children(6),
    ],
    ['Look near postal code 53225.', zip, 'The birthday child turns ten.', age(10)],
    [
      'We would like to bring our own drinks.',
      food('outsideDrinks'),
      'We prefer a 15:00 start.',
      time('15:00'),
    ],
    [
      'We are planning for one child.',
      children(1),
      'Both parents are coming, two adults.',
      adults(2),
    ],
    [
      'All children are between ages 6 and 9.',
      ages(6, 9),
      'Around 240 euros for the whole party.',
      cost(240),
    ],
    ['Start at 10:00 please.', time('10:00'), 'Actually start at 10:45.', time('10:45')],
    ['She is turning twelve.', age(12), 'The group ranges from 10 to 13 years old.', ages(10, 13)],
    [
      'They love astronomy.',
      hobby('astronomy'),
      'We are looking for a three hour event.',
      duration(180),
    ],
    [
      'Please plan for eleven children.',
      children(11),
      'None of the adults are staying, zero adults.',
      adults(0),
    ],
    [
      'We would bring our own cake.',
      food('outsideCake'),
      'Make that a party for eight children.',
      children(8),
    ],
    [
      'We can spend about 320 euros in total.',
      cost(320),
      'Move the celebration to 2 June 2027.',
      { date: '2027-06-02' },
    ],
    ['Our group consists of six adults.', adults(6), 'We prefer a venue in Beuel.', place],
    [
      'Set the length to 75 minutes.',
      duration(75),
      'Please increase it to 105 minutes.',
      duration(105),
    ],
    [
      'We have 14 kids coming.',
      children(14),
      'They are interested in robotics.',
      hobby('robotics'),
    ],
    ['Birthday number seven for our daughter.', age(7), 'She loves origami.', hobby('origami')],
    ['We are after a 16:15 start.', time('16:15'), 'Four adults will participate.', adults(4)],
    ['All children are aged 9 to 11.', ages(9, 11), 'They enjoy climbing.', hobby('climbing')],
    [
      'We prefer catering on site.',
      food('catering'),
      'The total budget is roughly 375 euros.',
      cost(375),
    ],
    ['Two children will join the celebration.', children(2), 'Their ages are 4 and 6.', ages(4, 6)],
    [
      'Change the event date to 1 May 2027.',
      { date: '2027-05-01' },
      'We would like two hours of activity.',
      duration(120),
    ],
  ]),
  de: suite('de', [
    ['Unsere Tochter wird neun.', age(9), 'Sie mag Seidenmalerei.', hobby('Seidenmalerei')],
    ['Wir rechnen mit sechs Kindern.', children(6), 'Jetzt sind es acht Kinder.', children(8)],
    [
      'Wir bringen gerne eigene Getränke mit.',
      food('outsideDrinks'),
      'Drei Erwachsene bleiben dabei.',
      adults(3),
    ],
    [
      'Wir möchten um 14:15 Uhr anfangen.',
      time('14:15'),
      'Es soll 90 Minuten dauern.',
      duration(90),
    ],
    ['Bitte in Beuel suchen.', place, 'Unser Budget liegt bei 230 Euro insgesamt.', cost(230)],
    [
      'Es kommen zwei Kinder und vier Erwachsene.',
      { ...children(2), ...adults(4) },
      'Nun doch nur drei Erwachsene.',
      adults(3),
    ],
    [
      'Wir wünschen uns ein Angebot mit Catering.',
      food('catering'),
      'Am liebsten am 7. Mai 2027.',
      { date: '2027-05-07' },
    ],
    ['Das Geburtstagskind wird fünf.', age(5), 'Insgesamt kommen sieben Kinder.', children(7)],
    [
      'Wir planen etwa 22 Euro pro Kind ein.',
      cost(22, 'perChild'),
      'Lieber 27 Euro pro Kind.',
      cost(27, 'perChild'),
    ],
    ['Die Kinder sind 8 bis 12 Jahre alt.', ages(8, 12), 'Sie mögen Schach.', hobby('Schach')],
    [
      'Termin bitte auf den 23. April 2027 verschieben.',
      { date: '2027-04-23' },
      'Lieber einen Tag später.',
      { date: '2027-04-24' },
    ],
    [
      'Ein Erwachsener begleitet die Gruppe.',
      adults(1),
      'Die Gruppe hat neun Kinder.',
      children(9),
    ],
    [
      'Wir würden eigenen Kuchen mitbringen.',
      food('outsideCake'),
      'Der Beginn wäre um 13:30 Uhr.',
      time('13:30'),
    ],
    ['Wir haben insgesamt 290 Euro eingeplant.', cost(290), 'Wir sind fünf Erwachsene.', adults(5)],
    [
      'Wir suchen etwas für 60 Minuten.',
      duration(60),
      'Bitte ändern auf 80 Minuten.',
      duration(80),
    ],
    [
      'Unser Sohn wird elf Jahre alt.',
      age(11),
      'Die Kinder sind zwischen 9 und 12 Jahre alt.',
      ages(9, 12),
    ],
    ['Die Gruppe mag Klettern.', hobby('Klettern'), 'Am liebsten in Beuel feiern.', place],
    ['Wir feiern mit genau einem Kind.', children(1), 'Dazu kommen zwei Erwachsene.', adults(2)],
    ['Bitte Beginn um 09:30 Uhr.', time('09:30'), 'Korrektur, Beginn um 11:00 Uhr.', time('11:00')],
    [
      'Wir würden gerne eigene Snacks mitbringen.',
      food('outsideSnacks'),
      'Ungefähr 160 Euro insgesamt.',
      cost(160),
    ],
    ['Als Veranstaltungsort bitte PLZ 53225.', zip, 'Das Kind wird acht.', age(8)],
    [
      'Elf Kinder sind angemeldet.',
      children(11),
      'Wir hätten gerne eine Dauer von zwei Stunden.',
      duration(120),
    ],
    [
      'Unsere Kinder sind 4 bis 7 Jahre alt.',
      ages(4, 7),
      'Die Kinder lieben Musik.',
      hobby('Musik'),
    ],
    [
      'Wir sind sechs Erwachsene und zehn Kinder.',
      { ...adults(6), ...children(10) },
      'Es kommen doch nur acht Kinder.',
      children(8),
    ],
    [
      'Alle lieben Dinosaurier.',
      hobby('Dinosaurier'),
      'Bitte am 10. Juni 2027 feiern.',
      { date: '2027-06-10' },
    ],
    [
      'Unser Budget beträgt 340 Euro für alle zusammen.',
      cost(340),
      'Die Feier soll drei Stunden dauern.',
      duration(180),
    ],
    ['Zwölf Kinder feiern mit.', children(12), 'Keine Erwachsenen sind dabei.', adults(0)],
    [
      'Wir möchten um 17:00 Uhr starten.',
      time('17:00'),
      'Der Veranstalter soll bitte Catering anbieten.',
      food('catering'),
    ],
    [
      'Unser Kind wird sieben Jahre alt.',
      age(7),
      'Wir möchten 19 Euro pro Kind ausgeben.',
      cost(19, 'perChild'),
    ],
    [
      'Wir haben vier Kinder auf der Liste.',
      children(4),
      'Die Kinder sind zwischen 5 und 6 Jahren alt.',
      ages(5, 6),
    ],
  ]),
  mixed: suite('mixed', [
    ['We have fünf Kinder coming.', children(5), 'Und one adult will stay.', adults(1)],
    ['Sie wird six years old.', age(6), 'She loves Ballett.', hobby('Ballett')],
    ['Bitte start at 12:15.', time('12:15'), 'Dauer bitte 75 minutes.', duration(75)],
    [
      'We prefer eigene Snacks mitzubringen.',
      food('outsideSnacks'),
      'Budget etwa 195 euros total.',
      cost(195),
    ],
    ['Wir erwarten three adults.', adults(3), 'Correction, vier Erwachsene.', adults(4)],
    ['We need a venue in Beuel bitte.', place, 'Die Kinder love puzzles.', hobby('puzzles')],
    [
      'Unsere Gruppe hat ten kids and two adults.',
      { ...children(10), ...adults(2) },
      'Now nur neun Kinder.',
      children(9),
    ],
    [
      'Budget around 24 Euro pro Kind.',
      cost(24, 'perChild'),
      'Wir planen for 13 children.',
      children(13),
    ],
    [
      'They are zwischen 6 und 11 Jahre alt.',
      ages(6, 11),
      'Wir mögen robotics.',
      hobby('robotics'),
    ],
    [
      'Move the date auf den 21. Mai 2027.',
      { date: '2027-05-21' },
      'Bitte start at 10:30.',
      time('10:30'),
    ],
    [
      'Wir hätten gerne 150 minutes of activities.',
      duration(150),
      'Actually lieber 120 Minuten.',
      duration(120),
    ],
    ['Our son wird zehn.', age(10), 'Es kommen six kids in total.', children(6)],
    [
      'Please search near PLZ 53225.',
      zip,
      'We want eigenes Essen mitzubringen.',
      food('bringOwnFood'),
    ],
    ['Nur ein Kind is attending.', children(1), 'Dazu three grown-ups.', adults(3)],
    [
      'Wir würden gerne bring our own cake.',
      food('outsideCake'),
      'Sie wird eight years old.',
      age(8),
    ],
    ['We can spend insgesamt 350 Euro.', cost(350), 'Bitte change to 400 euros total.', cost(400)],
    ['Our guests like Zauberei.', hobby('Zauberei'), 'Wir möchten start at 15:45.', time('15:45')],
    ['A party for vier Kinder.', children(4), 'The kids are 7 bis 9 Jahre alt.', ages(7, 9)],
    [
      'Wir möchten catering on site.',
      food('catering'),
      'The venue should be in Beuel bitte.',
      place,
    ],
    ['Der Start ist 16:30 Uhr please.', time('16:30'), 'Change to 17:15 Uhr bitte.', time('17:15')],
    ['The birthday child wird zwölf Jahre alt.', age(12), 'Wir haben 11 children.', children(11)],
    ['Wir sind seven adults.', adults(7), 'The kids mögen Tanzen.', hobby('Tanzen')],
    ['Bitte 15 children einplanen.', children(15), 'No adults dabei.', adults(0)],
    ['Wir bevorzugen a two hour session.', duration(120), 'Budget 310 euros insgesamt.', cost(310)],
    ['We would like eigene Getränke.', food('outsideDrinks'), 'Four adults kommen mit.', adults(4)],
    [
      'Wir feiern on May 30, 2027.',
      { date: '2027-05-30' },
      'Move it to 2. Juni 2027 bitte.',
      { date: '2027-06-02' },
    ],
    [
      'Our group is 8 bis 10 Jahre alt.',
      ages(8, 10),
      'Wir planen 26 euros per child.',
      cost(26, 'perChild'),
    ],
    [
      'Es kommen eight children and five adults.',
      { ...children(8), ...adults(5) },
      'Now nur two adults.',
      adults(2),
    ],
    ['Sie liebt painting.', hobby('painting'), 'Bitte 100 minutes einplanen.', duration(100)],
    ['Unser Kind turns nine.', age(9), 'Please allow insgesamt 280 Euro.', cost(280)],
  ]),
};
