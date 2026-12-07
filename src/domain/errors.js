// Domain exceptions. Boundary classes catch these and show the message to the user.

class DomainError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DomainError';
  }
}

// DDR-2: thrown by Job.scheduleInstall() when the readiness checklist is incomplete.
class NotReadyException extends DomainError {
  constructor(missing) {
    super('This job is not ready to schedule. Still missing: ' + missing.join(', ') + '.');
    this.name = 'NotReadyException';
    this.missing = missing;
  }
}

// FR-35: a crew can only have one job per install date.
class CrewBookedException extends DomainError {
  constructor(crewName, date) {
    super(`${crewName} is already booked on ${date}.`);
    this.name = 'CrewBookedException';
  }
}

// UC-05 alternate flows: quote superseded / expired / already answered.
class QuoteRefusedException extends DomainError {
  constructor(reason, message) {
    super(message);
    this.name = 'QuoteRefusedException';
    this.reason = reason;
  }
}

// NFR-05: role does not allow this function.
class AccessDeniedException extends DomainError {
  constructor(role, permission) {
    super(`Your role (${role}) is not allowed to do this (${permission}).`);
    this.name = 'AccessDeniedException';
  }
}

module.exports = {
  DomainError,
  NotReadyException,
  CrewBookedException,
  QuoteRefusedException,
  AccessDeniedException,
};
