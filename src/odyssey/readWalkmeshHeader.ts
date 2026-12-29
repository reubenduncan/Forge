import { Vector3 } from "three";
import type { BinaryReader } from "@/utility/binary/BinaryReader";

export function readWalkmeshHeader(reader: BinaryReader) {
  return {
    fileType: reader.readChars(4),
    version: reader.readChars(4),
    walkMeshType: reader.readUInt32(),
    reserved: reader.readBytes(48),
    position: new Vector3(reader.readSingle(), reader.readSingle(), reader.readSingle()),
    verticesCount: reader.readUInt32(),
    offsetToVertices: reader.readUInt32(),
    facesCount: reader.readUInt32(),
    offsetToFaces: reader.readUInt32(),
    offsetToWalkTypes: reader.readUInt32(),
    offsetToNormalizedInvertedNormals: reader.readUInt32(),
    offsetToFacePlanesCoefficien: reader.readUInt32(),
    aabbCount: reader.readUInt32(),
    offsetToAABBs: reader.readUInt32(),
    unknownEntry: reader.readUInt32(),
    walkableFacesEdgesAdjacencyMatrixCount: reader.readUInt32(),
    offsetToWalkableFacesEdgesAdjacencyMatrix: reader.readUInt32(),
    edgesCount: reader.readUInt32(),
    offsetToEdges: reader.readUInt32(),
    perimetersCount: reader.readUInt32(),
    offsetToPerimeters: reader.readUInt32()
  };
}
