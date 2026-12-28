import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';

// Regression tests execute the real actions, query helpers, and page functions.
// No .env, real Prisma client, network, or live records are used.
const root = fileURLToPath(new URL('../', import.meta.url));
const nativeRequire = createRequire(import.meta.url);
const now = '2026-12-28T07:00:00.000Z';
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return Date.parse(now); }
}

function matches(row, where = {}) {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'OR') return value.some((part) => matches(row, part));
    if (value !== null && typeof value === 'object') {
      return Object.entries(value).every(([operator, operand]) => {
        if (operator === 'in') return operand.includes(row[key]);
        if (operator === 'not') return row[key] !== operand;
        if (operator === 'lte') return row[key] <= operand;
        if (operator === 'contains') return String(row[key] ?? '').toLowerCase().includes(operand.toLowerCase());
        if (operator === 'mode') return true;
        throw new Error(`Unsupported mock filter: ${operator}`);
      });
    }
    return row[key] === value;
  });
}

function fixture({ authorized = true, role = 'ADMIN', clock = now } = {}) {
  class FixtureDate extends FixedDate {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return Date.parse(clock); }
  }
  let state = {
    residents: [{ id: 'resident-1', name: 'Mock Notice Resident', phone: null,
      status: 'ACTIVE', joiningDate: new Date('2026-12-01T00:00:00Z'),
      leavingDate: null, monthlyRent: 15000, monthlyMess: 0, notes: null }],
    seats: [{ id: 'seat-1', name: 'Bed 1', roomId: 'room-1', active: true, currentResidentId: 'resident-1' }],
    assignments: [{ id: 'assignment-1', residentId: 'resident-1', seatId: 'seat-1',
      startDate: new Date('2026-12-01T00:00:00Z'), endDate: null }],
    rentCharges: [{ id: 'rent-1', residentId: 'resident-1', period: '2026-12', amount: 15000 }],
    messCharges: [],
    payments: [{ id: 'payment-1', residentId: 'resident-1', paymentType: 'RENT', amount: 5000 }],
    security: [{ id: 'security-1', residentId: 'resident-1', type: 'DEPOSIT', amount: 10000 }],
    audits: [],
  };
  const calls = [];
  const revalidated = [];
  const floor = { id: 'floor-1', name: 'Ground', order: 0 };
  const room = { id: 'room-1', name: '101', floorId: floor.id, floor };
  const user = { id: 'mock-admin', name: 'Mock Admin', role };
  const hydrate = (resident) => ({ ...resident, currentSeat: state.seats
    .filter((seat) => seat.currentResidentId === resident.id)
    .map((seat) => ({ ...seat, room }))[0] ?? null });

  function model(table) {
    return {
      async count({ where } = {}) { return state[table].filter((row) => matches(row, where)).length; },
      async findUnique({ where }) {
        const row = state[table].find((item) => matches(item, where));
        if (!row) return null;
        if (table === 'residents') return hydrate(row);
        if (table === 'seats') return { ...structuredClone(row), room,
          currentResident: state.residents.find((resident) => resident.id === row.currentResidentId) ?? null };
        return structuredClone(row);
      },
      async findMany({ where } = {}) {
        const rows = state[table].filter((row) => matches(row, where));
        return rows.map((row) => table === 'residents' ? hydrate(row) : structuredClone(row));
      },
      async findFirst({ where } = {}) {
        return structuredClone(state[table].find((row) => matches(row, where)) ?? null);
      },
      async update({ where, data }) {
        calls.push({ table, operation: 'update', where, data });
        const row = state[table].find((item) => matches(item, where));
        assert.ok(row, `Mock update target missing: ${table}`);
        Object.assign(row, data);
        return structuredClone(row);
      },
      async updateMany({ where, data }) {
        calls.push({ table, operation: 'updateMany', where, data });
        const rows = state[table].filter((row) => matches(row, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
      async create({ data }) {
        if (data.id && state[table].some((row) => row.id === data.id)) {
          throw Object.assign(new Error('Unique constraint'), { code: 'P2002' });
        }
        calls.push({ table, operation: 'create', data });
        const row = { id: `mock-${table}-${state[table].length + 1}`, ...data };
        state[table].push(row);
        return structuredClone(row);
      },
      async aggregate({ where } = {}) {
        return { _sum: { amount: state[table].filter((row) => matches(row, where))
          .reduce((sum, row) => sum + row.amount, 0) } };
      },
      async groupBy({ by, where }) {
        const groups = new Map();
        for (const row of state[table].filter((item) => matches(item, where))) {
          const key = JSON.stringify(by.map((field) => row[field]));
          if (!groups.has(key)) groups.set(key, { ...Object.fromEntries(by.map((field) => [field, row[field]])), _sum: { amount: 0 } });
          groups.get(key)._sum.amount += row.amount;
        }
        return [...groups.values()];
      },
      async delete() { throw new Error(`Unexpected DELETE on ${table}`); },
      async deleteMany() { throw new Error(`Unexpected DELETE MANY on ${table}`); },
    };
  }

  const prisma = {
    resident: model('residents'), seat: model('seats'), seatAssignment: model('assignments'),
    rentCharge: model('rentCharges'), messCharge: model('messCharges'), payment: model('payments'),
    securityTransaction: model('security'), auditLog: model('audits'),
    room: { count: async () => 1 },
    floor: { count: async () => 1, findMany: async () => [{ ...floor, rooms: [{ ...room, seats: structuredClone(state.seats) }] }] },
    async $transaction(fn) {
      const snapshot = structuredClone(state);
      try { return await fn(prisma); }
      catch (error) { state = snapshot; throw error; }
    },
  };

  const loaded = new Map();
  function load(relative) {
    const filename = path.resolve(root, relative);
    if (loaded.has(filename)) return loaded.get(filename).exports;
    const mod = { exports: {} };
    loaded.set(filename, mod);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
      fileName: filename,
    }).outputText;
    function resolve(id) {
      if (id === 'server-only') return {};
      if (id === '@/lib/prisma') return { prisma };
      if (id === '@/lib/auth') return {
        getAuthorized: async (permission) => authorized && load('src/lib/permissions.ts').can(role, permission) ? user : null,
        requireUser: async () => { assert.ok(authorized); return user; },
      };
      if (id === 'next/cache') return { revalidatePath: (route) => revalidated.push(route) };
      if (id === 'next/link') return { __esModule: true, default: 'a' };
      // Only presentation primitives are stubbed. Page query/filter code and
      // its React tree execute unchanged and are rendered to static HTML.
      if (id === 'lucide-react') return new Proxy({}, { get: () => () => null });
      if (id.startsWith('@/components/')) return new Proxy({}, { get: () => ({ children }) => children ?? null });
      if (id.startsWith('@/lib/')) return load(`src/${id.slice(2)}.ts`);
      if (id.startsWith('@/')) throw new Error(`Unexpected project import: ${id}`);
      return nativeRequire(id);
    }
    vm.runInNewContext(compiled, { exports: mod.exports, module: mod, require: resolve,
      Date: FixtureDate, console }, { filename });
    return mod.exports;
  }

  const actions = load('src/lib/actions/residents.ts');
  return { get state() { return state; }, calls, revalidated, prisma, load, actions,
    setClock: (value) => { clock = value; },
    notice: (leavingDate = '2027-01-28') => actions.setResidentNotice({ residentId: 'resident-1', leavingDate }),
    checkout: (overrides = {}) => actions.checkoutResident({ residentId: 'resident-1',
      leavingDate: '2026-12-28', securityDeduction: '', securityRefund: '',
      notes: 'Notice received; still staying until leaving date', ...overrides }) };
}

