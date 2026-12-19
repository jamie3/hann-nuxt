import { z } from 'zod';
import { recordAuthEvent } from '~/server/utils/auth-audit';
import { getUserService } from '~/server/service';
import { requireAdmin } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';
import { passwordSchema } from '~/utils/passwordPolicy';

const bodySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(255),
  email: z.email('Invalid email address').max(255),
  // Temporary password: the user must change it at first login
  password: passwordSchema,
});

export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: parsed.error.issues[0].message });
    }

    try {
      // The service hashes the password; hashing it here as well (as this
      // route used to) stored a hash of a hash, so new users couldn't log in.
      const user = await getUserService().createUser(parsed.data, { mustChangePassword: true });

      logger.info('User created', { userId: user.id, by: admin.id });
      recordAuthEvent(event, 'user.created', {
        userId: user.id,
        actorId: admin.id,
        username: user.username,
      });

      return {
        success: true,
        message: 'User created successfully',
        user: { id: user.id, username: user.username, name: user.name, email: user.email },
      };
    } catch (error: any) {
      if (error?.code === '23505') {
        throw createError({ statusCode: 409, message: 'Username or email already exists' });
      }
      throw error;
    }
  }, 'Create user')
);
