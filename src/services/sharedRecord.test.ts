import { describe, it, expect } from 'vitest';
import type { Document, Medication, Person } from '../types';
import {
  adoptIds, applyChanges, avoidIdClashes, bundleFor, combineTexts, editMedication, editPerson, findChanges,
  findLookalike, findShared, placeBundle, removeDocument, removeMedication,
  type Bundle, type Choice, type Records,
} from './sharedRecord';

const DAD: Person = {
  id: 'dad', name: 'Dad Smith', dob: '1950-01-01', bloodType: 'A+', insuranceProvider: 'Acme', policyNumber: 'P1',
  medicalConditions: 'Hypertension', allergies: 'penicillin', primaryPhysician: 'Dr Lee', physicianContact: '555-0100',
};
const KID: Person = { ...DAD, id: 'kid', name: 'Kid Smith', dob: '2015-01-01' };
const med = (id: string, name: string, extra: Partial<Medication> = {}): Medication =>
  ({ id, personId: 'dad', name, dosage: '10mg', frequency: 'Daily', ...extra });
const doc = (id: string, photo: string): Document => ({ id, personId: 'dad', type: 'Insurance', frontPhotoData: photo });

const start = (): Records => ({
  people: [DAD, KID],
  medications: [med('m1', 'Lisinopril'), { ...med('k1', 'Vitamins'), personId: 'kid' }],
  documents: [doc('d1', 'AAAA')],
});

/** Through JSON, as a real file would be. */
const sent = (records: Records, id = 'dad'): Bundle => JSON.parse(JSON.stringify(bundleFor(records, id)));

/** Opens a sent copy, answering with `choices` where the app would ask. */
const receive = (records: Records, incoming: Bundle, choices: Record<string, Choice> = {}): Records => {
  const local = bundleFor(records, incoming.person.id);
  if (!local) return placeBundle(records, incoming);
  const picked: Record<string, Choice> = {};
  for (const change of findChanges(local, incoming)) picked[change.key] = (choices[change.key] ?? change.suggested)!;
  return placeBundle(records, applyChanges(local, incoming, picked), incoming.person.id);
};
const changesFor = (records: Records, incoming: Bundle) => findChanges(bundleFor(records, incoming.person.id)!, incoming);

const edit = (records: Records, input: Partial<Person>): Records =>
  ({ ...records, people: records.people.map((p) => (p.id === 'dad' ? editPerson(p, input) : p)) });
const editMed = (records: Records, id: string, input: Partial<Medication>): Records =>
  ({ ...records, medications: records.medications.map((m) => (m.id === id ? editMedication(m, input) : m)) });
const dad = (records: Records) => records.people.find((p) => p.id === 'dad')!;
const meds = (records: Records) => records.medications.filter((m) => m.personId === 'dad');

const EMPTY: Records = { people: [], medications: [], documents: [] };

describe('sharing one record', () => {
  it('sends one person and nobody else', () => {
    const text = JSON.stringify(sent(start()));
    expect(text).toContain('Lisinopril');
    expect(text).not.toContain('Kid');
    expect(text).not.toContain('Vitamins');
  });

  it('finds nothing to change when the same file is opened twice', () => {
    const file = sent(start());
    const brother = receive(EMPTY, file);
    expect(changesFor(brother, file)).toEqual([]);
    expect(receive(brother, file).medications).toHaveLength(1);
  });

  it('passes updates back and forth without asking who is right', () => {
    let me = start();
    let brother = receive(EMPTY, sent(me));

    me = edit(me, { allergies: 'penicillin, latex' });
    expect(changesFor(brother, sent(me))).toMatchObject([{ key: 'person/allergies', conflict: false, suggested: 'theirs' }]);
    brother = receive(brother, sent(me));

    brother = edit(brother, { allergies: 'penicillin, latex, sulfa' });
    expect(changesFor(me, sent(brother))).toMatchObject([{ key: 'person/allergies', conflict: false }]);
    me = receive(me, sent(brother));
    expect(dad(me).allergies).toBe('penicillin, latex, sulfa');
    expect(changesFor(brother, sent(me))).toEqual([]);
  });

  it('keeps my newer edit when an old file is opened', () => {
    const old = sent(start());
    const me = edit(start(), { bloodType: 'O-' });
    expect(changesFor(me, old)).toEqual([]);
    expect(dad(receive(me, old)).bloodType).toBe('O-');
  });

  it('keeps edits to different details from both sides', () => {
    const base = start();
    const brother = edit(receive(EMPTY, sent(base)), { primaryPhysician: 'Dr Wu' });
    const me = receive(edit(base, { bloodType: 'O-' }), sent(brother));
    expect(dad(me)).toMatchObject({ bloodType: 'O-', primaryPhysician: 'Dr Wu' });
  });

  it('leaves everyone else on the device alone', () => {
    const brother = edit(receive(EMPTY, sent(start())), { bloodType: 'O-' });
    const me = receive(start(), sent(brother));
    expect(me.people[1]).toEqual(KID);
    expect(me.medications.find((m) => m.id === 'k1')).toEqual(start().medications[1]);
  });
});

