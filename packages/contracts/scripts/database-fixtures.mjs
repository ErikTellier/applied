// The cases of a database page (docs/specs/database-diagram.md) for the shared fixtures: its
// definitions as they are read and written, those refused, its blocks' boxes and its relations' ends;
// and its bricks and arrows for the chunk's, the snapshot's and the changes' own cases.
import {
  partAt,
  relationEnds,
  tableLayout,
  textWidth,
  typeLayout,
} from '../dist/board.database-layout.js';
import {
  drawnPair,
  functionAt,
  holdsOnce,
  linkingColumn,
  namedAt,
  nextTint,
  readDefinition,
  readPageDef,
  renamedFunction,
  renamedWord,
  sameType,
  writeDefinition,
  writePageDef,
} from '../dist/board.database.js';

const column = (id, name, type, more = {}) => ({
  id,
  name,
  type,
  size: '',
  key: false,
  empty: false,
  unique: false,
  increment: false,
  default: '',
  check: '',
  purpose: '',
  state: 'inPlace',
  ...more,
});
const table = (name, columns, more = {}) => ({
  kind: 'table',
  schema: '',
  name,
  purpose: '',
  state: 'inPlace',
  level: null,
  next: Math.max(0, ...columns.map(({ id }) => id)) + 1,
  columns,
  indexes: [],
  rules: [],
  keyOrder: [],
  triggers: [],
  filtered: false,
  forced: false,
  policies: [],
  rights: [],
  ...more,
});

const customers = table(
  'customers',
  [
    column(1, 'id', 'bigint', { key: true, increment: true }),
    column(2, 'email', 'varchar', { size: '320', unique: true, purpose: 'Where invoices go' }),
    column(7, 'referred_by', 'bigint', { empty: true }),
    column(4, 'nickname', 'text', { empty: true, unique: true, state: 'remove' }),
  ],
  { purpose: 'Whoever ordered once: "guests" too.\nNever deleted.', next: 9 },
);
const orders = table(
  'orders',
  [
    column(1, 'id', 'bigint', { key: true }),
    column(2, 'customer_id', 'bigint'),
    column(3, 'total', 'numeric', { size: '12,2', default: '0', check: 'total >= 0' }),
    column(4, 'état', 'order_status', { state: 'planned' }),
  ],
  {
    state: 'planned',
    level: 'keys',
    indexes: [
      {
        name: '',
        unique: false,
        constraint: false,
        columns: [2, 3],
        descending: [],
        condition: '',
        purpose: '',
      },
      {
        name: 'orders_once',
        unique: true,
        constraint: false,
        columns: [4],
        descending: [],
        condition: "état <> 'closed'",
        purpose: '',
      },
    ],
    rules: [
      { name: '', check: 'total >= 0', purpose: '' },
      {
        name: 'paid_once',
        check: 'paid = 0 or\ntotal > 0',
        purpose: 'A free order\nis never paid',
      },
    ],
  },
);
const wide = table('a_table_whose_name_is_longer_than_any_other_name_that_a_person_would_write', [
  column(1, '顧客番号', 'timestamp with time zone and a very long word that goes on', {
    size: '6',
    empty: true,
  }),
]);
const bare = table('t', []);
const status = {
  kind: 'enum',
  schema: '',
  name: 'order_status',
  purpose: 'Where an order stands',
  state: 'inPlace',
  values: [
    { name: 'paid', purpose: '' },
    { name: 'shipped', purpose: 'It left the warehouse' },
  ],
};
const amount = {
  kind: 'type',
  schema: 'shop',
  name: 'amount',
  type: 'numeric',
  size: '12,2',
  check: 'value >= 0\nand value < 1000000000 and value is a very long rule that goes on',
  purpose: 'Money, never negative',
  state: 'planned',
};
// Names in schemas, one longer than its room
const session = table('session', [column(1, 'id', 'uuid', { key: true })], { schema: 'auth' });
const far = table('a_name_that_is_long_enough_to_be_the_widest_part', [], {
  schema: 'a_schema_of_a_name_that_no_header_would_ever_show_whole',
  state: 'planned',
});
const group = { kind: 'group', purpose: 'All that is sold', state: 'planned' };
const relation = {
  kind: 'relation',
  name: '',
  pairs: [[2, 1]],
  fromEnd: 'many',
  toEnd: 'one',
  onDelete: 'cascade',
  unenforced: false,
  purpose: '',
  state: 'inPlace',
};

