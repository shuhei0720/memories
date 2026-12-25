import { useEffect, useState } from "react";
import { inviteOfHash } from "../../lib/invite-link";

/** 読み取った招待コード。URLから消したあとは、ここ（メモリの中）にだけ残る。 */
let held: string | null = null;

/** URLの # より後ろに招待コードがあれば読み取り、URLからは消す（履歴・共有・画面の写しに残さないため）。 */
function takeFromUrl(): void {
  const invite = inviteOfHash(location.hash);
  if (invite === null) return;
  held = invite;
  history.replaceState(history.state, "", `${location.pathname}${location.search}`);
}

/**
 * 招待リンクで開かれたときの招待コード。無ければ null。
 * 開いたときに加えて、同じタブに別の招待リンクが貼られたとき（# より後ろだけが変わる）にも読み取る。
 * enabled が false（管理者のスペース）のときは、URLに触れない。
 */
export function useInviteCode(enabled: boolean): string | null {
  const [invite, setInvite] = useState<string | null>(() => {
    if (enabled) takeFromUrl();
    return enabled ? held : null;
  });

  useEffect(() => {
    if (!enabled) return;
    const onHashChange = () => {
      takeFromUrl();
      setInvite(held);
    };
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, [enabled]);

  return invite;
}
