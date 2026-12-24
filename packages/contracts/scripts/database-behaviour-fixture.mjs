// A database of the size and the variety of a real one, of invented names: a network of libraries
// (docs/specs/database-behaviour.md, step BE1). 25 tables in 6 schemas, 18 views, 45 triggers, one function of
// which serves 7 tables, 41 functions of which 5 are called by the application, 27 rules on the rows of 15
// tables, rights by role on tables, views, functions, schemas and some columns only, some taken back.
//
// Written as the changes `edit_database` takes, in the very words `read_database` gives, so that the server's
// tests prove nothing is lost between the two, and the end-to-end tests have a page to open.
//
// Run by hand: node packages/contracts/scripts/database-behaviour-fixture.mjs, then prettier on the file.

import { writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const id = { name: 'id', type: 'uuid', key: true };
const branch = { name: 'branch_id', references: 'site.branch', onDelete: 'restrict' };
const text = (name) => ({ name, type: 'text' });
const when = (name) => ({ name, type: 'timestamptz', empty: true });

const functions = [];
const triggers = new Map();

/** A function that serves triggers alone: what it guarantees is its purpose. */
function guard(schema, name, purpose, more = {}) {
  functions.push({ schema, name, purpose, ...more });
}

/** A trigger on a table, "schema.name". */
function trigger(table, name, act, on, fn, purpose, more = {}) {
  triggers.set(table, [
    ...(triggers.get(table) ?? []),
    {
      name,
      when: act,
      ...(more.condition ? { condition: more.condition } : {}),
      function: fn,
      purpose,
      on,
      ...(more.statement ? { statement: true } : {}),
      ...(more.state ? { state: more.state } : {}),
    },
  ]);
}

// One function on seven tables
guard('shared', 'touch', 'The time of the last change is always right');

for (const table of [
  'stock.work',
  'stock.edition',
  'stock.copy',
  'lending.member',
  'lending.loan',
  'lending.hold',
  'team.person',
]) {
  trigger(
    table,
    'touch',
    'before',
    ['update'],
    'touch',
    'The time of the last change is always right',
  );
}

// Those that serve one table each, some of them twice: 35 functions, 38 triggers
const own = [
  [
    'stock.work',
    'keep_title',
    'before',
    ['update(title)'],
    'A work keeps a title',
    { condition: "new.title = ''" },
  ],
  [
    'stock.work',
    'index_words',
    'after',
    ['insert', 'update(title, summary)'],
    'A work is found by its words',
  ],
  [
    'stock.edition',
    'check_number',
    'before',
    ['insert', 'update(number)'],
    'The number of an edition is a valid one',
  ],
  ['stock.copy', 'no_delete', 'before', ['delete'], 'A copy is withdrawn, never deleted'],
  [
    'stock.copy',
    'one_shelf',
    'before',
    ['insert', 'update(shelf_id)'],
    'A copy stands on a shelf of its branch',
  ],
  [
    'stock.copy',
    'tell_holds',
    'after',
    ['update(state)'],
    'Whoever waits for a copy is told of its return',
    { condition: "old.state = 'lent' and new.state = 'here'" },
  ],
  ['stock.shelf', 'no_orphan', 'before', ['delete'], 'A shelf that holds copies is not deleted'],
  [
    'stock.subject',
    'no_loop',
    'before',
    ['insert', 'update(parent_id)'],
    'A subject is never under itself',
  ],
  [
    'stock.author',
    'fold_name',
    'before',
    ['insert', 'update(name)'],
    'An author is found whatever the accents',
  ],
  ['lending.member', 'one_card', 'after', ['insert'], 'A member has a card from the start'],
  [
    'lending.member',
    'keep_history',
    'before',
    ['delete'],
    'A member who borrowed is closed, never deleted',
  ],
  ['lending.card', 'close_former', 'before', ['insert'], 'A new card closes the former one'],
  [
    'lending.card',
    'no_reopen',
    'before',
    ['update(closed_at)'],
    'A closed card stays closed',
    { condition: 'old.closed_at is not null' },
  ],
  [
    'lending.loan',
    'limit',
    'before',
    ['insert'],
    'A member never holds more copies than their card allows',
  ],
  [
    'lending.loan',
    'mark_copy',
    'after',
    ['insert', 'update(back_at)'],
    "A copy's state follows its loan",
  ],
  ['lending.loan', 'no_delete', 'before', ['delete'], 'A loan is never deleted'],
  [
    'lending.loan',
    'no_empty',
    'before',
    ['truncate'],
    'The loans are never emptied',
    { statement: true },
  ],
  ['lending.hold', 'in_turn', 'before', ['insert'], 'Holds are served in their order'],
  [
    'lending.hold',
    'let_go',
    'after',
    ['update(ended_at)', 'delete'],
    'A hold that ends frees the copy for the next',
  ],
  [
    'lending.fine',
    'cap',
    'before',
    ['insert', 'update(amount)'],
    'A fine never passes the price of the copy',
  ],
  [
    'lending.fine',
    'no_rewrite',
    'before',
    ['update(amount)'],
    'A fine paid is never changed',
    { condition: 'old.paid_at is not null' },
  ],
  ['lending.payment', 'settle', 'after', ['insert'], 'A payment settles the oldest fines first'],
  [
    'lending.payment',
    'final',
    'before',
    ['update', 'delete'],
    'A payment is never rewritten nor deleted',
  ],
  [
    'lending.reminder',
    'once_a_day',
    'before',
    ['insert'],
    'A member is reminded once a day at most',
  ],
  ['site.branch', 'first_desk', 'after', ['insert'], 'A branch opens with a desk'],
  [
    'site.opening',
    'no_overlap',
    'before',
    ['insert', 'update(from_hour, to_hour)'],
    'Two openings of a branch never overlap',
  ],
  [
    'site.closure',
    'push_back',
    'after',
    ['insert', 'delete'],
    'Loans due on a day of closure are pushed back',
  ],
  ['team.person', 'no_delete', 'before', ['delete'], 'Who left is marked as gone, never deleted'],
  ['team.shift', 'one_place', 'before', ['insert', 'update'], 'Nobody is on two shifts at once'],
  [
    'team.duty',
    'known_role',
    'before',
    ['insert'],
    'A duty is one the branch has',
    { state: 'planned' },
  ],
  ['trail.event', 'final', 'before', ['update', 'delete'], 'The trail is never rewritten'],
  ['trail.event', 'never_emptied', 'before', ['truncate'], 'Nor emptied', { statement: true }],
  ['trail.event', 'chain', 'before', ['insert'], 'Each line of the trail seals the one before'],
  [
    'trail.signin',
    'final',
    'before',
    ['update', 'delete'],
    'What was signed in is never rewritten',
  ],
  [
    'intake.delivery',
    'make_copies',
    'after',
    ['update(received_at)'],
    'What is received becomes copies',
    { condition: 'new.received_at is not null' },
  ],
  ['intake.delivery', 'no_more', 'before', ['update'], 'A delivery received is closed'],
  [
    'intake.supplier',
    'told',
    'after',
    ['insert', 'update', 'delete'],
    'Purchasing is told of every change',
    { statement: true },
  ],
  ['intake.supplier', 'no_delete', 'before', ['delete'], 'A supplier who delivered is kept'],
];
// Three guards are shared by the tables of one schema: they refuse, whatever the table
const shared = new Map([
  ['trail.signin final', 'trail.event_final'],
  ['stock.shelf no_orphan', 'stock.copy_no_delete'],
  ['intake.supplier no_delete', 'intake.delivery_no_more'],
]);

for (const [table, name, act, on, purpose, more] of own) {
  const [schema, short] = table.split('.');
  const fn = shared.get(`${table} ${name}`) ?? `${schema}.${short}_${name}`;

  if (!shared.has(`${table} ${name}`)) {
    guard(schema, `${short}_${name}`, purpose, name === 'chain' ? { definer: true } : {});
  }

  trigger(table, name, act, on, fn, purpose, more);
}

const given = (role, ...can) => ({ role, can });

// The five the application calls, two of one name told apart by what they take
functions.push(
  {
    schema: 'lending',
    name: 'renew',
    takes: 'loan uuid',
    gives: 'date',
    purpose: 'Pushes a loan back once',
    rights: [given('desk', 'execute'), { role: 'public', revoked: ['execute'] }],
  },
  {
    schema: 'lending',
    name: 'renew',
    takes: 'loan uuid, days integer',
    gives: 'date',
    purpose: 'Pushes a loan back by so many days',
    definer: true,
    rights: [
      given('manager', 'execute'),
      { role: 'public', revoked: ['execute'], purpose: 'Only a manager says how long' },
    ],
  },
  {
    schema: 'lending',
    name: 'late',
    takes: 'branch uuid, since date',
    gives: 'table(loan_id uuid, member_id uuid, days integer)',
    purpose: 'The loans late in a branch',
    rights: [given('desk', 'execute'), given('report', 'execute')],
  },
  {
    schema: 'stock',
    name: 'find',
    takes: 'words text',
    gives: 'setof stock.work',
    purpose: 'The works that hold the words, best first',
    rights: [given('public', 'execute')],
  },
  {
    schema: 'shared',
    name: 'branch',
    gives: 'uuid',
    purpose: 'The branch of who asks',
    state: 'planned',
  },
);

const mine = 'branch_id = shared.branch()';
const at = (name, rest) => ({ name, using: mine, ...rest });
const all = (...columns) => [id, ...columns];

/** The tables, and what each says beside its columns; `rows`: its rows are filtered. */
const tables = {
  'site.branch': {
    purpose: 'A library of the network',
    columns: all(text('name'), text('city')),
    rights: [given('desk', 'select'), given('manager', 'select', 'update(name)')],
  },
  'site.desk': {
    purpose: 'Where members are served',
    columns: all(branch, text('name')),
    filtered: true,
    policies: [at('own_branch', { purpose: 'A desk is seen from its branch' })],
  },
  'site.opening': {
    purpose: 'The hours of a branch',
    columns: all(branch, { name: 'from_hour', type: 'time' }, { name: 'to_hour', type: 'time' }),
    filtered: true,
    policies: [
      at('own_branch', {}),
      {
        name: 'read_all',
        using: 'true',
        purpose: 'Anyone may read the hours',
        actions: ['select'],
      },
    ],
  },
  'site.closure': {
    purpose: 'A day a branch stays closed',
    columns: all(branch, { name: 'day', type: 'date' }),
    filtered: true,
    policies: [at('own_branch', { roles: ['manager'] })],
  },
  'stock.author': { purpose: 'Who wrote', columns: all(text('name')) },
  'stock.subject': {
    purpose: 'What works are about',
    columns: all(text('name'), {
      name: 'parent_id',
      references: 'stock.subject',
      empty: true,
      referencesName: 'subject_parent_fk',
    }),
  },
  'stock.work': {
    purpose: 'What was written, whatever its editions',
    columns: all(text('title'), text('summary')),
    rights: [given('public', 'select')],
  },
  'stock.work_author': {
    purpose: 'Who wrote what, in the order of the cover',
    columns: [
      {
        name: 'work_id',
        key: true,
        references: 'stock.work',
        onDelete: 'cascade',
        referencesName: 'work_author_work_fk',
      },
      {
        name: 'author_id',
        key: true,
        references: 'stock.author',
        referencesName: 'work_author_author_fk',
      },
      { name: 'rank', type: 'smallint' },
    ],
    keyOrder: ['author_id', 'work_id'],
    indexes: [{ name: 'one_rank', unique: true, columns: ['work_id', 'rank'], constraint: true }],
  },
  'stock.edition': {
    purpose: 'A work as one publisher printed it',
    columns: all({ name: 'work_id', references: 'stock.work' }, text('number')),
    indexes: [
      { name: 'edition_number_key', unique: true, columns: ['number'], constraint: true },
      { name: 'edition_number_low', unique: true, columns: ['number'], condition: "number <> ''" },
    ],
  },
  'stock.shelf': {
    purpose: 'Where copies stand',
    columns: all(branch, text('mark')),
    filtered: true,
    policies: [
      at('own_branch', {}),
      at('order', {
        roles: ['manager'],
        actions: ['insert', 'update', 'delete'],
        check: mine,
        purpose: 'Only a manager moves the shelves',
      }),
    ],
  },
  'stock.copy': {
    purpose: 'One book in hand',
    columns: all(
      branch,
      { name: 'edition_id', references: 'stock.edition' },
      { name: 'shelf_id', references: 'stock.shelf', empty: true, onDelete: 'setNull' },
      text('state'),
    ),
    filtered: true,
    forced: true,
    policies: [
      at('own_branch', { check: mine }),
      {
        name: 'seen_by_all',
        using: "state <> 'withdrawn'",
        roles: ['public'],
        actions: ['select'],
        purpose: 'Any branch knows where a copy is',
      },
    ],
    rights: [
      given('desk', 'select', 'update(state, shelf_id)'),
      given('manager', 'select', 'insert', 'update'),
      given('report', 'select'),
    ],
  },
  'lending.member': {
    purpose: 'Who borrows',
    columns: all(branch, text('name'), text('mail'), when('closed_at')),
    filtered: true,
    forced: true,
    policies: [
      at('own_branch', { check: mine }),
      {
        name: 'not_closed',
        using: 'closed_at is null',
        roles: ['desk'],
        restrictive: true,
        purpose: 'A desk never sees who left',
      },
    ],
    rights: [
      given('desk', 'select', 'insert', 'update(mail, name)'),
      given('manager', 'select', 'insert', 'update', 'delete'),
      { role: 'report', can: ['select(id, branch_id)'], purpose: 'Counts, never names' },
    ],
  },
  'lending.card': {
    purpose: 'What a member borrows with',
    columns: all(
      { name: 'member_id', references: 'lending.member', onDelete: 'cascade' },
      branch,
      when('closed_at'),
    ),
    filtered: true,
    policies: [
      at('own_branch', { check: mine }),
      {
        name: 'no_reopen',
        check: 'closed_at is null',
        actions: ['insert'],
        purpose: 'A card is never made closed',
      },
    ],
  },
  'lending.loan': {
    purpose: 'A copy in the hands of a member',
    columns: all(
      branch,
      { name: 'copy_id', references: 'stock.copy', referencesName: 'loan_copy_fk' },
      { name: 'member_id', references: 'lending.member', referencesName: 'loan_member_fk' },
      { name: 'due_on', type: 'date' },
      when('back_at'),
    ),
    filtered: true,
    forced: true,
    policies: [
      at('own_branch', { check: mine }),
      {
        name: 'lend',
        check: 'due_on > current_date',
        roles: ['desk', 'manager'],
        actions: ['insert'],
        purpose: 'Nothing is lent for the past',
      },
      {
        name: 'reports',
        using: 'back_at is not null',
        roles: ['report'],
        actions: ['select'],
        purpose: 'Reports count what is over',
      },
    ],
    rights: [
      given('desk', 'select', 'insert', 'update(due_on, back_at)'),
      given('manager', 'select', 'insert', 'update'),
      given('report', 'select'),
      {
        role: 'public',
        revoked: ['select', 'insert', 'update', 'delete', 'truncate'],
        purpose: 'Taken back on purpose: loans say what one reads',
      },
    ],
  },
  'lending.hold': {
    purpose: 'A member who waits for a copy',
    columns: all(
      branch,
      { name: 'edition_id', references: 'stock.edition' },
      { name: 'member_id', references: 'lending.member' },
      when('ended_at'),
    ),
    filtered: true,
    policies: [
      at('own_branch', { check: mine }),
      at('serve', { roles: ['desk'], actions: ['update', 'delete'] }),
    ],
    rights: [given('desk', 'select', 'insert', 'update', 'delete')],
  },
  'lending.fine': {
    purpose: 'What a late member owes',
    columns: all(
      branch,
      { name: 'loan_id', references: 'lending.loan' },
      { name: 'amount', type: 'numeric', size: '8,2' },
      when('paid_at'),
    ),
    filtered: true,
    policies: [
      at('own_branch', {}),
      {
        name: 'forgive',
        using: 'paid_at is null',
        roles: ['manager'],
        actions: ['delete'],
        purpose: 'A manager may forgive one not paid',
      },
    ],
    rights: [given('desk', 'select', 'insert'), given('manager', 'select', 'delete')],
  },
  'lending.payment': {
    purpose: 'Money received',
    columns: all(
      branch,
      { name: 'member_id', references: 'lending.member' },
      { name: 'amount', type: 'numeric', size: '8,2' },
    ),
    filtered: true,
    policies: [
      at('own_branch', { check: mine }),
      { name: 'sums', using: 'true', roles: ['report'], actions: ['select'] },
    ],
    rights: [given('desk', 'insert'), given('report', 'select(amount, branch_id)')],
  },
  'lending.reminder': {
    purpose: 'What was sent about a loan',
    columns: all(
      branch,
      { name: 'loan_id', references: 'lending.loan', onDelete: 'cascade' },
      text('body'),
    ),
  },
  'team.person': {
    purpose: 'Who works in the network',
    columns: all(branch, text('name'), text('mail')),
    filtered: true,
    policies: [
      at('own_branch', { roles: ['manager'] }),
      {
        name: 'self',
        using: 'mail = current_user',
        actions: ['select', 'update'],
        purpose: 'Everyone reads and corrects their own line',
      },
    ],
    rights: [given('manager', 'select', 'insert', 'update')],
  },
  'team.shift': {
    purpose: 'Who is where, when',
    columns: all(
      branch,
      { name: 'person_id', references: 'team.person' },
      { name: 'day', type: 'date' },
    ),
    filtered: true,
    policies: [
      at('own_branch', {}),
      {
        name: 'mine',
        using: 'person_id = shared.me()',
        actions: ['select'],
        purpose: 'Everyone reads their own shifts',
      },
    ],
  },
  'team.duty': {
    purpose: 'What a person answers for',
    columns: [
      { name: 'person_id', key: true, references: 'team.person' },
      { ...branch, key: true },
      text('duty'),
    ],
    filtered: true,
    policies: [at('own_branch', { state: 'planned' })],
  },
  'trail.event': {
    purpose: 'Everything that was done, for ever',
    columns: all(branch, text('what'), text('seal')),
    filtered: true,
    policies: [
      {
        name: 'read_only',
        using: mine,
        roles: ['auditor'],
        actions: ['select'],
        purpose: 'Only auditors read the trail',
      },
    ],
    rights: [
      given('auditor', 'select'),
      {
        role: 'desk',
        can: ['insert'],
        revoked: ['update', 'delete', 'truncate'],
        purpose: 'Written, never touched again',
      },
    ],
  },
  'trail.signin': {
    purpose: 'Who came in, and from where',
    columns: all(
      { name: 'person_id', references: 'team.person', empty: true, enforced: false },
      text('address'),
    ),
    rights: [given('auditor', 'select')],
  },
  'intake.supplier': { purpose: 'Who sells to the network', columns: all(text('name')) },
  'intake.delivery': {
    purpose: 'What was ordered and received',
    columns: all(
      branch,
      { name: 'supplier_id', references: 'intake.supplier' },
      when('received_at'),
    ),
  },
};

const view = (name, purpose, reads, more = {}) => {
  const [schema, short] = name.split('.');
  const { state, ...rest } = more;
  return {
    op: 'add_view',
    schema,
    name: short,
    purpose,
    ...(state ? { state } : {}),
    reads,
    ...rest,
  };
};
const views = [
  view('stock.copy_here', 'The copies one may borrow now', ['stock.copy'], {
    condition: "state = 'here'",
    caller: true,
    rights: [given('desk', 'select'), given('report', 'select')],
  }),
  view('stock.copy_withdrawn', 'The copies no longer lent', ['stock.copy'], {
    condition: "state = 'withdrawn'",
  }),
  view(
    'stock.work_full',
    'A work with its authors and its subjects',
    ['work', 'work_author', 'author'],
    {
      columns: [
        { name: 'work_id', type: 'uuid' },
        { name: 'title', type: 'text' },
        { name: 'authors', type: 'text[]', purpose: 'In the order of the cover' },
      ],
      rights: [given('public', 'select')],
    },
  ),
  view('stock.shelf_load', 'How full each shelf is', ['shelf', 'copy'], {
    columns: [
      { name: 'shelf_id', type: 'uuid' },
      { name: 'copies', type: 'bigint' },
    ],
  }),
  view('lending.loan_open', 'The loans not given back', ['lending.loan'], {
    condition: 'back_at is null',
    caller: true,
    rights: [given('desk', 'select')],
  }),
  view('lending.loan_late', 'Those that should have been', ['loan_open'], {
    condition: 'due_on < current_date',
    caller: true,
    rights: [given('desk', 'select'), given('report', 'select(due_on, id)')],
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'due_on', type: 'date' },
      { name: 'days', type: 'integer' },
    ],
  }),
  view('lending.member_active', 'Members who may borrow', ['member', 'card'], {
    condition: 'member.closed_at is null and card.closed_at is null',
    caller: true,
  }),
  view('lending.member_card', "A member's card in use", ['lending.card'], {
    condition: 'closed_at is null',
  }),
  view('lending.hold_waiting', 'Holds not served', ['hold'], { condition: 'ended_at is null' }),
  view('lending.fine_due', 'Fines not paid', ['fine'], {
    condition: 'paid_at is null',
    rights: [given('desk', 'select')],
  }),
  view('lending.balance', 'What each member owes', ['fine', 'payment'], {
    columns: [
      { name: 'member_id', type: 'uuid' },
      { name: 'owed', type: 'numeric', size: '10,2' },
    ],
    rights: [given('manager', 'select')],
  }),
  view('site.open_now', 'The branches open at this hour', ['opening', 'branch', 'closure'], {
    rights: [given('public', 'select')],
  }),
  view('team.on_duty', 'Who is there today', ['shift', 'person'], {
    condition: 'day = current_date',
    caller: true,
  }),
  view('team.colleague', 'People without their address', ['person'], {
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'name', type: 'text' },
    ],
  }),
  view('trail.today', "The trail's lines of the day", ['event'], {
    condition: 'at >= current_date',
    rights: [given('auditor', 'select')],
  }),
  view('trail.refused', 'Sign-ins refused', ['signin'], { condition: 'person_id is null' }),
  view('intake.expected', 'Deliveries not received', ['delivery'], {
    condition: 'received_at is null',
  }),
  view('intake.supplier_year', 'What each supplier brought this year', ['supplier', 'delivery'], {
    state: 'planned',
    columns: [
      { name: 'supplier_id', type: 'uuid' },
      { name: 'deliveries', type: 'bigint' },
    ],
  }),
];

