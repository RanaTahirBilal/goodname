/**
 * The customer answering "I wrote that", end to end.
 *
 * Source Authority counts results on domains the customer does not control
 * and calls the total third-party coverage. It cannot see who wrote the
 * words, so a founder's guest column and a reporter's story about them are
 * identical to it. The product's answer is to ask. See OQ-25.
 *
 * These tests are written around the uncomfortable part: an honest answer
 * makes the customer's own number go down. That is the point, for the reason
 * rule 9 exists, and it means the things that would quietly undo it are worth
 * pinning down. Silence must not read as a denial. The drop must be recorded
 * with its reason. And the engine's original reading must survive beside the
 * customer's answer rather than being overwritten by it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open } from './db.ts';
import { ScanRepository, type AccountScope } from './repository.ts';
import { listEvents } from './events.ts';
import { rebuildReport } from './report.ts';
import {
  runAudit,
  FixtureSearchProvider,
  SELF_AUDIT_ATTESTATION,
  type AuditPurpose,
  type ProfessionalIdentity,
} from '@rep/domain';

const PURPOSE: AuditPurpose = {
  kind: 'self_audit',
  attestationText: SELF_AUDIT_ATTESTATION,
  attestedAt: '2026-10-29T00:00:00.000Z',
  verification: 'verified_email',
};

/**
 * The founder, deliberately. This is the audience the gap misreads: an
 * attorney is mostly written about, a founder mostly publishes.
 */
const MARSH: ProfessionalIdentity = {
  fullName: 'Devon Marsh',
  profession: 'founder',
  employer: 'Thornbury Labs',
  city: 'San Francisco',
  region: 'California',
  credentials: [],
  websiteUrl: 'https://thornbury.example',
};

function setup() {
  const db = open({ location: ':memory:' });
  const repo = new ScanRepository(db);
  const account = repo.createAccount('devon@example.test');
  const scope: AccountScope = { accountId: account.id, actor: 'customer' };
  return { db, repo, account, scope };
}

async function seed(repo: ScanRepository, scope: AccountScope) {
  const report = await runAudit({
    identity: MARSH,
    purpose: PURPOSE,
    provider: new FixtureSearchProvider('founder_self_published'),
  });
  if (report.status !== 'complete') throw new Error('expected a complete report');

  const scanId = repo.saveScan(scope, {
    identity: MARSH,
    status: 'complete',
    provider: report.scan.provider,
    isFixture: report.scan.isFixture,
    window: report.scan.window,
    queries: report.scan.queries,
    purpose: PURPOSE,
    requesterId: 'test',
    coverageNote: report.scan.coverageNote,
    evidence: report.evidence,
  });

  repo.savePresence(scope, scanId, report.presence, 'initial scan');
  repo.saveRisk(scope, scanId, report.risk, 'initial scan');

  return { scanId, report };
}

const authorityOf = (rebuilt: { presence: { status: string; dimensions?: unknown } }) => {
  const presence = rebuilt.presence as {
    status: string;
    dimensions: { code: string; value: number | null; explanation: string }[];
  };
  if (presence.status !== 'scored') throw new Error('expected a scored presence');
  const a = presence.dimensions.find((d) => d.code === 'A');
  if (!a) throw new Error('no source authority dimension');
  return a;
};

/* ------------------------------------------------------ the main path */

test('telling the truth about your own guest column lowers your own score', async () => {
  const { repo, scope } = setup();
  const { scanId } = await seed(repo, scope);

  const before = authorityOf(rebuildReport(repo.getScan(scope, scanId)!));
  assert.ok((before.value ?? 0) > 0, 'the founder fixture should score some coverage');

  const asked = rebuildReport(repo.getScan(scope, scanId)!).awaitingAuthorship;
  assert.ok(asked.length > 0, 'nothing was put to the customer to answer');

  repo.recordAuthorshipDecision(scope, scanId, asked[0].id, 'authored');

  const after = authorityOf(rebuildReport(repo.getScan(scope, scanId)!));

  assert.ok(
    (after.value ?? 0) < (before.value ?? 0),
    'claiming your own work left source authority where it was'
  );
});

/**
 * The answer that costs nothing and must still be recorded.
 *
 * It agrees with the default, so no number moves. Storing it is what stops
 * the question coming back for ever, which would otherwise leave claiming
 * work you did not do as the only way to silence it.
 */
