import * as path from 'path';
import { keyBifIndex, readKeyIndex } from "@/resource/keyIndex";
import { BinaryReader } from "@/utility/binary/BinaryReader";
import { BIFObject } from "@/resource/BIFObject";
import { BIFManager } from "@/managers/BIFManager";
import { GameFileSystem } from "@/utility/GameFileSystem";
import { IBIFResource } from "@/interface/resource/IBIFResource";
import { IBIFEntry } from "@/interface/resource/IBIFEntry";
import { IKEYEntry } from "@/interface/resource/IKEYEntry";

/**
 * KEYObject class.
 * 
 * Class representing a KEY file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file KEYObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class KEYObject {
  bifs: IBIFEntry[] = [];
  keys: IKEYEntry[] = [];

  private _keyByResIdType: Map<string, IKEYEntry> = new Map();
  private _keyByRefType: Map<string, IKEYEntry> = new Map();

  file: string = '';
  reader: BinaryReader;
  fileType: string = 'KEY ';
  FileVersion: string = 'V1  ';
  bifCount: number = 0;
  keyCount: number = 0;
  offsetToFileTable: number = 0;
  offsetToKeyTable: number = 0;
  buildYear: number = 0;
  buildDay: number = 0;
  reserved: Uint8Array;

  constructor(){
    this.keys = [];
  }

  async loadFile(file: string){
    const buffer = await GameFileSystem.readFile(file);

    const index = readKeyIndex(buffer);
    Object.assign(this, index);
    for (const bif of this.bifs) bif.filename = bif.filename.split("\\").join(path.sep);
    this.reader = new BinaryReader(buffer);
    this.reader.seek(this.offsetToKeyTable + this.keyCount * 22);

    this._keyByResIdType = new Map();
    this._keyByRefType = new Map();
    for(let i = 0; i < this.keys.length; i++){
      const key = this.keys[i];
      this._keyByResIdType.set(`${key.resId}:${key.resType}`, key);
      this._keyByRefType.set(`${key.resRef}:${key.resType}`, key);
    }
  }

  getFileLabel(index = 0){
    for(let i = 0; i < this.keys.length; i++){
      if(index == this.keys[i].resId)
        return this.keys[i].resRef;
    }
    /*try{
      return this.keys[index].ResRef;
    }catch(e) { return null; }*/
    return null;
  }

  getFileKey(ResRef: string, ResType: number): IKEYEntry | null {
    return this._keyByRefType.get(`${ResRef}:${ResType}`) ?? null;
  }

  getFileKeyByRes(Res: IBIFResource): IKEYEntry {
    return this._keyByResIdType.get(`${Res.Id}:${Res.resType}`);
  }

  getFilesByResType(ResType: number){
    const bifResults: IBIFResource[][] = [];
    this.bifs.forEach( (bifRes: IBIFEntry, index: number) => {
      if(BIFManager.bifs.has(index)){
        const bif = BIFManager.bifs.get(index);
        if(bif){
          bifResults[index] = bif.resources.filter( (res: IBIFResource) => {
            return res.resType == ResType;
          });
        }
      }
    });
    return bifResults.flat();
  }

  async getFileBuffer(key: IKEYEntry): Promise<Uint8Array>{
    if(!key){ return new Uint8Array(0); }

    const bif: BIFObject = BIFManager.bifs.get(KEYObject.getBIFIndex(key.resId));
    if(!bif){ return new Uint8Array(0); }

    const buffer = await bif.getResourceBuffer(bif.getResourceById(key.resId));
    return buffer;
  }

  static getBIFIndex( ResID: number = 0 ): number{
    return keyBifIndex(ResID);
  }

  static getBIFResourceIndex( ResID: number = 0 ): number{
    return (ResID & 0x3FFF);
  }

}