// Its indexes say an order and what they are for
const ordered = table(
  'visits',
  [1, 2, 3].map((id) => column(id, `c${id}`, 'text')),
  {
    indexes: [
      {
        name: 'last_first',
        unique: false,
        constraint: false,
        columns: [3, 1, 2],
        descending: [3, 2],
        condition: '',
        purpose: 'The list of the last visits\nof a day',
      },
      {
        name: '',
        unique: true,
        constraint: false,
        columns: [1],
        descending: [1],
        condition: 'c2 > 0',
        purpose: '',
      },
    ],
  },
);

// What a table does and who may touch it (docs/specs/database-behaviour.md): the order of its key, its
// triggers, its row rules and its rights
const trigger = (id, name, events, more = {}) => ({
  id,
  name,
  after: false,
  instead: false,
  events,
  statement: false,
  columns: [],
  condition: '',
  function: '',
  purpose: '',
  state: 'inPlace',
  ...more,
});
const policy = (id, name, more = {}) => ({
  id,
  name,
  roles: [],
  actions: [],
  restrictive: false,
  using: '',
  check: '',
  purpose: '',
  state: 'inPlace',
  ...more,
});
const right = (id, role, given, more = {}) => ({
  id,
  role,
  given,
  partly: [],
  taken: [],
  purpose: '',
  ...more,
});
const guarded = table(
  'parcels',
  [
    column(1, 'code', 'text', { key: true }),
    column(2, 'depot_id', 'uuid', { key: true }),
    column(3, 'weight', 'numeric', { size: '8,3' }),
  ],
  {
    next: 20,
    keyOrder: [2, 1],
    indexes: [
      {
        name: 'parcels_weight_key',
        unique: true,
        constraint: true,
        columns: [3, 1],
        descending: [],
        condition: '',
        purpose: '',
      },
    ],
    triggers: [
      trigger(4, 'parcels_stamp', ['insert', 'update'], { function: 'ops.stamp' }),
      trigger(9, 'parcels_weighed', ['update'], {
        after: true,
        columns: [3, 1],
        condition: 'old.weight is distinct\nfrom new.weight',
        function: 'log_weight',
        purpose: 'Every weight is kept',
        state: 'planned',
      }),
      trigger(10, 'parcels_kept', ['delete', 'truncate'], { statement: true }),
    ],
    filtered: true,
    forced: true,
    policies: [
      policy(5, 'own depot', {
        roles: ['clerk', 'driver'],
        actions: ['select', 'update'],
        using: 'depot_id = my_depot()',
        check: 'depot_id = my_depot()\nand weight > 0',
      }),
      policy(11, 'open hours', { restrictive: true, purpose: 'Closed at night', state: 'remove' }),
    ],
    rights: [
      right(6, 'clerk', ['select', 'delete'], {
        partly: [
          { action: 'insert', columns: [2, 1] },
          { action: 'update', columns: [3] },
        ],
        taken: ['truncate'],
        purpose: 'The counter',
      }),
      right(12, 'public', [], { taken: ['select', 'insert', 'update', 'delete', 'truncate'] }),
    ],
  },
);
const signed = table('signed', [column(1, 'id', 'uuid')], {
  next: 3,
  state: 'planned',
  triggers: [trigger(2, 'signed_once', ['insert'])],
});
const view = {
  kind: 'view',
  schema: '',
  name: 'open_parcels',
  purpose: '',
  state: 'inPlace',
  next: 1,
  reads: ['parcels'],
  condition: '',
  caller: false,
  columns: [],
  triggers: [],
  rights: [],
};
const wideView = {
  ...view,
  schema: 'report',
  name: 'weights',
  purpose: 'What a depot holds',
  state: 'planned',
  next: 6,
  reads: ['parcels', 'open_parcels', 'ops.depot'],
  condition: 'weight > 0\nand not lost',
  caller: true,
  columns: [
    column(1, 'depot', 'text', { purpose: 'Its name', state: 'planned' }),
    column(3, 'held', 'numeric', { size: '12,3' }),
    column(2, 'since', ''),
  ],
  rights: [
    right(4, 'clerk', ['select']),
    right(5, 'driver', [], { partly: [{ action: 'select', columns: [1, 3] }] }),
  ],
};

