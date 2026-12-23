import * as KotOR from "@/KotOR";
import { DDSLoader } from "three/examples/jsm/loaders/DDSLoader.js";
import { RGBAFormat, RGB_S3TC_DXT1_Format, RGBA_S3TC_DXT3_Format, RGBA_S3TC_DXT5_Format } from "three";
// @ts-ignore - dxt-js has no type declarations.
import * as dxtJs from "dxt-js";
import { TXI } from "@/resource/TXI";
import { gameResourceDependencies, gameResourceResref } from "@/apps/forge/fs/gameResourceDependencies";
import type { ResourceEntry } from "@/apps/forge/fs/selectedResource";

interface ImagePixels { width: number; height: number; data: Uint8Array }

function encodeTga(images: ImagePixels[]) {
  const { width, height } = images[0];
  const totalHeight = height * images.length;
  if (!width || !height || totalHeight > 65535) throw new Error("Invalid texture dimensions.");
  const bytes = new Uint8Array(18 + width * totalHeight * 4);
  const header = new DataView(bytes.buffer);
  bytes[2] = 2;
  header.setUint16(12, width, true);
  header.setUint16(14, totalHeight, true);
  bytes[16] = 32;
  bytes[17] = 8;
  let offset = 18;
  for (const image of images) {
    if (image.data.length !== width * height * 4) throw new Error("Invalid texture pixel data.");
    for (let i = 0; i < image.data.length; i += 4) {
      bytes[offset++] = image.data[i + 2];
      bytes[offset++] = image.data[i + 1];
      bytes[offset++] = image.data[i];
      bytes[offset++] = image.data[i + 3];
    }
  }
  return bytes;
}

function mipChain(image: ImagePixels) {
  const chain = [image.data];
  let { width, height, data } = image;
  while (width > 1 || height > 1) {
    const nextWidth = Math.max(1, width >> 1);
    const nextHeight = Math.max(1, height >> 1);
    const next = new Uint8Array(nextWidth * nextHeight * 4);
    for (let y = 0; y < nextHeight; y++) {
      for (let x = 0; x < nextWidth; x++) {
        for (let c = 0; c < 4; c++) {
          const left = (y * 2 * width + x * 2) * 4 + c;
          const right = Math.min(x * 2 + 1, width - 1) * 4 + y * 2 * width * 4 + c;
          const below = y * 2 + 1 < height ? width * 4 : 0;
          next[(y * nextWidth + x) * 4 + c] = Math.round((data[left] + data[right] + data[left + below] + data[right + below]) / 4);
        }
      }
    }
    chain.push(next);
    width = nextWidth;
    height = nextHeight;
    data = next;
  }
  return chain;
}

function encodeTpc(images: ImagePixels[], metadata: Uint8Array) {
  const { width, height } = images[0];
  const txi = new TXI(metadata);
  let frames = images;
  if (txi.procedureType === 1 && images.length === 1) {
    const frameWidth = width / txi.numx;
    const frameHeight = height / txi.numy;
    if (!Number.isInteger(frameWidth) || !Number.isInteger(frameHeight) || frameWidth < 1 || frameHeight < 1) {
      throw new Error("Invalid animated texture frame dimensions.");
    }
    frames = [];
    for (let y = 0; y < txi.numy; y++) {
      for (let x = 0; x < txi.numx; x++) {
        const data = new Uint8Array(frameWidth * frameHeight * 4);
        for (let row = 0; row < frameHeight; row++) {
          const start = ((y * frameHeight + row) * width + x * frameWidth) * 4;
          data.set(images[0].data.subarray(start, start + frameWidth * 4), row * frameWidth * 4);
        }
        frames.push({ width: frameWidth, height: frameHeight, data });
      }
    }
  }
  const chains = frames.map(mipChain);
  const animated = txi.procedureType === 1 && images.length === 1;
  // Cycle TPCs store compressed frame-major mip chains and the total byte size.
  const pixels = animated ? chains.flatMap((chain, index) => chain.map((mip, level) =>
    Uint8Array.from(dxtJs.compress(mip, Math.max(1, frames[index].width >> level), Math.max(1, frames[index].height >> level), dxtJs.flags.DXT5)))) : chains.flat();
  const pixelLength = pixels.reduce((sum, mip) => sum + mip.length, 0);
  const bytes = new Uint8Array(128 + pixelLength + metadata.length + (metadata.length ? 1 : 0));
  const header = new DataView(bytes.buffer);
  if (animated) header.setUint32(0, pixelLength, true);
  header.setFloat32(4, 1, true);
  header.setUint16(8, width, true);
  header.setUint16(10, height * images.length, true);
  bytes[12] = 4; // RGBA (DXT5 for cycle textures)
  bytes[13] = animated ? 1 : chains[0].length;
  let offset = 128;
  for (const mip of pixels) { bytes.set(mip, offset); offset += mip.length; }
  bytes.set(metadata, offset);
  return bytes;
}

