import { describe, expect, it } from "vitest";
import { checkUpload } from "../../../../../src/shared/media/media-rules";
import { audioContentType } from "../../../../../src/web/features/editor/audio-type";

describe("音源ファイルの種別", () => {
  it("ブラウザが報告した音源の種別はそのまま使う（小文字にそろえる）", () => {
    expect(audioContentType({ name: "song.mp3", type: "audio/mpeg" })).toBe("audio/mpeg");
    expect(audioContentType({ name: "song.m4a", type: "Audio/X-M4A" })).toBe("audio/x-m4a");
  });

  it("種別が空のときは、拡張子から補う", () => {
    expect(audioContentType({ name: "song.mp3", type: "" })).toBe("audio/mpeg");
    expect(audioContentType({ name: "song.M4A", type: "" })).toBe("audio/mp4");
    expect(audioContentType({ name: "my.best.song.wav", type: "" })).toBe("audio/wav");
    expect(audioContentType({ name: "song.aac", type: "" })).toBe("audio/aac");
  });

  it("音源でない種別が報告されたときも、拡張子から補う", () => {
    expect(audioContentType({ name: "song.m4a", type: "video/mp4" })).toBe("audio/mp4");
    expect(audioContentType({ name: "song.mp3", type: "application/octet-stream" })).toBe("audio/mpeg");
  });

  it("拡張子からも判断できなければ空文字にする", () => {
    expect(audioContentType({ name: "song", type: "" })).toBe("");
    expect(audioContentType({ name: "movie.mov", type: "video/quicktime" })).toBe("");
  });

  it("拡張子から補った種別は、アップロードの許可リストに入っている", () => {
    for (const name of ["a.mp3", "a.m4a", "a.mp4", "a.aac", "a.wav"]) {
      const contentType = audioContentType({ name, type: "" });
      expect(checkUpload({ kind: "audio", contentType, size: 1 })).toEqual({ ok: true, contentType });
    }
  });
});
