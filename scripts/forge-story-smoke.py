from pathlib import Path
import argparse
import json
import subprocess
import tempfile
parser = argparse.ArgumentParser(description="Build and inspect a two-module Forge smoke-test story.")
parser.add_argument("game_directory", type=Path, help="Your local KotOR I installation")
game = parser.parse_args().game_directory.resolve()
forge = Path(__file__).resolve().with_name("forge")
root=Path(tempfile.mkdtemp(prefix='forge-checkpoint-story-'))
p=root/'project'
assets=root/'source'
assets.mkdir()
print(root,flush=True)
def cli(operation, **args):
    proc=subprocess.run([forge, 'call', '--json'],input=json.dumps({'version':1,'operation':operation,'project':str(p),'gameDir':str(game),'arguments':args}),text=True,capture_output=True)
    r=json.loads(proc.stdout)
    if not r['ok']: raise RuntimeError((operation,args,r,proc.stderr))
    return r['result']
def asset(name,txt):
    path=assets/name
    path.write_text(txt)
    return str(path)
def res(name,ext,module=None):
    return {'resref':name,'type':ext,**({'module':module} if module else {})}
def fields(gff):
    return {v['label']:(i,v) for i,v in enumerate(gff['root']['fields'])}
a='fg_checkpoint'
b='fg_records'
cli('project.init',name='Transfer of Record',game='kotor')
for module,stock in [(a,'end_m01aa'),(b,'end_m01ab')]:
    cli('module.import',module=module,input=str(game/f'modules/{stock}.rim'),container='rim')
    data=json.loads((p/f'modules/{module}.json').read_text())
    ifo=fields(data['ifo']['gff'])
    git=fields(data['git']['gff'])
    are=fields(data['are']['gff'])
    patch=[]
    for prefix,group in [('ifo',ifo),('are',are)]:
        for label,(i,field) in group.items():
            if label.startswith('Mod_On') or label=='Mod_StartMovie' or label in ['OnEnter','OnExit','OnHeartbeat','OnUserDefined']:
                patch.append({'op':'replace','path':f'/{prefix}/gff/root/fields/{i}/value','value':''})
    for label in ['Encounter List','TriggerList','Creature List','Placeable List']:
        if label in git:
            patch.append({'op':'replace','path':f'/git/gff/root/fields/{git[label][0]}/structs','value':[]})
    if 'Door List' in git:
        for j,door in enumerate(git['Door List'][1]['structs']):
            for i,f in enumerate(door['fields']):
                if f['label'] in ['LinkedTo','LinkedToModule','LinkedToFlags']:
                    patch.append({'op':'replace','path':f'/git/gff/root/fields/{git["Door List"][0]}/structs/{j}/fields/{i}/value','value':0 if f['label']=='LinkedToFlags' else ''})
    for door in (p/f'modules/{module}/doors').glob('*.utd.json'):
        door_fields = fields(json.loads(door.read_text()))
        patches = []
        for label, (index, _) in door_fields.items():
            if label == 'Conversation' or label.startswith('On'):
                patches.append({'op':'replace','path':f'/root/fields/{index}/value','value':''})
            elif label in ['Locked', 'KeyRequired']:
                patches.append({'op':'replace','path':f'/root/fields/{index}/value','value':0})
        if patches:
            cli('resource.patch',resource=res(door.name.split('.')[0],'utd',module),patch=patches)
    blueprint=next((p/f'modules/{module}/characters').glob('*.utc.json'))
    # Use the same known human appearance in both scenes if present.
    human=p/'modules'/a/'characters'/'end_trask.utc.json'
    if human.exists(): blueprint=human
    character='fg_clerk' if module==a else 'fg_archivist'
    dialogue='fg_checkdlg' if module==a else 'fg_recorddlg'
    cli('resource.import',resource=res(character,'utc',module),input=str(blueprint))
    c=fields(json.loads((p/f'modules/{module}/characters/{character}.utc.json').read_text()))
    edits=[]
    for label,value in [('Conversation',dialogue),('Tag',character),('FactionID',1),('FirstName',{'strref':-1,'strings':[{'id':0,'text':'Permit Clerk' if module==a else 'Records Archivist'}]}),('LastName',{'strref':-1,'strings':[]}),('TemplateResRef',character)]:
        if label in c: edits.append({'op':'replace','path':f'/root/fields/{c[label][0]}/value','value':value})
    for label,(i,field) in c.items():
        if label.startswith('Script'):
            edits.append({'op':'replace','path':f'/root/fields/{i}/value','value':'k_def_dialogue01' if label=='ScriptDialogue' else ''})
    cli('resource.patch',resource=res(character,'utc',module),patch=edits)
    x,y,z=(ifo[f'Mod_Entry_{axis}'][1]['value'] for axis in 'XYZ')
    creature={'type':4,'fields':[{'label':'TemplateResRef','type':11,'value':character},
        *[{'label':key,'type':8,'value':value} for key,value in [('XPosition',x+0.65),('YPosition',y+0.65),('ZPosition',z),('XOrientation',0),('YOrientation',1)]]]}
    patch.append({'op':'replace','path':f'/git/gff/root/fields/{git["Creature List"][0]}/structs','value':[creature]})
    cli('module.patch',module=module,patch=patch)
