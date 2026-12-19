import { describe, it, expect } from 'vitest';
import { evaluateSession } from '../../../server/utils/session-auth';

const row = {
  id: 7,
  disabled: false,
  is_deleted: false,
  session_version: 3,
  must_change_password: false,
};
const session = { user: { id: '7' }, secure: { sessionVersion: 3 } };

describe('evaluateSession', () => {
  it('accepts a session whose version matches', () => {
    expect(evaluateSession(session, row)).toEqual({
      status: 'ok',
      user: { id: 7, mustChangePassword: false },
    });
  });

  it('treats a missing session as anonymous', () => {
    expect(evaluateSession({}, row).status).toBe('anonymous');
    expect(evaluateSession(null, row).status).toBe('anonymous');
  });

  it('revokes after the version is bumped (password/role change)', () => {
    expect(evaluateSession(session, { ...row, session_version: 4 }).status).toBe('revoked');
  });

  it('revokes sessions issued before versions existed', () => {
    expect(evaluateSession({ user: { id: '7' } }, row).status).toBe('revoked');
  });

  it('revokes disabled, deleted and missing users', () => {
    expect(evaluateSession(session, { ...row, disabled: true }).status).toBe('revoked');
    expect(evaluateSession(session, { ...row, is_deleted: true }).status).toBe('revoked');
    expect(evaluateSession(session, undefined).status).toBe('revoked');
  });

  it('reports a pending password change', () => {
    const result = evaluateSession(session, { ...row, must_change_password: true });
    expect(result).toMatchObject({ status: 'ok', user: { mustChangePassword: true } });
  });
});
