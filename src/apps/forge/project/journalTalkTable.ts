import type { JsonGff, JsonStruct } from "./gffJson";

const HEADER_SIZE = 20;
const ENTRY_SIZE = 40;

/** Move inline journal text into the supplied game talk table. Existing entries
 * and sound metadata are copied byte for byte, keeping all original StrRefs. */
export function compileJournalTalkTable(journal: JsonGff, base: Uint8Array) {
  const header = new DataView(base.buffer, base.byteOffset, base.byteLength);
  if (base.length < HEADER_SIZE || new TextDecoder().decode(base.subarray(0, 8)) !== "TLK V3.0") {
    throw new Error("The project dialog.tlk is not a valid V3.0 talk table.");
  }
  const language = header.getUint32(8, true);
  const count = header.getUint32(12, true);
  const stringOffset = header.getUint32(16, true);
  const recordEnd = HEADER_SIZE + count * ENTRY_SIZE;
  if (recordEnd > stringOffset || stringOffset > base.length) {
    throw new Error("The project dialog.tlk has invalid table offsets.");
  }

  const decoder = new TextDecoder(language === 5 ? "windows-1250" : "windows-1252");
  const encoding = new Map(Array.from({ length: 256 }, (_, byte) => [decoder.decode(Uint8Array.of(byte)), byte]));
  const strings: Uint8Array[] = [];
  const convert = (struct: JsonStruct, label: string) => {
    const field = struct.fields.find(item => item.label === label);
    const loc = field?.value;
    if (!loc || loc.strref !== -1 || !loc.strings.length) return;
    const male = loc.strings.find(item => item.id === language * 2);
    const female = loc.strings.find(item => item.id === language * 2 + 1);
    if (!male && !female) return;
    if (male && female && male.text !== female.text) {
      throw new Error("Journal text differs by gender. The project requires a separate female talk table to preserve both translations.");
    }
    const text = (male ?? female).text as string;
    const bytes = Uint8Array.from(Array.from(text, character => {
      const byte = encoding.get(character);
      if (byte === undefined) throw new Error(`The journal contains text outside the talk table's character encoding: ${character}`);
      return byte;
    }));
    field.value = { strref: count + strings.length, strings: [] };
    strings.push(bytes);
  };

  const categories = journal.root.fields.find(field => field.label === "Categories")?.structs ?? [];
  for (const [questIndex, quest] of categories.entries()) {
    quest.type = questIndex;
    convert(quest, "Name");
    const entries = quest.fields.find(field => field.label === "EntryList")?.structs ?? [];
    for (const [entryIndex, entry] of entries.entries()) {
      entry.type = entryIndex;
      convert(entry, "Text");
    }
  }

  const extraRecords = strings.length * ENTRY_SIZE;
  const extraText = strings.reduce((size, bytes) => size + bytes.length, 0);
  const output = new Uint8Array(base.length + extraRecords + extraText);
  output.set(base.subarray(0, recordEnd));
  output.set(base.subarray(recordEnd), recordEnd + extraRecords);
  const view = new DataView(output.buffer);
  view.setUint32(12, count + strings.length, true);
  view.setUint32(16, stringOffset + extraRecords, true);
  let offset = base.length - stringOffset;
  for (const [index, bytes] of strings.entries()) {
    const record = recordEnd + index * ENTRY_SIZE;
    view.setUint32(record, 1, true); // TEXT_PRESENT flag
    view.setUint32(record + 28, offset, true);
    view.setUint32(record + 32, bytes.length, true);
    output.set(bytes, stringOffset + extraRecords + offset);
    offset += bytes.length;
  }
  return { journal, talkTable: output };
}
