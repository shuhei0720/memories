const TYPE_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
};

/**
 * 音源ファイルの Content-Type を決める。ブラウザが種別を報告しない（空や汎用の種別になる）ことがあるので、
 * そのときはファイル名の拡張子から補う。判断できなければ空文字を返す。
 */
export function audioContentType(file: { name: string; type: string }): string {
  const reported = file.type.trim().toLowerCase();
  if (reported.startsWith("audio/")) return reported;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TYPE_BY_EXTENSION[extension] ?? "";
}