for (const [label, date] of [['past', '2026-12-27'], ['today', '2026-12-28']]) {
  test(`${label} leaving date: checkout immediately sets LEFT and releases bed`, async () => {
    const f = fixture();
    const result = await f.checkout({ leavingDate: date });
    assert.equal(result.ok, true);
    assert.equal(f.state.residents[0].status, 'LEFT');
    assert.equal(f.state.residents[0].leavingDate.toISOString(), `${date}T00:00:00.000Z`);
    assert.equal(f.state.seats[0].currentResidentId, null);
    assert.equal(f.state.assignments[0].endDate.toISOString(), `${date}T00:00:00.000Z`);
    assert.equal(f.state.audits[0].action, 'resident.checked_out');
  });
}

test('future checkout is blocked with no writes, no refund, and no occupancy or dues change', async () => {
  const f = fixture();
  const aggregates = f.load('src/lib/aggregates.ts');
  const { getDuesList } = f.load('src/lib/dues.ts');
  assert.equal((await aggregates.getOccupancyStats()).occupiedSeats, 1);
  assert.equal((await aggregates.getFloorOccupancy())[0].occupied, 1);
  assert.equal(await aggregates.getActiveResidentCount(), 1);
  assert.equal((await getDuesList())[0].totalDue, 10000);
  const result = await f.checkout({ leavingDate: '2027-01-28', securityRefund: '5000' });
  assert.equal(result.ok, false);
  assert.match(result.message, /Mark notice/);
  assert.equal(f.calls.length, 0);
  assert.equal((await aggregates.getOccupancyStats()).occupiedSeats, 1);
  assert.equal((await aggregates.getFloorOccupancy())[0].occupied, 1);
  assert.equal(await aggregates.getActiveResidentCount(), 1);
  assert.equal((await getDuesList()).length, 1);
  assert.equal((await aggregates.getResidentBalances('resident-1')).totalDue, 10000);
  assert.equal(f.state.residents.length, 1);
  assert.equal(f.state.rentCharges.length, 1);
  assert.equal(f.state.payments.length, 1);
  assert.equal(f.state.security.length, 1);
  assert.equal(f.revalidated.length, 0);
});

