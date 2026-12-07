// <<control>> AuthService (Design Class Model 3) — SIMULATED in this prototype.
// Sign-in is a role picker instead of email + password (FR-44 is simulated), but the
// permission check authorize(session, permission) is real and enforced on every
// protected route (NFR-05). Sessions end after 8 hours (NFR-17).

const crypto = require('crypto');
const { AccessDeniedException, DomainError } = require('../domain/errors');

// Role.permissions(): every role's rules in one place.
const ROLE_PERMISSIONS = {
  Estimator: ['estimate.view', 'estimate.edit', 'quote.send', 'pricebook.view'],
  OfficeManager: ['estimate.view', 'job.view', 'job.readiness', 'job.schedule', 'orders.view', 'pricebook.view'],
  LeadHand: ['job.package', 'job.closeout'],
};

const SESSION_HOURS = 8;

class AuthService {
  constructor({ staff }) {
    this.staff = staff;
    this.sessions = new Map();
  }

  static permissions(role) {
    return ROLE_PERMISSIONS[role] || [];
  }

  signIn(staffId) {
    const user = this.staff.findById(Number(staffId));
    if (!user) throw new DomainError('Unknown staff member.');
    const sid = crypto.randomBytes(16).toString('hex');
    const session = { sid, user, expiresAt: Date.now() + SESSION_HOURS * 3600 * 1000 };
    this.sessions.set(sid, session);
    return session;
  }

  getSession(sid) {
    const s = sid && this.sessions.get(sid);
    if (!s) return null;
    if (Date.now() > s.expiresAt) {
      this.sessions.delete(sid);
      return null;
    }
    return s;
  }

  signOutAll() {
    this.sessions.clear();
  }

  signOut(sid) {
    this.sessions.delete(sid);
  }

  can(session, permission) {
    return Boolean(session) && AuthService.permissions(session.user.role).includes(permission);
  }

  authorize(session, permission) {
    if (!this.can(session, permission)) throw new AccessDeniedException(session?.user.role || 'not signed in', permission);
  }
}

module.exports = { AuthService, ROLE_PERMISSIONS };