// A view written through its triggers, whose columns say what may be empty; and rights a table may have beside
// the usual ones, one of them taken back on the whole and given on some columns
const written = {
  ...view,
  name: 'parcels_seen',
  next: 9,
  columns: [
    column(1, 'code', 'text'),
    column(2, 'lost_at', 'date', { empty: true }),
    column(3, 'note', '', { empty: true, purpose: 'Of the driver', state: 'remove' }),
  ],
  triggers: [
    trigger(4, 'parcels_seen_write', ['insert', 'update'], {
      instead: true,
      function: 'ops.stamp',
      purpose: 'A parcel is written through it',
    }),
    trigger(5, 'parcels_seen_told', ['update'], { after: true, statement: true, columns: [2] }),
  ],
  rights: [
    right(6, 'clerk', ['select', 'trigger'], {
      partly: [
        { action: 'update', columns: [2, 3] },
        { action: 'references', columns: [1] },
      ],
      taken: ['update', 'delete', 'references'],
    }),
    right(7, 'driver', [], { taken: ['truncate', 'references', 'trigger'] }),
  ],
};
const bareWritten = { ...written, name: 'seen', state: 'planned', columns: [], rights: [] };
bareWritten.triggers = [trigger(4, 'seen_write', ['delete'], { instead: true })];

// A page's own: its roles, its functions, the rights on its schemas, its extensions
const page = {
  next: 9,
  roles: [
    { id: 1, name: 'clerk', purpose: 'Whoever is\nat the counter', state: 'inPlace' },
    { id: 4, name: 'driver', purpose: '', state: 'planned' },
  ],
  functions: [
    {
      id: 2,
      schema: 'ops',
      name: 'stamp',
      takes: '',
      gives: '',
      definer: false,
      purpose: '',
      state: 'inPlace',
      rights: [],
    },
    {
      id: 3,
      schema: '',
      name: 'held_by',
      takes: 'depot uuid, since date',
      gives: 'table(code text, weight numeric)',
      definer: true,
      purpose: 'What a depot holds since a day',
      state: 'remove',
      rights: [right(5, 'clerk', ['execute']), right(6, 'public', [], { taken: ['execute'] })],
    },
  ],
  schemas: [{ name: 'ops', rights: [right(7, 'driver', ['usage'], { taken: ['create'] })] }],
  extensions: ['pgcrypto', 'btree_gist'],
};
const NOTHING = { next: 1, roles: [], functions: [], schemas: [], extensions: [] };
const pages = [
  NOTHING,
  page,
  { ...NOTHING, next: 4 },
  { ...NOTHING, extensions: ['pgcrypto'] },
].map(writePageDef);
const otherPages = [
  '{}',
  '{"kind":"page","next":1}',
  '{"kind":"table","next":1}',
  '{"kind":"page","next":2,"roles":[]}',
  '{"kind":"page","next":2,"roles":[{"id":2,"name":"a"}]}',
  '{"kind":"page","next":3,"roles":[{"id":1,"name":"a"}],"functions":[{"id":1,"name":"b"}]}',
  '{"kind":"page","next":3,"roles":[{"id":1,"name":""}]}',
  '{"kind":"page","next":3,"schemas":[{"name":"a"}]}',
  '{"kind":"page","next":3,"schemas":[{"name":"a","rights":[{"id":1,"role":"b","given":["select"]}]}]}',
  '{"kind":"page","next":3,"schemas":[{"name":"a","rights":[{"id":1,"role":"b","given":["usage"]}]},{"name":"a","rights":[{"id":2,"role":"b","given":["usage"]}]}]}',
  '{"kind":"page","next":3,"functions":[{"id":1,"name":"a","rights":[{"id":2,"role":"b","partly":[{"action":"select","columns":[1]}]}]}]}',
  '{"kind":"page","next":1,"extensions":["a","a"]}',
  '{"kind":"page","next":1,"extensions":[""]}',
  '{"kind":"page","next":1,"extensions":["a"],"colour":1}',
];