test('notice appears on default/ACTIVE resident pages; actual checkout moves resident to Left', async () => {
  const f = fixture();
  const page = f.load('src/app/(auth)/residents/page.tsx').default;
  const html = async (params) => renderToStaticMarkup(await page({ searchParams: Promise.resolve(params) }));
  assert.ok((await html({ status: 'ACTIVE' })).includes('Mock Notice Resident'));
  assert.equal((await f.notice()).ok, true);
  assert.ok((await html({})).includes('On notice'));
  assert.ok((await html({ status: 'ACTIVE' })).includes('Mock Notice Resident'));
  assert.ok(!(await html({ status: 'LEFT' })).includes('Mock Notice Resident'));
  await f.checkout();
  assert.ok(!(await html({ status: 'ACTIVE' })).includes('Mock Notice Resident'));
  assert.ok((await html({ status: 'LEFT' })).includes('Mock Notice Resident'));
  assert.ok(!(await html({})).includes('Mock Notice Resident'));
  assert.ok(await f.prisma.resident.findUnique({ where: { id: 'resident-1' } }));
});

test('actual rooms page: marking notice keeps the bed booked; only actual checkout frees it', async () => {
  const f = fixture();
  const page = f.load('src/app/(auth)/rooms/page.tsx').default;
  assert.ok(renderToStaticMarkup(await page()).includes('1 booked'));
  assert.equal((await f.notice()).ok, true);
  assert.ok(renderToStaticMarkup(await page()).includes('1 booked'));
  await f.checkout();
  const html = renderToStaticMarkup(await page());
  assert.ok(html.includes('0 booked'));
  assert.ok(html.includes('1 bed available'));
});

test('control: saving notice only in resident notes preserves ACTIVE status, bed, and dues', async () => {
  const f = fixture();
  const result = await f.actions.updateResident({ id: 'resident-1', name: 'Mock Notice Resident',
    phone: '', monthlyRent: '15000', monthlyMess: '0', notes: 'Notice received: leaving 2027-01-28' });
  assert.equal(result.ok, true);
  assert.equal(f.state.residents[0].status, 'ACTIVE');
  assert.equal(f.state.seats[0].currentResidentId, 'resident-1');
  assert.equal(f.state.assignments[0].endDate, null);
  assert.equal((await f.load('src/lib/dues.ts').getDuesList()).length, 1);
});

test('actual checkout records a valid security refund without deleting history', async () => {
  const f = fixture();
  assert.equal((await f.checkout({ securityRefund: '5000' })).ok, true);
  const refund = f.state.security.find((row) => row.type === 'REFUND');
  assert.equal(refund.amount, 5000);
  assert.equal(refund.date.toISOString(), '2026-12-28T00:00:00.000Z');
  assert.equal((await f.load('src/lib/aggregates.ts').getResidentBalances('resident-1')).securityHeld, 5000);
});