cli('globals.declare',variables=[{'name':name,'type':'boolean'} for name in ['FG_PERMIT','FG_WITHDRAWN']])
tlk=root/'dialog.tlk'
cli('game.extract',resource=res('dialog','tlk'),output=str(tlk))
cli('resource.import',resource=res('dialog','tlk'),input=str(tlk))
items=cli('game.index',type='uti',query='datapad')['items']
if not items:
    items=cli('game.index',type='uti',query='comlink')['items']
assert items
item=root/'permit.uti.json'
cli('game.extract',resource=items[0],output=str(item),format='json')
cli('resource.import',resource=res('fg_permit','uti'),input=str(item))
item_file=next(p.rglob('fg_permit.uti.json'))
i=fields(json.loads(item_file.read_text()))
itempatch=[]
for key,value in [('Tag','fg_permit'),('TemplateResRef','fg_permit'),('LocalizedName',{'strref':-1,'strings':[{'id':0,'text':'Transit Permit'}]})]:
    if key in i: itempatch.append({'op':'replace','path':f'/root/fields/{i[key][0]}/value','value':value})
cli('resource.patch',resource=res('fg_permit','uti'),patch=itempatch)

scripts={
'fg_issue':'void main() { if (!GetGlobalBoolean("FG_PERMIT")) { CreateItemOnObject("fg_permit", GetPCSpeaker(), 1); SetGlobalBoolean("FG_PERMIT", TRUE); } AddJournalQuestEntry("fg_transfer", 10); }',
'fg_may_pass':'int StartingConditional() { return GetGlobalBoolean("FG_PERMIT"); }',
'fg_no_pass':'int StartingConditional() { return !GetGlobalBoolean("FG_PERMIT") && !GetGlobalBoolean("FG_WITHDRAWN"); }',
'fg_transfer':'void main() { StartNewModule("fg_records"); }',
'fg_complete':'void main() { AddJournalQuestEntry("fg_transfer", 20); }',
'fg_decline':'void main() { SetGlobalBoolean("FG_WITHDRAWN", TRUE); AddJournalQuestEntry("fg_transfer", 30); }',
}
for name,source in scripts.items():
    cli('resource.import',resource=res(name,'nss'),input=asset(name+'.nss',source))
for module,name,ink in [
 (a,'fg_checkdlg','''=== clerk ===
This desk issues transit permits for the records office.
+ [Please issue a permit.] # @condition fg_no_pass # @action fg_issue
    Here is your permit. Speak to me again to go to Records.
    -> END
+ [Open the passage to Records.] # @condition fg_may_pass # @action fg_transfer
    I'll open the passage.
    -> END
+ [I am withdrawing the request.] # @condition fg_no_pass # @action fg_decline
    I have marked your request withdrawn.
    -> END
+ [Leave the desk.]
    -> END
'''),
 (b,'fg_recorddlg','''=== records ===
Records desk. Do you have your transit permit?
+ [Present the transit permit.] # @condition fg_may_pass # @action fg_complete
    Your transit has been entered into the register.
    -> END
+ [Leave.]
    -> END
''')]:
    cli('dialogue.import',resource=res(name,'dlg',module),input=asset(name+'.ink',ink),format='ink')
cli('journal.merge',format='yaml',input=asset('journal.yaml','''quests:
  - tag: fg_transfer
    name: Transfer of Record
    plotIndex: 0
    entries:
      - id: 10
        text: Bring the transit permit to the Records Archivist.
      - id: 20
        text: The archivist recorded the transit.
        end: true
      - id: 30
        text: You withdrew your transit request before obtaining a permit.
        end: true
'''))
cli('project.validate',level='references')
build=cli('project.build',format='mod')
assert set(build['modules'])=={a,b}
artifacts = {file['path'] for file in build['artifacts']}
assert {'build/dialog.tlk', 'build/override/global.jrl', 'build/override/globalcat.2da',
        'build/override/fg_permit.uti'} <= artifacts
result=cli('build.inspect')
look={(x['module'],x['resref'],x['type']) for x in result['resources']}
assert {(a,'fg_checkdlg','dlg'),(b,'fg_recorddlg','dlg'),(a,'fg_issue','ncs'),(b,'fg_complete','ncs')}<=look
(root/'build-inspection.json').write_text(json.dumps(result,indent=2))
(root/'PLAYTEST.md').write_text('''# Transfer of Record

Use a fresh KotOR I test state for each branch. Install the built modules, override resources and talk table from the project's build directory in a test copy of the game.

- Warp to `fg_checkpoint` and speak to the Permit Clerk near the entry. Withdraw the request. The journal should show a completed withdrawal.
- From a fresh state, ask for a permit. The Transit Permit should appear in inventory and the journal should ask you to visit Records. Speak again and open the passage. After loading `fg_records`, speak to the Records Archivist and present the permit. The journal should report the recorded transit.

These are proposed original-game smoke routes. The module archives and their contents have been inspected from the terminal.
''')
print('Both modules built and archive contents passed:',p/'build')
