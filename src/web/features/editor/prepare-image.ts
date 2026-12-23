import { fitWithin, IMAGE_MAX_EDGE } from "../../../shared/media/fit-within";

const JPEG_QUALITY = 0.86;

export type PreparedImage = { blob: Blob; width: number; height: number };

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void };

async function decode(file: Blob): Promise<Decoded> {
  if ("createImageBitmap" in globalThis) {
    try {
      // 撮影時の向き（EXIF）を反映した状態で読み込む
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // 下の <img> での読み込みを試す
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (cause) {
    URL.revokeObjectURL(url);
    throw cause;
  }
}

/**
 * 選んだ写真を、保存用のJPEGに作り直す。長辺を上限に収め、描き直すことで
 * 撮影場所などの付帯情報（EXIF）を落とす。読み込めない形式なら例外を投げる。
 */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const decoded = await decode(file);
  try {
    const { width, height } = fitWithin(decoded.width, decoded.height, IMAGE_MAX_EDGE);
    if (width < 1 || height < 1) throw new Error("画像の寸法が読み取れない");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("画像を描画できない");
    // 透過のある画像は、JPEGにすると黒くなるので白で下塗りする
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(decoded.source, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    // 描画に使ったメモリを早めに手放す（iOS は canvas の合計メモリに上限がある）
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error("画像を書き出せない");
    return { blob, width, height };
  } finally {
    decoded.release();
  }
}
