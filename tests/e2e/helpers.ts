import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import jsQR from "jsqr";
import { createPng, createWav } from "../support/synthetic-media";
import { expect } from "./fixtures";

/** E2E 共通の操作。文言はすべて合成データ（docs/rules/testing.md）。 */

export const PASSWORD = "test-editor-password";

const COLORS: [number, number, number][] = [
  [200, 120, 90],
  [90, 140, 200],
  [120, 180, 110],
  [210, 190, 90],
];

/** 別の端末（Cookie を共有しないブラウザ）を開く。 */
export async function newDevice(browser: Browser, appUrl: string): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: appUrl,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
  });
}

/** 初期設定を済ませて編集画面を開く。 */
export async function setUpOwner(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("パスワード（8文字以上）").fill(PASSWORD);
  await page.getByLabel("パスワード（確認）").fill(PASSWORD);
  await page.getByRole("button", { name: "設定して編集をはじめる" }).click();
  await expect(page.getByRole("heading", { name: "特設ページの編集" })).toBeVisible({ timeout: 20_000 });
}

export async function logIn(page: Page, password = PASSWORD): Promise<void> {
  await page.goto("/");
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
}

/** 自動保存が済むまで待つ。 */
export async function waitSaved(page: Page): Promise<void> {
  await expect(page.getByTestId("save-state")).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
}

/** 合成の写真を count 枚追加する。 */
export async function addPhotos(page: Page, count: number): Promise<void> {
  const before = await page.getByTestId("moment-item").count();
  await page.getByTestId("photo-input").setInputFiles(
    Array.from({ length: count }, (_, index) => ({
      name: `photo-${index + 1}.png`,
      mimeType: "image/png",
      buffer: createPng(640, 480, COLORS[index % COLORS.length] ?? [128, 128, 128]),
    })),
  );
  await expect(page.getByTestId("moment-item")).toHaveCount(before + count, { timeout: 30_000 });
}

export async function addBgm(page: Page): Promise<void> {
  await page.getByTestId("bgm-input").setInputFiles({ name: "bgm.wav", mimeType: "audio/wav", buffer: createWav(1) });
  await expect(page.getByTestId("bgm-current")).toBeVisible({ timeout: 15_000 });
}

export function section(page: Page, name: string): Locator {
  return page.getByRole("region", { name });
}

/** 問いかけと結びまで入った、ひととおりの内容を入力する（写真・音楽は含まない）。 */
export async function fillStory(page: Page, options: { letter?: boolean } = {}): Promise<void> {
  const opening = section(page, "はじまり");
  await opening.getByLabel("宛名").fill("テスト宛名");
  await opening.getByLabel("差出人").fill("テスト差出人");
  await opening.getByLabel("タイトル", { exact: true }).fill("テストの題");
  if (options.letter !== false) {
    const letter = section(page, "手紙");
    await letter.getByLabel("本文").fill("テストの手紙の一段落目。\n\nテストの手紙の二段落目。");
    await letter.getByLabel("署名").fill("テスト署名");
  }
  const question = section(page, "問いかけ");
  await question.getByLabel("前置き").fill("テストの前置き");
  await question.getByLabel("問いかけ", { exact: true }).fill("テストの問いかけ？");
  await question.getByLabel("答えのボタン 1").fill("はい");
  await question.getByLabel("答えのボタン 2（なくてもよい）").fill("いいえ");
  const finale = section(page, "結び");
  await finale.getByLabel("タイトル").fill("テストの結び");
  await finale.getByLabel("メッセージ").fill("テストの結びの言葉");
}

export async function setPassphrase(page: Page, passphrase: string, hint = ""): Promise<void> {
  const publish = section(page, "公開");
  await publish.getByLabel(/合言葉/).first().fill(passphrase);
  if (hint) await publish.getByLabel("ヒント（合言葉の画面に表示）").fill(hint);
  await publish.getByRole("button", { name: "合言葉を保存" }).click();
  await expect(page.getByTestId("passphrase-state")).toHaveText("合言葉あり");
}

/** 公開して、相手に渡すURL（パス部分）を返す。 */
export async function publish(page: Page): Promise<string> {
  await section(page, "公開").getByRole("button", { name: "公開する" }).click();
  await expect(page.getByTestId("publish-state")).toHaveText("公開中");
  return sharePath(page);
}

