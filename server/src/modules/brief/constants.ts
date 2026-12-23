export const MAX_RISKS = 6;
export const MAX_REVIEW_FOCUS = 8;

/** NFR-1: instructions, answer format and facts together. */
export const INPUT_TOKEN_BUDGET = 8000;
export const TOKENS_PER_MESSAGE = 4;
/** The schema name and the tool description an adapter adds around the schema. */
export const ANSWER_FORMAT_TOKENS = 64;
export const MAX_TITLE_CHARS = 256;
export const ANSWER_SCHEMA_NAME = 'BriefAnswer';

export const ANSWER_MAX_TOKENS = 8000;
/** From the request: the model call ends, the save may still commit, the user gets an answer. */
export const MODEL_DEADLINE_MS = 85_000;
export const COMMIT_DEADLINE_MS = 88_000;
export const ANSWER_DEADLINE_MS = 90_000;

export const BRIEF_ERRORS = {
  brief_no_api_key: [500, 'No API key is configured for the Risk Brief model'],
  brief_invalid_answer: [502, 'The model did not give a usable answer'],
  brief_timeout: [504, 'The brief was not ready in time'],
  brief_provider_unavailable: [502, 'The model provider is unavailable'],
  brief_not_saved: [500, 'The brief could not be saved'],
  brief_in_progress: [409, 'A brief for this PR is already being generated'],
  brief_failed: [500, 'The brief could not be generated'],
} as const;
