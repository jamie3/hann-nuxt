import { ReferralService } from './referral-service';
import { UserService } from './user-service';
import { ClinicalNoteService } from './clinical-note-service';
import { FileService } from './file-service';
import { ReferralRepository } from '../repository/referral-repository';
import { UserRepository } from '../repository/user-repository';
import { ClinicalNoteRepository } from '../repository/clinical-note-repository';
import { FileRepository } from '../repository/file-repository';
import { PasswordResetTokenRepository } from '../repository/password-reset-token-repository';
import { PasswordResetService } from './password-reset-service';
import { emailService } from './email-service';
import { assertPasswordNotBreached } from '../utils/breached-password';
import { recordAuthEvent } from '../utils/auth-audit';

import { TwoFactorRepository } from '../repository/two-factor-repository';
import { TwoFactorService } from './two-factor-service';
import { encrypt, decrypt } from '../utils/encryption';

/** DORMANT_ACCOUNT_DAYS (default 90; 0 turns it off). */
function dormantAfterDays(): number {
  const days = Number(process.env.DORMANT_ACCOUNT_DAYS ?? 90);
  return Number.isFinite(days) && days >= 0 ? days : 90;
}

// Service singletons
let referralService: ReferralService | null = null;
let userService: UserService | null = null;
let clinicalNoteService: ClinicalNoteService | null = null;
let fileService: FileService | null = null;

// Get or create ReferralService singleton
export function getReferralService(): ReferralService {
  if (!referralService) {
    const db = useDB();
    const referralRepository = new ReferralRepository(db);
    const fileRepository = new FileRepository(db);
    referralService = new ReferralService(referralRepository, fileRepository);
  }
  return referralService;
}

// Get or create UserService singleton
export function getUserService(): UserService {
  if (!userService) {
    const db = useDB();
    const userRepository = new UserRepository(db);
    userService = new UserService(userRepository, {
      notifier: { notify: (user, event) => emailService.sendSecurityNotice(user, event) },
      checkPassword: assertPasswordNotBreached,
      audit: (type, record) => recordAuthEvent(null, type, record),
      dormantAfterDays: dormantAfterDays(),
    });
  }
  return userService;
}

// Get or create ClinicalNoteService singleton
export function getClinicalNoteService(): ClinicalNoteService {
  if (!clinicalNoteService) {
    const db = useDB();
    const clinicalNoteRepository = new ClinicalNoteRepository(db);
    clinicalNoteService = new ClinicalNoteService(clinicalNoteRepository);
  }
  return clinicalNoteService;
}

// Get or create FileService singleton
export function getFileService(): FileService {
  if (!fileService) {
    const db = useDB();
    const fileRepository = new FileRepository(db);
    fileService = new FileService(fileRepository);
  }
  return fileService;
}

let passwordResetService: PasswordResetService | null = null;

// Get or create PasswordResetService singleton
export function getPasswordResetService(): PasswordResetService {
  if (!passwordResetService) {
    const db = useDB();
    passwordResetService = new PasswordResetService(
      new PasswordResetTokenRepository(db),
      new UserRepository(db),
      getUserService(),
      emailService
    );
  }
  return passwordResetService;
}

let twoFactorService: TwoFactorService | null = null;

/** Two-factor authentication (authenticator app codes and recovery codes). */
export function getTwoFactorService(): TwoFactorService {
  if (!twoFactorService) {
    const graceDays = Number(process.env.TWO_FACTOR_GRACE_DAYS);
    twoFactorService = new TwoFactorService(new TwoFactorRepository(useDB()), {
      encrypt,
      decrypt,
      notifier: { notify: (user, event) => emailService.sendSecurityNotice(user, event) },
      graceDays: Number.isFinite(graceDays) && graceDays >= 0 ? graceDays : 7,
    });
  }
  return twoFactorService;
}