describe('when both people changed the same thing', () => {
  const diverge = () => {
    const base = start();
    const brother = editMed(receive(EMPTY, sent(base)), 'm1', { frequency: 'Twice daily' });
    return { me: editMed(base, 'm1', { dosage: '20mg' }), brother };
  };

  // 20mg twice daily is a dose neither of them entered.
  it('never mixes one dosage with the other frequency', () => {
    const { me, brother } = diverge();
    expect(changesFor(me, sent(brother))).toMatchObject([
      { key: 'medication/m1', conflict: true, suggested: null, mine: { text: 'Lisinopril, 20mg, Daily' }, theirs: { text: 'Lisinopril, 10mg, Twice daily' } },
    ]);
    expect(meds(receive(me, sent(brother), { 'medication/m1': 'theirs' }))[0]).toMatchObject({ dosage: '10mg', frequency: 'Twice daily' });
    expect(meds(receive(me, sent(brother), { 'medication/m1': 'mine' }))[0]).toMatchObject({ dosage: '20mg', frequency: 'Daily' });
  });

  it.each(['mine', 'theirs'] as const)('asks once: choosing %s settles it for both', (choice) => {
    const { me, brother } = diverge();
    const settled = receive(me, sent(brother), { 'medication/m1': choice });
    expect(changesFor(settled, sent(brother))).toEqual([]);
    expect(changesFor(brother, sent(settled)).some((c) => c.conflict)).toBe(false);
    expect(meds(receive(brother, sent(settled)))[0]).toMatchObject({
      dosage: meds(settled)[0].dosage, frequency: meds(settled)[0].frequency,
    });
  });

  it('refuses to save while a choice is missing', () => {
    const { me, brother } = diverge();
    expect(() => applyChanges(bundleFor(me, 'dad')!, sent(brother), {})).toThrow(/no choice/i);
  });

  it('offers to combine allergies', () => {
    const base = start();
    const brother = edit(receive(EMPTY, sent(base)), { allergies: 'penicillin, latex' });
    const me = edit(base, { allergies: 'penicillin, sulfa' });
    expect(changesFor(me, sent(brother))[0]).toMatchObject({ conflict: true, combined: 'penicillin, sulfa; penicillin, latex' });
    const merged = receive(me, sent(brother), { 'person/allergies': 'both' });
    expect(dad(merged).allergies).toBe('penicillin, sulfa; penicillin, latex');
    expect(dad(receive(brother, sent(merged))).allergies).toBe('penicillin, sulfa; penicillin, latex');
  });

  it('does not ask when both entered the same value', () => {
    const base = start();
    const brother = edit(receive(EMPTY, sent(base)), { bloodType: 'O-' });
    let me = edit(base, { bloodType: 'O-' });
    expect(changesFor(me, sent(brother))).toEqual([]);
    me = edit(receive(me, sent(brother)), { bloodType: 'B+' });
    expect(changesFor(brother, sent(me))).toMatchObject([{ conflict: false, suggested: 'theirs' }]);
  });

  it('lets me turn down an update, and proposes my value back', () => {
    const brother = edit(receive(EMPTY, sent(start())), { bloodType: 'O-' });
    const me = receive(start(), sent(brother), { 'person/bloodType': 'mine' });
    expect(dad(me).bloodType).toBe('A+');
    expect(changesFor(me, sent(brother))).toEqual([]);
    expect(changesFor(brother, sent(me))).toMatchObject([{ key: 'person/bloodType', conflict: false, theirs: { text: 'A+' } }]);
  });
});

