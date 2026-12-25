/**
 * スペース（編集者1人・ページ1つのまとまり）のきまり。worker と web の両方が、この定義を使う。
 * 管理者のスペースはIDを持たない。メンバーのスペースは、サーバーが作る乱数のIDで区別する。
 */

export const SPACE_ID_LENGTH = 16;

/** メンバーのスペースのID。識別子であって秘密ではない（URLに載る）。 */
export const SPACE_ID_PATTERN = new RegExp(`^[a-z0-9]{${SPACE_ID_LENGTH}}$`);

export const INVITE_CODE_LENGTH = 22;

/** 招待コード。秘密値（1回だけ使える。サーバーにはハッシュだけを残す）。 */
export const INVITE_CODE_PATTERN = new RegExp(`^[a-z0-9]{${INVITE_CODE_LENGTH}}$`);

/**
 * 招待コードとして受け取る長さの上限。正しい形式より長く受ける
 * （形式の違うものも「使えない招待」として、正しくないコードと同じ応答にするため）。
 */
export const INVITE_INPUT_MAX_LENGTH = 200;

export const SPACE_LIMITS = {
  /** 招待できる人数。 */
  spaces: 30,
  /** 招待した人の名前（メモ）の文字数。 */
  label: 30,
  /** メンバーのスペース1つが保存できる写真・音楽の数。 */
  mediaObjects: 150,
  /**
   * メンバーのスペース1つが保存できる写真・音楽の、大きさの合計（バイト数）。
   * 上限いっぱいの人が30人いても 7.5GB で、保存先の無料枠（10GB）に収まる。
   */
  mediaBytes: 250 * 1024 * 1024,
} as const;
