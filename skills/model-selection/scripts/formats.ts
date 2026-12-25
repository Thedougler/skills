/** Reading the two formats Node 22 has no reader for. */
import { inflateRawSync } from "node:zlib";

/**
 * The files of a ZIP archive that `wanted` accepts. Node reads ZIP itself from 26.8 (`zlib.ZipBuffer`): use that once this
 * skill needs a Node that has it. Layout: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT, sections 4.3.7 to 4.3.16.
 */
export function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Map<string, string> {
	const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
	if (end < 0) throw new Error("the answer is not a ZIP archive");
	const files = new Map<string, string>();
	let at = zip.readUInt32LE(end + 16);
	for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
		const [method, size, title] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28)];
		const name = zip.toString("utf8", at + 46, at + 46 + title);
		if (wanted(name)) {
			const local = zip.readUInt32LE(at + 42);
			const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
			const data = zip.subarray(start, start + size);
			files.set(name, (method === 0 ? data : inflateRawSync(data)).toString("utf8"));
		}
		at += 46 + title + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
	}
	return files;
}

/** The rows of a CSV file by column name, with quoted fields as in RFC 4180. */
export function csv(text: string): Record<string, string>[] {
	const rows: string[][] = [[]];
	for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
		rows.at(-1)?.push(quoted?.replaceAll('""', '"') ?? plain);
		if (end !== ",") rows.push([]);
	}
	const [head, ...body] = rows.filter((row) => row.length > 1);
	return body.map((row) => Object.fromEntries((head ?? []).map((column, i) => [column, row[i] ?? ""])));
}
