import { expect, test } from "./fixtures";
import { fillStory, logIn, newDevice, PASSWORD, publish, section, setUpOwner, sharePath, waitSaved } from "./helpers";

test.describe("編集者の入口", () => {
  test("入力した内容は自動で保存され、ログインし直しても残っている。誤ったパスワードでは入れない", async ({ page }) => {
    await setUpOwner(page);
    await section(page, "はじまり").getByLabel("宛名").fill("テスト宛名");
    await waitSaved(page);

    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(page.getByRole("heading", { name: "ログイン" })).toBeVisible();

    await logIn(page, "wrong-password");
    await expect(page.getByRole("alert")).toContainText("パスワードがちがいます");

    await page.getByLabel("パスワード").fill(PASSWORD);
    await page.getByRole("button", { name: "ログイン" }).click();
    await expect(section(page, "はじまり").getByLabel("宛名")).toHaveValue("テスト宛名", { timeout: 20_000 });
  });

  test("ログインしていない端末で編集画面を開くと、ログイン画面になる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);

    const device = await newDevice(browser, appUrl);
    const other = await device.newPage();
    await other.goto("/edit");
    await expect(other.getByRole("heading", { name: "ログイン" })).toBeVisible();
    await expect(other.getByRole("heading", { name: "特設ページの編集" })).toHaveCount(0);
    await device.close();
  });
});

test.describe("公開範囲", () => {
  test("非公開のページと存在しないURLは、どちらも同じ「見つかりません」になる。公開をやめると見えなくなる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const path = await sharePath(page);

    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.goto(path);
    await expect(viewer.getByRole("heading", { name: "このページは見つかりませんでした" })).toBeVisible();
    await viewer.goto("/s/thisurldoesnotexist0000");
    await expect(viewer.getByRole("heading", { name: "このページは見つかりませんでした" })).toBeVisible();

    await publish(page);
    await viewer.goto(path);
    await expect(viewer.getByRole("heading", { name: /テスト宛名/ })).toBeVisible();

    const publishSection = section(page, "公開");
    await publishSection.getByRole("button", { name: "非公開に戻す" }).click();
    await publishSection.getByRole("button", { name: "非公開にする" }).click();
    await expect(page.getByTestId("publish-state")).toHaveText("非公開");
    await viewer.goto(path);
    await expect(viewer.getByRole("heading", { name: "このページは見つかりませんでした" })).toBeVisible();
    await device.close();
  });

  test("URLを作り直すと、前のURLでは開けなくなる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const oldPath = await publish(page);

    const publishSection = section(page, "公開");
    await publishSection.getByRole("button", { name: "URLを作り直す" }).click();
    await publishSection.getByRole("button", { name: "作り直す", exact: true }).click();
    await expect(page.getByTestId("share-url")).not.toContainText(oldPath);
    const newPath = await sharePath(page);

    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.goto(oldPath);
    await expect(viewer.getByRole("heading", { name: "このページは見つかりませんでした" })).toBeVisible();
    await viewer.goto(newPath);
    await expect(viewer.getByRole("heading", { name: /テスト宛名/ })).toBeVisible();
    await device.close();
  });

  test("検索に載せない・リンク元を渡さないためのヘッダーが付く", async ({ page }) => {
    for (const path of ["/", "/s/anyurl0000000000000000"]) {
      const headers = (await page.request.get(path)).headers();
      expect(headers["referrer-policy"]).toBe("no-referrer");
      expect(headers["x-robots-tag"]).toContain("noindex");
      expect(headers["x-content-type-options"]).toBe("nosniff");
    }
    const api = (await page.request.get("/api/auth/status")).headers();
    expect(api["cache-control"]).toContain("no-store");
  });
});

test.describe("2つの端末での編集", () => {
  test("後から保存した端末に衝突が知らされ、最新を読み込んで編集を続けられる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    const device = await newDevice(browser, appUrl);
    const other = await device.newPage();
    await logIn(other);
    await expect(other.getByRole("heading", { name: "特設ページの編集" })).toBeVisible({ timeout: 20_000 });

    await section(page, "はじまり").getByLabel("宛名").fill("先に保存した宛名");
    await waitSaved(page);

    await section(other, "はじまり").getByLabel("宛名").fill("後から保存した宛名");
    await expect(other.getByText("ほかの端末でこのページが更新されました")).toBeVisible({ timeout: 15_000 });
    await other.getByRole("button", { name: "最新を読み込む" }).click();
    await expect(section(other, "はじまり").getByLabel("宛名")).toHaveValue("先に保存した宛名");

    await section(other, "はじまり").getByLabel("差出人").fill("テスト差出人");
    await waitSaved(other);
    await device.close();
  });

  test("衝突したとき、この端末の内容で上書きすることもできる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    const device = await newDevice(browser, appUrl);
    const other = await device.newPage();
    await logIn(other);
    await expect(other.getByRole("heading", { name: "特設ページの編集" })).toBeVisible({ timeout: 20_000 });

    await section(page, "はじまり").getByLabel("宛名").fill("先に保存した宛名");
    await waitSaved(page);

    await section(other, "はじまり").getByLabel("宛名").fill("後から保存した宛名");
    await other.getByRole("button", { name: "この端末の内容で上書きする" }).click({ timeout: 15_000 });
    await waitSaved(other);

    await page.reload();
    await expect(section(page, "はじまり").getByLabel("宛名")).toHaveValue("後から保存した宛名");
    await device.close();
  });
});
