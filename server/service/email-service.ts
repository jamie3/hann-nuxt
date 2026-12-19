import * as postmark from 'postmark';
import { ReferralEmailRepository } from '../repository/referral-email-repository';
import { useDB } from '../utils/db';
import { env } from '../utils/env';
import { logger } from '../lib/logger';
import { renderEmailTemplate } from '../utils/email-templates';
import type { SecurityEvent } from './user-service';

/** Subject and body text for a security notice email. */
export function describeSecurityEvent(event: SecurityEvent): { subject: string; message: string } {
  switch (event.kind) {
    case 'password-changed':
      return {
        subject: 'Your password was changed',
        message:
          'The password for your account was just changed. You have been signed out on your other devices.',
      };
    case 'password-reset':
      return {
        subject: 'Your password was reset',
        message:
          'The password for your account was just reset using a password reset link. You have been signed out everywhere.',
      };
    case 'password-set-by-admin':
      return {
        subject: 'An administrator set a temporary password',
        message:
          'An administrator set a temporary password for your account. You will be asked to choose a new password when you next log in.',
      };
    case 'account-locked':
      return {
        subject: 'Your account was locked',
        message:
          "Your account was locked after several failed login attempts. It unlocks automatically in 15 minutes. If you didn't make these attempts, someone may be trying to guess your password: consider resetting it.",
      };
    case 'two-factor-enabled':
      return {
        subject: 'Two-factor authentication turned on',
        message:
          'Two-factor authentication was turned on for your account. You will need a code from your authenticator app each time you log in.',
      };
    case 'two-factor-reset':
      return {
        subject: 'Two-factor authentication was reset',
        message:
          'An administrator reset two-factor authentication for your account and you have been signed out. You will be asked to set it up again when you next log in.',
      };
    case 'recovery-code-used':
      return {
        subject: 'A recovery code was used to log in',
        message: `A recovery code was used instead of your authenticator app to log in to your account. You have ${event.remaining} recovery code${event.remaining === 1 ? '' : 's'} left; you can create new ones from your profile.`,
      };
    case 'recovery-codes-regenerated':
      return {
        subject: 'New recovery codes were created',
        message:
          'New two-factor recovery codes were created for your account. Your old recovery codes no longer work.',
      };
    case 'email-changed':
      return {
        subject: 'Your email address was changed',
        message: event.newEmail
          ? `The email address on your account was changed to ${event.newEmail}.`
          : 'The email address on your account was removed.',
      };
  }
}

export class EmailService {
  private client: postmark.ServerClient | null = null;

  constructor() {
    if (env.POSTMARK_SERVER_API_TOKEN) {
      this.client = new postmark.ServerClient(env.POSTMARK_SERVER_API_TOKEN);
    } else {
      logger.warn('POSTMARK_SERVER_API_TOKEN not configured. Email sending will be disabled.');
    }
  }

  async sendReferralNotification(
    referral: any,
    referralType: string,
    pdfBuffer: Buffer,
    pdfFileId: number
  ): Promise<void> {
    if (!this.client) {
      logger.warn('Postmark client not initialized. Skipping email.');
      return;
    }

    const fromEmail = env.EMAIL_FROM;
    const toEmail = env.EMAIL_TO;

    const db = useDB();
    const emailRepository = new ReferralEmailRepository(db);

    // Send email with PDF attachment to admin
    try {
      const tag = 'referral-notification';
      const subject = `${referralType} Referral`;

      // Render email template with referral data
      const emailContent = await renderEmailTemplate('new-referral', {
        first_name: referral.first_name,
        last_name: referral.last_name,
        referral_date: referral.referred_at
          ? new Date(referral.referred_at).toLocaleDateString()
          : new Date().toLocaleDateString(),
        referral_id: referral.id,
      });

      const response = await this.client.sendEmail({
        From: fromEmail,
        To: toEmail,
        Subject: subject,
        MessageStream: 'outbound',
        HtmlBody: emailContent,
        Attachments: [
          {
            ContentID: 'referral.pdf',
            Content: pdfBuffer.toString('base64'),
            Name: 'referral.pdf',
            ContentType: 'application/pdf',
          },
        ],
        Tag: tag,
      });

      logger.info('Referral notification email sent via Postmark', {
        messageId: response.MessageID,
      });

      // Log the email to database
      await emailRepository.create({
        referral_id: parseInt(referral.id),
        from_email: fromEmail,
        recipient_email: toEmail,
        message_id: response.MessageID,
        status: 'sent',
        tag,
        subject,
        email_content: emailContent,
        file_id: pdfFileId,
      });
    } catch (error) {
      logger.error('Error sending notification email via Postmark', { error });
      throw error;
    }

    // Send confirmation email to client if email is provided
    if (referral.email) {
      try {
        const tag = 'referral-confirmation';
        const subject = `${referralType} Referral Confirmation`;

        // Render confirmation template
        const confirmationContent = await renderEmailTemplate('referral-confirmation', {
          year: new Date().getFullYear(),
        });

        const clientResponse = await this.client.sendEmail({
          From: fromEmail,
          To: referral.email,
          Subject: subject,
          MessageStream: 'outbound',
          HtmlBody: confirmationContent,
          Tag: tag,
        });

        logger.info('Referral confirmation email sent to client', {
          messageId: clientResponse.MessageID,
        });

        // Log the client confirmation email to database
        await emailRepository.create({
          referral_id: parseInt(referral.id),
          from_email: fromEmail,
          recipient_email: referral.email,
          message_id: clientResponse.MessageID,
          status: 'sent',
          tag,
          subject,
          email_content: confirmationContent,
          file_id: null, // Confirmation email doesn't include PDF
        });
      } catch (error) {
        logger.error('Error sending confirmation email via Postmark', { error });
        // Don't throw here - main notification was successful
      }
    }
  }

