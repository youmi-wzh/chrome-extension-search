import { z } from 'zod';

export const MAX_TEXT = 2_000_000;
export const MAX_MATCHES = 5_000;
export const MAX_NODES = 40_000;
export const MAX_QUERY = 1_000;
export const optionsSchema = z.object({
  query: z.string().max(MAX_QUERY), regex: z.boolean(), caseSensitive: z.boolean()
}).strict();
export type Options = z.infer<typeof optionsSchema>;
export const searchSchema = z.object({
  type: z.literal('search'), id: z.number().int().nonnegative(),
  text: z.string().max(MAX_TEXT), options: optionsSchema
}).strict();
export const resultSchema = z.object({
  type: z.literal('result'), id: z.number().int().nonnegative(),
  matches: z.array(z.tuple([z.number().int().nonnegative().max(MAX_TEXT), z.number().int().positive().max(MAX_TEXT)])).max(MAX_MATCHES),
  limited: z.boolean(), zeroLength: z.boolean(),
  error: z.enum(['syntax', 'timeout', 'engine']).optional()
}).strict();
export const readySchema = z.object({ type: z.literal('ready') }).strict();
export const pageMessageSchema = z.union([searchSchema, z.object({ type: z.literal('cancel') }).strict(), z.object({ type: z.literal('ping') }).strict()]);
export const engineMessageSchema = z.union([resultSchema, readySchema]);
export type SearchRequest = z.infer<typeof searchSchema>;
export type SearchResult = z.infer<typeof resultSchema>;
