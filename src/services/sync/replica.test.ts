import { describe, expect, it } from 'vitest';
import type { Medication, Person } from '../../types';
import {
  absorb, combineLists, createReplica, forUpload, markSynced, merge, sameItems, toRecords,
  type MergeResult, type Replica, type StoredRecords,
} from './replica';

const EMPTY: StoredRecords = { people: [], medications: [], documents: [] };
const person = (id: string, extra: Partial<Person> = {}): Person => ({
  id, name: id, dob: '', bloodType: '', insuranceProvider: '', policyNumber: '', medicalConditions: '',
  allergies: '', primaryPhysician: '', physicianContact: '', ...extra,
});
const med = (id: string, personId: string, extra: Partial<Medication> = {}): Medication =>
  ({ id, personId, name: id, dosage: '', frequency: '', ...extra });

/** A device plus a shared file, with the same steps the real sync performs. */
class Device {
  replica: Replica;
  records: StoredRecords;
  constructor(name: string, records: StoredRecords = EMPTY) {
    this.records = records;
    this.replica = createReplica(records, name);
  }
  edit(change: (records: StoredRecords) => Partial<StoredRecords>) {
    this.records = { ...this.records, ...change(this.records) };
    this.replica = absorb(this.replica, this.records);
  }
  person(id: string, fields: Partial<Person>) {
    this.edit((r) => ({ people: r.people.map((p) => (p.id === id ? { ...p, ...fields } : p)) }));
  }
  deletePerson(id: string) {
    this.edit((r) => ({
      people: r.people.filter((p) => p.id !== id),
      medications: r.medications.filter((m) => m.personId !== id),
    }));
  }
  /** `lost`: the upload is overwritten by someone else straight after. */
  sync(file: File, lost = false): MergeResult {
    const result = merge(this.replica, file.items);
    const uploaded = forUpload(result.items);
    if (!lost) file.items = uploaded;
    this.replica = markSynced({ ...this.replica, items: result.items, clock: result.clock }, uploaded);
    this.records = toRecords(result.items);
    return result;
  }
  find(id: string) { return this.records.people.find((p) => p.id === id); }
}
type File = { items: ReturnType<typeof forUpload> };

const pair = (records: StoredRecords) => {
  const file: File = { items: {} };
  const a = new Device('a', records);
  const b = new Device('b');
  a.sync(file);
  b.sync(file);
  return { a, b, file };
};

describe('merging two caregivers', () => {
  it('keeps edits to different fields, people and medications', () => {
    const { a, b, file } = pair({ ...EMPTY, people: [person('mom'), person('dad')] });
    a.person('mom', { bloodType: 'O+' });
    b.person('mom', { physicianContact: '555' });
    b.edit((r) => ({ medications: [...r.medications, med('m1', 'dad')] }));
    a.sync(file);
    const { conflicts } = b.sync(file);
    a.sync(file);

    expect(conflicts).toEqual([]);
    expect(a.find('mom')).toMatchObject({ bloodType: 'O+', physicianContact: '555' });
    expect(a.records).toEqual(b.records);
    expect(a.records.medications).toHaveLength(1);
  });

  it('reports a conflict once and keeps the later edit', () => {
    const { a, b, file } = pair({ ...EMPTY, people: [person('mom')], medications: [med('m', 'mom', { dosage: '5mg' })] });
    const dose = (d: Device, dosage: string) =>
      d.edit((r) => ({ medications: r.medications.map((m) => ({ ...m, dosage })) }));
    dose(a, '10mg');
    dose(b, '20mg');
    a.sync(file);
    const first = b.sync(file);
    expect(first.conflicts).toHaveLength(1);
    expect([first.conflicts[0].kept, first.conflicts[0].other].sort()).toEqual(['10mg', '20mg']);
    expect(b.sync(file).conflicts).toEqual([]);
    expect(a.sync(file).conflicts).toEqual([]);
    expect(a.records).toEqual(b.records);
  });

  it('does not call it a conflict when only one side changed, however many times', () => {
    const { a, b, file } = pair({ ...EMPTY, people: [person('mom')] });
    a.person('mom', { bloodType: 'A+' });
    a.sync(file);
    a.person('mom', { bloodType: 'O+' });
    a.sync(file);
    expect(b.sync(file).conflicts).toEqual([]);
    b.person('mom', { bloodType: 'O-' });
    b.person('mom', { bloodType: 'AB-' });
    expect(b.sync(file).conflicts).toEqual([]);
    a.sync(file);
    expect(a.find('mom')?.bloodType).toBe('AB-');
  });

  it('never drops an allergy added on either side', () => {
    const { a, b, file } = pair({ ...EMPTY, people: [person('mom', { allergies: 'Penicillin' })] });
    a.person('mom', { allergies: 'Penicillin, Latex' });
    b.person('mom', { allergies: 'Penicillin, Peanuts' });
    a.sync(file);
    expect(b.sync(file).conflicts[0].combined).toBe(true);
    a.sync(file);
    for (const device of [a, b]) {
      for (const allergy of ['Penicillin', 'Latex', 'Peanuts']) expect(device.find('mom')?.allergies).toContain(allergy);
    }
  });

  it('puts back an edit whose upload was overwritten', () => {
    const { a, b, file } = pair({ ...EMPTY, people: [person('mom')] });
    a.person('mom', { bloodType: 'O+' });
    a.sync(file, true);
    b.person('mom', { physicianContact: '555' });
    b.sync(file);
    a.sync(file);
    b.sync(file);
    expect(b.find('mom')).toMatchObject({ bloodType: 'O+', physicianContact: '555' });
  });

  it('works when one clock is hours slow', () => {
    const { a, b, file } = pair({ ...EMPTY, people: [person('mom')] });
    a.replica = { ...a.replica, clock: Date.now() + 5 * 3_600_000 };
    a.person('mom', { bloodType: 'A+' });
    a.sync(file);
    b.sync(file);
    b.person('mom', { bloodType: 'O+' }); // made after seeing A+
    b.sync(file);
    a.sync(file);
    expect(a.find('mom')?.bloodType).toBe('O+');
  });
});

