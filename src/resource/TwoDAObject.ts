import { BinaryReader } from "@/utility/binary/BinaryReader";
import { GameFileSystem } from "@/utility/GameFileSystem";
import { BinaryWriter } from "@/utility/binary/BinaryWriter";

/**
 * TwoDAObject class.
 * 
 * Class representing a 2D Array file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TwoDAObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TwoDAObject {

  file: Uint8Array|string|undefined = undefined;
  FileType: string;
  FileVersion: string;
  ColumnCount: number;
  RowCount: number;
  CellCount: number;
  columns: string[];
  rows: any = {};

  /**
   * Constructor for the TwoDAObject class
   * @param file - The file to read from
   * @param onComplete - The function to call when the 2DA object is loaded
   */
  constructor(file: Uint8Array|string|undefined = undefined, onComplete?: Function){
    this.file = file;
    this.columns = ["__rowlabel"];
    this.ColumnCount = 0;
    this.CellCount = 0;
    this.rows = {};
    
    if(!!file){
      if(file instanceof Uint8Array) {
        let br = new BinaryReader(file);
        this.read2DA(br);

        if(onComplete != null)
          onComplete();
      }else if(typeof file === "string"){
        this.file = file;
        GameFileSystem.readFile(this.file).then((buffer) => {
          let br = new BinaryReader(buffer);
          this.read2DA(br);

          if(onComplete != null)
            onComplete();
        }).catch((err) => {
          throw err;
        });
      }else{
        //invalid resource
      }
    }else{
      //invalid resource
    }
  }

  /**
   * Read the 2DA object from a binary reader
   * @param br - The binary reader to read from
   */
  read2DA(br: BinaryReader): void {
    this.FileType = br.readChars(4);
    this.FileVersion = br.readChars(4);

    br.position += 1; //0x0A = Newline (Skip)

    let str = "";
    let ch;
    this.columns = ["__rowlabel"];
    while ((ch = br.readUInt8()) !== 0){
      if(ch !== 9){
        str += String.fromCharCode(ch);
      }else{
        this.columns.push(str);
        str = '';
      }
    }

    this.ColumnCount = this.columns.length - 1;
    this.RowCount = br.readUInt32();

    if (this.RowCount > br.buffer.length - br.position) throw new Error("Invalid 2DA row count.");

    //Get the row index numbers
    let RowIndexes = [];
    for (let i = 0; i < this.RowCount; i++){
      let rowIndex = "";
      let c;

      while ((c = br.readUInt8()) !== 9){
        if (!c) throw new Error("Invalid 2DA row label.");
        rowIndex += String.fromCharCode(c);
      }

      RowIndexes[i] = (rowIndex);
    }

    //Get the Row Data Offsets
    this.CellCount = this.ColumnCount * this.RowCount;
    if (this.CellCount * 2 + 2 > br.buffer.length - br.position) throw new Error("Truncated 2DA cell offsets.");
    let offsets = [];
    for (let i = 0; i < this.CellCount; i++){
      offsets[i] = br.readUInt16();
    }

    const dataSize = br.readUInt16();
    let dataOffset = br.position;

    //Get the Row Data
    for (let i = 0; i < this.RowCount; i++){

      let row: any = {"__index": i, "__rowlabel": RowIndexes[i] };

      for (let j = 0; j < this.ColumnCount; j++){

        let offset = dataOffset + offsets[i * this.ColumnCount + j];

        try{
          br.position = offset;
        }catch(e){
          console.error(e);
          throw e;
        }

        let token = "";
        let c;

        while((c = br.readUInt8()) !== 0)
          token += String.fromCharCode(c);

        if(token == "")
          token = "****";

        row[this.columns[j+1]] = token;
      }

      this.rows[ i ] = row;

    }

  }

  /**
   * Convert the 2DA object to a buffer
   * @returns The buffer
   */
  toExportBuffer(): Uint8Array {
    try{
      const bw = new BinaryWriter();
      bw.writeChars('2DA ');
      bw.writeChars('V2.b');
      bw.writeByte(0x0A);//NewLine

      for(let i = 1; i < this.columns.length; i++){
        bw.writeChars(this.columns[i]);
        bw.writeByte(0x09); //HT Delineate Column Entry 
      }

      bw.writeByte(0x00); //Null Terminate Columns List

      const indexes = Object.keys(this.rows);
      const columns = this.columns.slice(1);
      //Write the row count as a UInt32
      bw.writeUInt32(indexes.length);

      for(let i = 0; i < indexes.length; i++){
        bw.writeChars(String(this.rows[indexes[i]].__rowlabel ?? indexes[i]));
        bw.writeByte(0x09); //HT Delineate Row Index Entry 
      }

      const valuesWriter = new BinaryWriter();
      const values = new Map<string, number>();
      for (const index of indexes) {
        const row = this.rows[index];
        for (const key of columns) {
          const value = row[key] === "****" ? "" : String(row[key] ?? "");
          let offset = values.get(value);
          if (offset === undefined) {
            offset = valuesWriter.position;
            if (offset + value.length + 1 > 0xffff) {
              throw new Error("The 2DA cell data exceeds the binary format limit.");
            }
            valuesWriter.writeStringNullTerminated(value);
            values.set(value, offset);
          }
          bw.writeUInt16(offset);
        }
      }

      bw.writeUInt16(valuesWriter.buffer.length);
      bw.writeBytes(valuesWriter.buffer);

      return bw.buffer;
    }catch(e){
      console.error(e);
      return new Uint8Array(0);
    }
  }

  /**
   * Convert the 2DA object to a CSV string
   * @returns The CSV string
   */
  toCSV(): string {
    const quoteIfNeeded = (v: any): string => {
      if(v == null) return '';
      const s = String(v);
      if(s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')){
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    };

    let csv = '';
    for(let i = 0; i < this.columns.length; i++){
      csv += quoteIfNeeded(this.columns[i]);
      if(i < this.columns.length - 1) csv += ',';
    }
    csv += '\n';
    const indexes = Object.keys(this.rows);
    for(let i = 0; i < indexes.length; i++){
      const index = indexes[i];
      const row = this.rows[index];
      for(let j = 0; j < this.columns.length; j++){
        csv += quoteIfNeeded(row[this.columns[j]]);
        if(j < this.columns.length - 1) csv += ',';
      }
      csv += '\n';
    }
    return csv;
  }

  /** Import CSV with optional row labels and standard double-quote escaping. */
  static fromCSV(csv: string): TwoDAObject {
    const table = new TwoDAObject();
    const records: string[][] = [];
    let record: string[] = [];
    let field = "";
    let quoted = false;
    let closedQuote = false;
    const endField = () => {
      record.push(field);
      field = "";
      closedQuote = false;
    };
    const endRecord = () => {
      endField();
      if (record.length > 1 || record[0].trim()) records.push(record);
      record = [];
    };

    const input = csv.replace(/^\uFEFF/, "");
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quoted) {
        if (ch === '"' && input[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          quoted = false;
          closedQuote = true;
        } else {
          field += ch;
        }
      } else if (ch === ",") {
        endField();
      } else if (ch === "\n" || ch === "\r") {
        endRecord();
        if (ch === "\r" && input[i + 1] === "\n") i++;
      } else if (closedQuote) {
        throw new Error(`Unexpected text after a quoted CSV field in record ${records.length + 1}.`);
      } else if (ch === '"') {
        if (field.length) throw new Error(`Unexpected quote in CSV record ${records.length + 1}.`);
        quoted = true;
      } else {
        field += ch;
      }
    }
    if (quoted) throw new Error("The CSV ends inside a quoted field.");
    endRecord();

    const header = records.shift();
    if (!header?.length) throw new Error("The CSV needs a header row.");
    const hasLabels = ["__rowlabel", "row label"].includes(header[0].trim().toLowerCase());
    const columns = hasLabels ? header.slice(1) : header;
    const seen = new Set(["__rowlabel", "__index", "__proto__"]);
    const invalidBytes = /[^\x01-\xff]/;
    for (const column of columns) {
      const key = column.toLowerCase();
      if (!column.trim() || seen.has(key) || /[\t\r\n]/.test(column) || invalidBytes.test(column)) {
        throw new Error(`Invalid or duplicate 2DA column "${column}".`);
      }
      seen.add(key);
    }

    table.columns = ["__rowlabel", ...columns];
    table.ColumnCount = columns.length;
    for (const [index, cells] of records.entries()) {
      const rowLabel = hasLabels ? cells[0] : String(index);
      if (cells.length > header.length) throw new Error(`CSV record ${index + 2} has more fields than the header.`);
      if (!rowLabel.trim() || /[\t\r\n]/.test(rowLabel) || cells.some(cell => invalidBytes.test(cell))) {
        throw new Error(`CSV record ${index + 2} contains an invalid row label or characters unsupported by binary 2DA.`);
      }
      const row: Record<string, string | number> = { __index: index, __rowlabel: rowLabel };
      for (const [column, key] of columns.entries()) {
        row[key] = cells[column + Number(hasLabels)] || "****";
      }
      table.rows[index] = row;
    }
    table.RowCount = records.length;
    table.CellCount = table.ColumnCount * table.RowCount;
    return table;
  }

  /**
   * Get a row by index
   * @param index - The index to get the row by
   * @returns The row
   */
  getRowByIndex(index = -1){
    for (let key of Object.keys(this.rows)) {
      if(this.rows[key]['__index'] == index){
        return this.rows[key];
      }
    }
  }

  /**
   * Get a row by ID
   * @param index - The ID to get the row by
   * @returns The row
   */
  getByID(index = -1){
    for (let key of Object.keys(this.rows)) {
      if(this.rows[key]['__rowlabel'] == index){
        return this.rows[key];
      }
    }
  }

  /**
   * Get a row by column and value
   * @param column - The column to get the row by
   * @param value - The value to get the row by
   * @returns The row
   */
  getRowByColumnAndValue(column: string = '', value: any = undefined){
    for (let key of Object.keys(this.rows)) {
      if(this.rows[key][column] == value){
        return this.rows[key];
      }
    }
  }

  /**
   * Parse a cell value
   * @param cell - The cell value to parse
   * @returns The parsed value
   */
  static cellParser(cell: any){
    if(cell === '****'){
      return null;
    }else{
      return cell;
    }
  }

  /**
   * Normalize a value based on the datatype
   * @param value - The value to normalize
   * @param datatype - The datatype to normalize to
   * @param default_value - The default value to return if the value is null
   * @returns The normalized value
   */
  static normalizeValue(value: any, datatype: 'number'|'string'|'boolean', default_value: any){
    switch(datatype){
      case 'number':
        if(typeof default_value === 'undefined') default_value = 0;
        if(value === '****') return default_value;

        if(typeof value === 'string' && value.slice(0, 2) == '0x'){
          return parseInt(value);
        }
        
        value = parseFloat(value);
        if(isNaN(value)) value = default_value;
        return value;
      break;
      case 'string':
        if(typeof default_value === 'undefined') default_value = '';
        if(value === '****') return default_value;
        return value;
      break;
      case 'boolean':
        if(typeof default_value === 'undefined') default_value = false;
        if(value === '****') return default_value;
        return !!value;
      break;
    }
    console.warn('normalizeValue', 'unhandled datatype', value);
    return '';
  }

}
