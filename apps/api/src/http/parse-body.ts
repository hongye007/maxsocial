import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);

  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    const summary = issues
      .map((issue) => `${issue.path || 'body'}: ${issue.message}`)
      .join('; ');

    throw new BadRequestException({
      message: `Invalid request body. ${summary}`,
      issues
    });
  }

  return result.data;
}
