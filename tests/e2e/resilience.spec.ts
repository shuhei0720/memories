import type { Page } from "@playwright/test";
import { createPng } from "../support/synthetic-media";
import { expect, test } from "./fixtures";
import {
  addBgm,
  addPhotos,
  fillStory,
  logIn,
  newDevice,
  publish,
  readQr,
  section,
  setUpOwner,
  startViewing,
  tapForward,
  waitSaved,
} from "./helpers";

/**
 * 通信が切れる・応答が届かない・ファイルが届かない、といった当日に起こりうる壊れ方（NFR-004）。
 * 通信の失敗は、ブラウザの圏外の再現と、通信の切断で起こす（APIの応答の中身は作らない）。
 */

test.describe("閲覧中に電波が切れたとき", () => {
  test("圏外で答えても結びまで進み、電波が戻ると回答が記録される", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const path = await publish(page);

    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.goto(path);
    await startViewing(viewer);
    await expect(viewer.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible();

    await device.setOffline(true);
    await viewer.getByRole("button", { name: "はい", exact: true }).click({ timeout: 20_000 });
    await expect(viewer.getByRole("heading", { name: "テストの結び" })).toBeVisible();
    const record = viewer.getByTestId("finale-record");
    await expect(record).toContainText("「はい」", { timeout: 15_000 });
    await expect(record).toHaveAttribute("data-delivery", "waiting");
    await expect(viewer.getByText("電波がつながりしだい、この答えを記録します")).toBeVisible({ timeout: 10_000 });

    await device.setOffline(false);
    await expect(record).toHaveAttribute("data-delivery", "recorded", { timeout: 25_000 });
    await expect(viewer.getByText("電波がつながりしだい、この答えを記録します")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("answer-state")).toContainText("「はい」");
    await device.close();
  });

  test("圏外で答えたあとページを離れても、次に開いたときに回答が記録される", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const path = await publish(page);

    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.goto(path);
    await startViewing(viewer);
    await device.setOffline(true);
    await viewer.getByRole("button", { name: "いいえ", exact: true }).click({ timeout: 20_000 });
    await expect(viewer.getByTestId("finale-record")).toHaveAttribute("data-delivery", "waiting", { timeout: 15_000 });

    // 圏外のまま、ページを離れる（タブを閉じると圏外の再現まで外れてしまうので、同じタブで別の場所へ移る）
    await viewer.goto("about:blank");
    const before = await (await page.request.get("/api/answer")).json();
    expect(before.answer).toBeNull();

    // 電波が戻ってから開き直すと、何も操作しなくても控えから送られる
    await device.setOffline(false);
    await viewer.goto(path);
    await expect(viewer.getByRole("button", { name: "はじめる", exact: true })).toBeVisible();

    await expect
      .poll(async () => (await (await page.request.get("/api/answer")).json()).answer?.label ?? null, { timeout: 20_000 })
      .toBe("いいえ");
    await page.reload();
    await expect(page.getByTestId("answer-state")).toContainText("「いいえ」");
    await device.close();
  });

  test("写真の途中で電波が切れても、残りの写真をまとめて飛ばさず、電波が戻れば続きが出る", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await addPhotos(page, 12);
    await waitSaved(page);
    const path = await publish(page);

    // 写真をまだ1枚も受け取っていない、相手の端末で見る
    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.goto(path);
    await startViewing(viewer);
    const moments = viewer.getByTestId("moments");
    const shown = viewer.locator('.moment[data-active="true"]');
    await expect(shown).toHaveCount(1);

    // 圏外にする。この時点で取り寄せてあるのは、多くても表示中の写真の4枚先まで
    await device.setOffline(true);
    const offlineAt = Number(await moments.getAttribute("data-index"));

    // 5枚先（まだ届いていない写真）まで送る。圏外の間は、飛ばさずに、写真を取り直しながら待つ
    const retriedTwice = viewer.waitForRequest((request) => /\/media\/[a-z0-9]+\?retry=2$/.test(request.url()));
    await tapForward(viewer, 5);
    await expect(viewer.getByText("読み込んでいます…")).toBeVisible();
    const waitingAt = Number(await moments.getAttribute("data-index"));
    expect(waitingAt).toBeGreaterThanOrEqual(offlineAt + 5);
    await retriedTwice;
    await expect(moments).toHaveAttribute("data-index", String(waitingAt));
    await expect(viewer.getByRole("heading", { name: "テストの問いかけ？" })).toHaveCount(0);

    // 電波が戻ると、待っていた写真がそのまま出る
    await device.setOffline(false);
    await expect(shown).toHaveCount(1, { timeout: 5000 });
    await expect(moments).toHaveAttribute("data-index", String(waitingAt));
    await device.close();
  });
});