// A key of two columns, a unique one, a unique index of two, and one that holds a part of the rows
const ONCE = readDefinition(
  '{"kind":"table","name":"grants","next":6,"columns":[{"id":1,"name":"tenant","key":true},{"id":2,"name":"code","key":true},{"id":3,"name":"rank"},{"id":4,"name":"place"},{"id":5,"name":"mail","unique":true}],"indexes":[{"unique":true,"columns":[3,4]},{"columns":[3]},{"unique":true,"columns":[4],"condition":"rank > 0"}]}',
);

const definitions = [
  customers,
  orders,
  wide,
  bare,
  status,
  { ...status, name: 'none', purpose: '', state: 'remove', values: [] },
  group,
  { kind: 'group', purpose: '', state: 'inPlace' },
  relation,
  { ...relation, onDelete: '', unenforced: true, state: 'planned' },
  session,
  far,
  { ...status, schema: 'shop' },
  amount,
  { ...amount, schema: '', size: '', check: '', type: '', purpose: '', state: 'inPlace' },
  { ...relation, fromEnd: 'one', onDelete: '', purpose: 'Who placed it', state: 'remove' },
  {
    ...relation,
    pairs: [
      [1, 3],
      [4, 1],
    ],
  },
  { ...relation, pairs: Array.from({ length: 32 }, (_, i) => [i + 1, 40 - i]) },
  ordered,
  guarded,
  signed,
  view,
  wideView,
  { ...relation, name: 'orders_customer_fkey' },
  written,
  bareWritten,
].map(writeDefinition);

// Wrong in what a table does or who may touch it: each beside two columns, 2 and 3, 2 of the key
const inTable = (more) =>
  `{"kind":"table","name":"a","next":9,"columns":[{"id":2,"name":"b","key":true},{"id":3,"name":"c"}],${more}}`;
const inTrigger = (more) => inTable(`"triggers":[{"id":4,"name":"t",${more}}]`);
const inPolicy = (more) => inTable(`"policies":[{"id":4,"name":"p",${more}}]`);
const inRight = (more) => inTable(`"rights":[{"id":4,"role":"r",${more}}]`);

