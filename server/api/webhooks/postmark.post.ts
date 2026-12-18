import { timingSafeEqual } from 'crypto';
import { ReferralEmailRepository } from '~/server/repository/referral-email-repository';
import { useDB } from '~/server/utils/db';
import { env } from '~/server/utils/env';
import { logger } from '~/server/lib/logger';

/**
 * Constant-time comparison of the provided webhook key against the configured
 * one. Fails closed when no key is configured.
 */
function isValidApiKey(provided: string | undefined, expected: string | undefined): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Postmark Webhook Handler
 * Handles delivery, bounce, spam complaint, open, and click events
 *
 * Webhook types:
 * - Delivery: Email successfully delivered
 * - Bounce: Email bounced
 * - SpamComplaint: Recipient marked as spam
 * - Open: Recipient opened email
 * - Click: Recipient clicked link in email
 */
export default defineEventHandler(async (event) => {
  // Skip CSRF check for webhooks
  event.context.skipCsrf = true;

  try {
    // Verify API key from header (case-insensitive)
    const apiKey = getHeader(event, 'apikey') || getHeader(event, 'ApiKey');

    logger.info('Postmark webhook received', {
      hasApiKey: !!apiKey,
      expectedKeyConfigured: !!env.POSTMARK_WEBHOOK_API_KEY,
    });

    if (!isValidApiKey(apiKey, env.POSTMARK_WEBHOOK_API_KEY)) {
      logger.warn('Invalid or missing API key in Postmark webhook request', {
        hasApiKey: !!apiKey,
        expectedKeyConfigured: !!env.POSTMARK_WEBHOOK_API_KEY,
      });
      throw createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
      });
    }

    const body = await readBody(event);

    const { RecordType, MessageID, Recipient, Tag, DeliveredAt, BouncedAt, Details, Metadata } =
      body;

    if (!MessageID) {
      logger.error('Postmark webhook received without MessageID');
      return { success: false, message: 'MessageID is required' };
    }

    const db = useDB();
    const emailRepository = new ReferralEmailRepository(db);

    // Find existing email record
    let existingEmail = await emailRepository.findByMessageId(MessageID);

    // If no record exists, create one
    if (!existingEmail) {
      logger.info(`No email record found for MessageID: ${MessageID}, creating new record`);

      // Try to extract referral_id from metadata or use 0 as placeholder
      const referralId = Metadata?.referral_id || 0;

      const newEmailData: any = {
        referral_id: referralId,
        from_email: body.From || 'unknown@example.com',
        recipient_email: Recipient || 'unknown@example.com',
        message_id: MessageID,
        status: 'sent',
        record_type: RecordType,
        tag: Tag || null,
        metadata: Metadata || null,
      };

      existingEmail = await emailRepository.create(newEmailData);
      logger.info(`Created email record for MessageID: ${MessageID}`);
    }

    // Prepare update data based on webhook type
    const updateData: any = {
      record_type: RecordType,
      details: Details || existingEmail.details,
    };

    // Update status and timestamps based on webhook type
    switch (RecordType) {
      case 'Delivery':
        updateData.status = 'delivered';
        updateData.delivered_at = DeliveredAt ? new Date(DeliveredAt) : new Date();
        updateData.webhook_data = { OS: body.OS, Client: body.Client, Geo: body.Geo };
        break;

      case 'Bounce':
      case 'SpamComplaint':
        updateData.status = RecordType === 'Bounce' ? 'bounced' : 'spam_complaint';
        updateData.bounced_at = BouncedAt ? new Date(BouncedAt) : new Date();
        if (RecordType === 'SpamComplaint') {
          updateData.spam_complaint_at = new Date();
        }
        updateData.bounce_type = body.Type || null;
        updateData.bounce_description = body.Description || null;
        updateData.webhook_data = {
          Inactive: body.Inactive,
          CanActivate: body.CanActivate,
          Subject: body.Subject,
          Content: body.Content,
        };
        break;

      case 'Open':
        // Only update if not already in a final state
        if (existingEmail.status !== 'bounced' && existingEmail.status !== 'spam_complaint') {
          updateData.status = 'opened';
        }
        updateData.opened_at = body.ReceivedAt ? new Date(body.ReceivedAt) : new Date();
        updateData.platform = body.Platform || null;
        updateData.user_agent = body.UserAgent || null;
        updateData.first_open = body.FirstOpen || false;
        updateData.webhook_data = {
          OS: body.OS,
          Client: body.Client,
          Geo: body.Geo,
          ReadSeconds: body.ReadSeconds,
        };
        break;

      case 'Click':
        // Only update if not already in a final state
        if (existingEmail.status !== 'bounced' && existingEmail.status !== 'spam_complaint') {
          updateData.status = 'clicked';
        }
        updateData.clicked_at = body.ReceivedAt ? new Date(body.ReceivedAt) : new Date();
        updateData.platform = body.Platform || null;
        updateData.user_agent = body.UserAgent || null;
        updateData.click_location = body.ClickLocation || null;
        updateData.original_link = body.OriginalLink || null;
        updateData.webhook_data = {
          OS: body.OS,
          Client: body.Client,
          Geo: body.Geo,
        };
        break;

      case 'SubscriptionChange':
        updateData.webhook_data = {
          ChangedAt: body.ChangedAt,
          Origin: body.Origin,
          SuppressSending: body.SuppressSending,
          SuppressionReason: body.SuppressionReason,
        };
        break;

      default:
        logger.info(`Unknown Postmark webhook type: ${RecordType}`);
    }

    // Update the email record
    await emailRepository.updateFromWebhook(MessageID, updateData);

    logger.info(`Processed Postmark ${RecordType} webhook`, { messageId: MessageID });

    return {
      success: true,
      message: `${RecordType} webhook processed successfully`,
    };
  } catch (error: any) {
    if (error?.statusCode === 401) {
      throw error;
    }

    logger.error('Error processing Postmark webhook', { error: error.message });

    // Return 200 to prevent Postmark from retrying
    return {
      success: false,
      message: error.message || 'Failed to process webhook',
    };
  }
});