test.describe("BGMが届かないとき", () => {
  test("はじめたときに音楽を取れなくても、通信が戻ったあとの次のタップで流れはじめる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await addPhotos(page, 3);
    await addBgm(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const path = await publish(page);

    // 別の端末（音楽がまだ手元にない）で開く。音楽の取得だけが失敗する
    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.route("**/media/**", (route) =>
      route.request().resourceType() === "media" ? route.abort("connectionreset") : route.fallback(),
    );
    await viewer.goto(path);
    await startViewing(viewer);
    const stage = viewer.locator(".stage");
    const moments = viewer.getByTestId("moments");
    await expect(moments).toHaveAttribute("data-index", "0");
    await expect(stage).toHaveAttribute("data-bgm", "stopped");

    // 音楽がなくても写真は進む。通信が戻ったら、次のタップで流し直す
    await viewer.unroute("**/media/**");
    await tapForward(viewer, 1);
    await expect(stage).toHaveAttribute("data-bgm", "playing", { timeout: 15_000 });
    await device.close();
  });
});

test.describe("リハーサルの答えが端末に残ったとき", () => {
  test("送れないまま残った答えは、編集画面で気づいて消せる。消したあとは、本番の答えが記録される", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const path = await publish(page);

    // 編集者が自分の端末で通常のURLを開いてリハーサルし、圏外のまま答えてページを離れる
    await page.goto(path);
    await startViewing(page);
    await page.context().setOffline(true);
    await page.getByRole("button", { name: "はい", exact: true }).click({ timeout: 20_000 });
    await expect(page.getByTestId("finale-record")).toHaveAttribute("data-delivery", "waiting", { timeout: 15_000 });
    await page.goto("about:blank");
    await page.context().setOffline(false);

    // 編集画面は、記録がないことに加えて、この端末に答えが残っていることを知らせる
    await page.goto("/edit");
    await expect(page.getByTestId("answer-state")).toHaveText("まだ回答はありません");
    await expect(page.getByTestId("answer-leftover")).toBeVisible();
    await page.getByRole("button", { name: "この端末に残った答えを消す" }).click();
    await expect(page.getByTestId("answer-leftover")).toHaveCount(0);

    // 同じ端末で開き直しても、リハーサルの答え（はい）は送られず、あらためて選んだ答えが記録される
    await page.goto(path);
    await startViewing(page);
    await page.getByRole("button", { name: "いいえ", exact: true }).click({ timeout: 20_000 });
    await expect(page.getByTestId("finale-record")).toHaveAttribute("data-delivery", "recorded", { timeout: 15_000 });
    await expect(page.getByTestId("finale-record")).toContainText("「いいえ」");

    await page.goto("/edit");
    await expect(page.getByTestId("answer-state")).toContainText("「いいえ」");
    await expect(page.getByTestId("answer-leftover")).toHaveCount(0);
  });
});

test.describe("画面のファイルが届かないとき", () => {
  test("白い画面のままにせず、読み込み直しを案内する。読み込み直すと見られる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const path = await publish(page);

    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.route(/\/assets\/viewer-screen-[^/]+\.js$/, (route) => route.abort("connectionfailed"));
    await viewer.goto(path);
    await expect(viewer.getByText("読み込めませんでした")).toBeVisible({ timeout: 15_000 });

    await viewer.unroute(/\/assets\/viewer-screen-[^/]+\.js$/);
    await viewer.getByRole("button", { name: "もう一度読み込む" }).click();
    await expect(viewer.getByRole("button", { name: "はじめる", exact: true })).toBeVisible({ timeout: 15_000 });
    await device.close();
  });
});

