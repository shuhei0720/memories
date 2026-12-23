import { readJpegSize, createPng } from "../support/synthetic-media";
import { expect, test } from "./fixtures";
import {
  addBgm,
  addPhotos,
  answerQuestion,
  fillStory,
  logIn,
  newDevice,
  publish,
  readQr,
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

    // 手紙は段落が順に現れ、署名のあとに「つぎへ」が出る
    await expect(viewer.getByText("テストの手紙の一段落目。")).toBeVisible();
    await expect(viewer.getByText("テスト署名")).toBeVisible({ timeout: 15_000 });
    await viewer.getByRole("button", { name: "つぎへ" }).click({ timeout: 15_000 });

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
  });

  test("手紙は段落が順にゆっくり現れ、画面の下に切れる段落は自動で送られて見える", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    const paragraphs = Array.from({ length: 10 }, (_, index) => `テストの手紙の段落その${index + 1}。`);
    await section(page, "手紙").getByLabel("本文").fill(paragraphs.join("\n\n"));
    await waitSaved(page);
    await page.setViewportSize({ width: 390, height: 600 });
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);

    await expect(page.getByText("テストの手紙の段落その1。")).toBeVisible();
    // いちどに全部は出さない
    await expect(page.getByText("テストの手紙の段落その4。")).toBeHidden();
    await expect(page.getByRole("button", { name: "つぎへ" })).toBeHidden();
    // はじめは画面の下に切れている段落も、現れるときには画面の中に送られている
    const late = page.getByText("テストの手紙の段落その9。");
    await expect(late).not.toBeInViewport();
    await expect(late).toBeVisible({ timeout: 30_000 });
    await expect(late).toBeInViewport({ ratio: 1 });
    // 最後に「つぎへ」が出て、画面の中にある
    const next = page.getByRole("button", { name: "つぎへ" });
    await expect(next).toBeVisible({ timeout: 15_000 });
    await expect(next).toBeInViewport({ ratio: 1 });
  });

  test("手紙を自分で下へ送ると、画面に入ったところはすぐに現れ、最後まで送れば「つぎへ」を押せる（待たずに先へ進める）", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    await section(page, "手紙").getByLabel("本文").fill("テストの手紙の段落。\n\n".repeat(29) + "テストの手紙の最後の段落。");
    await waitSaved(page);
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await expect(page.getByText("テストの手紙の段落。").first()).toBeVisible();
    const last = page.getByText("テストの手紙の最後の段落。");
    await expect(last).toBeHidden();

    // 手紙をタップしただけでは、先は出ない（写真を送るタップの勢いで、文面が一度に出てしまわないように）
    await page.locator(".letter").click({ position: { x: 120, y: 300 } });
    await expect(last).toBeHidden();

    // すこし動かしただけでも、先は出ない（画面の中にある、まだ順番の来ていない段落で確かめる）
    const letter = page.locator(".letter");
    const waiting = page.getByText("テストの手紙の段落。").nth(7);
    await expect(waiting).toBeInViewport();
    await letter.hover();
    await page.mouse.wheel(0, 10);
    await expect.poll(() => letter.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(waiting).toBeHidden();

    // 自分で下へ送ると、画面に入ったところまでは、順番を待たずに出る
    await page.mouse.wheel(0, 120);
    await expect(waiting).toBeVisible({ timeout: 3_000 });
    await expect(last).toBeHidden();

    // 下まで送ると、最後の段落も「つぎへ」も、順番を待たずに出る
    await page.mouse.wheel(0, 20_000);
    await expect(last).toBeVisible({ timeout: 2_000 });
    await expect(page.getByRole("button", { name: "つぎへ" })).toBeVisible({ timeout: 2_000 });
    await page.getByRole("button", { name: "つぎへ" }).click();
    await expect(page.getByRole("heading", { name: "テストの問いかけ？" })).toBeVisible();
  });

  test("指で触れている間は送らず、次も出さずに待つ。指を離すと、切れていたところが画面の中に送られ、続きが現れる", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    const paragraphs = Array.from({ length: 12 }, (_, index) => `テストの手紙の段落その${index + 1}。`);
    await section(page, "手紙").getByLabel("本文").fill(paragraphs.join("\n\n"));
    await waitSaved(page);
    await page.setViewportSize({ width: 390, height: 600 });
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await expect(page.getByText("テストの手紙の段落その1。")).toBeVisible();

    const touch = (type: string) =>
      page.locator(".letter").evaluate((element, name) => {
        element.dispatchEvent(new Event(name, { bubbles: true }));
      }, type);
    const pieces = page.locator(".letter__char");
    const shown = page.locator('.letter__char[data-shown="true"]');

    // 指を置いたままにすると、書いているところが下に切れても送らない
    await touch("touchstart");
    await expect
      .poll(() => shown.last().evaluate((element) => element.getBoundingClientRect().bottom > window.innerHeight), {
        timeout: 30_000,
      })
      .toBe(true);
    const count = await shown.count();
    const cutOff = pieces.nth(count - 1);
    const following = pieces.nth(count);
    // 切れた字が画面に入るまでは、次の字を出さずに待つ（字の間合いは長くても1秒あまり）
    await expect(expect(following).toBeVisible({ timeout: 5_000 })).rejects.toThrow();
    await expect(cutOff).not.toBeInViewport({ ratio: 1 });

    // 指を動かして離すと、切れていたところを画面の中へ送り、続きもまた順に現れる
    await touch("touchmove");
    await touch("touchend");
    await expect(cutOff).toBeInViewport({ ratio: 1 });
    await expect(following).toBeVisible({ timeout: 15_000 });
    await expect(following).toBeInViewport({ ratio: 1 });
  });

  test("手紙は1字ずつ現れる（空行を入れずに書いた手紙でも、一度に出ない）", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    const sentences = Array.from({ length: 5 }, (_, index) => `これは空行のない手紙の、${index + 1}番目の文です。`);
    await section(page, "手紙").getByLabel("本文").fill(sentences.join("\n"));
    await waitSaved(page);
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);

    const chars = page.locator(".letter__paragraph .letter__char");
    const shown = page.locator('.letter__paragraph .letter__char[data-shown="true"]');
    const total = await chars.count();
    expect(total).toBeGreaterThan(100);
    // 書きはじめは、最後の字はまだ出ていない
    await expect(chars.nth(2)).toBeVisible();
    await expect(chars.last()).toBeHidden();
    // 途中まで書けたときも、その先はまだ出ていない（一度に出ていない）
    await expect(chars.nth(50)).toBeVisible({ timeout: 20_000 });
    expect(await shown.count()).toBeLessThan(total);
    await expect(chars.last()).toBeHidden();
    // 最後まで書き終える
    await expect(chars.last()).toBeVisible({ timeout: 30_000 });
    await expect(shown).toHaveCount(total);
  });

  test("上へ戻して読み返しているあいだは送らずに待ち、下へ戻ると続きを書く。画面が縮んでも、書いているところを追う", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    const paragraphs = Array.from({ length: 20 }, (_, index) => `テストの手紙の段落その${index + 1}。`);
    await section(page, "手紙").getByLabel("本文").fill(paragraphs.join("\n\n"));
    await waitSaved(page);
    await page.setViewportSize({ width: 390, height: 600 });
    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    const letter = page.locator(".letter");
    const shown = page.locator('.letter__char[data-shown="true"]');
    const top = () => letter.evaluate((element) => element.scrollTop);

    // 自動で送られるところまで待ってから、上へ戻す
    await expect.poll(top, { timeout: 30_000 }).toBeGreaterThan(60);
    await letter.hover();
    await page.mouse.wheel(0, -600);
    await expect.poll(top).toBe(0);
    const before = await shown.count();
    // 読み返しているあいだは、勝手に送らず、画面の外で書き進めもしない（字の間合いは0.1秒）
    await expect(expect.poll(top, { timeout: 4_000 }).toBeGreaterThan(0)).rejects.toThrow();
    const paused = await shown.count();
    expect(paused - before).toBeLessThanOrEqual(2);

    // 下へ戻ると、続きを書きはじめ、書いているところを追う
    await page.mouse.wheel(0, 600);
    await expect.poll(() => shown.count(), { timeout: 10_000 }).toBeGreaterThan(paused + 5);
    await expect(shown.last()).toBeInViewport({ ratio: 1 });

    // 画面が縮んでも（向きを変えたときなど）、止まらずに書いているところを追う
    await page.setViewportSize({ width: 390, height: 420 });
    const resized = await shown.count();
    await expect.poll(() => shown.count(), { timeout: 10_000 }).toBeGreaterThan(resized + 5);
    await expect(shown.last()).toBeInViewport({ ratio: 1 });
  });

  test("見ているあいだは、画面が自動で消えないようにしておく（編集画面では指定しない）", async ({ page }) => {
    // 端末への指定を、記録するだけの代わりに置き換える
    await page.addInitScript(() => {
      const asked: string[] = [];
      Object.defineProperty(window, "wakeLocksAsked", { value: asked });
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: {
          request: (type: string) => {
            asked.push(type);
            return Promise.resolve({ released: false, release: () => Promise.resolve() });
          },
        },
      });
    });
    const asked = () => page.evaluate(() => (window as unknown as { wakeLocksAsked: string[] }).wakeLocksAsked);
    await setUpOwner(page);
    await fillStory(page);
    await waitSaved(page);
    expect(await asked()).toEqual([]);

    await page.getByRole("button", { name: "プレビュー" }).click();
    await startViewing(page);
    await expect.poll(asked).toEqual(["screen"]);
  });

  test("公開すると、相手に渡すカード（QRコードとURLを載せた画像）を作って保存できる", async ({ page }) => {
    await setUpOwner(page);
    await fillStory(page);
    await waitSaved(page);
    const publishing = section(page, "公開");
    const make = publishing.getByRole("button", { name: "カードを作る" });
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });
    const shareUrl = async () => (await page.getByTestId("share-url").innerText()).trim();

    // 公開する前は、カードを作れない（開けないURLを渡してしまわないように）
    await expect(make).toHaveCount(0);
    await publish(page);
    const url = await shareUrl();

    // 写真のL判の大きさの画像ができ、QRコードを読み取ると相手に渡すURLになる
    await make.click();
    await expect(card).toBeVisible();
    expect(await readQr(card)).toEqual({ width: 1051, height: 1500, text: url });

    // 画像を保存できる
    const download = page.waitForEvent("download");
    await publishing.getByRole("button", { name: "カードを保存する" }).click();
    expect((await download).suggestedFilename()).toBe("card.png");

    // 添える一言を変えたら、前のカードは出したままにしない
    await publishing.getByLabel("カードに添える一言").fill("テストの一言");
    await expect(card).toHaveCount(0);
    await make.click();
    await expect(card).toBeVisible();

    // URLを作り直したら、前のURLのカードは出したままにしない。作り直すと、新しいURLのカードになる
    await publishing.getByRole("button", { name: "URLを作り直す" }).click();
    await publishing.getByRole("button", { name: "作り直す", exact: true }).click();
    await expect(page.getByTestId("share-url")).not.toHaveText(url);
    await expect(card).toHaveCount(0);
    const renewed = await shareUrl();
    await make.click();
    expect((await readQr(card)).text).toBe(renewed);
  });

  test("共有の画面が使える端末では、カードの画像を共有の画面に渡す（やめたら何もしない。渡せなければファイルとして保存する）", async ({
    page,
  }) => {
    // 共有の画面（スマホのOSの機能）の代わりに、渡されたものを記録する。window.__shareResult で成り行きを切り替える
    await page.addInitScript(() => {
      const state = window as unknown as { __shared: string[]; __shareResult: string };
      state.__shared = [];
      state.__shareResult = "ok";
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: (data: ShareData) => {
          const files = data.files ?? [];
          state.__shared.push(files.map((file) => `${file.name}|${file.type}|${file.size > 1000}`).join(","));
          if (state.__shareResult === "ok") return Promise.resolve();
          return Promise.reject(new DOMException("テスト用の失敗", state.__shareResult));
        },
      });
    });
    await setUpOwner(page);
    await fillStory(page);
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    await publishing.getByRole("button", { name: "カードを作る" }).click();
    const save = publishing.getByRole("button", { name: "カードを保存する" });
    const shared = () => page.evaluate(() => (window as unknown as { __shared: string[] }).__shared);
    const setResult = (result: string) =>
      page.evaluate((value) => {
        (window as unknown as { __shareResult: string }).__shareResult = value;
      }, result);
    let downloads = 0;
    page.on("download", () => {
      downloads += 1;
    });

    // 共有の画面に、カードの画像（PNG）だけを渡す。URLの文字などは渡さない
    await save.click();
    await expect.poll(shared).toEqual(["card.png|image/png|true"]);

    // 共有の画面を閉じてやめたときは、何もしない
    await setResult("AbortError");
    await save.click();
    await expect.poll(shared).toHaveLength(2);

    // 前の共有の画面がまだ開いている扱いのとき（つづけて押した）は、保存はせず、長押しでも保存できることを案内する
    await expect(page.getByTestId("card-notice")).toHaveCount(0);
    await setResult("InvalidStateError");
    await save.click();
    await expect.poll(shared).toHaveLength(3);
    await expect(page.getByTestId("card-notice")).toContainText("カードの画像を長押しして保存してください");

    // 共有の画面に渡せなかったときは、ファイルとして保存し、写真に入れる方法を案内する
    await setResult("NotAllowedError");
    const download = page.waitForEvent("download");
    await save.click();
    expect((await download).suggestedFilename()).toBe("card.png");
    await expect(page.getByTestId("card-notice")).toContainText("ファイルとして保存しました");
    expect(downloads).toBe(1);
  });

  test("カードは、宛名・差出人・一言が上限の長さでも、どれも空でも、QRコードを読み取れる。合言葉の有無に合わせて注意を出す", async ({
    page,
  }) => {
    await setUpOwner(page);
    await fillStory(page);
    const opening = section(page, "はじまり");
    await opening.getByLabel("宛名").fill("あ".repeat(40));
    await opening.getByLabel("差出人").fill("い".repeat(40));
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    const make = publishing.getByRole("button", { name: "カードを作る" });
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });
    const url = (await page.getByTestId("share-url").innerText()).trim();

    // 合言葉がないうちは、カードだけで開けることを知らせる
    await expect(publishing.getByText("合言葉がないので、このカードを手にした人は誰でも開けます。")).toBeVisible();

    await publishing.getByLabel("カードに添える一言").fill("う".repeat(30));
    await make.click();
    expect((await readQr(card)).text).toBe(url);

    // 宛名だけ・差出人だけを変えても、前のカードは出したままにしない
    await opening.getByLabel("宛名").fill("");
    await expect(card).toHaveCount(0);
    await make.click();
    await expect(card).toBeVisible();
    await opening.getByLabel("差出人").fill("");
    await expect(card).toHaveCount(0);

    await publishing.getByLabel("カードに添える一言").fill("");
    await waitSaved(page);
    await make.click();
    expect(await readQr(card)).toEqual({ width: 1051, height: 1500, text: url });

    // 合言葉があるときは、カードには載らないので別に伝えるよう案内する
    await setPassphrase(page, "テストの合言葉");
    await expect(publishing.getByText("合言葉はカードに載りません。カードとは別に伝えてください。")).toBeVisible();
    await expect(publishing.getByText("合言葉がないので、このカードを手にした人は誰でも開けます。")).toHaveCount(0);
  });

  test("ほかの端末でURLを作り直したあとにカードを作ると、新しいURLのカードになる。非公開に戻されていたら、作らない", async ({
    page,
    browser,
    appUrl,
  }) => {
    await setUpOwner(page);
    await fillStory(page);
    await waitSaved(page);
    await publish(page);
    const publishing = section(page, "公開");
    const make = publishing.getByRole("button", { name: "カードを作る" });
    const card = publishing.getByRole("img", { name: "相手に渡すカード" });
    const shareUrl = async (target: typeof page) => (await target.getByTestId("share-url").innerText()).trim();
    const old = await shareUrl(page);
    await make.click();
    expect((await readQr(card)).text).toBe(old);

    // 別の端末で、URLを作り直す
    const device = await newDevice(browser, appUrl);
    const other = await device.newPage();
    await logIn(other);
    const otherPublishing = section(other, "公開");
    await otherPublishing.getByRole("button", { name: "URLを作り直す" }).click();
    await otherPublishing.getByRole("button", { name: "作り直す", exact: true }).click();
    await expect(other.getByTestId("share-url")).not.toHaveText(old);
    const renewed = await shareUrl(other);

    // 元の端末（画面は古いURLのまま）でカードを作ると、新しいURLに合わせ直してから作る
    await expect(page.getByTestId("share-url")).toHaveText(old);
    await make.click();
    await expect(page.getByTestId("share-url")).toHaveText(renewed);
    await expect(page.getByTestId("publish-message")).toContainText("ほかの端末での変更を反映しました");
    expect((await readQr(card)).text).toBe(renewed);

    // 別の端末で非公開に戻されていたら、カードは作らず、画面を非公開の表示に合わせる
    await otherPublishing.getByRole("button", { name: "非公開に戻す" }).click();
    await otherPublishing.getByRole("button", { name: "非公開にする", exact: true }).click();
    await expect(other.getByTestId("publish-state")).toHaveText("非公開");
    await publishing.getByLabel("カードに添える一言").fill("テストの一言");
    await make.click();
    await expect(page.getByTestId("publish-state")).toHaveText("非公開");
    await expect(card).toHaveCount(0);
    await expect(make).toHaveCount(0);
    await device.close();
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
