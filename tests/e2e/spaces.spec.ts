import { expect, test } from "./fixtures";
import {
  confirmWithPassword,
  createInvite,
  fillStory,
  issuedInvite,
  joinAsMember,
  logIn,
  MEMBER_PASSWORD,
  newDevice,
  publish,
  readQr,
  section,
  setUpOwner,
  spaceItem,
  waitSaved,
} from "./helpers";

/** 招待した人（メンバー）が、自分だけの特設ページを作れること（docs/requirements/invited-members.md）。 */

const NOT_FOUND = "このページは見つかりませんでした";
/** メンバーのスペースの中のパス（/m/<ID> と、その下）。 */
const MEMBER_PATH = /^\/m\/[a-z0-9]{16}(\/|$)/;

/** 招待リンクのうち、メンバーのスペースの前置き（/m/<ID>）。 */
const baseOf = (inviteUrl: string) => new URL(inviteUrl).pathname.replace(/\/join$/, "");

test.describe("招待", () => {
  test("管理者が招待リンクを作り、招待された人がパスワードを決めて、自分のページを公開できる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await section(page, "はじまり").getByLabel("宛名").fill("管理者の宛名");
    await waitSaved(page);
    await expect(page.getByTestId("spaces-empty")).toBeVisible();

    const inviteUrl = await createInvite(page, "テストの招待先");
    expect(new URL(inviteUrl).pathname).toMatch(/^\/m\/[a-z0-9]{16}\/join$/);
    expect(new URL(inviteUrl).hash).toMatch(/^#[a-z0-9]{22}$/);
    await expect(spaceItem(page, "テストの招待先").getByTestId("space-state")).toHaveText("招待中");

    // 招待された人の端末：招待リンクを開くと、パスワードを決める画面。URLに招待コードは残らない
    const memberDevice = await newDevice(browser, appUrl);
    const member = await memberDevice.newPage();
    await member.goto(inviteUrl);
    await expect(member.getByRole("heading", { name: "編集用パスワードを決める" })).toBeVisible();
    await expect(member.getByTestId("invite-disclosure")).toContainText("招待した人は、あなたのパスワードを決め直す操作と、ページの削除ができます");
    expect(new URL(member.url()).hash).toBe("");
    await joinAsMember(member, inviteUrl);
    expect(new URL(member.url()).pathname).toBe(`${baseOf(inviteUrl)}/edit`);
    expect(new URL(member.url()).hash).toBe("");

    // メンバーの編集画面：管理者の内容は入っていない。招待の欄は無く、自分の編集画面のURLが出る
    await expect(section(member, "はじまり").getByLabel("宛名")).toHaveValue("");
    await expect(member.getByTestId("spaces-section")).toHaveCount(0);
    await expect(member.getByTestId("editor-url")).toHaveText(`${appUrl}${baseOf(inviteUrl)}`);

    await fillStory(member, { letter: false });
    await section(member, "はじまり").getByLabel("宛名").fill("メンバーの宛名");
    await waitSaved(member);
    const sharePath = await publish(member);
    expect(sharePath.startsWith(`${baseOf(inviteUrl)}/s/`)).toBe(true);

    // 閲覧者の端末：メンバーの公開URLでは、メンバーのページが見える（管理者のページではない）
    const viewerDevice = await newDevice(browser, appUrl);
    const viewer = await viewerDevice.newPage();
    await viewer.goto(sharePath);
    await expect(viewer.getByRole("heading", { name: /メンバーの宛名/ })).toBeVisible();
    await expect(viewer.getByText("管理者の宛名")).toHaveCount(0);
    // メンバーのURLの末尾（slug）を、管理者のスペースで開いても見つからない
    await viewer.goto(sharePath.replace(baseOf(inviteUrl), ""));
    await expect(viewer.getByRole("heading", { name: NOT_FOUND })).toBeVisible();

    // 管理者の一覧は「利用中」になり、管理者の内容は変わっていない
    await page.reload();
    await expect(spaceItem(page, "テストの招待先").getByTestId("space-state")).toHaveText("利用中");
    await expect(section(page, "はじまり").getByLabel("宛名")).toHaveValue("管理者の宛名");
    await memberDevice.close();
    await viewerDevice.close();
  });

  test("メンバーは、プレビュー・編集にもどる・ログアウト・ログインのあいだ、ずっと自分のスペースの中にいる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    const inviteUrl = await createInvite(page, "テストの招待先");
    const base = baseOf(inviteUrl);
    const device = await newDevice(browser, appUrl);
    const member = await device.newPage();
    await joinAsMember(member, inviteUrl);
    await fillStory(member, { letter: false });
    await section(member, "はじまり").getByLabel("宛名").fill("メンバーの宛名");
    await waitSaved(member);

    await member.getByRole("button", { name: "プレビュー" }).click();
    await expect(member.getByText("プレビュー（回答は記録されません）")).toBeVisible();
    expect(new URL(member.url()).pathname).toMatch(new RegExp(`^${base}/s/`));

    await member.getByRole("link", { name: "編集にもどる" }).click();
    await expect(section(member, "はじまり").getByLabel("宛名")).toHaveValue("メンバーの宛名", { timeout: 20_000 });
    expect(new URL(member.url()).pathname).toBe(`${base}/edit`);

    await member.getByRole("button", { name: "ログアウト" }).click();
    await expect(member.getByRole("heading", { name: "ログイン" })).toBeVisible();
    expect(new URL(member.url()).pathname).toBe(base);

    // 管理者のパスワードでは入れない。自分のパスワードで入ると、自分の内容が出る
    await member.getByLabel("パスワード").fill("test-editor-password");
    await member.getByRole("button", { name: "ログイン" }).click();
    await expect(member.getByRole("alert")).toContainText("パスワードがちがいます");
    await member.getByLabel("パスワード").fill(MEMBER_PASSWORD);
    await member.getByRole("button", { name: "ログイン" }).click();
    await expect(section(member, "はじまり").getByLabel("宛名")).toHaveValue("メンバーの宛名", { timeout: 20_000 });
    expect(new URL(member.url()).pathname).toMatch(MEMBER_PATH);

    // 同じ端末で管理者の入口を開いても、管理者としては入れていない
    await member.goto("/edit");
    await expect(member.getByRole("heading", { name: "ログイン" })).toBeVisible();
    await device.close();
  });

  test("使った招待リンクをもう一度開いても、パスワードは決められない。招待リンクなしでは、はじめられない", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    const inviteUrl = await createInvite(page, "テストの招待先");
    const base = baseOf(inviteUrl);

    // 招待リンクなし（編集画面のURLだけ）では、パスワードを決められない
    const strangerDevice = await newDevice(browser, appUrl);
    const stranger = await strangerDevice.newPage();
    await stranger.goto(base);
    await expect(stranger.getByRole("heading", { name: "招待リンクから開いてください" })).toBeVisible();
    await expect(stranger.getByLabel("パスワード（8文字以上）")).toHaveCount(0);

    // 招待コードがちがうリンクでは、決めようとしても断られる
    await stranger.goto(`${base}/join#${"z".repeat(22)}`);
    await stranger.getByLabel("パスワード（8文字以上）").fill("stranger-password");
    await stranger.getByLabel("パスワード（確認）").fill("stranger-password");
    await stranger.getByRole("button", { name: "設定して編集をはじめる" }).click();
    await expect(stranger.getByRole("heading", { name: "この招待リンクは使えません" })).toBeVisible();

    const memberDevice = await newDevice(browser, appUrl);
    const member = await memberDevice.newPage();
    await joinAsMember(member, inviteUrl);

    // 使ったあとのリンク：ログイン画面になる（パスワードを決める欄は出ない）
    await stranger.goto(inviteUrl);
    await expect(stranger.getByRole("heading", { name: "ログイン" })).toBeVisible();
    await expect(stranger.getByTestId("login-note")).toContainText("この招待リンクは使用済みです");
    await expect(stranger.getByLabel("パスワード（確認）")).toHaveCount(0);
    expect(new URL(stranger.url()).hash).toBe("");
    await strangerDevice.close();
    await memberDevice.close();
  });

  test("招待リンクを作り直すと、前のリンクとパスワードは使えなくなり、新しいリンクで決め直すと内容は残っている", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    const firstUrl = await createInvite(page, "テストの招待先");
    const base = baseOf(firstUrl);
    const memberDevice = await newDevice(browser, appUrl);
    const member = await memberDevice.newPage();
    await joinAsMember(member, firstUrl);
    await fillStory(member, { letter: false });
    await section(member, "はじまり").getByLabel("宛名").fill("メンバーの宛名");
    await waitSaved(member);
    const sharePath = await publish(member);

    await page.reload();
    const item = spaceItem(page, "テストの招待先");
    await expect(item.getByTestId("space-state")).toHaveText("利用中");
    await item.getByRole("button", { name: "招待リンクを作り直す" }).click();
    await expect(item.getByTestId("space-confirm")).toContainText("新しいリンクでパスワードを決め直すまで、この人の公開ページも開けません");

    // 管理者のパスワードがちがうと、作り直せない
    await confirmWithPassword(item, "作り直す", "wrong-password");
    await expect(item.getByRole("alert")).toContainText("パスワードがちがいます");
    await expect(item.getByTestId("space-state")).toHaveText("利用中");

    await confirmWithPassword(item, "作り直す");
    await expect(page.getByTestId("spaces-message")).toContainText("招待リンクを作り直しました");
    await expect(item.getByTestId("space-state")).toHaveText("招待中");
    const secondUrl = (await page.getByTestId("invite-url").innerText()).trim();
    expect(secondUrl).not.toBe(firstUrl);
    expect(baseOf(secondUrl)).toBe(base);

    // 前のログインは切れ、公開ページも開けない
    await member.reload();
    await expect(member.getByRole("heading", { name: "招待リンクから開いてください" })).toBeVisible();
    const viewerDevice = await newDevice(browser, appUrl);
    const viewer = await viewerDevice.newPage();
    await viewer.goto(sharePath);
    await expect(viewer.getByRole("heading", { name: NOT_FOUND })).toBeVisible();

    // 前のリンクは使えない
    await viewer.goto(firstUrl);
    await viewer.getByLabel("パスワード（8文字以上）").fill("stranger-password");
    await viewer.getByLabel("パスワード（確認）").fill("stranger-password");
    await viewer.getByRole("button", { name: "設定して編集をはじめる" }).click();
    await expect(viewer.getByRole("heading", { name: "この招待リンクは使えません" })).toBeVisible();

    // 同じタブに新しいリンクを貼っても（# より後ろだけが変わる）、読み取ってパスワードを決め直せる
    await viewer.goto(secondUrl);
    await expect(viewer.getByRole("heading", { name: "編集用パスワードを決める" })).toBeVisible();
    await joinAsMember(viewer, secondUrl, "renewed-member-password");
    await expect(section(viewer, "はじまり").getByLabel("宛名")).toHaveValue("メンバーの宛名");
    await expect(viewer.getByTestId("publish-state")).toHaveText("公開中");

    // 公開ページは、また開ける
    const againDevice = await newDevice(browser, appUrl);
    const again = await againDevice.newPage();
    await again.goto(sharePath);
    await expect(again.getByRole("heading", { name: /メンバーの宛名/ })).toBeVisible();
    await memberDevice.close();
    await viewerDevice.close();
    await againDevice.close();
  });

  test("招待した人を削除すると、その人の編集画面も公開URLも見つからなくなる。管理者のページは今までどおり見られる", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await fillStory(page, { letter: false });
    await waitSaved(page);
    const adminSharePath = await publish(page);

    const inviteUrl = await createInvite(page, "テストの招待先");
    const base = baseOf(inviteUrl);
    const memberDevice = await newDevice(browser, appUrl);
    const member = await memberDevice.newPage();
    await joinAsMember(member, inviteUrl);
    await fillStory(member, { letter: false });
    await section(member, "はじまり").getByLabel("宛名").fill("メンバーの宛名");
    await waitSaved(member);
    const memberSharePath = await publish(member);

    await page.reload();
    const item = spaceItem(page, "テストの招待先");
    await item.getByRole("button", { name: "削除", exact: true }).click();
    await expect(item.getByTestId("space-confirm")).toContainText("すべて削除します。取り消せません。");

    // 「やめる」で何も起きない
    await item.getByRole("button", { name: "やめる" }).click();
    await expect(item.getByTestId("space-confirm")).toHaveCount(0);
    await expect(item.getByTestId("space-state")).toHaveText("利用中");

    await item.getByRole("button", { name: "削除", exact: true }).click();
    await confirmWithPassword(item, "削除する");
    await expect(page.getByTestId("spaces-message")).toContainText("「テストの招待先」を削除しました");
    await expect(page.getByTestId("space-item")).toHaveCount(0);
    await expect(page.getByTestId("spaces-empty")).toBeVisible();

    // メンバーの編集画面：開いたままの画面は保存が止まる。保存を待たされずに離れられ、その先は見つからない
    await section(member, "はじまり").getByLabel("差出人").fill("削除のあとの入力");
    await expect(member.getByTestId("save-state")).toHaveAttribute("data-state", "gone", { timeout: 15_000 });
    await expect(member.getByRole("button", { name: "プレビュー" })).toBeDisabled();
    await member.getByRole("button", { name: "ログアウト" }).click();
    await expect(member.getByRole("heading", { name: NOT_FOUND })).toBeVisible();
    await member.goto(`${base}/edit`);
    await expect(member.getByRole("heading", { name: NOT_FOUND })).toBeVisible();
    await member.goto(base);
    await expect(member.getByRole("heading", { name: NOT_FOUND })).toBeVisible();
    await member.goto(inviteUrl);
    await expect(member.getByRole("heading", { name: NOT_FOUND })).toBeVisible();

    const viewerDevice = await newDevice(browser, appUrl);
    const viewer = await viewerDevice.newPage();
    await viewer.goto(memberSharePath);
    await expect(viewer.getByRole("heading", { name: NOT_FOUND })).toBeVisible();

    // 管理者のページは、公開URLから今までどおり見られる
    await viewer.goto(adminSharePath);
    await expect(viewer.getByRole("heading", { name: /テスト宛名/ })).toBeVisible();
    await memberDevice.close();
    await viewerDevice.close();
  });

  test("招待リンクを続けて作っても、前のリンクは消えない。削除した人のリンクは消える", async ({ page }) => {
    await setUpOwner(page);

    const firstUrl = await createInvite(page, "ひとりめ");
    const secondUrl = await createInvite(page, "ふたりめ");

    // 1人目のリンクは、まだコピーできる（閉じると二度と出せないので、勝手に消さない）
    await expect(page.getByTestId("invite-issued")).toHaveCount(2);
    await expect(issuedInvite(page, "ひとりめ").getByTestId("invite-url")).toHaveText(firstUrl);
    expect(baseOf(secondUrl)).not.toBe(baseOf(firstUrl));

    // 削除した人のリンクは、もう使えないので消す
    const item = spaceItem(page, "ひとりめ");
    await item.getByRole("button", { name: "削除", exact: true }).click();
    await confirmWithPassword(item, "削除する");
    await expect(page.getByTestId("spaces-message")).toContainText("「ひとりめ」を削除しました");
    await expect(page.getByTestId("invite-issued")).toHaveCount(1);
    await expect(issuedInvite(page, "ふたりめ").getByTestId("invite-url")).toHaveText(secondUrl);

    // 閉じると消える
    await issuedInvite(page, "ふたりめ").getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByTestId("invite-issued")).toHaveCount(0);
    await expect(page.getByTestId("spaces-message")).toHaveCount(0);
  });

  test("作り直しの応答が届かなかったら、前の招待リンクを出したままにしない（使えないリンクを送らせない）", async ({ page }) => {
    await setUpOwner(page);
    await createInvite(page, "テストの招待先");
    // サーバーには届いて作り直されるが、応答だけが届かない
    await page.route("**/api/spaces/*/invite", async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    });

    const item = spaceItem(page, "テストの招待先");
    await item.getByRole("button", { name: "招待リンクを作り直す" }).click();
    await confirmWithPassword(item, "作り直す");

    await expect(page.getByTestId("spaces-message")).toContainText("使えなくなっているかもしれないので消しました");
    await expect(page.getByTestId("invite-issued")).toHaveCount(0);
    // 一覧には残っていて、もう一度作り直せる
    await page.unroute("**/api/spaces/*/invite");
    await expect(item.getByTestId("space-state")).toHaveText("招待中");
    await item.getByRole("button", { name: "招待リンクを作り直す" }).click();
    await confirmWithPassword(item, "作り直す");
    await expect(issuedInvite(page, "テストの招待先")).toBeVisible();
  });

  test("ログインが切れているときは、通信の失敗ではなく、ログインし直す案内が出る", async ({ page }) => {
    await setUpOwner(page);
    await createInvite(page, "テストの招待先");
    await page.context().clearCookies();
    const spaces = section(page, "招待");

    const item = spaceItem(page, "テストの招待先");
    await item.getByRole("button", { name: "削除", exact: true }).click();
    await confirmWithPassword(item, "削除する");
    await expect(page.getByTestId("spaces-message")).toContainText("ログインが切れています");
    await expect(page.getByTestId("spaces-message")).not.toContainText("通信環境");

    await spaces.getByLabel("名前（あなたにだけ見えるメモ）").fill("もうひとり");
    await spaces.getByRole("button", { name: "招待リンクを作る" }).click();
    await expect(page.getByTestId("spaces-message")).toContainText("ログインが切れています");
  });

  test("パスワードの確認をまちがえても、ログインは止まらない。見えない文字だけの名前では作れない", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    await createInvite(page, "テストの招待先");
    const spaces = section(page, "招待");

    const item = spaceItem(page, "テストの招待先");
    await item.getByRole("button", { name: "削除", exact: true }).click();
    await confirmWithPassword(item, "削除する", "wrong-password-0000");
    await expect(item.getByRole("alert")).toContainText("パスワードがちがいます（あと9回）");
    await expect(item.getByTestId("space-state")).toHaveText("招待中");

    // 見えない文字（ゼロ幅空白）だけの名前は、一覧で見分けられないので受け付けない
    await spaces.getByLabel("名前（あなたにだけ見えるメモ）").fill("\u200b\u200b");
    await spaces.getByRole("button", { name: "招待リンクを作る" }).click();
    await expect(page.getByTestId("spaces-message")).toContainText("この名前は使えません");
    await expect(page.getByTestId("space-item")).toHaveCount(1);

    // 確認のまちがいは、ログインの回数には数えない（別の端末から、ふつうにログインできる）
    const otherDevice = await newDevice(browser, appUrl);
    const other = await otherDevice.newPage();
    await logIn(other);
    await expect(other.getByRole("heading", { name: "特設ページの編集" })).toBeVisible({ timeout: 20_000 });
    await otherDevice.close();
  });

  test("メンバーの「相手に渡すカード」のQRコードは、メンバーの公開URLを指す", async ({ page, browser, appUrl }) => {
    await setUpOwner(page);
    const inviteUrl = await createInvite(page, "テストの招待先");
    const device = await newDevice(browser, appUrl);
    const member = await device.newPage();
    await joinAsMember(member, inviteUrl);
    await fillStory(member, { letter: false });
    await waitSaved(member);
    const sharePath = await publish(member);
    const url = `${appUrl}${sharePath}`;
    expect(sharePath).toMatch(new RegExp(`^${baseOf(inviteUrl)}/s/[a-z0-9]+$`));

    const publishing = section(member, "公開");
    await expect(member.getByTestId("share-url")).toHaveText(url);
    await publishing.getByRole("button", { name: "カードを作る" }).click();
    expect((await readQr(publishing.getByRole("img", { name: "相手に渡すカード" }))).text).toBe(url);
    await device.close();
  });

  test("メンバーのスペースのAPIは Worker が、画面は静的ファイルが返す。形式のちがう /m/… は見つからない", async ({ page, request }) => {
    await setUpOwner(page);
    const base = baseOf(await createInvite(page, "テストの招待先"));

    const status = await request.get(`${base}/api/auth/status`);
    expect(status.status()).toBe(200);
    expect(status.headers()["content-type"]).toContain("application/json");
    expect(await status.json()).toEqual({ setupDone: false, authenticated: false, kdf: null });

    for (const path of [`${base}/edit`, `${base}/join`, base, `${base}/s/anyslug000000000000`]) {
      const screen = await request.get(path);
      expect(screen.status(), path).toBe(200);
      expect(screen.headers()["content-type"], path).toContain("text/html");
    }

    // 台帳に無いスペースのAPIとメディアは 404（JSON）
    for (const path of ["/m/abcdefghij012345/api/auth/status", "/m/abcdefghij012345/media/media000000000000001"]) {
      const missing = await request.get(path);
      expect(missing.status(), path).toBe(404);
      expect(missing.headers()["content-type"], path).toContain("application/json");
    }

    // 画面：台帳に無いスペース・形式のちがうID・/m だけ、はどれも「見つかりません」
    for (const path of ["/m/abcdefghij012345", "/m/abcdefghij012345/edit", "/m/short/edit", "/m/ABCDEFGHIJ012345", "/m", "/m/"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: NOT_FOUND }), path).toBeVisible();
    }
  });
});
