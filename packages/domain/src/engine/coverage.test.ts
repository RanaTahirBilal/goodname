/**
 * Which results the authorship question is asked about.
 *
 * The set matters more than it looks. Too wide and the customer is asked to
 * do our filing on results that are not theirs and do not count. Too narrow
 * and the dimension keeps crediting somebody for their own words, which is
 * the whole of OQ-25.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitingAuthorship, countsAsCoverage } from './coverage.ts';
import { evidence } from '../testing/factories.ts';
import type { Authorship } from '../contracts/types.ts';

const UNDECLARED: Authorship = {
  createdBy: 'third_party',
  distribution: 'editorial',
  editorialIndependence: 'not_verified',
};

const OURS: Authorship = {
  createdBy: 'us',
  distribution: 'syndicated',
  editorialIndependence: 'not_verified',
};

const CUSTOMERS: Authorship = {
  createdBy: 'customer',
  distribution: 'owned',
  editorialIndependence: 'not_applicable',
};

test('an undeclared piece of coverage is worth asking about', () => {
  assert.equal(
    countsAsCoverage(evidence({ classification: 'earned', authorship: UNDECLARED })),
    true
  );
});

test('a result that is not coverage is not asked about', () => {
  for (const classification of ['owned', 'exposure', 'commentary', 'unclassified'] as const) {
    assert.equal(
      countsAsCoverage(evidence({ classification, authorship: UNDECLARED })),
      false,
      `${classification} is not counted toward source authority, so the question is noise`
    );
  }
});

/**
 * Both of these are already excluded from the dimension, by a placement and
 * by the customer's own earlier answer. Asking again would be asking somebody
 * to confirm something the report already reflects.
 */
test('material already attributed is not asked about again', () => {
  assert.equal(countsAsCoverage(evidence({ classification: 'earned', authorship: OURS })), false);
  assert.equal(
    countsAsCoverage(evidence({ classification: 'earned', authorship: CUSTOMERS })),
    false
  );
});

test('a result the customer has disowned is not theirs to attribute', () => {
  // The factory derives the status from the confidence, the same way the
  // engine does, so this is a record the matcher threw out rather than one
  // with the field set by hand.
  const notThem = evidence({
    classification: 'earned',
    authorship: UNDECLARED,
    confidence: 0,
  });

  assert.equal(notThem.identityStatus, 'rejected');

  assert.equal(
    countsAsCoverage(notThem),
    false,
    'somebody who said "this is not me" was then asked whether they wrote it'
  );
});

/* -------------------------------------------------- the answered set */

/**
 * The failure this exists to prevent.
 *
 * Answering "somebody else wrote this" is agreeing with the default, so it
 * changes nothing on the record. Without the answered set, the question would
 * therefore come back on every load, for ever, and the only way to silence it
 * would be to claim work that is not yours.
 */
test('a result the customer has answered stops being asked about', () => {
  const records = [
    evidence({ id: 'ev_1', classification: 'earned', authorship: UNDECLARED }),
    evidence({ id: 'ev_2', classification: 'earned', authorship: UNDECLARED }),
  ];

  assert.equal(awaitingAuthorship(records).length, 2);

  const after = awaitingAuthorship(records, ['ev_2']);

  assert.deepEqual(
    after.map((e) => e.id),
    ['ev_1'],
    'an answered result is still being asked about'
  );
});

/**
 * And the other direction, which is the one that would quietly flatter.
 *
 * Nothing may treat the absence of an answer as a denial of authorship. If it
 * did, ignoring the question would be the way to keep the higher number, and
 * the product would be rewarding silence.
 */
test('an unanswered result is still counted as coverage', () => {
  const record = evidence({ id: 'ev_1', classification: 'earned', authorship: UNDECLARED });

  assert.equal(
    record.authorship.createdBy,
    'third_party',
    'an unanswered record was treated as work the customer had claimed'
  );
  assert.equal(awaitingAuthorship([record]).length, 1);
});