// Read, but not as they are written: the server refuses them; or not definitions at all
const others = [
  '',
  'text',
  '[]',
  '{"kind":"view","name":"a"}',
  '{"kind":"view","name":"a","next":1,"reads":[]}',
  '{"kind":"view","name":"a","next":1,"reads":["b","b"]}',
  '{"kind":"view","name":"a","next":1,"reads":["b\\nc"]}',
  '{"kind":"view","name":"a","next":1,"reads":[""]}',
  '{"kind":"view","name":"a","next":3,"columns":[{"id":2,"name":"b","key":true}]}',
  '{"kind":"view","name":"a","next":3,"columns":[{"id":2,"name":"b"}],"rights":[{"id":2,"role":"r","given":["select"]}]}',
  '{"kind":"view","name":"a","next":3,"columns":[{"id":2,"name":"b","empty":false}]}',
  '{"kind":"view","name":"a","next":3,"columns":[{"id":2,"name":"b"}],"triggers":[{"id":2,"name":"t","events":["insert"]}]}',
  '{"kind":"view","name":"a","next":3,"triggers":[{"id":2,"name":"t","events":["update"],"columns":[1]}]}',
  '{"kind":"page","next":2}',
  inTable('"keyOrder":[2]'),
  inTable('"keyOrder":[2,3]'),
  inTable('"keyOrder":[]'),
  inTable('"forced":true'),
  inTable('"filtered":false'),
  inTrigger('"events":[]'),
  inTrigger('"after":true'),
  inTrigger('"after":true,"instead":true,"events":["insert"]'),
  inTrigger('"instead":false,"events":["insert"]'),
  inTrigger('"events":["references"]'),
  inTrigger('"events":["update","insert"]'),
  inTrigger('"events":["insert","insert"]'),
  inTrigger('"events":["select"]'),
  inTrigger('"events":["insert"],"columns":[2]'),
  inTrigger('"events":["update"],"columns":[2,2]'),
  inTrigger('"events":["update"],"columns":[4]'),
  inTrigger('"events":["update"],"columns":[]'),
  inTable('"triggers":[{"id":2,"name":"t","events":["insert"]}]'),
  inTable('"triggers":[{"id":9,"name":"t","events":["insert"]}]'),
  inTable('"triggers":[{"id":4,"name":"","events":["insert"]}]'),
  inTable('"triggers":[{"id":4,"name":"t","events":["insert"]}],"policies":[{"id":4,"name":"p"}]'),
  inPolicy('"actions":["select","insert","update","delete"]'),
  inPolicy('"actions":["truncate"]'),
  inPolicy('"roles":["a","a"]'),
  inPolicy('"check":"a","using":"b"'),
  inRight('"purpose":"nothing given"'),
  inRight('"given":["select"],"taken":["select"]'),
  inRight('"given":["select"],"partly":[{"action":"select","columns":[2]}]'),
  inRight('"partly":[{"action":"select","columns":[2]},{"action":"select","columns":[3]}]'),
  inRight('"partly":[{"action":"update","columns":[2]},{"action":"insert","columns":[3]}]'),
  inRight('"partly":[{"action":"delete","columns":[2]}]'),
  inRight('"partly":[{"action":"select","columns":[]}]'),
  inRight('"partly":[{"action":"select","columns":[4]}]'),
  inRight('"partly":[{"action":"select","columns":[2]}],"taken":["select"]'),
  inRight('"partly":[{"action":"trigger","columns":[2]}]'),
  inRight('"given":["trigger","references"]'),
  inRight('"given":["execute"]'),
  inTable('"rights":[{"id":4,"role":"","given":["select"]}]'),
  inTable(
    '"rights":[{"id":4,"role":"r","given":["select"]},{"id":5,"role":"r","given":["insert"]}]',
  ),
  '{"kind":"relation","name":"","pairs":[[1,2]],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","name":"a\\nb","pairs":[[1,2]],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"table","name":"a","next":1}',
  '{"kind":"table","name":"a","purpose":"","next":1,"columns":[]}',
  '{"kind":"table","next":1,"name":"a","columns":[]}',
  '{"kind":"table","name":"a","next":1,"columns":[],"colour":2}',
  '{"kind":"table","name":"","next":1,"columns":[]}',
  '{"kind":"table","name":"a\\nb","next":1,"columns":[]}',
  '{"kind":"table","name":"a","next":0,"columns":[]}',
  '{"kind":"table","name":"a","next":2,"columns":[{"id":2,"name":"b"}]}',
  '{"kind":"table","name":"a","next":3,"columns":[{"id":2,"name":"b"},{"id":2,"name":"c"}]}',
  '{"kind":"table","name":"a","next":3,"columns":[{"id":2,"name":"b","key":1}]}',
  '{"kind":"table","name":"a","next":3,"columns":[{"id":2,"name":"b"}],"indexes":[{"columns":[1]}]}',
  '{"kind":"table","name":"a","next":3,"columns":[{"id":2,"name":"b"}],"indexes":[{"columns":[]}]}',
  '{"kind":"table","name":"a","level":"half","next":1,"columns":[]}',
  '{"kind":"table","name":"a","state":"inPlace","next":1,"columns":[]}',
  '{"kind":"enum","name":"a","values":[{"name":""}]}',
  '{"kind":"enum","name":"a","values":["b"]}',
  '{"kind":"table","name":"a","schema":"b","next":1,"columns":[]}',
  '{"kind":"table","schema":"","name":"a","next":1,"columns":[]}',
  '{"kind":"table","schema":2,"name":"a","next":1,"columns":[]}',
  '{"kind":"table","schema":"a\\nb","name":"a","next":1,"columns":[]}',
  '{"kind":"table","name":"a","next":1,"columns":[],"rules":[]}',
  '{"kind":"table","name":"a","next":1,"columns":[],"rules":[{"name":"b"}]}',
  '{"kind":"table","name":"a","next":1,"columns":[],"rules":[{"check":""}]}',
  '{"kind":"table","name":"a","next":1,"columns":[],"rules":["b > 0"]}',
  `{"kind":"table","name":"a","next":1,"columns":[],"rules":[${Array.from({ length: 101 }, () => '{"check":"b"}').join()}]}`,
  '{"kind":"table","name":"a","next":3,"columns":[{"id":2,"name":"b"}],"indexes":[{"columns":[2],"condition":3}]}',
  ...[
    '{"columns":[2,3],"descending":[3,2]}',
    '{"columns":[2,3],"descending":[2,2]}',
    '{"columns":[2],"descending":[3]}',
    '{"columns":[2],"descending":[4]}',
    '{"columns":[2],"descending":true}',
    '{"columns":[2],"purpose":1}',
    '{"constraint":true,"columns":[2]}',
    '{"unique":true,"constraint":true,"columns":[2],"descending":[2]}',
    '{"unique":true,"constraint":true,"columns":[2],"condition":"b > 0"}',
    // Read, but not as they are written
    '{"columns":[2],"descending":[]}',
    '{"descending":[2],"columns":[2]}',
    '{"columns":[2],"purpose":"a","condition":"b"}',
  ].map(
    (index) =>
      `{"kind":"table","name":"a","next":4,"columns":[{"id":2,"name":"b"},{"id":3,"name":"c"}],"indexes":[${index}]}`,
  ),
  '{"kind":"type","name":""}',
  '{"kind":"type","name":"a","values":[]}',
  `{"kind":"type","name":"a","check":"${'b'.repeat(1001)}"}`,
  '{"kind":"relation","pairs":[[1,2]],"fromEnd":"many","toEnd":"one","onDelete":"cascade","unenforced":true}',
  '{"kind":"relation","pairs":[[1,2]],"fromEnd":"many","toEnd":"one","unenforced":false}',
  '{"kind":"relation","pairs":[[1,2]]}',
  '{"kind":"relation","fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","from":1,"to":2,"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[[0,2]],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[[1]],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[[1,2,3]],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[1,2],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[[1,2],[1,3]],"fromEnd":"many","toEnd":"one"}',
  '{"kind":"relation","pairs":[[1,2],[3,2]],"fromEnd":"many","toEnd":"one"}',
  `{"kind":"relation","pairs":${JSON.stringify(Array.from({ length: 33 }, (_, i) => [i + 1, i + 1]))},"fromEnd":"many","toEnd":"one"}`,
  '{"kind":"relation","pairs":[[1,2]],"fromEnd":"many","toEnd":"one","onDelete":"drop"}',
];

