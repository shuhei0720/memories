import { readJpegSize, createPng } from "../support/synthetic-media";
import { expect, test } from "./fixtures";
import {
  addBgm,
  addPhotos,
  answerQuestion,
  fillStory,
  newDevice,
  publish,
  section,
  setPassphrase,
  setUpOwner,
  startViewing,
  tapForward,
  unlock,
  waitSaved,
} from "./helpers";

test.describe("特設ページを作って見せる", () => {
  test("編集して公開し、相手が合言葉で開いて最後まで見て答えると、回答が編集画面に出る", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page);
    await addPhotos(page, 2);
    const first = page.getByTestId("moment-item").first();
    await first.getByLabel("日付や場所").fill("テストの日");
    await first.getByLabel("一言").fill("テストの一言");
    await addBgm(page);
    await waitSaved(page);
    await setPassphrase(page, "テストの合言葉", "テストのヒント");
    const path = await publish(page);
    await expect(page.getByRole("img", { name: "相手に渡すURLのQRコード" })).toBeVisible();

    const device = await newDevice(browser, appUrl);
    const viewer = await device.newPage();
    await viewer.goto(path);

    // 合言葉を通るまで、内容は何も見えない
    await expect(viewer.getByLabel("ふたりの合言葉")).toBeVisible();
    await expect(viewer.getByText("ヒント：テストのヒント")).toBeVisible();
    await expect(viewer.getByText("テスト宛名")).toHaveCount(0);

    await unlock(viewer, "ちがう合言葉");
    await expect(viewer.getByRole("alert")).toContainText("合言葉がちがうようです");
    await expect(viewer.getByText("テスト宛名")).toHaveCount(0);

    // 空白や全角・半角のちがいは区別しない
    await unlock(viewer, " テスト の 合言葉 ");
    await expect(viewer.getByRole("heading", { name: /テスト宛名/ })).toBeVisible();
    await expect(viewer.getByText("テストの題")).toBeVisible();

    await startViewing(viewer);
    await expect(viewer.locator(".stage")).toHaveAttribute("data-bgm", "playing");

    // 写真は右側のタップで進み、左側のタップで戻る
    const moments = viewer.getByTestId("moments");
    await expect(moments).toHaveAttribute("data-index", "0");
    await expect(viewer.locator(".moments__label")).toHaveText("テストの日");
    await expect(viewer.locator(".moments__caption")).toHaveText("テストの一言");
    await tapForward(viewer, 1);
    await expect(moments).toHaveAttribute("data-index", "1");
    await moments.click({ position: { x: 40, y: 420 } });
    await expect(moments).toHaveAttribute("data-index", "0");
    await tapForward(viewer, 2);

    await expect(viewer.getByText("テストの手紙の一段落目。")).toBeVisible();
    await expect(viewer.getByText("テスト署名")).toBeVisible();
    await viewer.getByRole("button", { name: "つぎへ" }).click();

    await expect(viewer.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible();
    await answerQuestion(viewer, "はい");
    await expect(viewer.getByRole("heading", { name: "テストの結び" })).toBeVisible();
    await expect(viewer.getByTestId("finale-record")).toContainText(/\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}/);

    await page.reload();
    await expect(page.getByTestId("answer-state")).toContainText("「はい」");
    await device.close();
  });

  test("手紙が空のページは、写真の次に問いかけへ進む", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await addPhotos(page, 1);
    await waitSaved(page);
    await expect(page.getByTestId("flow")).toHaveText("表示の流れ：はじまり → 写真（1枚） → 問いかけ → 結び");

    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await tapForward(page, 1);
    await expect(page.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible();
  });

  test("写真は自動でも次へ進み、最後の写真のあとは次の場面になる", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await addPhotos(page, 2);
    await waitSaved(page);

    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await expect(page.getByTestId("moments")).toHaveAttribute("data-index", "0");
    await expect(page.getByTestId("moments")).toHaveAttribute("data-index", "1", { timeout: 10_000 });
    await expect(page.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible({ timeout: 10_000 });
  });

  test("一言が長く改行が多い写真でも、写真は小さくなりすぎず、一言は画面の中に収まる", async ({ page }) => {
    await setUpOwner(page);
    await addPhotos(page, 1);
    // 上限（140字）に近い長さを、短い行に分けて入れる
    await page.getByTestId("moment-item").first().getByLabel("一言").fill("あいうえおかきくけ\n".repeat(13));
    await fillStory(page, { letter: false });
    await waitSaved(page);
    // ブラウザの上下の帯で、見える高さが狭いスマホを想定する
    await page.setViewportSize({ width: 390, height: 600 });
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);

    const print = page.locator('.moment[data-active="true"] .moment__print');
    await expect(print).toBeVisible();
    const viewport = page.viewportSize();
    const printBox = await print.boundingBox();
    const footBox = await page.locator(".moments__foot").boundingBox();
    expect(printBox?.height ?? 0).toBeGreaterThan((viewport?.height ?? 0) * 0.3);
    expect((footBox?.y ?? 0) + (footBox?.height ?? 0)).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  });

  test("手紙の画面は、便箋の中だけが動く（ページ全体は画面の高さを超えない）", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    await section(page, "手紙").getByLabel("本文").fill("テストの手紙の段落。\n\n".repeat(30));
    await waitSaved(page);
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await expect(page.getByText("テストの手紙の段落。").first()).toBeVisible();

    const sizes = await page.evaluate(() => ({ page: document.documentElement.scrollHeight, screen: window.innerHeight }));
    expect(sizes.page).toBeLessThanOrEqual(sizes.screen);
    // 便箋を最後まで送ると「つぎへ」が画面の中に出て、押せる
    await page.getByRole("button", { name: "つぎへ" }).click();
    await expect(page.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible();
  });

  test("読み込めない写真があっても、その写真を飛ばして最後まで進む", async ({ page, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await addPhotos(page, 1);
    await waitSaved(page);

    // 保存物が失われた写真を再現する：存在しないメディアを指す写真を、内容の先頭に足す
    const current = await (await page.request.get("/api/page")).json();
    const broken = { ...current.content.moments[0], id: "brokenmoment00000001", mediaId: "missingmedia00000001", caption: "" };
    const saved = await page.request.put("/api/page/content", {
      headers: { Origin: appUrl },
      data: { baseRevision: current.revision, content: { ...current.content, moments: [broken, ...current.content.moments] } },
    });
    expect(saved.ok()).toBe(true);

    await page.goto(`/s/${current.slug}?preview=1`);
    await startViewing(page);
    await expect(page.getByTestId("moments")).toHaveAttribute("data-index", "1", { timeout: 15_000 });
    await tapForward(page, 1);
    await expect(page.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible();
  });
});

