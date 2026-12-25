/** 保存先のキー（docs/rules/storage.md の一覧と同じ）。保存内容を直接確かめるテストだけが使う。 */
export const STORAGE_KEYS = {
  owner: "auth/owner.json",
  loginAttempts: "auth/login-attempts.json",
  confirmAttempts: "auth/confirm-attempts.json",
  pageDoc: "page/doc.json",
  answer: "page/answer.json",
  unlockAttempts: "page/unlock-attempts.json",
  media: (id: string) => `media/${id}`,
} as const;

/** メンバーの台帳（所有機能: spaces）。 */
export const SPACES_REGISTRY_KEY = "admin/spaces.json";

/** メンバーのスペース1つぶんの保存物が入る前置き。 */
export const spacePrefix = (spaceId: string) => `spaces/${spaceId}/`;

/** メンバーのスペースの、内容（ページ・回答・メディア）のキー。 */
export const memberContentKeys = (spaceId: string) => ({
  pageDoc: `spaces/${spaceId}/c/page/doc.json`,
  answer: `spaces/${spaceId}/c/page/answer.json`,
  unlockAttempts: `spaces/${spaceId}/c/page/unlock-attempts.json`,
  media: (id: string) => `spaces/${spaceId}/c/media/${id}`,
});

/** メンバーのスペースの、認証情報のキー（世代ごと）。 */
export const memberAuthKeys = (spaceId: string, epoch: string) => ({
  owner: `spaces/${spaceId}/a/${epoch}/auth/owner.json`,
  loginAttempts: `spaces/${spaceId}/a/${epoch}/auth/login-attempts.json`,
});