const NAMES = [
  { schema: 'shop', name: 'state' },
  { schema: 'auth', name: 'state' },
  { schema: 'auth', name: 'kind' },
  { schema: '', name: 'word' },
];

// Functions, two of the same name that take otherwise
const FUNCTIONS = [
  ['ops', 'held', 'depot uuid'],
  ['ops', 'held', ''],
  ['', 'stamp', ''],
  ['web', 'stamp', ''],
  ['web', 'count_all', 'since date'],
].map(([schema, name, takes], at) => ({ ...page.functions[0], id: at + 1, schema, name, takes }));

const layouts = [
  [customers, 'all', [1, 7]],
  [customers, 'keys', [1, 7]],
  [customers, 'names', [1, 7]],
  [orders, 'all', []],
  [orders, 'all', [2]],
  [wide, 'all', []],
  [bare, 'all', []],
  [bare, 'keys', []],
  [session, 'all', []],
  [far, 'names', []],
  [{ ...orders, level: null }, 'all', [2]],
  [{ ...orders, level: 'names' }, 'all', [2]],
  [{ ...customers, schema: 'shop', state: 'remove' }, 'all', []],
  [guarded, 'all', []],
  [guarded, 'names', []],
  [signed, 'all', []],
  [
    { ...signed, filtered: true, name: 'a_table_whose_name_alone_would_be_the_widest_part' },
    'all',
    [],
  ],
].map(([definition, level, linked]) => {
  const layout = tableLayout(definition, level, new Set(linked));
  // What is under a few points, with the handles of the whole table, then with its first column's, then
  // with none
  const first = layout.rows[0]?.column ?? null;
  const points = [
    [2, 2],
    [40, 10],
    [18, 40],
    [40, 66],
    [layout.width - 14, 66],
    [layout.width + 3, 40],
    [layout.width - 3, layout.card.y + layout.card.height / 2],
    [layout.width / 2, layout.height + 4],
    [layout.width / 2, layout.height - 2],
  ];

  return {
    definition: writeDefinition(definition),
    level,
    linked,
    layout,
    parts: points.map(([x, y]) => ({
      x,
      y,
      whole: partAt(layout, x, y, { column: null }),
      first: partAt(layout, x, y, { column: first }),
      none: partAt(layout, x, y),
    })),
  };
});

