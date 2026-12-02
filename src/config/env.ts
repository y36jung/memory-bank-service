import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    PORT: z.coerce.number().default(3000),
    NODE_ENV: z.enum(['development', 'test', 'beta']).default('development'),
    DATABASE_URL: z.string().url(),
    QDRANT_URL: z.string().url(),
    QDRANT_API_KEY: z.string().optional(),
    REDIS_URL: z.string().url(),
    // 's3' (default) uses AWS S3 for all file storage. 'local' serves files
    // read-only from LOCAL_STORAGE_DIR (keyed by documents.storage_key) — used
    // for the demo deployment, whose fixed document set is committed to the repo.
    STORAGE_DRIVER: z.enum(['s3', 'local']).default('s3'),
    LOCAL_STORAGE_DIR: z.string().default('demo-files'),
    // Required only when STORAGE_DRIVER=s3 (enforced below).
    AWS_REGION: z.string().optional(),
    AWS_ACCESS_KEY_ID: z.string().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().optional(),
    S3_BUCKET_NAME: z.string().optional(),
    OPENAI_API_KEY: z.string().startsWith('sk-'),
    COHERE_API_KEY: z.string(),
    JWT_SECRET: z.string().min(32),
    REGISTRATION_SECRET: z.string().optional(),
    MAX_FILE_SIZE_BYTES: z.coerce.number().default(524_288_000),
    // Global (cross-visitor) daily cap on shared demo-account chat messages —
    // caps OpenAI spend regardless of how many concurrent demo devices there are.
    DEMO_DAILY_MESSAGE_LIMIT: z.coerce.number().default(200),
    MEDIA_EXTRACT_TIMEOUT_MS: z.coerce.number().default(600_000),
    VISION_TIMEOUT_MS: z.coerce.number().default(60_000),
    WHISPER_TIMEOUT_MS: z.coerce.number().default(120_000),
    FFMPEG_PATH: z.string().optional(),
  })
  .refine((val) => val.NODE_ENV !== 'beta' || (val.REGISTRATION_SECRET?.length ?? 0) > 0, {
    message: 'REGISTRATION_SECRET is required when NODE_ENV=beta',
    path: ['REGISTRATION_SECRET'],
  })
  .superRefine((val, ctx) => {
    if (val.STORAGE_DRIVER !== 's3') return;
    for (const key of [
      'AWS_REGION',
      'AWS_ACCESS_KEY_ID',
      'AWS_SECRET_ACCESS_KEY',
      'S3_BUCKET_NAME',
    ] as const) {
      if (!val[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${key} is required when STORAGE_DRIVER=s3`,
          path: [key],
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

let env: Env;

try {
  env = envSchema.parse(process.env);
} catch (err) {
  console.error('Fatal: invalid environment configuration.');
  if (err instanceof z.ZodError) {
    for (const issue of err.issues) {
      console.error(`  ${issue.path.join('.')}: ${issue.message}`);
    }
  } else {
    console.error(err);
  }
  process.exit(1);
}

export { env };