test('saying somebody else wrote it changes no score and stops the question', async () => {
  const { repo, scope } = setup();
  const { scanId } = await seed(repo, scope);

  const before = rebuildReport(repo.getScan(scope, scanId)!);
  const target = before.awaitingAuthorship[0];

  repo.recordAuthorshipDecision(scope, scanId, target.id, 'not_authored');

  const after = rebuildReport(repo.getScan(scope, scanId)!);

  assert.equal(
    authorityOf(after).value,
    authorityOf(before).value,
    'agreeing with the engine moved the score'
  );

  assert.equal(
    after.awaitingAuthorship.some((e) => e.id === target.id),
    false,
    'the customer is being asked the same question again'
  );
});

/**
 * The failure that would make the whole thing dishonest.
 *
 * If an unanswered record were treated as the customer's own work the score
 * would fall for everybody who ignored the question; if it were treated as a
 * denial, ignoring it would be the way to keep the flattering number. It is
 * neither: it stays exactly as it was counted before the question existed.
 */
test('ignoring the question leaves the score exactly as it was', async () => {
  const { repo, scope } = setup();
  const { scanId, report } = await seed(repo, scope);

  const rebuilt = rebuildReport(repo.getScan(scope, scanId)!);

  assert.ok(rebuilt.awaitingAuthorship.length > 0);
  assert.equal(
    authorityOf(rebuilt).value,
    authorityOf(report as never).value,
    'a question nobody answered changed the number'
  );
});

/* --------------------------------------------------- what is kept, and why */

/**
 * Rule 16r, applied to the customer rather than a reviewer: the engine's
 * reading and the human's answer are different claims, and keeping both is
 * the only way to find out which mistakes the engine keeps making. The stored
 * evidence row is therefore untouched; the answer is applied when the report
 * is built.
 */
test('the engine reading survives beside the answer', async () => {
  const { repo, scope } = setup();
  const { scanId } = await seed(repo, scope);

  const target = rebuildReport(repo.getScan(scope, scanId)!).awaitingAuthorship[0];
  repo.recordAuthorshipDecision(scope, scanId, target.id, 'authored');

  const stored = repo.getEvidence(scope, scanId).find((e) => e.id === target.id)!;
  assert.equal(
    stored.authorship.createdBy,
    'third_party',
    'the customer answer was written over what the engine concluded'
  );

  const rebuilt = rebuildReport(repo.getScan(scope, scanId)!);
  const applied = rebuilt.evidence.find((e) => e.id === target.id)!;
  assert.equal(applied.authorship.createdBy, 'customer');
  assert.equal(applied.authorship.distribution, 'owned');
});

test('the answer is an audited event, not a preference', async () => {
  const { db, repo, scope } = setup();
  const { scanId } = await seed(repo, scope);

  const target = rebuildReport(repo.getScan(scope, scanId)!).awaitingAuthorship[0];
  repo.recordAuthorshipDecision(scope, scanId, target.id, 'authored');

  const events = listEvents(db, scope.accountId).filter((e) => e.action === 'authorship.decided');

  assert.equal(events.length, 1, 'an answer that moves a score was not logged');
  assert.equal(events[0].subjectId, target.id);
});

test('changing your mind overwrites the answer and logs both', async () => {
  const { db, repo, scope } = setup();
  const { scanId } = await seed(repo, scope);

  const target = rebuildReport(repo.getScan(scope, scanId)!).awaitingAuthorship[0];

  repo.recordAuthorshipDecision(scope, scanId, target.id, 'authored');
  repo.recordAuthorshipDecision(scope, scanId, target.id, 'not_authored');

  const decisions = repo.getAuthorshipDecisions(scope, scanId);
  assert.equal(decisions.length, 1, 'two answers are stored for one result');
  assert.equal(decisions[0].decision, 'not_authored');

  const events = listEvents(db, scope.accountId).filter((e) => e.action === 'authorship.decided');
  assert.equal(events.length, 2, 'the change of mind left no trace');
});

/* -------------------------------------------------------- the boundary */

test('an answer cannot be recorded against another account scan', async () => {
  const { repo, scope } = setup();
  const { scanId } = await seed(repo, scope);
  const target = rebuildReport(repo.getScan(scope, scanId)!).awaitingAuthorship[0];

  const other = repo.createAccount('someone-else@example.test');
  const intruder: AccountScope = { accountId: other.id, actor: 'customer' };

  assert.throws(
    () => repo.recordAuthorshipDecision(intruder, scanId, target.id, 'authored'),
    /Scan not found/,
    'another account wrote a decision onto this customer scan'
  );

  assert.deepEqual(
    repo.getAuthorshipDecisions(intruder, scanId),
    [],
    'another account can read this customer answers'
  );
});

test('an answer about evidence from another scan is refused', async () => {
  const { repo, scope } = setup();
  const { scanId } = await seed(repo, scope);

  assert.throws(
    () => repo.recordAuthorshipDecision(scope, scanId, 'ev_does_not_exist', 'authored'),
    /Evidence not found/
  );
});