const placed = (definition, level, x, y, of) => ({
  x,
  y,
  layout: tableLayout(definition, level, new Set([of])),
  column: of,
});
const ends = [
  ['to the right', [orders, 'all', 0, 0, 2], [customers, 'all', 400, 64, 1]],
  ['to the left', [orders, 'all', 900.5, 0, 2], [customers, 'all', -400, 64, 1]],
  ['one above the other', [orders, 'all', 100, 0, 2], [customers, 'all', 0, 900, 1]],
  ['a table to itself', [customers, 'all', 0, 0, 7], [customers, 'all', 0, 0, 1]],
  ['a folded one', [orders, 'names', 0, 0, 3], [customers, 'names', 800, 0, 2]],
].map(([name, from, to]) => {
  const side = ([definition, level, x, y, of]) => ({
    definition: writeDefinition(definition),
    level,
    x,
    y,
    column: of,
  });

  return {
    name,
    from: side(from),
    to: side(to),
    ends: relationEnds(placed(...from), placed(...to)),
  };
});

/** The fixture `database`: one case a list, as the files hold lists. */
export const DATABASE_CASES = [
  {
    definitions: [...definitions, ...others].map((text) => {
      const read = readDefinition(text);

      return {
        text,
        read,
        // Whether the server takes it: read, and written the one way
        valid: read !== null && writeDefinition(read) === text,
      };
    }),
    pages: [...pages, ...otherPages].map((text) => {
      const read = readPageDef(text);

      return { text, read, valid: read !== null && writePageDef(read) === text };
    }),
    layouts,
    types: [
      status,
      { ...status, values: [] },
      amount,
      { ...amount, check: '' },
      view,
      { ...view, reads: [] },
      wideView,
      written,
      bareWritten,
    ].flatMap((def) =>
      ['all', 'keys', 'names'].map((level) => ({
        definition: writeDefinition(def),
        level,
        layout: typeLayout(def, level),
      })),
    ),
    // Which of a page's a word names, and the word that names it once it is called otherwise
    names: ['state', ' Shop.STATE ', 'auth.state', 'kind', 'x.kind', 'state.x', 'none'].map(
      (word) => ({ word, at: namedAt(word, NAMES) }),
    ),
    renames: [
      ['kind', 2, { schema: 'auth', name: 'sort' }],
      ['auth.kind', 2, { schema: 'auth', name: 'sort' }],
      ['auth.kind', 2, { schema: '', name: 'sort' }],
      ['kind', 2, { schema: 'auth', name: 'word' }],
      ['shop.state', 0, { schema: 'store', name: 'state' }],
      ['text', 0, { schema: '', name: 'state' }],
      ['word', 3, { schema: '', name: 'letters' }],
    ].map(([word, at, to]) => {
      const after = NAMES.map((one, i) => (i === at ? to : one));
      return { word, at, before: NAMES, after, now: renamedWord(word, at, NAMES, after) };
    }),
    called: ['held', 'OPS.held(depot uuid)', 'ops.held', 'stamp', 'count_all', 'ops.stamp', ''].map(
      (word) => ({ word, functions: FUNCTIONS, at: functionAt(word, FUNCTIONS) }),
    ),
    recalled: [
      ['held', 1, { name: 'kept' }],
      ['ops.held', 1, { name: 'kept' }],
      ['ops.held(depot uuid)', 0, { takes: 'depot text' }],
      ['ops.held(depot uuid)', 0, { name: 'kept' }],
      ['count_all', 4, { name: 'stamp' }],
      ['count_all', 4, { name: 'held', schema: 'ops', takes: '' }],
      ['count_all', 4, {}],
      ['count_all', 3, { name: 'other' }],
    ].map(([word, at, fields]) => {
      const after = FUNCTIONS.map((one, i) => (i === at ? { ...one, ...fields } : one));
      return {
        word,
        at,
        before: FUNCTIONS,
        after,
        now: renamedFunction(word, at, FUNCTIONS, after),
      };
    }),
    tints: [[], [7], [7, 2, 3], [7, 2, 3, 4, 5, 6], [7, 7, 2, 3, 4, 5, 6, 1, 0], [2, 2]].map(
      (used) => ({ used, next: nextTint(used) }),
    ),
    ends,
    widths: ['', 'id', 'customer_id', 'Ünïcode', '顧客', 'Ω', '🙂'].map((text) => ({
      text,
      regular: textWidth(text, 13, false),
      bold: textWidth(text, 14, true),
    })),
    // The pair a relation is drawn at, and whether columns hold their values once
    drawn: definitions
      .filter((text) => readDefinition(text).kind === 'relation')
      .map((text) => ({ definition: text, pair: drawnPair(readDefinition(text)) })),
    once: [[1], [2], [3], [4], [5], [1, 2], [2, 3], [3, 4], [2, 3, 4], []].flatMap((columns) =>
      [ONCE, orders].map((table) => ({
        definition: writeDefinition(table),
        columns,
        once: holdsOnce(table, columns),
      })),
    ),
    links: [
      ['customers', 'bigserial', '', ['id']],
      ['Categories', 'uuid', '', ['id', 'category_ID', 'category_id_2']],
      ['addresses', 'varchar', '12', []],
      ['order_statuses', ' SERIAL ', '', []],
      ['status', 'smallserial', '', []],
      ['news', '', '', []],
      ['movies', 'int', '', []],
      ['warehouses', 'integer', '', []],
      ['boxes', 'text', '', []],
      ['staff', 'text', '', []],
      ['s', 'text', '', []],
      ['é'.repeat(200), 'text', '', []],
    ].map(([table, type, size, taken]) => {
      const { name, type: given } = linkingColumn({ name: table }, { type, size }, taken);
      return {
        table,
        type,
        size,
        taken,
        column: { name, type: given },
        same: sameType(type, given),
      };
    }),
  },
];

/** The definitions the other formats' cases carry. */
export const [CUSTOMERS, ORDERS, , , STATUS, , GROUP, , RELATION, , , , , AMOUNT] = definitions;
