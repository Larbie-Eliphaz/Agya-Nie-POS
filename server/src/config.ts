import { z } from 'zod';

// Stop at startup if a setting is missing, instead of failing during a sale.
export const config = z
  .object({
    DATABASE_URL: z.string().startsWith('postgres'),
    PORT: z.coerce.number().int().positive().default(4000),
  })
  .parse(process.env);