describe('deletions', () => {
  const start = () => pair({ ...EMPTY, people: [person('mom'), person('dad')], medications: [med('m1', 'mom'), med('m2', 'mom')] });

  it('spread, and do not come back', () => {
    const { a, b, file } = start();
    a.deletePerson('mom');
    a.sync(file);
    b.sync(file);
    a.sync(file);
    expect(b.records.people.map((p) => p.id)).toEqual(['dad']);
    expect(b.records.medications).toEqual([]);
    expect(a.records).toEqual(b.records);
  });

  it.each([
    ['edited the person', (d: Device) => d.person('mom', { allergies: 'Latex' })],
    ['added a medication', (d: Device) => d.edit((r) => ({ medications: [...r.medications, med('m3', 'mom')] }))],
    ['edited a medication', (d: Device) => d.edit((r) => ({ medications: r.medications.map((m) => (m.id === 'm1' ? { ...m, dosage: '9' } : m)) }))],
  ])('are undone in full when the other caregiver %s', (_label, change) => {
    for (const deleterFirst of [true, false]) {
      const { a, b, file } = start();
      a.deletePerson('mom');
      change(b);
      const [first, second] = deleterFirst ? [a, b] : [b, a];
      first.sync(file);
      expect(second.sync(file).revived).toEqual(['mom']);
      first.sync(file);
      second.sync(file);
      expect(a.find('mom')).toBeTruthy();
      expect(a.records.medications.map((m) => m.id)).toEqual(expect.arrayContaining(['m1', 'm2']));
      expect(sameItems(a.replica.items, b.replica.items)).toBe(true);
    }
  });

  it('can be repeated after being undone', () => {
    const { a, b, file } = start();
    a.deletePerson('mom');
    b.person('mom', { allergies: 'Latex' });
    a.sync(file); b.sync(file); a.sync(file);
    a.deletePerson('mom');
    a.sync(file); b.sync(file);
    expect(b.find('mom')).toBeUndefined();
  });
});

describe('records that existed before sync', () => {
  it('reports differences between two copies of the same records', () => {
    const file: File = { items: {} };
    new Device('a', { ...EMPTY, people: [person('mom', { bloodType: 'O+' })] }).sync(file);
    const b = new Device('b', { ...EMPTY, people: [person('mom', { bloodType: 'A+' })] });
    expect(b.sync(file).conflicts).toHaveLength(1);
  });
});

it('combines lists', () => {
  expect(combineLists('Penicillin, latex', 'Latex; Peanuts')).toBe('Penicillin, latex, Peanuts');
  expect(combineLists('None', 'Latex')).toBe('Latex');
  expect(combineLists('none', 'None')).toBe('none');
});

// Three devices make random edits, deletions, syncs and lost uploads. They must
// always end up identical, and no unseen edit may vanish without a trace.
it('always converges', () => {
  let seed = 1;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  for (let round = 0; round < 400; round++) {
    const file: File = { items: {} };
    const devices = ['a', 'b', 'c'].map((name) => new Device(name));
    let next = 0;
    for (let step = 0; step < 40; step++) {
      const device = devices[random(3)];
      const target = device.records.people[random(device.records.people.length || 1)]?.id;
      const action = random(8);
      if (action === 0) device.edit((r) => ({ people: [...r.people, person(`p${next++}`)] }));
      else if (action === 1 && target) device.person(target, { allergies: `x${next++}` });
      else if (action === 2 && target) device.person(target, { bloodType: `y${next++}` });
      else if (action === 3 && target) device.edit((r) => ({ medications: [...r.medications, med(`m${next++}`, target)] }));
      else if (action === 4 && target) device.deletePerson(target);
      else if (action === 5) device.sync(file, true);
      else device.sync(file);
    }
    for (let pass = 0; pass < 3; pass++) for (const device of devices) device.sync(file);

    for (const device of devices) {
      expect(sameItems(device.replica.items, file.items)).toBe(true);
      const people = new Set(device.records.people.map((p) => p.id));
      expect(device.records.medications.every((m) => people.has(m.personId))).toBe(true);
    }
  }
});