  /**
   * Send a payment link to a client via email
   */
  async sendPaymentLink(
    referral: any,
    recipientEmail: string,
    paymentUrl: string,
    expiresAt: Date
  ): Promise<void> {
    if (!this.client) {
      throw new Error('Postmark client not initialized. Email sending is disabled.');
    }

    const fromEmail = env.EMAIL_FROM;
    const db = useDB();
    const emailRepository = new ReferralEmailRepository(db);

    try {
      const tag = 'payment-link';
      const subject = 'Payment Information Required';

      const expiresAtFormatted = expiresAt.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

      const emailContent = await renderEmailTemplate('payment-link', {
        first_name: referral.first_name,
        payment_url: paymentUrl,
        expires_at: expiresAtFormatted,
      });

      const response = await this.client.sendEmail({
        From: fromEmail,
        To: recipientEmail,
        Subject: subject,
        MessageStream: 'outbound',
        HtmlBody: emailContent,
        Tag: tag,
      });

      logger.info('Payment link email sent via Postmark', {
        messageId: response.MessageID,
        recipient: recipientEmail,
        referralId: referral.id,
      });

      // Log the email to database
      await emailRepository.create({
        referral_id: parseInt(referral.id),
        from_email: fromEmail,
        recipient_email: recipientEmail,
        message_id: response.MessageID,
        status: 'sent',
        tag,
        subject,
        email_content: emailContent,
        file_id: null,
      });
    } catch (error) {
      logger.error('Error sending payment link email via Postmark', { error });
      throw error;
    }
  }

  /**
   * Send a "forgot password" link to a staff user. Not logged to
   * referral_email (it isn't about a referral), and the link is never logged.
   */
  async sendPasswordReset(params: {
    to: string;
    name: string | null;
    username: string;
    resetUrl: string;
    expiresAt: Date;
  }): Promise<void> {
    if (!this.client) {
      throw new Error('Postmark client not initialized. Email sending is disabled.');
    }

    const htmlBody = await renderEmailTemplate('password-reset', {
      name: params.name || params.username,
      username: params.username,
      reset_url: params.resetUrl,
      expires_in: '1 hour',
    });

    const response = await this.client.sendEmail({
      From: env.EMAIL_FROM,
      To: params.to,
      Subject: 'Reset your password',
      MessageStream: 'outbound',
      HtmlBody: htmlBody,
      Tag: 'password-reset',
      TrackLinks: postmark.Models.LinkTrackingOptions.None,
    });

    logger.info('Password reset email sent via Postmark', { messageId: response.MessageID });
  }

  /**
   * Tell a staff user about a security event on their account (password
   * changed, account locked, ...). Not logged to referral_email.
   */
  async sendSecurityNotice(
    user: { email: string | null; name: string | null; username: string },
    event: SecurityEvent
  ): Promise<void> {
    if (!this.client || !user.email) return;

    const { subject, message } = describeSecurityEvent(event);
    const htmlBody = await renderEmailTemplate('security-notice', {
      heading: subject,
      message,
      name: user.name || user.username,
      username: user.username,
    });

    const response = await this.client.sendEmail({
      From: env.EMAIL_FROM,
      To: user.email,
      Subject: subject,
      MessageStream: 'outbound',
      HtmlBody: htmlBody,
      Tag: `security-${event.kind}`,
      TrackLinks: postmark.Models.LinkTrackingOptions.None,
    });

    logger.info('Security notice sent', { kind: event.kind, messageId: response.MessageID });
  }

