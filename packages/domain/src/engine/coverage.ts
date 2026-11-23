/**
 * Which results are being counted as somebody else's regard.
 *
 * Source Authority is meant to measure other people choosing to write about
 * a person. What the engine can observe is a result on a domain the customer
 * does not control, classified as coverage, with nothing declared about who
 * wrote it. Those are not the same thing, and the difference is invisible in
 * a search result: a guest column, a podcast appearance and a reporter's
 * story all look identical here.
 *
 * The product's answer is to ask, which is the same answer it gives for
 * identity and rests on the same reasoning as rule 11. This module says which
 * records the question is worth asking about, so the interface and the tests
 * agree on the set rather than each deciding for itself.
 *
 * See OQ-25.
 */
import type { EvidenceRecord } from '../contracts/types.ts';

/**
 * Whether this record is currently being counted as third-party coverage.
 *
 * The three authorship fields together are the undeclared default, which is
 * where every record starts and where every record stays unless a placement
 * or a customer says otherwise. Checking the triple rather than a flag is
 * deliberate: there is no "undeclared" value to test, because an undeclared
 * record and one explicitly declared third-party and editorial hold the same
 * fields. Asking about the second kind is harmless, and in practice it does
 * not arise, because placements only ever describe our own work.
 */
export function countsAsCoverage(record: EvidenceRecord): boolean {
  if (record.classification !== 'earned') return false;

  /**
   * A result the customer has already said is not them is not theirs to
   * answer for. It is out of every figure in the report, so asking who wrote
   * it is asking somebody to do our filing.
   */
  if (record.identityStatus === 'rejected') return false;

  const { createdBy, distribution, editorialIndependence } = record.authorship;

  return (
    createdBy === 'third_party' &&
    distribution === 'editorial' &&
    editorialIndependence === 'not_verified'
  );
}

/**
 * The records worth putting the authorship question to the customer about.
 *
 * `answered` is every evidence id the customer has already ruled on, either
 * way. An `authored` answer would drop out of this list on its own, because
 * it changes the record's authorship. A `not_authored` answer would not: the
 * record stays third-party, which is the whole point of the answer, so
 * without the answered set the question would reappear for ever and the only
 * way to silence it would be to claim work that is not yours.
 */
export function awaitingAuthorship(
  evidence: EvidenceRecord[],
  answered: Iterable<string> = []
): EvidenceRecord[] {
  const seen = new Set(answered);
  return evidence.filter((e) => countsAsCoverage(e) && !seen.has(e.id));
}