test('control: unauthorized request makes no writes', async () => {
  const f = fixture({ authorized: false });
  assert.equal((await f.checkout()).ok, false);
  assert.equal(f.calls.length, 0);
  assert.equal(f.state.residents[0].status, 'ACTIVE');
});

test('repeated checkout is rejected; existing resident remains stored', async () => {
  const f = fixture();
  assert.equal((await f.checkout()).ok, true);
  const writes = f.calls.length;
  assert.equal((await f.checkout()).ok, false);
  assert.equal(f.calls.length, writes);
  assert.equal(f.state.residents.length, 1);
});

test('notice cannot make the occupied bed available for duplicate check-in', async () => {
  const f = fixture();
  assert.equal((await f.notice()).ok, true);
  const result = await f.actions.checkInResident({ name: 'Mock Notice Resident', phone: '',
    joiningDate: '2026-12-28', seatId: 'seat-1', monthlyRent: '15000', monthlyMess: '',
    securityDeposit: '', initialPayment: '', notes: 'Added again after disappearing' });
  assert.equal(result.ok, false);
  assert.equal(f.state.residents.length, 1);
  assert.equal(f.state.residents[0].status, 'ACTIVE');
  assert.equal(f.state.seats[0].currentResidentId, 'resident-1');
});

test('notice keeps resident, assignment, debt, and security intact, even after expected departure', async () => {
  const f = fixture();
  assert.equal((await f.notice()).ok, true);
  f.setClock('2027-01-29T07:00:00Z');
  assert.equal(f.state.residents[0].status, 'ACTIVE');
  assert.equal(f.state.seats[0].currentResidentId, 'resident-1');
  assert.equal(f.state.assignments[0].endDate, null);
  assert.equal((await f.load('src/lib/dues.ts').getDuesList())[0].totalDue, 10000);
  assert.equal((await f.load('src/lib/aggregates.ts').getResidentBalances('resident-1')).securityHeld, 10000);
});

test('notice can be updated and cancelled without checking out or losing resident notes', async () => {
  const f = fixture();
  f.state.residents[0].notes = 'Existing resident note';
  assert.equal((await f.notice()).ok, true);
  assert.equal((await f.notice('2027-02-01')).ok, true);
  assert.equal(f.state.residents[0].leavingDate.toISOString(), '2027-02-01T00:00:00.000Z');
  assert.equal((await f.notice(null)).ok, true);
  assert.equal(f.state.residents[0].leavingDate, null);
  assert.equal(f.state.residents[0].status, 'ACTIVE');
  assert.equal(f.state.residents[0].notes, 'Existing resident note');
  assert.equal(f.state.seats[0].currentResidentId, 'resident-1');
  assert.equal(f.state.audits.at(-1).action, 'resident.notice_cancelled');
});

for (const date of ['2026-12-27', '2027-02-30', 'not-a-date']) {
  test(`notice rejects invalid/past expected departure ${date}`, async () => {
    const f = fixture();
    assert.equal((await f.notice(date)).ok, false);
    assert.equal(f.calls.length, 0);
  });
}

test('notice rejected for checked-out resident and for accountant without resident permission', async () => {
  const f = fixture();
  await f.checkout();
  assert.equal((await f.notice()).ok, false);
  const accountant = fixture({ role: 'ACCOUNTANT' });
  assert.equal((await accountant.notice()).ok, false);
  assert.equal(accountant.calls.length, 0);
});

test('checkout rejects impossible calendar dates and dates before joining/current assignment', async () => {
  for (const leavingDate of ['2026-02-30', '2026-11-30']) {
    const f = fixture();
    assert.equal((await f.checkout({ leavingDate })).ok, false);
    assert.equal(f.calls.length, 0);
  }
  const f = fixture();
  f.state.assignments[0].startDate = new Date('2026-12-27T00:00:00Z');
  assert.equal((await f.checkout({ leavingDate: '2026-12-26' })).ok, false);
  assert.equal(f.calls.length, 0);
});

