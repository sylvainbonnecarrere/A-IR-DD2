import { z } from 'zod';

export const TRIGGER_TIMEZONE = 'UTC' as const;

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export const IanaTimezoneSchema = z.string().trim().min(1).max(100).refine(isValidTimezone, 'invalid IANA timezone');

export const WorkflowTriggerTimezoneSchema = IanaTimezoneSchema.default(TRIGGER_TIMEZONE);