const changes = [
  { op: 'set_extensions', extensions: ['pgcrypto', 'unaccent', 'btree_gist'] },
  { op: 'add_role', name: 'desk', purpose: 'Who serves members' },
  { op: 'add_role', name: 'manager', purpose: 'Who runs a branch' },
  { op: 'add_role', name: 'report', purpose: 'Counts, for the network' },
  { op: 'add_role', name: 'auditor', purpose: 'Reads the trail, touches nothing' },
  ...functions.map((one) => ({ op: 'add_function', ...one })),
  ...Object.entries(tables).map(([name, one]) => {
    const [schema, short] = name.split('.');
    const own = triggers.get(name);
    return { op: 'add_table', schema, name: short, ...one, ...(own ? { triggers: own } : {}) };
  }),
  ...views,
  {
    op: 'set_schema',
    schema: 'lending',
    rights: [given('desk', 'usage'), given('manager', 'usage'), given('report', 'usage')],
  },
  {
    op: 'set_schema',
    schema: 'trail',
    rights: [
      given('auditor', 'usage'),
      { role: 'public', revoked: ['usage', 'create'], purpose: "The trail is nobody else's" },
    ],
  },
];

const path = fileURLToPath(new URL('../fixtures/database-behaviour.json', import.meta.url));
writeFileSync(path, `${JSON.stringify(changes, null, 2)}\n`);