test.describe("編集中に通信が乱れたとき", () => {
  test("URLの作り直しの応答が届かなくても、画面のURLとカードは実際のURLに合わせ直す。作り直しの途中は、カードを作れない", async ({
    page,
  }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    const make = publishing.getByRole("button", { name: "カードを作る" });
    const save = publishing.getByRole("button", { name: "カードを保存する" });
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });
    const old = (await page.getByTestId("share-url").innerText()).trim();
    await make.click();
    expect((await readQr(card)).text).toBe(old);

    // URLの作り直しを、サーバーには届くが応答が届かない状態にする。合図を出すまでは、送るのも止めておく
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/page/slug", async (route) => {
      await held;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await publishing.getByRole("button", { name: "URLを作り直す" }).click();
    await publishing.getByRole("button", { name: "作り直す", exact: true }).click();

    // 作り直しの途中は、古いURLのカードを作ることも保存することもできない
    await expect(make).toBeDisabled();
    await expect(save).toBeDisabled();
    release();

    // 応答は届かなかったが、サーバーでは作り直されている。画面を実際のURLに合わせ直し、前のカードは出したままにしない
    await expect(page.getByTestId("publish-message")).toContainText("いまの実際の状態を表示しています");
    await expect(page.getByTestId("share-url")).not.toHaveText(old);
    await expect(card).toHaveCount(0);
    const renewed = (await page.getByTestId("share-url").innerText()).trim();
    await make.click();
    expect((await readQr(card)).text).toBe(renewed);

    // 合わせ直したURLは、再読み込みしても同じ（サーバーの実際のURL）
    await page.reload();
    await expect(page.getByTestId("share-url")).toHaveText(renewed);
  });

  test("URLの作り直しの応答が届かず、状態の取り直しもできなかったら、作ってあるカードは出したままにしない", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    const make = publishing.getByRole("button", { name: "カードを作る" });
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });
    const old = (await page.getByTestId("share-url").innerText()).trim();
    await make.click();
    expect((await readQr(card)).text).toBe(old);

    // 作り直しはサーバーに届くが、応答が届かない。続く状態の取り直しも届かない（圏外になった）
    await page.route("**/api/page/slug", async (route) => {
      await route.fetch();
      await page.context().setOffline(true);
      await route.abort("connectionreset");
    });
    await publishing.getByRole("button", { name: "URLを作り直す" }).click();
    await publishing.getByRole("button", { name: "作り直す", exact: true }).click();

    // 画面のURLは古いままだが、そのURLのカードは出したままにせず、確かめられないことを知らせる
    await expect(page.getByTestId("publish-message")).toContainText("操作が反映されたか確かめられません");
    await expect(card).toHaveCount(0);
    await expect(publishing.getByRole("button", { name: "カードを保存する" })).toHaveCount(0);

    // 通信が戻ってからカードを作ると、実際のURL（作り直されたURL）に合わせ直して作る
    await page.context().setOffline(false);
    await make.click();
    await expect(page.getByTestId("share-url")).not.toHaveText(old);
    const renewed = (await page.getByTestId("share-url").innerText()).trim();
    expect((await readQr(card)).text).toBe(renewed);
  });

  test("カードを作るためにサーバーへ確かめているあいだは、公開まわりの操作ができない", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });

    // 確かめる通信（編集用のページの取得）を、合図を出すまで止めておく
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/page", async (route) => {
      await held;
      await route.continue();
    });
    await publishing.getByRole("button", { name: "カードを作る" }).click();
    await expect(publishing.getByText("カードを作っています…")).toBeVisible();
    await expect(publishing.getByRole("button", { name: "URLを作り直す" })).toBeDisabled();
    await expect(publishing.getByRole("button", { name: "非公開に戻す" })).toBeDisabled();
    await expect(publishing.getByRole("button", { name: "合言葉を保存" })).toBeDisabled();
    await expect(card).toHaveCount(0);

    // 確かめ終わると、カードができ、操作もまたできる
    release();
    await expect(card).toBeVisible();
    await expect(publishing.getByRole("button", { name: "URLを作り直す" })).toBeEnabled();
    await expect(publishing.getByText("カードを作っています…")).toHaveCount(0);
  });

  test("カードを作れなかったときは知らせ、もう一度押すと作れる（圏外のとき・画像にできなかったとき）", async ({ page }) => {
    // 画像にする処理（canvas の toBlob）を、合図のあいだだけ失敗させる
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, ...rest) {
        if ((window as unknown as { __failCard?: boolean }).__failCard) callback(null);
        else original.call(this, callback, ...rest);
      };
    });
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    const make = publishing.getByRole("button", { name: "カードを作る" });
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });
    const notice = page.getByTestId("card-notice");
    const url = (await page.getByTestId("share-url").innerText()).trim();

    // 圏外では、URLがいまも使えるかを確かめられないので、作らない
    await page.context().setOffline(true);
    await make.click();
    await expect(notice).toContainText("カードを作れませんでした");
    await expect(card).toHaveCount(0);
    await page.context().setOffline(false);

    // 通信が戻ってもう一度押すと作れ、知らせは消える
    await make.click();
    expect((await readQr(card)).text).toBe(url);
    await expect(notice).toHaveCount(0);

    // カードが出ているときに、同じ内容のまま圏外でもう一度押したら、前のカードは残さない
    // （URLがいまも使えるかを確かめられていないカードを、保存させない）
    await page.context().setOffline(true);
    await make.click();
    await expect(notice).toContainText("カードを作れませんでした");
    await expect(card).toHaveCount(0);
    await expect(publishing.getByRole("button", { name: "カードを保存する" })).toHaveCount(0);
    await page.context().setOffline(false);
    await make.click();
    expect((await readQr(card)).text).toBe(url);

    // 画像にできなかったときも、知らせる（一言を変えて、作り直す）
    await page.evaluate(() => {
      (window as unknown as { __failCard?: boolean }).__failCard = true;
    });
    await publishing.getByLabel("カードに添える一言").fill("テストの一言");
    await expect(card).toHaveCount(0);
    await make.click();
    await expect(notice).toContainText("カードを作れませんでした");
    await expect(card).toHaveCount(0);

    // もう一度押すと作れ、知らせは消える
    await page.evaluate(() => {
      (window as unknown as { __failCard?: boolean }).__failCard = false;
    });
    await make.click();
    expect((await readQr(card)).text).toBe(url);
    await expect(notice).toHaveCount(0);
  });

  test("保存の応答が届かなくても、続きを書いて保存でき、自分の保存と衝突したことにならない", async ({ page }) => {
    await setUpOwner(page);

    // 最初の保存だけ、サーバーには届くが応答が届かない状態にする
    let dropped = false;
    await page.route("**/api/page/content", async (route) => {
      if (dropped) return route.continue();
      dropped = true;
      await route.fetch();
      await route.abort("connectionreset");
    });

    await section(page, "はじまり").getByLabel("宛名").fill("一回目の宛名");
    await expect(page.getByTestId("save-state")).toHaveAttribute("data-state", "retrying", { timeout: 15_000 });
    await section(page, "はじまり").getByLabel("差出人").fill("二回目の差出人");

    await waitSaved(page);
    await expect(page.getByText("ほかの端末でこのページが更新されました")).toHaveCount(0);

    await page.reload();
    await expect(section(page, "はじまり").getByLabel("宛名")).toHaveValue("一回目の宛名");
    await expect(section(page, "はじまり").getByLabel("差出人")).toHaveValue("二回目の差出人");
  });

  test("写真を送っている間は、プレビューへ移れない（残りの写真が送られなくなるため）", async ({ page }) => {
    await setUpOwner(page);
    await page.route("**/api/media?*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });

    const preview = page.getByRole("button", { name: "プレビュー" });
    await expect(preview).toBeEnabled();
    await addPhotosWithoutWaiting(page);
    await expect(page.getByTestId("upload-state")).toBeVisible();
    await expect(preview).toBeDisabled();
    await expect(page.getByRole("button", { name: "ログアウト" })).toBeDisabled();

    await expect(page.getByTestId("moment-item")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("upload-state")).toHaveCount(0);
    await expect(preview).toBeEnabled();
  });

  test("上書きするとき、ほかの端末で削除された写真は外してから保存する", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await addPhotos(page, 2);
    await waitSaved(page);

    const device = await newDevice(browser, appUrl);
    const other = await device.newPage();
    await logIn(other);
    await expect(other.getByTestId("moment-item")).toHaveCount(2, { timeout: 20_000 });
    const removedSource = await other.getByTestId("moment-item").first().getByRole("img").getAttribute("src");

    // 先の端末で1枚目を削除する。保存のあと、写真の実体も消える
    const items = page.getByTestId("moment-item");
    await items.first().getByRole("button", { name: "削除" }).click();
    await items.first().getByRole("button", { name: "削除する" }).click();
    await waitSaved(page);
    await expect.poll(async () => (await page.request.get(removedSource ?? "")).status(), { timeout: 15_000 }).toBe(404);

    // 後の端末は、まだ2枚あるつもりで書き換える
    await other.getByTestId("moment-item").nth(1).getByLabel("一言").fill("後の端末で書いた一言");
    await other.getByRole("button", { name: "この端末の内容で上書きする" }).click({ timeout: 15_000 });
    await expect(other.getByTestId("editor-notice")).toContainText("ほかの端末で削除された写真・音楽（1件）");
    await waitSaved(other);
    await expect(other.getByTestId("moment-item")).toHaveCount(1);

    await page.reload();
    await expect(items).toHaveCount(1);
    await expect(items.first().getByLabel("一言")).toHaveValue("後の端末で書いた一言");
    await device.close();
  });

  test("上書きの確認が終わるまで「最新を読み込む」は押せない。確かめられなかった写真は外さない", async ({
    page,
    browser,
    appUrl,
  }) => {
    await setUpOwner(page);
    await addPhotos(page, 2);
    await waitSaved(page);

    const device = await newDevice(browser, appUrl);
    const other = await device.newPage();
    await logIn(other);
    await expect(other.getByTestId("moment-item")).toHaveCount(2, { timeout: 20_000 });

    // 先の端末が書き換えたあとで、後の端末も書き換える（保存がぶつかる）
    await page.getByTestId("moment-item").first().getByLabel("一言").fill("先の端末で書いた一言");
    await waitSaved(page);
    await other.getByTestId("moment-item").nth(1).getByLabel("一言").fill("後の端末で書いた一言");
    const overwrite = other.getByRole("button", { name: "この端末の内容で上書きする" });
    await expect(overwrite).toBeVisible({ timeout: 15_000 });

    // 写真があるかどうかの確認が、返ってこない
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await other.route("**/media/**", async (route) => {
      if (route.request().headers().range !== "bytes=0-0") return route.fallback();
      await held;
      await route.abort("connectionreset");
    });

    await overwrite.click();
    await expect(other.getByRole("button", { name: "確認しています…" })).toBeDisabled();
    await expect(other.getByRole("button", { name: "最新を読み込む" })).toBeDisabled();

    // 確認は失敗に終わる。確かめられなかった写真は外さずに、そのまま上書きする
    release();
    await waitSaved(other);
    await expect(other.getByTestId("moment-item")).toHaveCount(2);
    await expect(other.getByTestId("editor-notice")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("moment-item")).toHaveCount(2);
    await expect(page.getByTestId("moment-item").nth(1).getByLabel("一言")).toHaveValue("後の端末で書いた一言");
    await device.close();
  });
});

/** 合成の写真を1枚選ぶ（届くのを待たない）。 */
async function addPhotosWithoutWaiting(page: Page): Promise<void> {
  await page.getByTestId("photo-input").setInputFiles({
    name: "photo.png",
    mimeType: "image/png",
    buffer: createPng(640, 480, [200, 120, 90]),
  });
}