describe('added and removed items', () => {
  it('passes on a new medication and a removed one', () => {
    let me = start();
    const brother = receive(EMPTY, sent(me));
    me = removeMedication({ ...me, medications: [...me.medications, med('m2', 'Metformin')] }, 'm1');
    const changes = changesFor(brother, sent(me));
    expect(changes.map((c) => [c.key, c.theirs.text, c.conflict])).toEqual(expect.arrayContaining([
      ['medication/m1', null, false], ['medication/m2', 'Metformin, 10mg, Daily', false],
    ]));
    expect(meds(receive(brother, sent(me))).map((m) => m.name)).toEqual(['Metformin']);
  });

  it('never treats an item the sender has not seen as removed', () => {
    const old = sent(start());
    const me = { ...start(), medications: [...start().medications, med('m2', 'Metformin')] };
    expect(changesFor(me, old)).toEqual([]);
    expect(meds(receive(me, old))).toHaveLength(2);
  });

  it('does not bring back something I removed', () => {
    const old = sent(start());
    const me = removeMedication(start(), 'm1');
    expect(meds(receive(me, old))).toEqual([]);
  });

  it('asks when one person removed what the other changed', () => {
    const base = start();
    const brother = editMed(receive(EMPTY, sent(base)), 'm1', { dosage: '40mg' });
    const me = removeMedication(base, 'm1');
    expect(changesFor(me, sent(brother))).toMatchObject([{ conflict: true, suggested: null, mine: { text: null } }]);
    expect(changesFor(brother, sent(me))).toMatchObject([{ conflict: true, suggested: null, theirs: { text: null } }]);
  });

  it('shares removed documents too', () => {
    const brother = receive(EMPTY, sent(start()));
    const me = removeDocument(start(), 'd1');
    expect(receive(brother, sent(me)).documents).toEqual([]);
  });

  it('stays settled across three people', () => {
    const a0 = start();
    const b = receive(EMPTY, sent(a0));
    const c = editMed(receive(EMPTY, sent(b)), 'm1', { dosage: '5mg' });
    const b2 = receive(b, sent(c));
    const a1 = receive(a0, sent(b2));
    expect(meds(a1)[0].dosage).toBe('5mg');
    expect(changesFor(a1, sent(c))).toEqual([]);
    expect(changesFor(c, sent(a1))).toEqual([]);
  });
});

describe('photos that could not be loaded', () => {
  it('keeps the reference when nothing about the item changes', () => {
    const file = sent(start());
    const mine = { ...start(), medications: [med('m1', 'Lisinopril', { labelPhotoId: 'photo-1' })] };
    expect(meds(receive(mine, file))[0].labelPhotoId).toBe('photo-1');
  });
});

describe('a photo missing from an earlier share', () => {
  it('arrives when the record is sent again', () => {
    let me = editMed(start(), 'm1', { labelPhotoData: 'BBBB' });
    const incomplete = sent(me);
    incomplete.medications[0].labelPhotoData = undefined;
    const brother = receive(EMPTY, incomplete);
    expect(changesFor(brother, sent(me))).toMatchObject([{ key: 'medication/m1', conflict: false, suggested: 'theirs' }]);
    expect(meds(receive(brother, sent(me)))[0].labelPhotoData).toBe('BBBB');
    // The copy without the photo must not remove it here.
    expect(changesFor(me, sent(brother))).toEqual([]);
    me = receive(me, sent(brother));
    expect(meds(me)[0].labelPhotoData).toBe('BBBB');
  });
});

