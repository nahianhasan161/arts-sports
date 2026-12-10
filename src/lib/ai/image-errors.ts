/** Why a drawing did not come. The API turns each into its own answer for the screen. */

/** The model would not take this picture (too big, unreadable). */
export class AiPictureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiPictureError";
  }
}

/** The AI's own filter stopped the drawing (seen with a national team's crest). Trying again does not help. */
export class AiFlaggedError extends Error {
  constructor() {
    super("The AI's filter does not allow this design.");
    this.name = "AiFlaggedError";
  }
}

/** The daily spending stop for paid models is reached. */
export class AiBudgetError extends Error {
  constructor() {
    super("Today's spending limit for paid AI is reached.");
    this.name = "AiBudgetError";
  }
}

/** The provider did not accept the key, or the account there has no credit left. */
export class AiAccountError extends Error {
  constructor() {
    super("The AI provider refused the key or the account has no credit.");
    this.name = "AiAccountError";
  }
}
