import { GFFObject } from "@/resource/GFFObject";
import { GFFStruct } from "@/resource/GFFStruct";
import { GFFField } from "@/resource/GFFField";
import { GFFDataType as DT } from "@/enums/resource/GFFDataType";
import { CExoLocString } from "@/resource/CExoLocString";
import { CExoLocSubString } from "@/resource/CExoLocSubString";

export interface JsonStruct {
  type: number;
  fields: { label: string; type: number; value?: any; structs?: JsonStruct[] }[];
}

export interface JsonGff {
  fileType: string;
  fileVersion: string;
  root: JsonStruct;
}

function encodeStruct(struct: GFFStruct): JsonStruct {
  return {
    type: struct.getType(),
    fields: struct.getFields().map(field => {
      const type = field.getType();
      const result: JsonStruct["fields"][number] = { label: field.getLabel(), type };
      switch (type) {
        case DT.STRUCT:
        case DT.LIST:
          result.structs = field.getChildStructs().map(encodeStruct);
          break;
        case DT.CEXOLOCSTRING: {
          const text = field.getCExoLocString();
          result.value = { strref: text.getRESREF(), strings: text.getStrings().map(sub => ({ id: sub.GetStringID(), text: sub.str })) };
          break;
        }
        case DT.VOID:
        case DT.INT64:
        case DT.DWORD64:
          result.value = Array.from(field.data);
          break;
        case DT.VECTOR:
          result.value = field.getVector();
          break;
        case DT.ORIENTATION:
          result.value = field.getOrientation();
          break;
        default:
          result.value = field.getValue();
          if (typeof result.value === "number" && !Number.isFinite(result.value)) result.value = String(result.value);
          else if (Object.is(result.value, -0)) result.value = "-0";
      }
      return result;
    }),
  };
}

function decodeStruct(json: JsonStruct): GFFStruct {
  if (!json || !Number.isInteger(json.type) || !Array.isArray(json.fields)) throw new Error("Invalid JSON GFF structure.");
  const struct = new GFFStruct(json.type);
  for (const { label, type, value, structs } of json.fields) {
    if (typeof label !== "string" || !Number.isInteger(type) || type < DT.BYTE || type > DT.VECTOR) {
      throw new Error("Invalid JSON GFF field.");
    }
    const field = new GFFField(type, label);
    switch (type) {
      case DT.LIST:
      case DT.STRUCT:
        if (!Array.isArray(structs) || (type === DT.STRUCT && structs.length !== 1)) throw new Error(`Invalid nested field ${label}.`);
        for (const child of structs) field.addChildStruct(decodeStruct(child));
        break;
      case DT.CEXOLOCSTRING: {
        const text = new CExoLocString(value.strref);
        for (const sub of value.strings) text.addSubString(new CExoLocSubString(sub.id, sub.text));
        field.setCExoLocString(text);
        break;
      }
      case DT.VOID:
      case DT.INT64:
      case DT.DWORD64:
        field.setData(Uint8Array.from(value));
        break;
      case DT.VECTOR:
        field.setVector(value);
        break;
      case DT.ORIENTATION:
        field.setOrientation(value);
        break;
      case DT.CHAR:
        field.setValue(value);
        break;
      case DT.FLOAT:
      case DT.DOUBLE:
        field.setValue(Number(value));
        break;
      default:
        field.setValue(value);
    }
    struct.addField(field);
  }
  return struct;
}

export function toProjectGff(gff: GFFObject): JsonGff {
  return { fileType: gff.FileType, fileVersion: gff.FileVersion, root: encodeStruct(gff.RootNode) };
}

export function fromProjectGff(json: JsonGff): GFFObject {
  if (typeof json?.fileType !== "string" || json.fileType.length !== 4 || json.fileVersion !== "V3.2") {
    throw new Error("Invalid JSON GFF header.");
  }
  const gff = new GFFObject();
  gff.FileType = json.fileType;
  gff.FileVersion = json.fileVersion;
  gff.RootNode = decodeStruct(json.root);
  return gff;
}

export function isBinaryGff(buffer: Uint8Array) {
  return buffer.length >= 56 && new TextDecoder().decode(buffer.subarray(4, 8)) === "V3.2";
}