  /**
   * Send a custom (template-generated) email to a recipient and log it.
   * Used by the manual "generate email" flow on the referral page.
   */
  async sendCustomEmail(params: {
    referral: any;
    recipientEmail: string;
    subject: string;
    htmlBody: string;
    templateId?: number | null;
    createdBy?: number | null;
  }): Promise<{ messageId: string }> {
    if (!this.client) {
      throw new Error('Postmark client not initialized. Email sending is disabled.');
    }

    const fromEmail = env.EMAIL_FROM;
    const db = useDB();
    const emailRepository = new ReferralEmailRepository(db);
    const tag = 'custom-email';

    try {
      const response = await this.client.sendEmail({
        From: fromEmail,
        To: params.recipientEmail,
        Subject: params.subject,
        MessageStream: 'outbound',
        HtmlBody: params.htmlBody,
        Tag: tag,
      });

      logger.info('Custom email sent via Postmark', {
        messageId: response.MessageID,
        recipient: params.recipientEmail,
        referralId: params.referral.id,
      });

      await emailRepository.create({
        referral_id: parseInt(params.referral.id),
        from_email: fromEmail,
        recipient_email: params.recipientEmail,
        message_id: response.MessageID,
        status: 'sent',
        tag,
        subject: params.subject,
        email_content: params.htmlBody,
        template_id: params.templateId ?? null,
        created_by: params.createdBy ?? null,
        sent_at: new Date(),
        file_id: null,
      });

      return { messageId: response.MessageID };
    } catch (error) {
      logger.error('Error sending custom email via Postmark', { error });
      throw error;
    }
  }

  /**
   * Resend referral PDF to a specific email address
   */
  async resendReferralPDF(
    referral: any,
    referralType: string,
    pdfBuffer: Buffer,
    recipientEmail: string
  ): Promise<void> {
    if (!this.client) {
      throw new Error('Postmark client not initialized. Skipping email.');
    }

    const fromEmail = env.EMAIL_FROM;
    const db = useDB();
    const emailRepository = new ReferralEmailRepository(db);

    try {
      const tag = 'referral-resend';
      // Use a simple hardcoded subject for now to debug
      const subject = `${referralType} Referral`;

      // Validate parameters
      logger.info('Preparing to resend referral PDF', {
        referralId: referral.id,
        referralType,
        subject,
        subjectLength: subject.length,
        recipientEmail,
        pdfBufferLength: pdfBuffer.length,
      });

      // Validate subject length (should never hit this but just in case)
      if (subject.length > 2000) {
        throw new Error(`Subject too long: ${subject.length} characters`);
      }

      // Render email template with referral data
      const emailContent = await renderEmailTemplate('new-referral', {
        first_name: referral.first_name,
        last_name: referral.last_name,
        referral_date: referral.referred_at
          ? new Date(referral.referred_at).toLocaleDateString()
          : new Date().toLocaleDateString(),
        referral_id: referral.id,
      });

      // Log the email data right before sending
      logger.info('Sending email via Postmark', {
        from: fromEmail,
        to: recipientEmail,
        subject,
        subjectType: typeof subject,
        contentLength: emailContent?.length || 0,
      });

      const response = await this.client.sendEmail({
        From: fromEmail,
        To: recipientEmail,
        Subject: subject,
        MessageStream: 'outbound',
        HtmlBody: emailContent,
        Attachments: [
          {
            ContentID: 'referral.pdf',
            Content: pdfBuffer.toString('base64'),
            Name: 'referral.pdf',
            ContentType: 'application/pdf',
          },
        ],
        Tag: tag,
      });

      logger.info('Referral PDF resent via Postmark', {
        messageId: response.MessageID,
        recipient: recipientEmail,
      });

      // Log the email to database
      await emailRepository.create({
        referral_id: parseInt(referral.id),
        from_email: fromEmail,
        recipient_email: recipientEmail,
        message_id: response.MessageID,
        status: 'sent',
        tag,
        subject,
        email_content: emailContent,
        file_id: null, // For resend, we don't link to a specific file record
      });
    } catch (error) {
      logger.error('Error resending PDF email via Postmark', { error });
      throw error;
    }
  }
}

export const emailService = new EmailService();