describe('two doses of the same drug', () => {
  const morning = { dosage: '10mg', frequency: 'Morning' };
  const evening = { dosage: '5mg', frequency: 'Evening' };
  const incoming: Bundle = { person: DAD, documents: [], medications: [med('a', 'Prednisone', morning), med('b', 'Prednisone', evening)] };

  it('pair up by dose, whatever the order', () => {
    const local: Bundle = { ...incoming, medications: [med('x', 'prednisone', evening), med('y', 'prednisone', morning)] };
    expect(adoptIds(local, incoming).medications.map((m) => m.id)).toEqual(['b', 'a']);
  });

  it('are left apart when the match is unclear', () => {
    const local: Bundle = { ...incoming, medications: [med('x', 'prednisone', { dosage: '7mg' })] };
    expect(adoptIds(local, incoming).medications[0].id).toBe('x');
  });
});

describe('matching people', () => {
  const separately = (): Records => ({
    people: [{ ...DAD, id: 'local', name: ' dad  smith', allergies: '' }],
    medications: [{ ...med('x1', 'lisinopril', { dosage: '20mg' }), personId: 'local' }, { ...med('x2', 'Aspirin'), personId: 'local' }],
    documents: [],
  });

  it('pairs a record both people typed in themselves', () => {
    const records = separately();
    const incoming = sent(start());
    expect(findShared(records.people, incoming.person)).toBeUndefined();
    expect(findLookalike(records.people, incoming.person)?.id).toBe('local');

    const local = adoptIds(bundleFor(records, 'local')!, incoming);
    const changes = findChanges(local, incoming);
    expect(changes.find((c) => c.key === 'medication/m1')).toMatchObject({ conflict: true, suggested: null });
    // Never filled in here, so there is nothing to disagree with.
    expect(changes.find((c) => c.key === 'person/allergies')).toMatchObject({ suggested: 'theirs' });

    const choices = Object.fromEntries(changes.map((c) => [c.key, c.suggested ?? 'theirs' as Choice]));
    const merged = placeBundle(records, applyChanges(local, incoming, choices), 'local');
    expect(merged.people).toHaveLength(1);
    expect(merged.medications.map((m) => m.name).sort()).toEqual(['Aspirin', 'Lisinopril']);
    expect(merged.medications.every((m) => m.personId === 'dad')).toBe(true);
    // The next share lines up on its own.
    expect(findShared(merged.people, incoming.person)).toBeDefined();
  });

  it('does not trust an id alone', () => {
    expect(findShared([{ ...KID, id: 'dad' }], DAD)).toBeUndefined();
  });

  it('gives new ids to anything already in use by someone else', () => {
    const records: Records = { people: [{ ...KID, id: 'dad' }], medications: [med('m1', 'Vitamins')], documents: [] };
    const placed = placeBundle(records, avoidIdClashes(records, sent(start())));
    expect(new Set(placed.people.map((p) => p.id)).size).toBe(2);
    expect(new Set(placed.medications.map((m) => m.id)).size).toBe(2);
    expect(placed.medications[1].personId).toBe(placed.people[1].id);
  });
});

describe('combineTexts', () => {
  // Each of these lost an allergy or a reaction before v1.5.
  it.each([
    ['No known allergies except penicillin', 'Latex', 'No known allergies except penicillin; Latex'],
    ['Penicillin (rash, hives)', 'Sulfa (rash, hives)', 'Penicillin (rash, hives); Sulfa (rash, hives)'],
  ])('keeps all of %j and %j', (a, b, expected) => {
    expect(combineTexts(a, b)).toBe(expected);
  });

  it('drops only an exact "none", or a text the other begins with', () => {
    expect(combineTexts('None', 'latex')).toBe('latex');
    expect(combineTexts('latex', 'No known drug allergies.')).toBe('latex');
    expect(combineTexts('NKDA', 'none')).toBe('NKDA');
    expect(combineTexts('Penicillin', 'penicillin, latex')).toBe('penicillin, latex');
    expect(combineTexts('Penicillin', 'penicillin derivatives')).toBe('Penicillin; penicillin derivatives');
  });
});
