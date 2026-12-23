/** 保存先のキー（docs/rules/storage.md の一覧と同じ）。保存内容を直接確かめるテストだけが使う。 */
export const STORAGE_KEYS = {
  owner: "auth/owner.json",
  loginAttempts: "auth/login-attempts.json",
  pageDoc: "page/doc.json",
  answer: "page/answer.json",
  unlockAttempts: "page/unlock-attempts.json",
  media: (id: string) => `media/${id}`,
} as const;
