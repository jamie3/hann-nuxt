import { getUserService } from '../../service';
import { requireAdmin } from '../../utils/require-admin';
import { withErrorHandler } from '../../utils/error-handler';
import { lastActivityAt } from '../../service/user-service';
import { recordAuthEvent } from '../../utils/auth-audit';
import { UserRepository } from '../../repository/user-repository';

/**
 * Quote a CSV cell. Cells that a spreadsheet would treat as a formula are
 * prefixed with ' so opening the file can't run anything.
 */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

const DAY_MS = 86_400_000;

/**
 * Admin: everyone with an account, their roles, two-factor status and when
 * they last used it, as CSV for a periodic access review ("should each of
 * these people still have access?").
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);
    const now = Date.now();

    const users = await getUserService().getAllUsers();
    const rows = await new UserRepository(useDB()).findAll();
    const rowById = new Map(rows.map((r) => [String(r.id), r]));

    const header = [
      'Username',
      'Name',
      'Email',
      'Roles',
      'Status',
      'Two-factor',
      'Last login',
      'Days since last activity',
      'Created',
    ];
    const lines = users.map((u) => {
      const row = rowById.get(u.id);
      const lastActivity = row ? lastActivityAt(row) : null;
      return [
        u.username,
        u.name,
        u.email,
        u.roles.join(' '),
        u.disabled ? 'Disabled' : u.locked ? 'Locked' : 'Active',
        u.two_factor_enabled ? 'On' : 'Off',
        u.last_login_at ?? 'Never',
        lastActivity ? Math.floor((now - lastActivity.getTime()) / DAY_MS) : '',
        u.created_at,
      ]
        .map(csvCell)
        .join(',');
    });

    recordAuthEvent(event, 'access_review.exported', { actorId: admin.id });

    const date = new Date(now).toISOString().slice(0, 10);
    setResponseHeader(event, 'Content-Type', 'text/csv; charset=utf-8');
    setResponseHeader(
      event,
      'Content-Disposition',
      `attachment; filename="access-review-${date}.csv"`
    );
    setResponseHeader(event, 'Cache-Control', 'no-store');
    return [header.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n';
  }, 'Access review export')
);
