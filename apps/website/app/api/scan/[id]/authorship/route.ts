/**
 * POST /api/scan/[id]/authorship — the customer says whose words a result is.
 *
 * The sibling of the identity decision route, and the same mechanics: the
 * scope comes from the cookie, the repository re-checks ownership, the answer
 * is logged, and the rescore writes a new snapshot with its reason rather
 * than amending the old one.
 *
 * What is different is the direction of the effect. Confirming that a guest
 * column or a podcast appearance is your own work takes it out of Source
 * Authority, so an honest answer lowers the customer's own score. The reason
 * to record it anyway is the reason rule 9 exists: a number that only moves
 * in the flattering direction is not a measurement. The reason to write the
 * snapshot with a stated reason is so the drop is distinguishable from a
 * methodology change six months later. See OQ-25.
 */
import { NextRequest, NextResponse } from 'next/server';
import { rebuildReport } from '@rep/persistence';
import { store } from '../../../../../src/server/db.ts';
import { currentScope } from '../../../../../src/server/session.ts';

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const scope = await currentScope();
  if (!scope) return NextResponse.json({ error: 'No session.' }, { status: 401 });

  const { id } = await ctx.params;

  let body: { evidenceId?: unknown; decision?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }

  const evidenceId = typeof body.evidenceId === 'string' ? body.evidenceId : null;

  /**
   * Only the two answers. There is no third value meaning "not sure", on
   * purpose: an unanswered record is already that, and it is already counted,
   * so a button for it would record a non-answer as a decision.
   */
  const decision =
    body.decision === 'authored' || body.decision === 'not_authored' ? body.decision : null;

  if (!evidenceId || !decision) {
    return NextResponse.json(
      { error: 'Provide evidenceId and a decision of "authored" or "not_authored".' },
      { status: 400 }
    );
  }

  const { repo, review } = store();

  try {
    repo.recordAuthorshipDecision(scope, id, evidenceId, decision);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }

  const scan = repo.getScan(scope, id)!;
  const rebuilt = rebuildReport(scan, {
    reviews: review.decisionsFor(scan.id),
    websiteChecks: scan.identity.websiteUrl
      ? [
          { key: 'https', passed: true },
          { key: 'title', passed: true },
          { key: 'meta_description', passed: false },
          { key: 'structured_data', passed: true },
        ]
      : undefined,
  });

  /**
   * Written for both answers, including the one that changes nothing.
   *
   * A "somebody else wrote it" answer leaves every number where it was, and a
   * snapshot recording that the score did not move is still worth having: it
   * is the difference between a figure nobody has questioned and one the
   * customer has been asked about and stood behind.
   */
  const reason = `customer marked ${evidenceId} ${decision}`;
  repo.savePresence(scope, id, rebuilt.presence, reason);
  repo.saveRisk(scope, id, rebuilt.risk, reason);

  return NextResponse.json({ status: 'recorded', scanId: id }, { status: 200 });
}
