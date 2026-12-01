export type Copy = { en: string; sv: string; cs: string }
export const copy = (en: string, sv: string, cs: string): Copy => ({ en, sv, cs })

export const hike = {
  title: 'Bergslagsleden 2027',
  location: 'Bergslagsleden',
  zone: 'Europe/Stockholm',
  start: '2027-09-10',
  end: '2027-09-23',
  days: 14,
  actualStart: '2027-09-10',
  titles: { sv: 'Bergslagsleden 2027', cs: 'Bergslagsleden 2027' },
}
export const route = 'Bergslagsleden · 17 stages'
export const geo = copy(
  'Tiveden to Bergslagen, Sweden',
  'Från Tiveden till Bergslagen, Sverige',
  'Z Tivedenu do Bergslagenu, Švédsko',
)
export const tagline = copy(
  'North through the September forests',
  'Norrut genom septemberskogarna',
  'Zářijovými lesy na sever',
)
export const summary = copy(
  'Seventeen stages from Stenkällegården to Kloten, with a food box waiting at Blankhult.',
  'Sjutton etapper från Stenkällegården till Kloten, med en matlåda som väntar vid Blankhult.',
  'Sedmnáct etap od Stenkällegårdenu do Klotenu. V Blankhultu čeká zásilka jídla.',
)
export const body = copy(
  '## Leaving Tiveden\n\nThe first kilometres ran between pines and low shelves of granite. At Kråksjön we stopped early enough to dry the flysheet beside the shelter.\n\n## North from Svartå\n\nThe tent was still wet in the morning. We hung it in the first patch of sun and marked Sixtorp as our next stop.',
  '## Ut ur Tiveden\n\nDe första kilometrarna gick mellan tallar och låga granithällar. Vid Kråksjön stannade vi tidigt nog för att torka yttertältet vid vindskyddet.\n\n## Norrut från Svartå\n\nTältet var fortfarande vått på morgonen. Vi hängde upp det i solen och satte Sixtorp som nästa mål.',
  '## Odchod z Tivedenu\n\nPrvní kilometry vedly mezi borovicemi a nízkými žulovými plotnami. U Kråksjönu jsme zastavili včas, abychom u přístřešku usušili tropiko.\n\n## Na sever od Svartå\n\nRáno byl stan ještě mokrý. Pověsili jsme ho na slunce a jako další zastávku si vyznačili Sixtorp.',
)
export const photos = [
  {
    id: 'tiveden',
    name: 'Tiveden',
    file: 'IMG_1955.jpeg',
    date: '10 Sep · 10:18',
    caption: copy(
      'The forest path through Tiveden',
      'Skogsstigen genom Tiveden',
      'Lesní cesta Tivedenem',
    ),
    description: copy(
      'The northbound trail on stage 17.',
      'Leden norrut på etapp 17.',
      'Stezka směrem na sever na 17. etapě.',
    ),
  },
  {
    id: 'kraksjon',
    name: 'Kråksjön',
    file: 'IMG_2016.jpeg',
    date: '11 Sep · 17:26',
    caption: copy(
      'Beside the shelter at Kråksjön',
      'Vid vindskyddet vid Kråksjön',
      'U přístřešku u jezera Kråksjön',
    ),
    description: copy(
      'A stop at the new lakeside shelter.',
      'En paus vid det nya vindskyddet vid sjön.',
      'Zastávka u nového přístřešku u jezera.',
    ),
  },
  {
    id: 'backelid',
    name: 'Bäckelid',
    file: 'IMG_2049.jpeg',
    date: '12 Sep · 18:02',
    caption: copy('Drying out at Bäckelid', 'På tork vid Bäckelid', 'Sušení výbavy v Bäckelidu'),
    description: copy(
      'A fire at the shelter after the rain.',
      'En eld vid vindskyddet efter regnet.',
      'Oheň u přístřešku po dešti.',
    ),
  },
  {
    id: 'svarta',
    name: 'Svartå',
    file: 'IMG_2077.jpeg',
    date: '13 Sep · 19:42',
    caption: copy('Tent night at Svartå', 'En natt i tält vid Svartå', 'Noc ve stanu u Svartå'),
    description: copy(
      'Our tent between stages 14 and 13.',
      'Vårt tält mellan etapp 14 och 13.',
      'Náš stan mezi 14. a 13. etapou.',
    ),
  },
]
export const stays = [
  {
    name: 'Kråksjön',
    date: '11 Sep',
    arrival: '11 Sep · 16:40',
    departure: '12 Sep · 08:10',
    kind: 'shelter',
    source: 'inReach',
    reviewed: true,
  },
  {
    name: 'Bäckelid',
    date: '12 Sep',
    arrival: '12 Sep · 17:20',
    departure: '13 Sep · 15:55',
    kind: 'shelter',
    source: 'recorded',
    reviewed: false,
  },
  {
    name: 'Svartå',
    date: '13 Sep',
    arrival: '13 Sep · 19:15',
    departure: '14 Sep · 08:25',
    kind: 'tent',
    source: 'manual',
    reviewed: true,
  },
] as const
export const stages = [
  {
    n: 17,
    from: 'Stenkällegården',
    to: 'Tivedstorp',
    km: '12.0',
    date: '10 Sep',
    status: 'complete',
    finish: '10 Sep · 13:15',
    source: 'recorded',
  },
  {
    n: 16,
    from: 'Tivedstorp',
    to: 'Gråmon',
    km: '13.5',
    date: '11 Sep',
    status: 'complete',
    finish: '11 Sep · 11:38',
    source: 'recorded',
  },
  {
    n: 15,
    from: 'Gråmon',
    to: 'Ramundeboda',
    km: '23.0',
    date: '12 Sep',
    status: 'complete',
    finish: '12 Sep · 13:20',
    source: 'inReach',
  },
  {
    n: 14,
    from: 'Ramundeboda',
    to: 'Svartå',
    km: '19.0',
    date: '13 Sep',
    status: 'complete',
    finish: '13 Sep · 19:10',
    source: 'inReach',
  },
  {
    n: 13,
    from: 'Svartå',
    to: 'Sixtorp',
    km: '19.0',
    date: '14 Sep',
    status: 'underway',
    finish: '',
    source: 'inReach',
  },
  {
    n: 12,
    from: 'Sixtorp',
    to: 'Lekhyttan',
    km: '18.0',
    date: '15 Sep',
    status: 'pending',
    finish: '',
    source: 'inReach',
  },
] as const
export const milestones = [
  {
    icon: 'distanceIcon',
    title: copy('First 50 kilometres', 'De första 50 kilometerna', 'Prvních 50 kilometrů'),
    description: copy(
      'Passed the 50 km mark north of Ramundeboda.',
      'Passerade 50 km norr om Ramundeboda.',
      'Hranice 50 km padla severně od Ramundebody.',
    ),
  },
  {
    icon: 'tent',
    title: copy('First tent night', 'Första tältnatten', 'První noc ve stanu'),
    description: copy(
      'Pitched the tent at Svartå after three nights in shelters.',
      'Slog upp tältet vid Svartå efter tre nätter i vindskydd.',
      'Po třech nocích v přístřešcích jsme ve Svartå postavili stan.',
    ),
  },
] as const