test.describe("プレビューと回答の記録", () => {
  test("プレビューは非公開でも最後まで見られ、非公開でも公開中でも、答えても回答は記録されない", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);

    // 非公開のまま、最後まで見て答える
    await page.getByRole("button", { name: "プレビュー" }).click();
    await expect(page.getByText("プレビュー（回答は記録されません）")).toBeVisible();
    await expect(page.getByRole("heading", { name: /テスト宛名/ })).toBeVisible();
    await startViewing(page);
    await answerQuestion(page, "はい", { preview: true });
    await expect(page.getByRole("heading", { name: "テストの結び" })).toBeVisible();

    await page.getByRole("link", { name: "編集にもどる" }).click();
    await expect(page.getByTestId("answer-state")).toHaveText("まだ回答はありません");

    // 公開中でも、プレビューで答えたものは記録されない
    await publish(page);
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await answerQuestion(page, "はい", { preview: true });

    await page.getByRole("link", { name: "編集にもどる" }).click();
    await expect(page.getByTestId("answer-state")).toHaveText("まだ回答はありません");
  });

  test("編集者の端末でも、通常のURLは合言葉をたずね、通って答えると記録される。記録は消せる", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    await setPassphrase(page, "テストの合言葉");
    const path = await publish(page);

    await page.goto(path);
    await expect(page.getByText("プレビュー（回答は記録されません）")).toHaveCount(0);
    await unlock(page, "テストの合言葉");
    await startViewing(page);
    await answerQuestion(page, "いいえ");

    await page.goto("/edit");
    await expect(page.getByTestId("answer-state")).toContainText("「いいえ」");
    await expect(page.getByText("リハーサルで自分が押したものなら、本番の前に消してください")).toBeVisible();

    const answer = section(page, "回答");
    await answer.getByRole("button", { name: "回答の記録を消す" }).click();
    await answer.getByRole("button", { name: "消す", exact: true }).click();
    await expect(page.getByTestId("answer-state")).toHaveText("まだ回答はありません");
  });
});

test.describe("写真の扱い", () => {
  test("並べ替えて削除した結果が、読み込み直しても閲覧側でも同じ順序で出る", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await addPhotos(page, 3);
    const items = page.getByTestId("moment-item");
    for (const [index, caption] of ["一枚目", "二枚目", "三枚目"].entries()) {
      await items.nth(index).getByLabel("一言").fill(caption);
    }

    await page.getByRole("button", { name: "3枚目を上へ" }).click();
    await items.first().getByRole("button", { name: "削除" }).click();
    await items.first().getByRole("button", { name: "削除する" }).click();
    await expect(items).toHaveCount(2);
    await waitSaved(page);

    await page.reload();
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByLabel("一言")).toHaveValue("三枚目");
    await expect(items.nth(1).getByLabel("一言")).toHaveValue("二枚目");

    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await expect(page.locator(".moments__caption")).toHaveText("三枚目");
    await tapForward(page, 1);
    await expect(page.locator(".moments__caption")).toHaveText("二枚目");
  });

  test("大きな写真は長辺2048pxのJPEGに作り直され、元の付帯情報は保存物に残らない", async ({ page }) => {
    const marker = "SYNTHETIC-LOCATION-MARKER";
    const original = createPng(3000, 1500, [180, 140, 100], marker);
    // 送る前の画像には、付帯情報（Exif）と目印が入っている
    expect(original.includes(Buffer.from("eXIf", "latin1"))).toBe(true);
    expect(original.includes(Buffer.from(marker, "latin1"))).toBe(true);

    await setUpOwner(page);
    await page.getByTestId("photo-input").setInputFiles({ name: "large.png", mimeType: "image/png", buffer: original });
    const item = page.getByTestId("moment-item");
    await expect(item).toHaveCount(1, { timeout: 30_000 });

    const source = await item.getByRole("img").getAttribute("src");
    const response = await page.request.get(source ?? "");
    expect(response.headers()["content-type"]).toBe("image/jpeg");
    const bytes = await response.body();
    expect(readJpegSize(bytes)).toEqual({ width: 2048, height: 1024 });
    expect(bytes.includes(Buffer.from(marker, "latin1"))).toBe(false);
    expect(bytes.includes(Buffer.from("Exif", "latin1"))).toBe(false);
    expect(bytes.includes(Buffer.from("eXIf", "latin1"))).toBe(false);
  });
});