test('checkout rejects excessive security settlement without changing the resident', async () => {
  const f = fixture();
  assert.equal((await f.checkout({ securityRefund: '9000', securityDeduction: '2000' })).ok, false);
  assert.equal(f.calls.length, 0);
});

test('Pakistan midnight boundary allows today in Pakistan but rejects tomorrow', async () => {
  const f = fixture({ clock: '2026-12-28T19:00:00Z' });
  assert.equal((await f.checkout({ leavingDate: '2026-12-30' })).ok, false);
  assert.equal((await f.checkout({ leavingDate: '2026-12-29' })).ok, true);
});

const depositInput = (overrides = {}) => ({
  residentId: 'resident-1', requestId: '00000000-0000-4000-8000-000000000001',
  amount: '5000', date: '2026-12-28', notes: 'Security top-up', ...overrides,
});

test('additional security accumulates separately from revenue and preserves earlier payments', async () => {
  const f = fixture();
  const { addResidentSecurityDeposit } = f.load('src/lib/actions/security.ts');
  assert.equal((await addResidentSecurityDeposit(depositInput())).ok, true);
  const balance = await f.load('src/lib/aggregates.ts').getResidentBalances('resident-1');
  assert.equal(balance.securityReceived, 15000);
  assert.equal(balance.securityHeld, 15000);
  assert.equal(balance.rentPaid, 5000);
  assert.equal(f.state.payments.length, 1);
  assert.equal(f.state.security.length, 2);
  assert.equal(f.state.audits.at(-1).action, 'security.recorded');
  assert.equal(f.state.residents[0].status, 'ACTIVE');
});

test('retrying one security request does not duplicate deposit or audit; different payload is rejected', async () => {
  const f = fixture();
  const { addResidentSecurityDeposit } = f.load('src/lib/actions/security.ts');
  assert.equal((await addResidentSecurityDeposit(depositInput())).ok, true);
  assert.equal((await addResidentSecurityDeposit(depositInput())).ok, true);
  assert.equal((await addResidentSecurityDeposit(depositInput({ amount: '6000' }))).ok, false);
  assert.equal(f.state.security.length, 2);
  assert.equal(f.state.audits.length, 1);
});

test('manager and accountant can record received security; unauthenticated requests cannot', async () => {
  for (const role of ['MANAGER', 'ACCOUNTANT']) {
    const f = fixture({ role });
    assert.equal((await f.load('src/lib/actions/security.ts').addResidentSecurityDeposit(depositInput())).ok, true);
  }
  const f = fixture({ authorized: false });
  assert.equal((await f.load('src/lib/actions/security.ts').addResidentSecurityDeposit(depositInput())).ok, false);
  assert.equal(f.calls.length, 0);
});

for (const input of [ { amount: '-1' }, { amount: '0' }, { amount: '' }, { amount: '2147483648' },
  { date: '2026-02-30' }, { date: '2027-01-01' }, { requestId: 'invalid' }, { residentId: 'missing' } ]) {
  test(`invalid security deposit rejected: ${JSON.stringify(input)}`, async () => {
    const f = fixture();
    assert.equal((await f.load('src/lib/actions/security.ts').addResidentSecurityDeposit(depositInput(input))).ok, false);
    assert.equal(f.state.security.length, 1);
  });
}

test('security deposit rolls back if its audit entry cannot be saved', async () => {
  const f = fixture();
  f.prisma.auditLog.create = async () => { throw new Error('Mock audit unavailable'); };
  await assert.rejects(f.load('src/lib/actions/security.ts').addResidentSecurityDeposit(depositInput()), /audit unavailable/);
  assert.equal(f.state.security.length, 1);
});

test('security received, refunded, deducted and held remain consistent after actual checkout', async () => {
  const f = fixture();
  await f.load('src/lib/actions/security.ts').addResidentSecurityDeposit(depositInput());
  assert.equal((await f.checkout({ securityRefund: '12000', securityDeduction: '3000' })).ok, true);
  const balance = await f.load('src/lib/aggregates.ts').getResidentBalances('resident-1');
  assert.equal(balance.securityReceived, 15000);
  assert.equal(balance.securityRefunded, 12000);
  assert.equal(balance.securityDeducted, 3000);
  assert.equal(balance.securityHeld, 0);
  assert.equal(f.state.security.length, 4);
});