export async function sharePath(page: Page): Promise<string> {
  const url = await page.getByTestId("share-url").innerText();
  return new URL(url.trim()).pathname;
}

/** 合言葉の画面を通る。 */
export async function unlock(page: Page, passphrase: string): Promise<void> {
  await page.getByLabel("ふたりの合言葉").fill(passphrase);
  await page.getByRole("button", { name: "ひらく" }).click();
}

export async function startViewing(page: Page): Promise<void> {
  await page.getByRole("button", { name: "はじめる", exact: true }).click();
}

/** 写真のムービーを、右側のタップで count 枚ぶん送る。 */
export async function tapForward(page: Page, count: number): Promise<void> {
  for (let index = 0; index < count; index++) {
    await page.getByTestId("moments").click({ position: { x: 300, y: 420 } });
  }
}

/**
 * 問いかけに答えて、結びが出るまで待つ。
 * 通常の閲覧では、サーバーに記録されるまで待つ（結びの表示は送信より先に出るため）。プレビューでは何も送られない。
 */
export async function answerQuestion(page: Page, label: string, options: { preview?: boolean } = {}): Promise<void> {
  await page.getByRole("button", { name: label, exact: true }).click({ timeout: 20_000 });
  const record = page.getByTestId("finale-record");
  await expect(record).toContainText(`「${label}」`, { timeout: 15_000 });
  await expect(record).toHaveAttribute("data-delivery", options.preview ? "none" : "recorded", { timeout: 15_000 });
}

/** 画像（img 要素）の実寸と、そこに写っているQRコードの中身を返す（読み取れなければ text は null）。 */
export async function readQr(image: Locator): Promise<{ width: number; height: number; text: string | null }> {
  const { width, height, pixels } = await image.evaluate(async (element) => {
    const img = element as HTMLImageElement;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas が使えない");
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const encoded = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.readAsDataURL(new Blob([data]));
    });
    return { width: canvas.width, height: canvas.height, pixels: encoded };
  });
  const data = new Uint8ClampedArray(Buffer.from(pixels, "base64"));
  return { width, height, text: jsQR(data, width, height)?.data ?? null };
}

/** 招待した人（メンバー）が決めるパスワード。 */
export const MEMBER_PASSWORD = "test-member-password";

/** 管理者の編集画面で招待リンクを作り、そのURL（# より後ろに招待コードが付いたもの）を返す。 */
export async function createInvite(page: Page, label: string): Promise<string> {
  const spaces = section(page, "招待");
  await spaces.getByLabel("名前（あなたにだけ見えるメモ）").fill(label);
  await spaces.getByRole("button", { name: "招待リンクを作る" }).click();
  return (await issuedInvite(page, label).getByTestId("invite-url").innerText()).trim();
}

/** 作ったばかりの招待リンクの欄（閉じるまで出ている）。 */
export function issuedInvite(page: Page, label: string): Locator {
  return page.getByTestId("invite-issued").filter({ hasText: `「${label}」への招待リンク` });
}

/** 招待リンクを開いて、パスワードを決め、編集画面に入る。 */
export async function joinAsMember(page: Page, inviteUrl: string, password = MEMBER_PASSWORD): Promise<void> {
  await page.goto(inviteUrl);
  await page.getByLabel("パスワード（8文字以上）").fill(password);
  await page.getByLabel("パスワード（確認）").fill(password);
  await page.getByRole("button", { name: "設定して編集をはじめる" }).click();
  await expect(page.getByRole("heading", { name: "特設ページの編集" })).toBeVisible({ timeout: 20_000 });
}

/** 招待した人の一覧の1件。 */
export function spaceItem(page: Page, label: string): Locator {
  return page.getByTestId("space-item").filter({ hasText: label });
}

/** 招待リンクの作り直し・削除の確認に、管理者のパスワードを入れて実行する。 */
export async function confirmWithPassword(item: Locator, button: "作り直す" | "削除する", password = PASSWORD): Promise<void> {
  await item.getByLabel("確認のため、あなたの編集用パスワード").fill(password);
  await item.getByRole("button", { name: button, exact: true }).click();
}