function decodeTga(bytes: Uint8Array, name: string): ImagePixels[] {
  if (bytes.length < 18) throw new Error("Invalid TGA header.");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = header.getUint16(12, true);
  const height = header.getUint16(14, true);
  if (!width || !height || width * height > 16777216) throw new Error("Invalid or oversized TGA texture.");
  const decoded = new KotOR.TGALoader().parse(bytes, name);
  return (Array.isArray(decoded) ? decoded : [decoded]).map(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    return { width, height, data: flipRows(pixels, width, height) };
  });
}

function flipRows(data: Uint8Array | Uint8ClampedArray, width: number, height: number) {
  const flipped = new Uint8Array(data.length);
  const stride = width * 4;
  for (let row = 0; row < height; row++) flipped.set(data.subarray(row * stride, (row + 1) * stride), (height - row - 1) * stride);
  return flipped;
}

function decodeDds(bytes: Uint8Array): ImagePixels[] {
  const dds = new DDSLoader().parse(Uint8Array.from(bytes).buffer, false) as unknown as { width: number; height: number; format: number; mipmaps: ImagePixels[] };
  if (!dds.width || !dds.height || !dds.mipmaps.length) throw new Error("Unsupported or invalid DDS texture.");
  const flags = dds.format === RGB_S3TC_DXT1_Format ? dxtJs.flags.DXT1
    : dds.format === RGBA_S3TC_DXT3_Format ? dxtJs.flags.DXT3
    : dds.format === RGBA_S3TC_DXT5_Format ? dxtJs.flags.DXT5 : undefined;
  if (flags === undefined && dds.format !== RGBAFormat) throw new Error("Unsupported DDS compression format.");
  return dds.mipmaps.map(({ data, width, height }) => ({
    width, height, data: flipRows(flags === undefined ? data : dxtJs.decompress(data, width, height, flags), width, height),
  }));
}

/** Convert a decoded TPC source to a native TGA, including cycle textures and cubemaps. */
export function tpcToTga(tpc: KotOR.TPCObject, external?: Uint8Array) {
  if (external?.length) tpc.txi = new TXI(external);
  const dds = tpc.getDDS(false);
  if (!dds.mipmaps.length || (tpc.txi.procedureType === 1 && (dds.mipmaps[0].width !== tpc.header.width || dds.mipmaps[0].height !== tpc.header.height))) {
    throw new Error("Could not decode the full texture.");
  }
  const images = dds.isCubemap ? Array.from({ length: 6 }, (_, face) => dds.mipmaps[face * dds.mipmapCount]) : [dds.mipmaps[0]];
  return encodeTga(images);
}

export function ddsToTga(bytes: Uint8Array) {
  return encodeTga(decodeDds(bytes));
}

export async function extractGameTexture(entry: ResourceEntry, bytes: Uint8Array, format: "tga" | "tpc") {
  const name = gameResourceResref(entry);
  const native = entry.ext.toLowerCase();
  const read = gameResourceDependencies(entry);
  const external = await read(name, "txi");
  const tpc = native === "tpc" && format === "tga" ? new KotOR.TPCObject({ filename: name, file: bytes, pack: 0 }) : undefined;
  const embedded = tpc?.getTXIData();
  const metadata = external ?? new TextEncoder().encode(embedded ?? "");
  let data = bytes;
  if (native !== format) {
    if (tpc) {
      data = tpcToTga(tpc, external);
    } else {
      const images = native === "dds" ? decodeDds(bytes) : decodeTga(bytes, name);
      data = format === "tpc" ? encodeTpc(images, metadata) : encodeTga(images);
    }
  }
  const base = entry.name.replace(/\.[^.]+$/, "");
  const files = [{ name: `${base}.${format}`, data }];
  if (metadata.length && (format === "tga" || external?.length)) files.push({ name: `${base}.txi`, data: metadata });
  return files;
}
