/** すべてのAPIエラー応答の共通の形。付加情報（残り回数など）は error の中に並べる。 */
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    remainingAttempts?: number;
    retryAfterSec?: number;
    currentRevision?: number;
  };
};
