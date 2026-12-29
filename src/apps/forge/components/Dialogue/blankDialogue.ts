import * as KotOR from "@/KotOR";

export function blankDialogue() {
  const gff = new KotOR.GFFObject();
  gff.FileType = "DLG ";
  const dt = KotOR.GFFDataType;
  for (const label of ["EntryList", "ReplyList", "StartingList", "StuntList"]) {
    gff.addField(new KotOR.GFFField(dt.LIST, label));
  }
  for (const label of ["DelayEntry", "DelayReply", "NumWords"]) {
    gff.addField(new KotOR.GFFField(dt.DWORD, label)).setValue(0);
  }
  gff.addField(new KotOR.GFFField(dt.BYTE, "PreventZoomIn")).setValue(0);
  for (const label of ["EndConversation", "EndConverAbort"]) {
    gff.addField(new KotOR.GFFField(dt.RESREF, label)).setValue("");
  }
  return gff;
}
